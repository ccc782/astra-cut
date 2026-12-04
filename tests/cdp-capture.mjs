// Dev utility: talk to the running Electron renderer over CDP, print layout
// metrics and save a true renderer screenshot (not a Win32 screen grab).
import { writeFileSync } from 'node:fs';

const out = process.argv[2] || 'test-output/app-cdp.png';
const pages = await (await fetch(`http://127.0.0.1:${process.env.ASTRACUT_CDP_PORT || 9333}/json`)).json();
const page = pages.find((p) => p.type === 'page' && p.title === 'AstraCut') || pages[0];
if (!page) throw new Error('no CDP page');

const ws = new WebSocket(page.webSocketDebuggerUrl);
await new Promise((resolve, reject) => {
  ws.onopen = resolve;
  ws.onerror = reject;
});

let seq = 0;
const pending = new Map();
ws.onmessage = (event) => {
  const msg = JSON.parse(event.data);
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

if (process.env.RELOAD === '1') {
  await send('Page.reload', { ignoreCache: true });
  await new Promise((resolve) => setTimeout(resolve, 1800));
}

const evalJs = async (expression) => {
  const res = await send('Runtime.evaluate', {
    expression,
    returnByValue: true,
    awaitPromise: true,
  });
  if (res.result?.exceptionDetails) throw new Error(JSON.stringify(res.result.exceptionDetails));
  return res.result?.result?.value;
};

const metrics = await evalJs(`(() => {
  const el = (sel) => {
    const node = document.querySelector(sel);
    if (!node) return null;
    const r = node.getBoundingClientRect();
    const cs = getComputedStyle(node);
    return { x: Math.round(r.x), y: Math.round(r.y), w: Math.round(r.width), h: Math.round(r.height), display: cs.display, overflow: cs.overflow };
  };
  return JSON.stringify({
    inner: [innerWidth, innerHeight],
    dpr: devicePixelRatio,
    body: [document.body.scrollWidth, document.body.scrollHeight],
    topbar: el('.topbar'),
    actions: el('.top-actions'),
    workspace: el('.workspace'),
    media: el('.media-panel'),
    player: el('.player-panel'),
    stage: el('.stage'),
    right: el('.right-panel'),
    timeline: el('.timeline-panel'),
    clips: document.querySelectorAll('.clip').length,
    mediaItems: document.querySelectorAll('.media-item').length,
  }, null, 2);
})()`);
console.log(metrics);

if (process.env.EXPR) {
  const value = await evalJs(process.env.EXPR);
  console.log('expr:', value);
  await new Promise((resolve) => setTimeout(resolve, 600));
}

const shot = await send('Page.captureScreenshot', { format: 'png', fromSurface: true });
writeFileSync(out, Buffer.from(shot.result.data, 'base64'));
console.log('screenshot:', out);
ws.close();
