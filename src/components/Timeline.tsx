import { useMemo, useRef, useState } from 'react';
import * as M from '../../shared/model.js';
import type { Clip, Track } from '../types';
import { mediaUrl } from '../api';
import { notifyError, useStore } from '../store';

const RULER_H = 30;
const rowHeight = (kind: Track['kind']) => (kind === 'video' ? 66 : 48);

interface DragState {
  mode: 'move' | 'in' | 'out';
  clipId: string;
  trackId: string;
  startX: number;
  origStart: number;
  origIn: number;
  origOut: number;
  dx: number;
  moved: boolean;
  targetTrackId: string;
}

const rulerLabel = (t: number) => {
  const m = Math.floor(t / 60);
  const s = Math.floor(t % 60);
  return m > 0 ? `${m}:${String(s).padStart(2, '0')}` : `0:${String(s).padStart(2, '0')}`;
};

export function Timeline() {
  const project = useStore((s) => s.project);
  const playhead = useStore((s) => s.playhead);
  const zoom = useStore((s) => s.zoom);
  const selectedClipId = useStore((s) => s.selectedClipId);
  const {
    seek,
    setZoom,
    selectClip,
    addClip,
    moveClip,
    trimClip,
    splitAtPlayhead,
    deleteSelected,
    addTrack,
    removeTrack,
  } = useStore.getState();

  const scrollRef = useRef<HTMLDivElement>(null);
  const headsRef = useRef<HTMLDivElement>(null);
  const dragRef = useRef<DragState | null>(null);
  const [drag, setDrag] = useState<{ clipId: string; dx: number; mode: DragState['mode']; targetTrackId: string } | null>(null);
  const [scrubbing, setScrubbing] = useState(false);
  const [overTrack, setOverTrack] = useState<string | null>(null);

  const duration = M.projectDuration(project);
  const totalTracksH = project.tracks.reduce((sum, t) => sum + rowHeight(t.kind), 0);
  const contentH = RULER_H + totalTracksH;
  const contentW = Math.max(720, (Math.max(duration, 12) + 12) * zoom);

  const step = useMemo(() => {
    const steps = [0.5, 1, 2, 5, 10, 15, 30, 60, 120, 300, 600];
    return steps.find((s) => s * zoom >= 64) ?? 600;
  }, [zoom]);

  const ticks = useMemo(() => {
    const out: number[] = [];
    const limit = Math.max(duration, 12) + step;
    for (let t = 0; t <= limit; t += step) out.push(Number(t.toFixed(3)));
    return out;
  }, [duration, step]);

  const timeAt = (clientX: number, el: HTMLElement) => {
    const rect = el.getBoundingClientRect();
    return Math.max(0, (clientX - rect.left) / zoom);
  };

  const snap = (value: number, excludeClipId: string) => {
    const threshold = 9 / zoom;
    let best = value;
    let bestDist = threshold;
    const candidates = [0, playhead, duration];
    for (const track of project.tracks) {
      for (const clip of track.clips) {
        if (clip.id === excludeClipId) continue;
        candidates.push(clip.start, M.clipEnd(clip));
      }
    }
    for (const c of candidates) {
      const d = Math.abs(c - value);
      if (d < bestDist) {
        bestDist = d;
        best = c;
      }
    }
    return best;
  };

  const beginDrag = (e: React.PointerEvent, clip: Clip, track: Track, mode: DragState['mode']) => {
    e.stopPropagation();
    e.preventDefault();
    selectClip(clip.id);
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    dragRef.current = {
      mode,
      clipId: clip.id,
      trackId: track.id,
      startX: e.clientX,
      origStart: clip.start,
      origIn: clip.inSec,
      origOut: clip.outSec,
      dx: 0,
      moved: false,
      targetTrackId: track.id,
    };
  };

  const onDragMove = (e: React.PointerEvent) => {
    const d = dragRef.current;
    if (!d) return;
    const dx = e.clientX - d.startX;
    d.dx = dx;
    if (Math.abs(dx) > 2) d.moved = true;
    let target = d.trackId;
    if (d.mode === 'move') {
      const el = document.elementFromPoint(e.clientX, e.clientY)?.closest('[data-track-id]') as HTMLElement | null;
      if (el?.dataset.trackId) target = el.dataset.trackId;
    }
    d.targetTrackId = target;
    setDrag({ clipId: d.clipId, dx, mode: d.mode, targetTrackId: target });
  };

  const onDragUp = () => {
    const d = dragRef.current;
    dragRef.current = null;
    setDrag(null);
    if (!d || !d.moved) return;
    try {
      if (d.mode === 'move') {
        const next = Math.max(0, snap(d.origStart + d.dx / zoom, d.clipId));
        moveClip(d.clipId, next, d.targetTrackId).catch(notifyError);
      } else if (d.mode === 'in') {
        const desired = snap(d.origStart + d.dx / zoom, d.clipId);
        trimClip(d.clipId, 'in', desired - d.origStart).catch(notifyError);
      } else {
        const dur = d.origOut - d.origIn;
        const desiredEnd = snap(d.origStart + dur + d.dx / zoom, d.clipId);
        trimClip(d.clipId, 'out', desiredEnd - (d.origStart + dur)).catch(notifyError);
      }
    } catch (err) {
      notifyError(err);
    }
  };

  const onContentPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    const target = e.target as HTMLElement;
    if (target.closest('.clip') || target.closest('.clip-handle')) return;
    const t = Math.min(timeAt(e.clientX, e.currentTarget), Math.max(duration, 0));
    seek(t);
    setScrubbing(true);
    e.currentTarget.setPointerCapture(e.pointerId);
  };

  const onContentPointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!scrubbing) return;
    const t = Math.min(timeAt(e.clientX, e.currentTarget), Math.max(duration, 0));
    seek(t);
  };

  return (
    <section className="timeline-panel">
      <div className="tl-toolbar">
        <div className="tl-tools">
          <button className="btn mini" onClick={() => splitAtPlayhead().catch(notifyError)} title="在播放头处分割 (S)">
            ✂ 分割
          </button>
          <button
            className="btn mini danger"
            onClick={() => deleteSelected().catch(notifyError)}
            title="删除选中片段 (Delete)"
          >
            ⌫ 删除
          </button>
          <div className="divider" />
          <button className="btn mini" onClick={() => addTrack('video').catch(notifyError)}>
            ＋视频轨
          </button>
          <button className="btn mini" onClick={() => addTrack('audio').catch(notifyError)}>
            ＋音频轨
          </button>
        </div>
        <div className="tl-zoom">
          <button className="icon-btn" onClick={() => setZoom(zoom / 1.25)} title="缩小">
            −
          </button>
          <span className="zoom-label">{Math.round(zoom)} px/s</span>
          <button className="icon-btn" onClick={() => setZoom(zoom * 1.25)} title="放大">
            ＋
          </button>
          <button
            className="btn mini ghost"
            onClick={() => {
              const el = scrollRef.current;
              if (!el || duration <= 0) return;
              setZoom(Math.max(10, (el.clientWidth - 60) / duration));
            }}
          >
            适配
          </button>
        </div>
        <div className="tl-duration">
          <span className="tc">{playhead.toFixed(2)}s</span>
          <span className="muted">总长 {duration.toFixed(2)}s</span>
        </div>
      </div>

      <div className="tl-body">
        <div className="tl-heads" ref={headsRef}>
          <div className="tl-corner">轨道</div>
          {project.tracks.map((track) => (
            <div key={track.id} className={`tl-head ${track.kind}`} style={{ height: rowHeight(track.kind) }}>
              <div>
                <div className="track-name">{track.name}</div>
                <div className="track-kind">{track.kind === 'video' ? '视频' : '音频'}</div>
              </div>
              <button
                className="track-del"
                title="删除空轨道"
                onClick={() => removeTrack(track.id).catch(notifyError)}
              >
                ×
              </button>
            </div>
          ))}
        </div>

        <div
          className="tl-scroll"
          ref={scrollRef}
          onScroll={(e) => {
            if (headsRef.current) headsRef.current.scrollTop = e.currentTarget.scrollTop;
          }}
        >
          <div
            className="tl-content"
            style={{ width: contentW, height: contentH }}
            onPointerDown={onContentPointerDown}
            onPointerMove={onContentPointerMove}
            onPointerUp={() => setScrubbing(false)}
          >
            <div className="ruler" style={{ height: RULER_H }}>
              {ticks.map((t) => (
                <div key={t} className="tick" style={{ left: t * zoom }}>
                  <span>{rulerLabel(t)}</span>
                </div>
              ))}
            </div>

            <div className="tracks" style={{ top: RULER_H }}>
              {project.tracks.map((track) => (
                <div
                  key={track.id}
                  data-track-id={track.id}
                  className={`track-row ${track.kind} ${overTrack === track.id ? 'drop-hot' : ''} ${
                    drag && drag.targetTrackId === track.id && drag.mode === 'move' ? 'drag-target' : ''
                  }`}
                  style={{ height: rowHeight(track.kind) }}
                  onDragOver={(e) => {
                    e.preventDefault();
                    e.dataTransfer.dropEffect = 'copy';
                    setOverTrack(track.id);
                  }}
                  onDragLeave={() => setOverTrack((cur) => (cur === track.id ? null : cur))}
                  onDrop={(e) => {
                    e.preventDefault();
                    setOverTrack(null);
                    const mediaId =
                      e.dataTransfer.getData('application/x-astracut-media') ||
                      e.dataTransfer.getData('text/plain');
                    if (!mediaId) return;
                    const t = timeAt(e.clientX, e.currentTarget);
                    addClip(mediaId, track.id, t, true).catch(notifyError);
                  }}
                >
                  {track.clips.map((clip) => {
                    const media = M.findMedia(project, clip.mediaId);
                    const left = clip.start * zoom;
                    const baseWidth = Math.max(10, M.clipDuration(clip) * zoom);
                    const active = drag?.clipId === clip.id;
                    const style: React.CSSProperties = { left, width: baseWidth };
                    if (active && drag) {
                      if (drag.mode === 'move') {
                        style.transform = `translateX(${drag.dx}px)`;
                        style.opacity = 0.75;
                      } else if (drag.mode === 'in') {
                        style.left = Math.max(0, left + drag.dx);
                        style.width = Math.max(8, baseWidth - drag.dx);
                      } else {
                        style.width = Math.max(8, baseWidth + drag.dx);
                      }
                    }
                    return (
                      <div
                        key={clip.id}
                        className={`clip ${track.kind} ${selectedClipId === clip.id ? 'selected' : ''} ${
                          active ? 'dragging' : ''
                        }`}
                        style={style}
                        onPointerDown={(e) => beginDrag(e, clip, track, 'move')}
                        onPointerMove={onDragMove}
                        onPointerUp={onDragUp}
                        onDoubleClick={() => seek(clip.start)}
                        title={`${media?.name || ''}\n起点 ${clip.start.toFixed(2)}s · 时长 ${M.clipDuration(clip).toFixed(2)}s`}
                      >
                        {media?.thumbnail && track.kind === 'video' && (
                          <div
                            className="clip-thumb"
                            style={{ backgroundImage: `url("${mediaUrl(media.thumbnail)}")` }}
                          />
                        )}
                        <div className="clip-label">
                          <span className="clip-name">{media?.name || '素材丢失'}</span>
                          <span className="clip-time">{M.clipDuration(clip).toFixed(2)}s</span>
                        </div>
                        <div
                          className="clip-handle left"
                          onPointerDown={(e) => beginDrag(e, clip, track, 'in')}
                          onPointerMove={onDragMove}
                          onPointerUp={onDragUp}
                        />
                        <div
                          className="clip-handle right"
                          onPointerDown={(e) => beginDrag(e, clip, track, 'out')}
                          onPointerMove={onDragMove}
                          onPointerUp={onDragUp}
                        />
                      </div>
                    );
                  })}
                </div>
              ))}
            </div>

            <div className="playhead" style={{ left: playhead * zoom, height: contentH }}>
              <div className="playhead-cap" />
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}


