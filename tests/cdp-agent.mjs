// Verify the agent chat loop end-to-end against the local mock LLM.
const settingsFile = 'C:/Users/xinwang/AppData/Roaming/astra-cut/settings.json';
import { readFileSync } from 'node:fs';

const local = JSON.parse(readFileSync(settingsFile, 'utf8'));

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

const agentTool = async (name, args) => {
  const res = await fetch(`http://127.0.0.1:${local.agentPort}/tool`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'x-agent-token': local.agentToken },
    body: JSON.stringify({ name, args }),
  });
  const body = await res.json();
  if (!body.ok) throw new Error(body.error);
  return body.result;
};

const before = await agentTool('timeline.list', {});
const beforeClips = before.tracks.reduce((n, t) => n + t.clips.length, 0);
console.log('clips before:', beforeClips);

console.log(
  'settings:',
  await evalJs(
    `window.api.saveSettings({ llm: { baseUrl: 'http://127.0.0.1:8899/v1', apiKey: 'test-key', model: 'mock-1' } }).then(s => s.llm.baseUrl)`,
  ),
);

// remount the agent panel so it reloads the key state
await evalJs(`([...document.querySelectorAll('.right-tabs button')].find(b => b.textContent.includes('属性'))?.click(), true)`);
await sleep(200);
await evalJs(`([...document.querySelectorAll('.right-tabs button')].find(b => b.textContent.includes('AI'))?.click(), true)`);
await sleep(500);

await evalJs(`(() => {
  const ta = document.querySelector('.chat-input textarea');
  const setter = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value').set;
  setter.call(ta, '读取时间线，把第一段切一刀，然后告诉我结果');
  ta.dispatchEvent(new Event('input', { bubbles: true }));
  return true;
})()`);
await evalJs(`(document.querySelector('.chat-actions .btn.primary').click(), true)`);

let answer = null;
for (let i = 0; i < 40; i += 1) {
  await sleep(300);
  const items = await evalJs(
    `[...document.querySelectorAll('.chat-item')].map(n => ({ role: n.className, text: n.querySelector('.chat-text')?.textContent }))`,
  );
  const done = items.find((x) => x.role.includes('assistant') && x.text?.includes('已完成'));
  if (done) {
    answer = items;
    break;
  }
}
if (!answer) throw new Error('agent did not produce a final answer');
console.log('chat items:');
for (const item of answer) console.log(' -', item.role.replace('chat-item ', ''), '|', item.text?.slice(0, 120));

const after = await agentTool('timeline.list', {});
const afterClips = after.tracks.reduce((n, t) => n + t.clips.length, 0);
console.log('clips after:', afterClips);
if (afterClips !== beforeClips + 1) throw new Error(`split not applied: ${beforeClips} -> ${afterClips}`);

const shot = await send('Page.captureScreenshot', { format: 'png', fromSurface: true });
const { writeFileSync } = await import('node:fs');
writeFileSync('test-output/app-agent-chat.png', Buffer.from(shot.result.data, 'base64'));
console.log('screenshot: test-output/app-agent-chat.png');

// restore the default provider so the app is not left pointing at the mock
await evalJs(`window.api.saveSettings({ llm: { baseUrl: 'https://api.openai.com/v1', apiKey: '', model: 'gpt-4o-mini' } }).then(() => true)`);
ws.close();
