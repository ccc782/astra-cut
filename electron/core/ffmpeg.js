import { spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync } from 'node:fs';
import path from 'node:path';
import { clipDuration, findMedia, projectDuration } from '../../shared/model.js';

export function ffmpegBin(settings = {}) {
  return settings.ffmpegPath || process.env.ASTRACUT_FFMPEG || 'ffmpeg';
}

export function ffprobeBin(settings = {}) {
  return settings.ffprobePath || process.env.ASTRACUT_FFPROBE || 'ffprobe';
}

export function run(bin, args, { onStdout, onStderr, cwd } = {}) {
  return new Promise((resolve, reject) => {
    const child = spawn(bin, args, { cwd, windowsHide: true });
    let stdout = '';
    let stderr = '';
    child.stdout.on('data', (chunk) => {
      const text = chunk.toString();
      stdout += text;
      onStdout?.(text);
    });
    child.stderr.on('data', (chunk) => {
      const text = chunk.toString();
      stderr += text;
      onStderr?.(text);
    });
    child.on('error', (err) => reject(new Error(`${bin} 启动失败: ${err.message}`)));
    child.on('close', (code) => {
      if (code === 0) resolve({ code, stdout, stderr });
      else reject(Object.assign(new Error(`${path.basename(bin)} 退出码 ${code}\n${stderr.slice(-4000)}`), { code, stdout, stderr }));
    });
  });
}

function parseRate(rate) {
  if (!rate || typeof rate !== 'string') return 0;
  const [a, b] = rate.split('/').map(Number);
  if (!b) return Number(a) || 0;
  return a / b;
}

export async function probeMedia(filePath, settings = {}) {
  if (!existsSync(filePath)) throw new Error(`文件不存在: ${filePath}`);
  const { stdout } = await run(ffprobeBin(settings), [
    '-v', 'error',
    '-print_format', 'json',
    '-show_format',
    '-show_streams',
    filePath,
  ]);
  const data = JSON.parse(stdout);
  const streams = data.streams || [];
  const video = streams.find((s) => s.codec_type === 'video' && s.disposition?.attached_pic !== 1);
  const audio = streams.find((s) => s.codec_type === 'audio');
  const duration =
    Number(data.format?.duration) ||
    Number(video?.duration) ||
    Number(audio?.duration) ||
    0;
  if (!Number.isFinite(duration) || duration <= 0) {
    throw new Error(`无法读取时长: ${path.basename(filePath)}`);
  }
  return {
    duration,
    width: Number(video?.width) || 0,
    height: Number(video?.height) || 0,
    fps: parseRate(video?.r_frame_rate) || parseRate(video?.avg_frame_rate) || 0,
    hasVideo: Boolean(video),
    hasAudio: Boolean(audio),
    size: Number(data.format?.size) || 0,
    codec: video?.codec_name || audio?.codec_name || 'unknown',
  };
}

export function thumbnailPathFor(mediaPath, cacheDir) {
  const hash = createHash('sha1').update(mediaPath).digest('hex').slice(0, 16);
  return path.join(cacheDir, `thumb_${hash}.jpg`);
}

export async function makeThumbnail(filePath, cacheDir, settings = {}, atSec = 0.5) {
  mkdirSync(cacheDir, { recursive: true });
  const out = thumbnailPathFor(filePath, cacheDir);
  if (existsSync(out)) return out;
  const args = [
    '-y', '-hide_banner', '-loglevel', 'error',
    '-ss', String(Math.max(0, atSec)),
    '-i', filePath,
    '-frames:v', '1',
    '-vf', 'scale=320:-2',
    '-q:v', '4',
    out,
  ];
  await run(ffmpegBin(settings), args);
  return out;
}

const fmt = (n) => Number(n.toFixed(3));

/**
 * Build an FFmpeg filter graph that renders the real timeline:
 * black canvas -> video clips overlaid in track order (bottom to top)
 * all clip audio trimmed, delayed to its timeline position and mixed.
 */
