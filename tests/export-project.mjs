#!/usr/bin/env node
/** Open an .aivep project and export it through the running app's agent API. */
import { readFileSync } from 'node:fs';
import path from 'node:path';

const project = process.argv[2];
const out = process.argv[3] || path.resolve('test-output', 're-export.mp4');
if (!project) {
  console.error('usage: node tests/export-project.mjs <project.aivep> [out.mp4]');
  process.exit(2);
}
const local = JSON.parse(readFileSync(path.join(process.env.APPDATA, 'astra-cut', 'settings.json'), 'utf8'));
const tool = async (name, args = {}) => {
  const res = await fetch(`http://127.0.0.1:${local.agentPort}/tool`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'x-agent-token': local.agentToken },
    body: JSON.stringify({ name, args }),
  });
  const body = await res.json();
  if (!body.ok) throw new Error(`${name}: ${body.error}`);
  return body.result;
};
const t0 = Date.now();
const opened = await tool('project.open', { path: project });
console.log(`opened ${opened.name} clips=${opened.tracks.reduce((n, t) => n + t.clips.length, 0)} duration=${opened.duration}`);
const result = await tool('project.export', { path: out });
console.log(`exported ${result.path} ${result.total}s in ${Math.round((Date.now() - t0) / 100) / 10}s`);
