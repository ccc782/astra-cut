#!/usr/bin/env node
/**
 * Boot smoke test for the packaged/file entry and the dev-server entry.
 *
 *   node tests/boot-check.mjs --port 9333 --shot docs/assets/boot-dev.png \
 *     --expect "http://127.0.0.1:5173"
 *
 * It connects over CDP, records the real URL/title, captures a PNG, then tries
 * two hijack paths (renderer navigation + CDP navigation) and verifies the
 * window snaps back to the AstraCut entry.
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';

const args = process.argv.slice(2);
const arg = (name, fallback) => {
  const i = args.indexOf(`--${name}`);
  return i >= 0 && args[i + 1] ? args[i + 1] : fallback;
};
const PORT = Number(arg('port', process.env.ASTRACUT_CDP_PORT || 9333));
const SHOT = path.resolve(arg('shot', 'docs/assets/boot.png'));
const EXPECT = arg('expect', 'http://127.0.0.1:5173');
const BASE = `http://127.0.0.1:${PORT}`;

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function waitForPage(timeoutMs = 30000) {
  const deadline = Date.now() + timeoutMs;
  let lastError = 'no target';
  while (Date.now() < deadline) {
    try {
      const pages = await (await fetch(`${BASE}/json/list`)).json();
      const page = pages.find(
        (p) =>
          p.type === 'page' &&
          p.webSocketDebuggerUrl &&
          (p.title === 'AstraCut' || /127\.0\.0\.1:5173/.test(p.url) || p.url.startsWith('file:')),
      );
      if (page) return page;
    } catch (error) {
      lastError = error.message;
    }
    await sleep(250);
  }
  throw new Error(`CDP page not found on ${BASE}: ${lastError}`);
}

const page = await waitForPage();
const ws = new WebSocket(page.webSocketDebuggerUrl);
await new Promise((resolve, reject) => {
  ws.onopen = resolve;
  ws.onerror = () => reject(new Error('CDP websocket failed'));
});

let seq = 0;
const pending = new Map();
const consoleErrors = [];
const exceptions = [];

ws.onmessage = (event) => {
  const msg = JSON.parse(event.data);
  if (msg.method === 'Runtime.exceptionThrown') {
    exceptions.push(msg.params?.exceptionDetails?.exception?.description || 'renderer exception');
  }
  if (msg.method === 'Runtime.consoleAPICalled' && msg.params?.type === 'error') {
    consoleErrors.push(
      (msg.params.args || []).map((a) => a.value ?? a.description ?? '').join(' ').slice(0, 300),
    );
  }
  if (msg.id && pending.has(msg.id)) {
    pending.get(msg.id)(msg);
    pending.delete(msg.id);
  }
};

const send = (method, params = {}) =>
  new Promise((resolve, reject) => {
    const id = ++seq;
    const timer = setTimeout(() => {
      if (pending.delete(id)) reject(new Error(`${method} timed out`));
    }, 6000);
    pending.set(id, (msg) => {
      clearTimeout(timer);
      if (msg.error) reject(new Error(msg.error.message));
      else resolve(msg.result);
    });
    ws.send(JSON.stringify({ id, method, params }));
  });

const withTimeout = (promise, ms, label) =>
  Promise.race([
    promise,
    new Promise((_, reject) => setTimeout(() => reject(new Error(`${label} timed out`)), ms)),
  ]);

const evaluate = async (expression) => {
  const result = await send('Runtime.evaluate', {
    expression,
    returnByValue: true,
    awaitPromise: true,
  });
  if (result.exceptionDetails) throw new Error(result.exceptionDetails.text);
  return result.result?.value;
};

const snapshot = () =>
  evaluate(`({
    title: document.title,
    url: location.href,
    readyState: document.readyState,
    hasApi: !!window.api,
    rootChildren: document.querySelector('#root')?.children.length ?? -1,
    heading: document.querySelector('h1')?.innerText?.trim() || '',
  })`);

async function waitForEntry(expected, timeoutMs = 15000) {
  const deadline = Date.now() + timeoutMs;
  let last = null;
  while (Date.now() < deadline) {
    last = await snapshot().catch(() => last);
    if (
      last &&
      last.url?.startsWith(expected) &&
      last.title === 'AstraCut' &&
      last.readyState === 'complete'
    ) {
      return last;
    }
    await sleep(300);
  }
  return last || { title: '', url: '', readyState: 'unknown' };
}

await send('Runtime.enable');
await sleep(1200);

const boot = await snapshot();
mkdirSync(path.dirname(SHOT), { recursive: true });
const shot = await send('Page.captureScreenshot', { format: 'png' });
writeFileSync(SHOT, Buffer.from(shot.data, 'base64'));

// Path 1: renderer-initiated navigation must be cancelled by will-navigate.
await withTimeout(evaluate(`location.href = 'https://mp.toutiao.com/'`), 3000, 'renderer nav').catch(
  () => {},
);
const afterRendererNav = await waitForEntry(EXPECT, 5000);

// Path 2: CDP navigation bypasses will-navigate; did-navigate must restore the entry.
await withTimeout(
  send('Page.navigate', { url: 'data:text/html,<title>hijack</title><h1>hijack</h1>' }),
  3000,
  'cdp nav',
).catch(() => {});
const afterCdpNav = await waitForEntry(EXPECT, 15000);

const result = {
  cdp: BASE,
  expectedPrefix: EXPECT,
  shot: SHOT,
  boot,
  afterRendererNav,
  afterCdpNav,
  consoleErrors,
  exceptions,
};
console.log(JSON.stringify(result, null, 2));

const ok =
  boot.url.startsWith(EXPECT) &&
  boot.title === 'AstraCut' &&
  boot.hasApi === true &&
  boot.rootChildren > 0 &&
  afterRendererNav.url.startsWith(EXPECT) &&
  afterCdpNav.url.startsWith(EXPECT) &&
  afterCdpNav.title === 'AstraCut';

ws.close();
if (!ok) {
  console.error('BOOT CHECK FAILED');
  process.exit(1);
}
console.log('BOOT CHECK OK');