export function buildExportArgs(project, outPath, settings = {}) {
  const total = projectDuration(project);
  if (total <= 0.05) throw new Error('时间线为空，无法导出');
  const fps = project.fps || 30;
  const W = project.width || 1920;
  const H = project.height || 1080;

  const inputs = [['-f', 'lavfi', '-t', fmt(total), '-i', `color=c=black:s=${W}x${H}:r=${fps}`]];
  const inputIndex = new Map();
  const usableClips = [];
  for (const track of project.tracks) {
    for (const clip of track.clips) {
      const media = findMedia(project, clip.mediaId);
      if (!media || !(media.hasVideo || media.hasAudio)) continue;
      if (!existsSync(media.path)) {
        throw new Error(`素材文件丢失: ${media.path}`);
      }
      if (inputIndex.has(clip.id)) continue;
      const idx = inputs.length;
      inputs.push(['-ss', fmt(clip.inSec), '-t', fmt(Math.max(0.05, clipDuration(clip))), '-i', media.path]);
      inputIndex.set(clip.id, idx);
      usableClips.push({ clip, media, track, input: idx });
    }
  }
  if (!usableClips.length) throw new Error('时间线上没有可导出的片段');

  const filters = [];
  let bg = '[0:v]';
  filters.push('[0:v]format=yuv420p[bg0]');
  bg = '[bg0]';
  let overlayCount = 0;

  // tracks[0] is top-most, so render from the last track up to the first.
  for (let ti = project.tracks.length - 1; ti >= 0; ti -= 1) {
    const track = project.tracks[ti];
    if (track.kind !== 'video') continue;
    const clips = track.clips
      .map((clip) => usableClips.find((u) => u.clip.id === clip.id))
      .filter((u) => u && u.media.hasVideo)
      .sort((a, b) => a.clip.start - b.clip.start);
    for (const { clip, input } of clips) {
      const dur = Math.max(0.05, clipDuration(clip));
      const label = `[vc${overlayCount}]`;
      const start = fmt(clip.start);
      const end = fmt(clip.start + dur);
      filters.push(
        `[${input}:v]trim=start=0:duration=${fmt(dur)},setpts=PTS-STARTPTS+${start}/TB,` +
          `scale=${W}:${H}:force_original_aspect_ratio=decrease,` +
          `pad=${W}:${H}:(ow-iw)/2:(oh-ih)/2:color=black,setsar=1,format=rgba${label}`,
      );
      const next = `[bg${overlayCount + 1}]`;
      filters.push(
        `${bg}${label}overlay=x=0:y=0:eof_action=pass:repeatlast=0:enable='between(t,${start},${end})'${next}`,
      );
      bg = next;
      overlayCount += 1;
    }
  }
  filters.push(`${bg}format=yuv420p[vout]`);

  const audioClips = usableClips.filter((u) => u.media.hasAudio);
  let audioLabel;
  if (audioClips.length) {
    const labels = [];
    audioClips.forEach(({ clip, input }, i) => {
      const dur = Math.max(0.05, clipDuration(clip));
      const delay = Math.round(clip.start * 1000);
      const label = `[a${i}]`;
      filters.push(
        `[${input}:a]atrim=start=0:duration=${fmt(dur)},asetpts=PTS-STARTPTS,` +
          `aresample=48000,adelay=${delay}|${delay},apad=whole_dur=${fmt(total)}${label}`,
      );
      labels.push(label);
    });
    if (labels.length === 1) {
      filters.push(`${labels[0]}anull[aout]`);
    } else {
      filters.push(`${labels.join('')}amix=inputs=${labels.length}:duration=longest:normalize=1[aout]`);
    }
    audioLabel = '[aout]';
  } else {
    const idx = inputs.length;
    inputs.push(['-f', 'lavfi', '-t', fmt(total), '-i', 'anullsrc=channel_layout=stereo:sample_rate=48000']);
    filters.push(`[${idx}:a]anull[aout]`);
    audioLabel = '[aout]';
  }

  const args = ['-y', '-hide_banner', '-loglevel', 'error', '-progress', 'pipe:1', '-nostats'];
  for (const input of inputs) args.push(...input);
  args.push('-filter_complex', filters.join(';'));
  args.push('-map', '[vout]', '-map', audioLabel);
  args.push('-r', String(fps));
  args.push('-c:v', 'libx264', '-preset', 'veryfast', '-crf', '20', '-pix_fmt', 'yuv420p');
  args.push('-c:a', 'aac', '-b:a', '192k', '-ar', '48000');
  args.push('-t', fmt(total), '-movflags', '+faststart');
  args.push(outPath);

  return { args, total, fps, width: W, height: H, inputCount: inputs.length, clipCount: usableClips.length };
}

export async function exportProject(project, outPath, settings = {}, onProgress) {
  mkdirSync(path.dirname(outPath), { recursive: true });
  const plan = buildExportArgs(project, outPath, settings);
  let lastPercent = -1;
  await run(ffmpegBin(settings), plan.args, {
    onStdout: (text) => {
      for (const line of text.split(/\r?\n/)) {
        const m = line.match(/^out_time_us=(\d+)/);
        if (!m) continue;
        const sec = Number(m[1]) / 1_000_000;
        const percent = Math.max(0, Math.min(100, Math.round((sec / plan.total) * 100)));
        if (percent !== lastPercent) {
          lastPercent = percent;
          onProgress?.({ percent, seconds: sec, total: plan.total });
        }
      }
    },
  });
  onProgress?.({ percent: 100, seconds: plan.total, total: plan.total });
  return { outPath, total: plan.total, plan };
}
