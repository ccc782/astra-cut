import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import * as M from '../shared/model.js';
import { createAgentServer } from '../electron/core/agentServer.js';
import {
  buildCandidates,
  buildUnits,
  composePlan,
  estimateTarget,
} from '../electron/core/analysis/roughcut.js';

const asset = (id, duration = 10, hasVideo = true, hasAudio = true) => ({
  id,
  path: `C:/media/${id}.mp4`,
  name: `${id}.mp4`,
  duration,
  width: 1920,
  height: 1080,
  fps: 30,
  hasVideo,
  hasAudio,
  size: 1000,
  thumbnail: null,
});

test('project defaults and timeline math', () => {
  const project = M.createProject({ name: 't' });
  assert.equal(project.tracks.length, 2);
  assert.equal(M.projectDuration(project), 0);
  const withMedia = M.addMedia(project, asset('a', 6)).project;
  const { project: p1, clip } = M.addClip(withMedia, { mediaId: 'a', start: 1 });
  assert.equal(clip.start, 1);
  assert.equal(M.clipDuration(clip), 6);
  assert.equal(M.projectDuration(p1), 7);
  assert.throws(() => M.addClip(p1, { mediaId: 'a', start: 2 }), /OVERLAP/);
});

test('trim, split, move and delete keep invariants', () => {
  let project = M.addMedia(M.createProject(), asset('a', 10)).project;
  const v1 = project.tracks.find((t) => t.kind === 'video').id;
  const { project: p1, clip } = M.addClip(project, { mediaId: 'a', start: 0, inSec: 1, outSec: 9 });
  assert.equal(M.clipDuration(clip), 8);

  const { project: p2, clip: trimmed } = M.trimClip(p1, clip.id, 'in', 1);
  assert.equal(trimmed.inSec, 2);
  assert.equal(trimmed.start, 1);
  assert.equal(M.clipDuration(trimmed), 7);

  const { project: p3, left, right } = M.splitClip(p2, clip.id, 4);
  assert.equal(left.outSec, 5);
  assert.equal(right.inSec, 5);
  assert.equal(right.start, 4);
  assert.equal(M.projectDuration(p3), 8);

  const { project: p4 } = M.moveClip(p3, right.id, 12, v1);
  assert.equal(M.findClip(p4, right.id).clip.start, 12);

  const p5 = M.deleteClip(p4, left.id);
  assert.equal(M.findClip(p5, left.id), null);
  assert.equal(M.findClip(p5, right.id).clip.start, 12);
});

test('track ordering and media deletion guard', () => {
  let project = M.addMedia(M.createProject(), asset('a', 5)).project;
  const { project: p1, track } = M.addTrack(project, 'video');
  assert.equal(p1.tracks[0].id, track.id);
  const { project: p2, clip } = M.addClip(p1, { mediaId: 'a', trackId: track.id, start: 0 });
  assert.throws(() => M.deleteMedia(p2, 'a'), /used/);
  const p3 = M.deleteClip(p2, clip.id);
  assert.equal(M.deleteMedia(p3, 'a').media.length, 0);
  const p4 = M.removeTrack(p3, track.id);
  assert.equal(p4.tracks.length, 2);
});

test('project JSON roundtrip validates', () => {
  let project = M.addMedia(M.createProject({ name: 'roundtrip' }), asset('a', 3)).project;
  project = M.addClip(project, { mediaId: 'a', start: 0 }).project;
  const parsed = M.validateProject(JSON.parse(JSON.stringify(project)));
  assert.equal(parsed.name, 'roundtrip');
  assert.equal(M.projectDuration(parsed), 3);
  assert.throws(() => M.validateProject({ version: 99 }), /version/);
});

