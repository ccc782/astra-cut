#!/usr/bin/env node
/**
 * Round-2 end-to-end: real import -> AI analysis -> plan -> real timeline ->
 * save -> FFmpeg export. Talks to the running app through its local tool API
 * and CDP (for the UI screenshot).
 *
 *   node tests/round2-e2e.mjs "<video path>" [targetSeconds]
 */
import { existsSync, mkdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import path from 'node:path';

const VIDEO = process.argv[2];
if (!VIDEO || !existsSync(VIDEO)) {
  console.error('usage: node tests/round2-e2e.mjs "<video path>" [targetSeconds]');
  process.exit(2);
}
const TARGET = Number(process.argv[3]) || 45;
const OUT_DIR = path.resolve('test-output');
const DOCS = path.resolve('docs', 'assets');
mkdirSync(OUT_DIR, { recursive: true });
mkdirSync(DOCS, { recursive: true });

const settingsFile = path.join(process.env.APPDATA, 'astra-cut', 'settings.json');
const local = JSON.parse(readFileSync(settingsFile, 'utf8'));
const base = `http://127.0.0.1:${local.agentPort}`;

const tool = async (name, args = {}) => {
  const res = await fetch(`${base}/tool`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'x-agent-token': local.agentToken },
    body: JSON.stringify({ name, args }),
  });
  const body = await res.json();
  if (!body.ok) throw new Error(`${name}: ${body.error}`);
  return body.result;
};

const cdpPort = process.env.ASTRACUT_CDP_PORT || 9333;
const pages = await (await fetch(`http://127.0.0.1:${cdpPort}/json`)).json();
const page = pages.find((p) => p.type === 'page' && p.title === 'AstraCut');
if (!page) throw new Error(`AstraCut page not found on :${cdpPort}`);
const ws = new WebSocket(page.webSocketDebuggerUrl);
await new Promise((resolve, reject) => {
  ws.onopen = resolve;
  ws.onerror = reject;
});
let seq = 0;
const pending = new Map();
const errors = [];
ws.onmessage = (e) => {
  const msg = JSON.parse(e.data);
  if (msg.method === 'Runtime.exceptionThrown') {
    errors.push(msg.params?.exceptionDetails?.exception?.description || 'renderer exception');
  }
  if (msg.id && pending.has(msg.id)) {
    pending.get(msg.id)(msg);
    pending.delete(msg.id);
  }
};
const send = (method, params = {}) =>
  new Promise((resolve) => {
    const id = ++seq;
    pending.set(id, resolve);
    ws.send(JSON.stringify({ id, method, params }));
  });
const evalJs = async (expression) => {
  const r = await send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true });
  if (r.result?.exceptionDetails) throw new Error(JSON.stringify(r.result.exceptionDetails));
  return r.result?.result?.value;
};
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
await send('Runtime.enable');

const started = Date.now();
const tick = (msg) => console.log(`[${Math.round((Date.now() - started) / 1000)}s] ${msg}`);

try {
  tick('new project');
  await tool('project.create', { name: 'AstraCut Round2 粗剪' });

  tick('import real video');
  const imported = await tool('media.import', { paths: [VIDEO] });
  if (!imported.imported?.length) throw new Error('import returned no asset');
  const media = imported.imported[0];
  tick(`asset ${media.id} ${media.name} ${media.duration}s`);

  tick(`run AI rough cut (target ${TARGET}s)`);
  const applied = await tool('roughcut.apply', { mediaId: media.id, targetSeconds: TARGET, clear: true });
  const clips = applied.timeline.tracks.flatMap((t) => t.clips);
  tick(`timeline now ${clips.length} clips / ${applied.timeline.duration}s`);

  tick('save project');
  const saved = await tool('project.save', { path: path.join(OUT_DIR, 'round2-roughcut.aivep') });
  tick(`saved ${saved.path}`);

  tick('export MP4');
  const exported = await tool('project.export', { path: path.join(OUT_DIR, 'round2-export.mp4') });
  tick(`exported ${exported.path} ${exported.total}s / ${exported.clips} clips`);

  // UI: show the rough-cut panel for a screenshot.
  await evalJs(`([...document.querySelectorAll('.right-tabs button')].find(b => b.textContent.includes('粗剪'))?.click(), true)`);
  await sleep(700);
  const shot = await send('Page.captureScreenshot', { format: 'png', fromSurface: true });
  writeFileSync(path.join(DOCS, 'round2-roughcut.png'), Buffer.from(shot.result.data, 'base64'));
  tick(`screenshot docs/assets/round2-roughcut.png`);

  const size = statSync(exported.path).size;
  const report = {
    video: VIDEO,
    asset: media,
    target: TARGET,
    clips: clips.map((c) => ({
      start: c.start,
      inSec: c.inSec,
      outSec: c.outSec,
      duration: c.duration,
      mediaName: c.mediaName,
    })),
    timelineDuration: applied.timeline.duration,
    project: saved.path,
    export: { path: exported.path, seconds: exported.total, bytes: size },
    rendererErrors: errors,
    elapsedSec: Math.round((Date.now() - started) / 100) / 10,
  };
  writeFileSync(path.join(OUT_DIR, 'round2-e2e.json'), JSON.stringify(report, null, 2), 'utf8');
  console.log(JSON.stringify(report, null, 2));
  if (errors.length) throw new Error(`renderer errors: ${errors.join(' | ')}`);
  console.log('ROUND2 E2E PASS');
  ws.close();
  process.exit(0);
} catch (err) {
  console.error('ROUND2 E2E FAIL:', err?.stack || err);
  ws.close();
  process.exit(1);
}
