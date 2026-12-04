import { app, BrowserWindow, dialog, ipcMain, protocol, shell } from 'electron';
import { createReadStream, existsSync, mkdirSync, readFileSync, renameSync, statSync, writeFileSync } from 'node:fs';
import { Readable } from 'node:stream';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { uid, validateProject } from '../shared/model.js';
import { createAgentServer } from './core/agentServer.js';
import { analyzeMedia, planRoughCut } from './core/analysis/pipeline.js';
import { exportProject, makeThumbnail, probeMedia } from './core/ffmpeg.js';
import { chatCompletion } from './core/llm.js';
import { loadSettings, publicSettings, saveSettings } from './core/settings.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DIST_ROOT = path.resolve(__dirname, '..', 'dist');
const PROD_INDEX = path.join(DIST_ROOT, 'index.html');
const DEV_SERVER_URL = process.env.ASTRACUT_DEV_URL || 'http://127.0.0.1:5173/';
// Packaged builds never fall back to the dev server even if the flag leaks in.
const isDev =
  !app.isPackaged && (process.argv.includes('--dev') || process.env.ASTRACUT_DEV === '1');

const AGENT_TOOLS = [
  'project.get',
  'project.create',
  'project.open',
  'project.save',
  'project.export',
  'media.import',
  'timeline.add_clip',
  'timeline.add_track',
  'timeline.move_clip',
  'timeline.trim_clip',
  'timeline.split_clip',
  'timeline.delete_clip',
  'timeline.list',
  'playhead.set',
  'media.analyze',
  'roughcut.plan',
  'roughcut.apply',
];

protocol.registerSchemesAsPrivileged([
  {
    scheme: 'aive-media',
    privileges: { standard: true, secure: true, supportFetchAPI: true, stream: true },
  },
]);

let win = null;
let settings = null;
let agentServer = null;
let agentRunning = false;
const pendingAgentCalls = new Map();
let agentSeq = 0;

const MIME = {
  '.mp4': 'video/mp4',
  '.m4v': 'video/mp4',
  '.mov': 'video/quicktime',
  '.mkv': 'video/x-matroska',
  '.webm': 'video/webm',
  '.avi': 'video/x-msvideo',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.png': 'image/png',
  '.webp': 'image/webp',
  '.wav': 'audio/wav',
  '.mp3': 'audio/mpeg',
};

function serveFile(filePath, request) {
  const stat = statSync(filePath);
  const type = MIME[path.extname(filePath).toLowerCase()] || 'application/octet-stream';
  const range = request.headers.get('range');
  if (!range) {
    return new Response(Readable.toWeb(createReadStream(filePath)), {
      status: 200,
      headers: {
        'content-type': type,
        'content-length': String(stat.size),
        'accept-ranges': 'bytes',
        'cache-control': 'no-store',
      },
    });
  }
  const match = /bytes=(\d*)-(\d*)/.exec(range);
  if (!match) return new Response('bad range', { status: 416 });
  const start = match[1] ? Number(match[1]) : 0;
  const end = match[2] ? Math.min(Number(match[2]), stat.size - 1) : stat.size - 1;
  if (start >= stat.size || start > end) {
    return new Response('range not satisfiable', {
      status: 416,
      headers: { 'content-range': `bytes */${stat.size}` },
    });
  }
  return new Response(Readable.toWeb(createReadStream(filePath, { start, end })), {
    status: 206,
    headers: {
      'content-type': type,
      'content-length': String(end - start + 1),
      'content-range': `bytes ${start}-${end}/${stat.size}`,
      'accept-ranges': 'bytes',
      'cache-control': 'no-store',
    },
  });
}

function setupProtocol() {
  protocol.handle('aive-media', async (request) => {
    try {
      const url = new URL(request.url);
      const filePath = decodeURIComponent(url.pathname.replace(/^\/+/, ''));
      if (!existsSync(filePath)) return new Response('not found', { status: 404 });
      return serveFile(filePath, request);
    } catch (err) {
      return new Response(`media protocol error: ${err.message}`, { status: 500 });
    }
  });
}

