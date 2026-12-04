// Pure timeline/project model. No Node or DOM APIs so it is shared by the
// Electron main process, the React renderer and the headless tests.

const MIN_CLIP = 0.05;

export const uid = (prefix = 'id') => `${prefix}_${crypto.randomUUID().replace(/-/g, '').slice(0, 12)}`;

const clone = (value) => structuredClone(value);
const round = (n, p = 3) => Math.round(n * 10 ** p) / 10 ** p;

export function createProject({ name = '未命名项目', width = 1920, height = 1080, fps = 30 } = {}) {
  const videoTrack = { id: uid('trk'), kind: 'video', name: 'V1', clips: [] };
  const audioTrack = { id: uid('trk'), kind: 'audio', name: 'A1', clips: [] };
  return {
    version: 1,
    id: uid('prj'),
    name,
    width,
    height,
    fps,
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
    // UI order: tracks[0] is the top-most video layer.
    tracks: [videoTrack, audioTrack],
    media: [],
  };
}

export function touch(project) {
  project.updatedAt = new Date().toISOString();
  return project;
}

export function addMedia(project, asset) {
  const next = clone(project);
  if (next.media.some((m) => m.path === asset.path)) {
    return { project: next, asset: next.media.find((m) => m.path === asset.path) };
  }
  next.media.push(asset);
  return { project: touch(next), asset };
}

export function findMedia(project, mediaIdOrPath) {
  return (
    project.media.find((m) => m.id === mediaIdOrPath) ||
    project.media.find((m) => m.path === mediaIdOrPath) ||
    null
  );
}

export function findClip(project, clipId) {
  for (const track of project.tracks) {
    const clip = track.clips.find((c) => c.id === clipId);
    if (clip) return { track, clip };
  }
  return null;
}

export function clipDuration(clip) {
  return Math.max(0, clip.outSec - clip.inSec);
}

export function clipEnd(clip) {
  return clip.start + clipDuration(clip);
}

export function projectDuration(project) {
  let end = 0;
  for (const track of project.tracks) {
    for (const clip of track.clips) end = Math.max(end, clipEnd(clip));
  }
  return round(end);
}

export function trackOf(project, trackId) {
  return project.tracks.find((t) => t.id === trackId) || null;
}

function overlapIn(track, start, end, ignoreClipId) {
  return track.clips.find(
    (c) => c.id !== ignoreClipId && start < clipEnd(c) - 1e-6 && end > c.start + 1e-6,
  );
}

export function addClip(project, { mediaId, trackId, start = 0, inSec = 0, outSec } = {}) {
  const next = clone(project);
  const media = findMedia(next, mediaId);
  if (!media) throw new Error(`media not found: ${mediaId}`);

  let track = trackId ? trackOf(next, trackId) : next.tracks.find((t) => t.kind === 'video');
  if (!track) throw new Error(`track not found: ${trackId}`);

  const realIn = Math.max(0, Math.min(inSec, media.duration - MIN_CLIP));
  const realOut = Math.min(outSec ?? media.duration, media.duration);
  if (realOut - realIn < MIN_CLIP) throw new Error('clip too short');

  const realStart = Math.max(0, round(start));
  const end = round(realStart + (realOut - realIn));
  if (overlapIn(track, realStart, end)) throw new Error('OVERLAP');

  const clip = {
    id: uid('clp'),
    mediaId: media.id,
    start: realStart,
    inSec: round(realIn),
    outSec: round(realOut),
  };
  track.clips.push(clip);
  track.clips.sort((a, b) => a.start - b.start);
  touch(next);
  return { project: next, clip };
}

export function moveClip(project, clipId, start, targetTrackId) {
  const next = clone(project);
  const found = findClip(next, clipId);
  if (!found) throw new Error(`clip not found: ${clipId}`);
  const { track, clip } = found;
  const dest = targetTrackId ? trackOf(next, targetTrackId) : track;
  if (!dest) throw new Error(`track not found: ${targetTrackId}`);

  const realStart = Math.max(0, round(start));
  const end = round(realStart + clipDuration(clip));
  if (overlapIn(dest, realStart, end, clipId)) throw new Error('OVERLAP');

  if (dest.id !== track.id) {
    track.clips = track.clips.filter((c) => c.id !== clipId);
    clip.start = realStart;
    dest.clips.push(clip);
  } else {
    clip.start = realStart;
  }
  dest.clips.sort((a, b) => a.start - b.start);
  touch(next);
  return { project: next, clip };
}