test('agent HTTP endpoint enforces token and dispatches', async () => {
  const server = createAgentServer({
    token: 'secret',
    toolNames: ['timeline.list'],
    dispatch: async (name, args) => ({ name, args, ok: true }),
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const port = server.address().port;
  try {
    const health = await fetch(`http://127.0.0.1:${port}/health`);
    assert.equal(health.status, 200);
    const denied = await fetch(`http://127.0.0.1:${port}/tool`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ name: 'timeline.list' }),
    });
    assert.equal(denied.status, 401);

    const ok = await fetch(`http://127.0.0.1:${port}/tool`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-agent-token': 'secret' },
      body: JSON.stringify({ name: 'timeline.list', args: { x: 1 } }),
    });
    assert.equal(ok.status, 200);
    const body = await ok.json();
    assert.deepEqual(body.result, { name: 'timeline.list', args: { x: 1 }, ok: true });
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
});

const synthAsr = (seconds, wordSec = 0.4) => {
  const words = [];
  let t = 0;
  let n = 0;
  while (t < seconds) {
    n += 1;
    const word = n % 11 === 0 ? '重点。' : n % 18 === 0 ? '为什么？' : '内容';
    words.push({ start: t, end: t + wordSec, word, prob: 0.9 });
    t += wordSec + (n % 13 === 0 ? 0.8 : 0.05);
  }
  return {
    language: 'zh',
    segmentCount: 1,
    wordCount: words.length,
    text: words.map((w) => w.word).join(''),
    segments: [{ id: 0, start: 0, end: seconds, text: words.map((w) => w.word).join(''), words }],
  };
};

test('transcript becomes sentence units and non-overlapping beats', () => {
  const asr = synthAsr(90);
  const units = buildUnits(asr);
  assert.ok(units.length > 5, 'should split into multiple sentence units');
  assert.ok(units.every((u) => u.end > u.start));
  assert.ok(units.every((u, i) => i === 0 || u.start >= units[i - 1].end - 0.001), 'units must not overlap');

  const beats = buildCandidates(units, 90);
  assert.ok(beats.length >= 5);
  assert.ok(beats.every((b) => b.duration <= 12.2), 'beats respect max length');
  for (let i = 1; i < beats.length; i += 1) {
    assert.ok(beats[i].start >= beats[i - 1].end - 0.01, `beat ${i} overlaps the previous one`);
  }
  assert.ok(beats.every((b) => b.ruleScore >= 0 && b.ruleScore <= 1));
});

test('rule-only plan is chronological, non-overlapping and honest', () => {
  const duration = 180;
  const asr = synthAsr(duration);
  const units = buildUnits(asr);
  const candidates = buildCandidates(units, duration);
  const target = estimateTarget(duration, 45);
  const plan = composePlan({
    mediaPath: 'C:/media/x.mp4',
    mediaName: 'x.mp4',
    mediaDuration: duration,
    candidates,
    judged: { picks: null, title: '', summary: '', engine: 'rules' },
    targetSeconds: target,
    asrMeta: null,
    sceneMeta: null,
    silenceMeta: null,
  });
  assert.ok(plan.segments.length >= 3);
  assert.equal(plan.engine.judge, 'rules');
  assert.ok(plan.outputDuration > 0);
  for (let i = 0; i < plan.segments.length; i += 1) {
    const s = plan.segments[i];
    assert.ok(s.sourceEnd > s.sourceStart);
    if (i > 0) {
      const prev = plan.segments[i - 1];
      assert.ok(s.sourceStart >= prev.sourceEnd - 0.3, 'segments must not repeat footage');
      assert.ok(Math.abs(s.timelineStart - (prev.timelineStart + prev.duration)) < 0.02);
    }
  }
  // Rough cut should be in the same ballpark as requested, not the full source.
  assert.ok(plan.outputDuration <= target * 1.35);
});

test('target duration defaults scale with the source', () => {
  assert.equal(estimateTarget(20, 30), 20);
  assert.ok(estimateTarget(200, undefined) > 15 && estimateTarget(200, undefined) <= 60);
});
