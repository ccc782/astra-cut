// Headless end-to-end run of the real engine: generate media with FFmpeg,
// probe it, build a project through the same model the UI uses, edit it,
// save/reload, render with FFmpeg, then verify the output with ffprobe.
import { execFileSync } from 'node:child_process';
import { mkdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import * as M from '../shared/model.js';
import { buildExportArgs, exportProject, probeMedia } from '../electron/core/ffmpeg.js';

const root = process.cwd();
const outDir = path.join(root, 'test-output');
mkdirSync(outDir, { recursive: true });

const ffmpeg = process.env.ASTRACUT_FFMPEG || 'ffmpeg';
const ffprobe = process.env.ASTRACUT_FFPROBE || 'ffprobe';

const run = (args) => execFileSync(ffmpeg, args, { stdio: ['ignore', 'pipe', 'pipe'] });
const probeJson = (file) =>
  JSON.parse(
    execFileSync(
      ffprobe,
      ['-v', 'error', '-print_format', 'json', '-show_format', '-show_streams', file],
      { encoding: 'utf8' },
    ),
  );

const mediaA = path.join(outDir, 'clip-a.mp4');
const mediaB = path.join(outDir, 'clip-b.mp4');

console.log('[1/7] 生成真实测试素材');
run([
  '-y', '-hide_banner', '-loglevel', 'error',
  '-f', 'lavfi', '-i', 'testsrc2=size=640x360:rate=30',
  '-f', 'lavfi', '-i', 'sine=frequency=440:sample_rate=48000',
  '-t', '4', '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-c:a', 'aac', '-shortest', mediaA,
]);
run([
  '-y', '-hide_banner', '-loglevel', 'error',
  '-f', 'lavfi', '-i', 'smptebars=size=960x540:rate=30',
  '-f', 'lavfi', '-i', 'sine=frequency=880:sample_rate=48000',
  '-t', '3', '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-c:a', 'aac', '-shortest', mediaB,
]);

console.log('[2/7] ffprobe 探测素材');
const infoA = await probeMedia(mediaA);
const infoB = await probeMedia(mediaB);
console.log('  A:', infoA);
console.log('  B:', infoB);
if (!infoA.hasVideo || !infoA.hasAudio || !infoB.hasVideo) throw new Error('probe failed');

console.log('[3/7] 建立工程并导入素材');
let project = M.createProject({ name: 'e2e-demo', width: 1280, height: 720, fps: 30 });
project = M.addMedia(project, {
  id: 'med_a', path: mediaA, name: 'clip-a.mp4', duration: infoA.duration,
  width: infoA.width, height: infoA.height, fps: infoA.fps,
  hasVideo: infoA.hasVideo, hasAudio: infoA.hasAudio, size: infoA.size, thumbnail: null,
}).project;
project = M.addMedia(project, {
  id: 'med_b', path: mediaB, name: 'clip-b.mp4', duration: infoB.duration,
  width: infoB.width, height: infoB.height, fps: infoB.fps,
  hasVideo: infoB.hasVideo, hasAudio: infoB.hasAudio, size: infoB.size, thumbnail: null,
}).project;

console.log('[4/7] 真实时间线编辑：添加 / 分割 / 裁切 / 移动 / 删除');
const v1 = project.tracks.find((t) => t.kind === 'video').id;
let added = M.addClip(project, { mediaId: 'med_a', trackId: v1, start: 0, inSec: 0, outSec: infoA.duration });
project = added.project;
const split = M.splitClip(project, added.clip.id, 2.0);
project = split.project;
project = M.deleteClip(project, split.right.id);

const v2res = M.addTrack(project, 'video');
project = v2res.project;
const bAdd = M.addClip(project, { mediaId: 'med_b', trackId: v2res.track.id, start: 2.0 });
project = bAdd.project;
project = M.trimClip(project, bAdd.clip.id, 'out', -0.5).project;
project = M.moveClip(project, bAdd.clip.id, 1.8, v2res.track.id).project;

const duration = M.projectDuration(project);
console.log('  轨道:', project.tracks.map((t) => `${t.name}:${t.clips.length}`).join(' '), '总长:', duration);
if (Math.abs(duration - 4.3) > 0.11) throw new Error(`unexpected duration ${duration}`);

console.log('[5/7] 保存工程并重新加载');
const projectFile = path.join(outDir, 'e2e-demo.aivep');
writeFileSync(projectFile, JSON.stringify(project, null, 2));
const reloaded = M.validateProject(JSON.parse(readFileSync(projectFile, 'utf8')));
if (M.projectDuration(reloaded) !== duration) throw new Error('roundtrip duration mismatch');

console.log('[6/7] FFmpeg 渲染真实视频');
const exportFile = path.join(outDir, 'e2e-export.mp4');
const plan = buildExportArgs(reloaded, exportFile);
console.log('  filter clips:', plan.clipCount, 'inputs:', plan.inputCount, 'total:', plan.total);
const progress = [];
await exportProject(reloaded, exportFile, {}, (p) => {
  if (p.percent % 25 === 0) progress.push(p.percent);
});
const size = statSync(exportFile).size;
console.log('  输出:', exportFile, size, 'bytes, progress:', progress.join(','));

console.log('[7/7] ffprobe 验证导出结果');
const outProbe = probeJson(exportFile);
const v = outProbe.streams.find((s) => s.codec_type === 'video');
const a = outProbe.streams.find((s) => s.codec_type === 'audio');
const outDuration = Number(outProbe.format.duration);
console.log('  duration:', outDuration, 'video:', v?.codec_name, `${v?.width}x${v?.height}`, 'audio:', a?.codec_name);
if (!v || v.codec_name !== 'h264') throw new Error('no h264 video stream');
if (!a || a.codec_name !== 'aac') throw new Error('no aac audio stream');
if (v.width !== 1280 || v.height !== 720) throw new Error('wrong resolution');
if (Math.abs(outDuration - duration) > 0.2) throw new Error(`duration mismatch ${outDuration} vs ${duration}`);
if (size < 20_000) throw new Error('output too small');

console.log('\nE2E PASS');