export function trimClip(project, clipId, edge, deltaSec) {
  const next = clone(project);
  const found = findClip(next, clipId);
  if (!found) throw new Error(`clip not found: ${clipId}`);
  const { track, clip } = found;
  const media = findMedia(next, clip.mediaId);
  if (!media) throw new Error('media missing');

  if (edge === 'in') {
    let newIn = clip.inSec + deltaSec;
    let newStart = clip.start + deltaSec;
    newIn = Math.max(0, newIn);
    newStart = Math.max(0, newStart);
    if (clip.outSec - newIn < MIN_CLIP) return { project: next, clip };
    if (overlapIn(track, newStart, clipEnd(clip), clip.id)) throw new Error('OVERLAP');
    clip.inSec = round(newIn);
    clip.start = round(newStart);
  } else {
    let newOut = clip.outSec + deltaSec;
    newOut = Math.min(media.duration, newOut);
    if (newOut - clip.inSec < MIN_CLIP) return { project: next, clip };
    clip.outSec = round(newOut);
  }
  touch(next);
  return { project: next, clip };
}

export function splitClip(project, clipId, atTime) {
  const next = clone(project);
  const found = findClip(next, clipId);
  if (!found) throw new Error(`clip not found: ${clipId}`);
  const { track, clip } = found;
  if (atTime <= clip.start + MIN_CLIP || atTime >= clipEnd(clip) - MIN_CLIP) {
    throw new Error('playhead outside clip');
  }
  const offset = atTime - clip.start;
  const right = {
    id: uid('clp'),
    mediaId: clip.mediaId,
    start: round(atTime),
    inSec: round(clip.inSec + offset),
    outSec: clip.outSec,
  };
  clip.outSec = round(clip.inSec + offset);
  track.clips.push(right);
  track.clips.sort((a, b) => a.start - b.start);
  touch(next);
  return { project: next, left: clip, right };
}

export function deleteClip(project, clipId) {
  const next = clone(project);
  for (const track of next.tracks) {
    const before = track.clips.length;
    track.clips = track.clips.filter((c) => c.id !== clipId);
    if (track.clips.length !== before) {
      touch(next);
      return next;
    }
  }
  throw new Error(`clip not found: ${clipId}`);
}

export function deleteMedia(project, mediaId) {
  const next = clone(project);
  const used = next.tracks.some((t) => t.clips.some((c) => c.mediaId === mediaId));
  if (used) throw new Error('media is used on the timeline');
  next.media = next.media.filter((m) => m.id !== mediaId);
  return touch(next);
}

export function addTrack(project, kind) {
  const next = clone(project);
  const count = next.tracks.filter((t) => t.kind === kind).length + 1;
  const track = { id: uid('trk'), kind, name: `${kind === 'video' ? 'V' : 'A'}${count}`, clips: [] };
  if (kind === 'video') next.tracks.unshift(track);
  else next.tracks.push(track);
  return { project: touch(next), track };
}

export function removeTrack(project, trackId) {
  const next = clone(project);
  const track = trackOf(next, trackId);
  if (!track) throw new Error('track not found');
  if (track.clips.length) throw new Error('track is not empty');
  if (next.tracks.filter((t) => t.kind === track.kind).length <= 1) {
    throw new Error('keep at least one track');
  }
  next.tracks = next.tracks.filter((t) => t.id !== trackId);
  return touch(next);
}

export function validateProject(input) {
  if (!input || typeof input !== 'object') throw new Error('invalid project file');
  if (input.version !== 1) throw new Error('unsupported project version');
  if (!Array.isArray(input.tracks) || !Array.isArray(input.media)) throw new Error('invalid project structure');
  for (const track of input.tracks) {
    if (!Array.isArray(track.clips)) throw new Error('invalid track');
    for (const clip of track.clips) {
      if (!Number.isFinite(clip.start) || !Number.isFinite(clip.inSec) || !Number.isFinite(clip.outSec)) {
        throw new Error('invalid clip');
      }
    }
  }
  return input;
}
