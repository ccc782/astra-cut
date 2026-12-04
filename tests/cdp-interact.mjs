// Drives the real running window over CDP: drag a clip, trim its right edge,
// play/pause, and verify the project changed through the agent API.
import { readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import os from 'node:os';

const settingsPath = path.join(os.homedir(), 'AppData', 'Roaming', 'astra-cut', 'settings.json');
const settings = JSON.parse(readFileSync(settingsPath, 'utf8'));
const toolUrl = `http://127.0.0.1:${settings.agentPort}/tool`;

async function tool(name, args) {
  const res = await fetch(toolUrl, {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'x-agent-token': settings.agentToken },
    body: JSON.stringify({ name, args }),
  });
  const body = await res.json();
  if (!body.ok) throw new Error(`${name}: ${body.error}`);
  return body.result;
}

const pages = await (await fetch(`http://127.0.0.1:${process.env.ASTRACUT_CDP_PORT || 9333}/json`)).json();
const page = pages.find((p) => p.type === 'page' && p.title === 'AstraCut');
const ws = new WebSocket(page.webSocketDebuggerUrl);
await new Promise((resolve, reject) => {
  ws.onopen = resolve;
  ws.onerror = reject;
});
let seq = 0;
const pending = new Map();
ws.onmessage = (e) => {
  const msg = JSON.parse(e.data);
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

const clipInfo = (name) =>
  evalJs(`(() => {
    const el = [...document.querySelectorAll('.clip')].find(c => c.querySelector('.clip-name')?.textContent === '${name}');
    if (!el) return null;
    const r = el.getBoundingClientRect();
    return { x: r.x, y: r.y, w: r.width, h: r.height };
  })()`);

const mouse = (type, x, y, extra = {}) =>
  send('Input.dispatchMouseEvent', {
    type,
    x,
    y,
    button: 'left',
    buttons: type === 'mouseReleased' ? 0 : 1,
    clickCount: 1,
    ...extra,
  });

async function drag(from, to, steps = 6) {
  await mouse('mousePressed', from.x, from.y);
  for (let i = 1; i <= steps; i += 1) {
    await mouse('mouseMoved', from.x + ((to.x - from.x) * i) / steps, from.y + ((to.y - from.y) * i) / steps);
    await sleep(25);
  }
  await mouse('mouseReleased', to.x, to.y);
  await sleep(350);
}

const snapshot = () => tool('timeline.list', {});
const findClip = (snap, name) => {
  for (const t of snap.tracks) {
    const c = t.clips.find((x) => x.mediaName === name);
    if (c) return c;
  }
  return null;
};

console.log('before:', JSON.stringify(await snapshot(), null, 0).slice(0, 200));
const b1 = findClip(await snapshot(), 'clip-b.mp4');
console.log('clip B before:', b1.start, b1.duration);

// drag clip B right by 1 second (zoom = 90 px/s)
let rect = await clipInfo('clip-b.mp4');
console.log('drag B +90px', rect);
await drag({ x: rect.x + rect.w / 2, y: rect.y + rect.h / 2 }, { x: rect.x + rect.w / 2 + 90, y: rect.y + rect.h / 2 });
let b2 = findClip(await snapshot(), 'clip-b.mp4');
console.log('clip B after move:', b2.start, b2.duration);
if (Math.abs(b2.start - 5) > 0.12) throw new Error(`drag move failed: ${b2.start}`);

// drag back
rect = await clipInfo('clip-b.mp4');
await drag({ x: rect.x + rect.w / 2, y: rect.y + rect.h / 2 }, { x: rect.x + rect.w / 2 - 90, y: rect.y + rect.h / 2 });
let b3 = findClip(await snapshot(), 'clip-b.mp4');
console.log('clip B after move back:', b3.start, b3.duration);
if (Math.abs(b3.start - 4) > 0.12) throw new Error(`drag back failed: ${b3.start}`);

// trim right edge by 27px = -0.3s
rect = await clipInfo('clip-b.mp4');
const edgeX = rect.x + rect.w - 3;
await drag({ x: edgeX, y: rect.y + rect.h / 2 }, { x: edgeX - 27, y: rect.y + rect.h / 2 }, 4);
let b4 = findClip(await snapshot(), 'clip-b.mp4');
console.log('clip B after trim:', b4.start, b4.duration);
if (Math.abs(b4.duration - 2.2) > 0.12) throw new Error(`trim failed: ${b4.duration}`);

// restore
rect = await clipInfo('clip-b.mp4');
const edge2 = rect.x + rect.w - 3;
await drag({ x: edge2, y: rect.y + rect.h / 2 }, { x: edge2 + 27, y: rect.y + rect.h / 2 }, 4);
let b5 = findClip(await snapshot(), 'clip-b.mp4');
console.log('clip B restored:', b5.start, b5.duration);

// play / pause
await evalJs(`document.querySelector('.tbtn.play').click(); true`);
await sleep(1300);
const during = await evalJs(`(() => ({
  time: document.querySelector('.transport-time .tc')?.textContent,
  videos: [...document.querySelectorAll('video')].map(v => ({ t: +v.currentTime.toFixed(2), paused: v.paused, display: v.style.display })),
}))()`);
console.log('during playback:', JSON.stringify(during));
await evalJs(`document.querySelector('.tbtn.play').click(); true`);
await sleep(250);
const after = await evalJs(`(() => ({
  time: document.querySelector('.transport-time .tc')?.textContent,
  paused: [...document.querySelectorAll('video')].every(v => v.paused),
}))()`);
console.log('after pause:', JSON.stringify(after));
if (!during.videos.some((v) => v.t > 0 && v.display === 'block')) throw new Error('playback did not advance a visible video');
if (!after.paused) throw new Error('pause did not pause videos');

const shot = await send('Page.captureScreenshot', { format: 'png', fromSurface: true });
writeFileSync('test-output/app-ui-final.png', Buffer.from(shot.result.data, 'base64'));
console.log('screenshot: test-output/app-ui-final.png');
ws.close();