function thumbsDir() {
  return path.join(app.getPath('userData'), 'thumbnails');
}

async function probeToAsset(filePath) {
  const info = await probeMedia(filePath, settings);
  let thumbnail = null;
  if (info.hasVideo) {
    try {
      thumbnail = await makeThumbnail(filePath, thumbsDir(), settings, Math.min(1, info.duration * 0.15));
    } catch {
      thumbnail = null;
    }
  }
  return {
    id: uid('med'),
    path: filePath,
    name: path.basename(filePath),
    duration: Math.round(info.duration * 1000) / 1000,
    width: info.width,
    height: info.height,
    fps: Math.round(info.fps * 1000) / 1000,
    hasAudio: info.hasAudio,
    hasVideo: info.hasVideo,
    size: info.size,
    thumbnail,
  };
}

async function probeMany(files) {
  const out = [];
  const errors = [];
  for (let i = 0; i < files.length; i += 4) {
    const slice = files.slice(i, i + 4);
    const results = await Promise.allSettled(slice.map((f) => probeToAsset(f)));
    results.forEach((r, idx) => {
      if (r.status === 'fulfilled') out.push(r.value);
      else errors.push({ file: slice[idx], error: r.reason?.message || String(r.reason) });
    });
  }
  return { assets: out, errors };
}

function broadcast(channel, payload) {
  if (win && !win.isDestroyed()) win.webContents.send(channel, payload);
}

function dispatchAgentTool(name, args) {
  return new Promise((resolve, reject) => {
    if (!win || win.isDestroyed()) {
      reject(new Error('AstraCut 窗口未就绪'));
      return;
    }
    const id = ++agentSeq;
    // Analysis jobs are batch work (ASR + model ranking); everything else is
    // an interactive timeline edit and should fail fast.
    const longRunning = name === 'media.analyze' || name === 'roughcut.plan' || name === 'roughcut.apply';
    const timer = setTimeout(() => {
      pendingAgentCalls.delete(id);
      reject(new Error(`tool timeout: ${name}`));
    }, longRunning ? 30 * 60_000 : 20_000);
    pendingAgentCalls.set(id, { resolve, reject, timer });
    win.webContents.send('agent:request', { id, name, args });
  });
}

function startAgent() {
  if (agentServer) return;
  agentServer = createAgentServer({
    token: settings.agentToken,
    dispatch: dispatchAgentTool,
    toolNames: AGENT_TOOLS,
  });
  agentServer.listen(settings.agentPort, '127.0.0.1', () => {
    agentRunning = true;
  });
  agentServer.on('error', () => {
    agentRunning = false;
  });
}

function mergeSettings(current, patch = {}) {
  const isMasked = (v) => typeof v === 'string' && v.includes('****');
  const next = {
    ...current,
    ...patch,
    llm: { ...current.llm, ...(patch.llm || {}) },
    analysis: {
      ...current.analysis,
      ...(patch.analysis || {}),
      judge: { ...current.analysis.judge, ...(patch.analysis?.judge || {}) },
    },
    magpie: { ...current.magpie, ...(patch.magpie || {}) },
  };
  if (!patch.llm?.apiKey || isMasked(patch.llm.apiKey)) next.llm.apiKey = current.llm.apiKey;
  if (!patch.analysis?.judge?.apiKey || isMasked(patch.analysis.judge.apiKey)) {
    next.analysis.judge.apiKey = current.analysis.judge.apiKey;
  }
  if (!patch.magpie?.apiKey || isMasked(patch.magpie.apiKey)) next.magpie.apiKey = current.magpie.apiKey;
  return next;
}

function summarizeAnalysis(analysis) {
  return {
    key: analysis.key,
    cached: Boolean(analysis.cached),
    probe: analysis.probe,
    engines: analysis.engines,
    language: analysis.asr?.language || null,
    segmentCount: analysis.asr?.segmentCount || 0,
    wordCount: analysis.asr?.wordCount || 0,
    sceneCount: analysis.scenes?.length || 0,
    silenceCount: analysis.silences?.length || 0,
    transcript: analysis.asr?.text || '',
  };
}

