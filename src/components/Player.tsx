import { useEffect, useRef } from 'react';
import * as M from '../../shared/model.js';
import { fmtTime, mediaUrl } from '../api';
import { notifyError, useStore } from '../store';

export function Player() {
  const project = useStore((s) => s.project);
  const playhead = useStore((s) => s.playhead);
  const playing = useStore((s) => s.playing);
  const seekEpoch = useStore((s) => s.seekEpoch);
  const { seek, setPlaying, togglePlay, setPlayhead } = useStore.getState();

  const duration = M.projectDuration(project);
  const videoRefs = useRef(new Map<string, HTMLVideoElement>());
  const audioRefs = useRef(new Map<string, HTMLAudioElement>());

  // Master clock. The store playhead is the single source of truth; clip
  // elements are slaved to it and only corrected when drift is visible.
  useEffect(() => {
    if (!playing) return;
    const base = performance.now() - useStore.getState().playhead * 1000;
    let raf = 0;
    const tick = () => {
      const t = (performance.now() - base) / 1000;
      if (t >= duration) {
        useStore.getState().setPlayhead(duration);
        useStore.getState().setPlaying(false);
        return;
      }
      useStore.getState().setPlayhead(t);
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [playing, duration, seekEpoch]);

  useEffect(() => {
    const sync = (el: HTMLVideoElement | HTMLAudioElement, clip: M.Clip, media: M.MediaAsset) => {
      const start = clip.start;
      const end = M.clipEnd(clip);
      const active = playhead >= start && playhead < end - 1e-6;
      if (!active) {
        if (!el.paused) el.pause();
        return;
      }
      const target = clip.inSec + (playhead - start);
      const drift = Math.abs(el.currentTime - target);
      if (drift > (playing ? 0.28 : 0.04)) {
        try {
          el.currentTime = Math.max(0, target);
        } catch {
          /* metadata not ready yet */
        }
      }
      if (playing) {
        if (el.paused) el.play().catch(() => {});
      } else if (!el.paused) {
        el.pause();
      }
    };

    for (const track of project.tracks) {
      for (const clip of track.clips) {
        const media = M.findMedia(project, clip.mediaId);
        if (!media) continue;
        if (media.hasVideo && track.kind === 'video') {
          const el = videoRefs.current.get(clip.id);
          if (el) sync(el, clip, media);
        }
        if (media.hasAudio) {
          const el = audioRefs.current.get(clip.id);
          if (el) sync(el, clip, media);
        }
      }
    }
  }, [playhead, playing, project]);

  const activeVideoClips = [];
  for (let ti = 0; ti < project.tracks.length; ti += 1) {
    const track = project.tracks[ti];
    if (track.kind !== 'video') continue;
    for (const clip of track.clips) {
      const media = M.findMedia(project, clip.mediaId);
      if (!media?.hasVideo) continue;
      const active = playhead >= clip.start && playhead < M.clipEnd(clip);
      if (active) activeVideoClips.push(clip.id);
    }
  }

  return (
    <section className="player-panel">
      <div className="stage-wrap">
        <div
          className="stage"
          style={{ aspectRatio: `${project.width} / ${project.height}` }}
        >
          {project.tracks.map((track, ti) =>
            track.kind !== 'video'
              ? null
              : track.clips.map((clip) => {
                  const media = M.findMedia(project, clip.mediaId);
                  if (!media?.hasVideo) return null;
                  const active = playhead >= clip.start && playhead < M.clipEnd(clip);
                  return (
                    <video
                      key={clip.id}
                      ref={(el) => {
                        if (el) videoRefs.current.set(clip.id, el);
                        else videoRefs.current.delete(clip.id);
                      }}
                      src={mediaUrl(media.path)}
                      muted
                      playsInline
                      preload="auto"
                      className="stage-video"
                      style={{ zIndex: 60 - ti, display: active ? 'block' : 'none' }}
                    />
                  );
                }),
          )}

          {project.tracks.flatMap((track) =>
            track.clips.map((clip) => {
              const media = M.findMedia(project, clip.mediaId);
              if (!media?.hasAudio) return null;
              return (
                <audio
                  key={`a-${clip.id}`}
                  ref={(el) => {
                    if (el) audioRefs.current.set(clip.id, el);
                    else audioRefs.current.delete(clip.id);
                  }}
                  src={mediaUrl(media.path)}
                  preload="auto"
                />
              );
            }),
          )}

          {activeVideoClips.length === 0 && (
            <div className="stage-empty">
              <span>无画面</span>
              <small>把视频拖到时间线，或把播放头移到片段上</small>
            </div>
          )}

          <div className="stage-hud top">
            <span>{project.width}×{project.height}</span>
            <span>{project.fps} fps</span>
          </div>
          <div className="stage-hud bottom">
            {fmtTime(playhead)} / {fmtTime(duration)}
          </div>
        </div>
      </div>

      <div className="transport">
        <button className="tbtn" title="回到开头" onClick={() => seek(0)}>
          ⏮
        </button>
        <button className="tbtn" title="后退一帧" onClick={() => seek(playhead - 1 / project.fps)}>
          ◀
        </button>
        <button className="tbtn play" title="播放 / 暂停 (Space)" onClick={togglePlay}>
          {playing ? '❚❚' : '▶'}
        </button>
        <button className="tbtn" title="前进一帧" onClick={() => seek(playhead + 1 / project.fps)}>
          ▶
        </button>
        <button className="tbtn" title="跳到结尾" onClick={() => seek(duration)}>
          ⏭
        </button>
        <div className="transport-time">
          <span className="tc">{fmtTime(playhead)}</span>
          <span className="tc muted">/ {fmtTime(duration)}</span>
        </div>
        <div className="transport-right">
          <span className="pill">{M.projectDuration(project) > 0 ? 'LIVE TIMELINE' : 'EMPTY'}</span>
        </div>
      </div>
    </section>
  );
}