function registerIpc() {
  ipcMain.handle('app:info', () => ({
    version: app.getVersion(),
    platform: process.platform,
    userData: app.getPath('userData'),
    agent: {
      running: agentRunning,
      port: settings.agentPort,
      token: settings.agentToken,
      url: `http://127.0.0.1:${settings.agentPort}`,
      tools: AGENT_TOOLS,
    },
  }));

  ipcMain.handle('settings:get', () => publicSettings(settings));
  ipcMain.handle('settings:save', (_e, patch) => {
    settings = mergeSettings(settings, patch);
    saveSettings(app.getPath('userData'), settings);
    return publicSettings(settings);
  });

  ipcMain.handle('project:open', async () => {
    const result = await dialog.showOpenDialog(win, {
      title: '打开 AstraCut 工程',
      filters: [{ name: 'AstraCut 工程', extensions: ['aivep'] }],
      properties: ['openFile'],
    });
    if (result.canceled || !result.filePaths[0]) return null;
    const file = result.filePaths[0];
    const project = validateProject(JSON.parse(readFileSync(file, 'utf8')));
    return { path: file, project };
  });

  ipcMain.handle('project:open-path', async (_e, filePath) => {
    if (!filePath || !existsSync(filePath)) throw new Error(`工程文件不存在: ${filePath}`);
    const project = validateProject(JSON.parse(readFileSync(filePath, 'utf8')));
    return { path: filePath, project };
  });

  ipcMain.handle('project:save', async (_e, { project, path: filePath, fromAgent } = {}) => {
    validateProject(project);
    let target = filePath;
    if (!target) {
      if (fromAgent) {
        const safe = String(project.name || 'project').replace(/[\\/:*?"<>|]/g, '_');
        const dir = path.join(app.getPath('documents'), 'AstraCut');
        mkdirSync(dir, { recursive: true });
        target = path.join(dir, `${safe}.aivep`);
      } else {
        const result = await dialog.showSaveDialog(win, {
          title: '保存 AstraCut 工程',
          defaultPath: `${project.name || 'project'}.aivep`,
          filters: [{ name: 'AstraCut 工程', extensions: ['aivep'] }],
        });
        if (result.canceled || !result.filePath) return null;
        target = result.filePath;
      }
    }
    mkdirSync(path.dirname(target), { recursive: true });
    const tmp = `${target}.tmp`;
    writeFileSync(tmp, JSON.stringify(project, null, 2), 'utf8');
    renameSync(tmp, target);
    return target;
  });

  ipcMain.handle('media:import-dialog', async () => {
    const result = await dialog.showOpenDialog(win, {
      title: '导入视频素材',
      filters: [
        {
          name: '视频',
          extensions: ['mp4', 'mov', 'mkv', 'webm', 'avi', 'm4v', 'wmv', 'flv', 'ts', 'mts', 'm2ts'],
        },
      ],
      properties: ['openFile', 'multiSelections'],
    });
    if (result.canceled) return { assets: [], errors: [] };
    return probeMany(result.filePaths);
  });

  ipcMain.handle('media:import-paths', async (_e, paths) => {
    const files = (Array.isArray(paths) ? paths : [paths]).filter((p) => typeof p === 'string');
    return probeMany(files);
  });

  ipcMain.handle('export:run', async (_e, { project, path: filePath, fromAgent } = {}) => {
    validateProject(project);
    let target = filePath;
    if (!target) {
      if (fromAgent) {
        const dir = path.join(app.getPath('videos'), 'AstraCut');
        mkdirSync(dir, { recursive: true });
        target = path.join(dir, `${project.name || 'export'}.mp4`);
      } else {
        const result = await dialog.showSaveDialog(win, {
          title: '导出视频',
          defaultPath: `${project.name || 'export'}.mp4`,
          filters: [{ name: 'MP4 视频', extensions: ['mp4'] }],
        });
        if (result.canceled || !result.filePath) return null;
        target = result.filePath;
      }
    }
    const result = await exportProject(project, target, settings, (progress) => {
      broadcast('export:progress', progress);
    });
    return { path: result.outPath, total: result.total, clips: result.plan.clipCount };
  });

  ipcMain.handle('llm:chat', async (_e, payload) => chatCompletion(settings, payload));

  ipcMain.handle('analysis:run', async (_e, { mediaPath, targetSeconds, force } = {}) => {
    if (!mediaPath || !existsSync(mediaPath)) throw new Error(`素材不存在: ${mediaPath}`);
    const cacheDir = path.join(app.getPath('userData'), 'analysis');
    const analysis = await analyzeMedia({
      mediaPath,
      settings,
      cacheDir,
      force: Boolean(force),
      onProgress: (p) => broadcast('analysis:progress', p),
    });
    const plan = await planRoughCut({
      analysis,
      settings,
      mediaPath,
      mediaName: path.basename(mediaPath),
      targetSeconds: Number(targetSeconds) || undefined,
      onProgress: (p) => broadcast('analysis:progress', p),
    });
    return { analysis: summarizeAnalysis(analysis), plan };
  });

  ipcMain.handle('shell:reveal', (_e, target) => {
    if (target) shell.showItemInFolder(target);
  });
  ipcMain.handle('shell:open-external', (_e, url) => {
    if (typeof url === 'string' && /^https?:\/\//.test(url)) return shell.openExternal(url);
    return null;
  });

  ipcMain.on('agent:response', (_e, { id, result, error }) => {
    const pending = pendingAgentCalls.get(id);
    if (!pending) return;
    pendingAgentCalls.delete(id);
    clearTimeout(pending.timer);
    if (error) pending.reject(new Error(error));
    else pending.resolve(result);
  });

  ipcMain.on('window:set-title', (_e, title) => {
    if (win && !win.isDestroyed()) win.setTitle(title || 'AstraCut');
  });
}

function getEntryUrl() {
  return isDev ? DEV_SERVER_URL : pathToFileURL(PROD_INDEX).href;
}

// The only pages this window may ever show: the Vite dev server or the built
// bundle under dist/. Everything else is treated as an off-entry navigation.
function isInternalUrl(rawUrl) {
  if (!rawUrl) return false;
  let url;
  try {
    url = new URL(rawUrl);
  } catch {
    return false;
  }
  if (url.protocol === 'file:') {
    try {
      const candidate = path.resolve(fileURLToPath(url)).toLowerCase();
      return candidate === PROD_INDEX.toLowerCase() || candidate.startsWith(`${DIST_ROOT.toLowerCase()}${path.sep}`);
    } catch {
      return false;
    }
  }
  if (isDev && (url.protocol === 'http:' || url.protocol === 'https:')) {
    return url.origin === new URL(DEV_SERVER_URL).origin;
  }
  return false;
}

function loadEntry() {
  if (!win || win.isDestroyed()) return;
  if (isDev) return win.loadURL(DEV_SERVER_URL);
  return win.loadFile(PROD_INDEX);
}

function installNavigationGuards(browserWindow) {
  const wc = browserWindow.webContents;
  let recovering = false;

  // The renderer is fully local (IPC + aive-media://). Any remote document or
  // resource request is either a hijack attempt or a mistake, so drop it before
  // Chromium can commit the page and persist its cookies/service workers.
  const allowedDevOrigin = isDev ? new URL(DEV_SERVER_URL).origin : null;
  wc.session.webRequest.onBeforeRequest({ urls: ['http://*/*', 'https://*/*'] }, (details, callback) => {
    try {
      if (allowedDevOrigin && new URL(details.url).origin === allowedDevOrigin) {
        return callback({ cancel: false });
      }
    } catch {
      return callback({ cancel: true });
    }
    console.warn('[astra] blocked renderer request:', details.url);
    return callback({ cancel: true });
  });

  // Never spawn extra Electron windows; external links belong to the system browser.
  wc.setWindowOpenHandler(({ url }) => {
    if (/^https?:\/\//i.test(url)) {
      console.warn('[astra] window.open delegated to system browser:', url);
      shell.openExternal(url);
    } else {
      console.warn('[astra] blocked window.open:', url);
    }
    return { action: 'deny' };
  });

  wc.on('will-navigate', (event, url) => {
    if (!isInternalUrl(url)) {
      event.preventDefault();
      console.warn('[astra] blocked navigation:', url);
    }
  });

  wc.on('will-redirect', (event, url) => {
    if (!isInternalUrl(url)) {
      event.preventDefault();
      console.warn('[astra] blocked redirect:', url);
    }
  });

  wc.on('will-attach-webview', (event) => {
    event.preventDefault();
    console.warn('[astra] blocked webview attach');
  });

  wc.on('did-start-navigation', (_event, url, isInPlace, isMainFrame) => {
    if (!isMainFrame || isInPlace || url === 'about:blank' || isInternalUrl(url)) return;
    // Renderer navigations are cancelled by will-navigate and remote documents
    // by the webRequest filter; this log catches anything that still slips in.
    console.warn('[astra] off-entry main-frame navigation started:', url);
  });

  // CDP Page.navigate and some browser-initiated navigations bypass will-navigate.
  // If the window still lands elsewhere, pull it straight back to the app entry.
  wc.on('did-navigate', (_event, url) => {
    if (isInternalUrl(url)) {
      console.log('[astra] loaded:', url);
      return;
    }
    console.error('[astra] off-entry page detected, restoring:', url);
    if (recovering) return;
    recovering = true;
    wc.stop();
    setTimeout(() => {
      loadEntry();
      setTimeout(() => {
        recovering = false;
      }, 1500);
    }, 0);
  });

  wc.on('did-fail-load', (_event, code, description, url, isMainFrame) => {
    if (!isMainFrame || code === -3) return;
    console.error('[astra] load failed:', code, description, url);
  });

  wc.on('render-process-gone', (_event, details) => {
    console.error('[astra] renderer gone:', details.reason);
  });
}

function createWindow() {
  win = new BrowserWindow({
    width: 1500,
    height: 960,
    minWidth: 1180,
    minHeight: 720,
    backgroundColor: '#0c0e13',
    title: 'AstraCut',
    show: false,
    autoHideMenuBar: true,
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: false,
    },
  });

  win.once('ready-to-show', () => win.show());
  // Keep the native window title pinned even if a loaded document changes its <title>.
  win.on('page-title-updated', (event) => {
    event.preventDefault();
    win.setTitle('AstraCut');
  });
  win.on('closed', () => {
    win = null;
  });

  installNavigationGuards(win);

  const entry = getEntryUrl();
  console.log(`[astra] boot v${app.getVersion()} isDev=${isDev} entry=${entry}`);
  console.log(`[astra] userData=${app.getPath('userData')}`);
  loadEntry();
  if (isDev) win.webContents.openDevTools({ mode: 'detach' });
}

const hasSingleInstanceLock = app.requestSingleInstanceLock();

if (!hasSingleInstanceLock) {
  // A second copy would fight over the same profile and window; focus the first one instead.
  app.quit();
} else {
  app.on('second-instance', () => {
    if (!win || win.isDestroyed()) return;
    if (win.isMinimized()) win.restore();
    win.show();
    win.focus();
  });

  app.whenReady().then(() => {
    if (!isDev && !existsSync(PROD_INDEX)) {
      dialog.showErrorBox(
        'AstraCut',
        `未找到前端构建产物：\n${PROD_INDEX}\n\n请先运行 npm run build，或使用 npm run dev 启动开发环境。`,
      );
      app.quit();
      return;
    }
    settings = loadSettings(app.getPath('userData'));
    mkdirSync(thumbsDir(), { recursive: true });
    setupProtocol();
    registerIpc();
    startAgent();
    createWindow();
    app.on('activate', () => {
      if (BrowserWindow.getAllWindows().length === 0) createWindow();
    });
  });
}

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit();
});

app.on('before-quit', () => {
  agentServer?.close();
});
