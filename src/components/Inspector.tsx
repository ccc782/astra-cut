import * as M from '../../shared/model.js';
import { notifyError, useStore } from '../store';

const commitOnEnter = (fn: () => void) => (e: React.KeyboardEvent<HTMLInputElement>) => {
  if (e.key === 'Enter') (e.target as HTMLInputElement).blur();
};

export function Inspector() {
  const project = useStore((s) => s.project);
  const selectedClipId = useStore((s) => s.selectedClipId);
  const { moveClip, trimClip, splitAtPlayhead, deleteSelected, seek } = useStore.getState();
  const found = selectedClipId ? M.findClip(project, selectedClipId) : null;

  if (!found) {
    const duration = M.projectDuration(project);
    return (
      <div className="inspector">
        <div className="inspector-section">
          <h3>工程</h3>
          <div className="kv"><span>分辨率</span><b>{project.width}×{project.height}</b></div>
          <div className="kv"><span>帧率</span><b>{project.fps} fps</b></div>
          <div className="kv"><span>时长</span><b>{duration.toFixed(2)} s</b></div>
          <div className="kv"><span>素材</span><b>{project.media.length}</b></div>
          <div className="kv"><span>轨道</span><b>{project.tracks.length}</b></div>
        </div>
        <div className="inspector-section">
          <h3>快捷键</h3>
          <div className="kv"><span>播放 / 暂停</span><kbd>Space</kbd></div>
          <div className="kv"><span>分割片段</span><kbd>S</kbd></div>
          <div className="kv"><span>删除片段</span><kbd>Del</kbd></div>
          <div className="kv"><span>保存工程</span><kbd>Ctrl S</kbd></div>
          <div className="kv"><span>导出视频</span><kbd>Ctrl E</kbd></div>
        </div>
        <p className="hint">选中时间线上的片段后，这里会出现精确的入点 / 出点与位置控制。</p>
      </div>
    );
  }

  const { clip, track } = found;
  const media = M.findMedia(project, clip.mediaId);
  const dur = M.clipDuration(clip);

  const applyStart = (value: number) => {
    if (!Number.isFinite(value)) return;
    moveClip(clip.id, Math.max(0, value), track.id).catch(notifyError);
  };
  const applyIn = (value: number) => {
    if (!Number.isFinite(value)) return;
    trimClip(clip.id, 'in', value - clip.inSec).catch(notifyError);
  };
  const applyOut = (value: number) => {
    if (!Number.isFinite(value)) return;
    trimClip(clip.id, 'out', value - clip.outSec).catch(notifyError);
  };

  return (
    <div className="inspector">
      <div className="clip-hero">
        <div className="clip-hero-name">{media?.name || '素材丢失'}</div>
        <div className="clip-hero-sub">
          {track.name} · {media?.width}×{media?.height} · {Math.round(media?.fps || 0)}fps
        </div>
      </div>

      <div className="inspector-section">
        <h3>时间</h3>
        <label className="field">
          <span>时间线起点 (s)</span>
          <input
            key={`start-${clip.id}-${clip.start}`}
            type="number"
            step="0.01"
            defaultValue={clip.start.toFixed(3)}
            onBlur={(e) => applyStart(Number(e.target.value))}
            onKeyDown={commitOnEnter(() => {})}
          />
        </label>
        <label className="field">
          <span>源入点 (s)</span>
          <input
            key={`in-${clip.id}-${clip.inSec}`}
            type="number"
            step="0.01"
            defaultValue={clip.inSec.toFixed(3)}
            onBlur={(e) => applyIn(Number(e.target.value))}
            onKeyDown={commitOnEnter(() => {})}
          />
        </label>
        <label className="field">
          <span>源出点 (s)</span>
          <input
            key={`out-${clip.id}-${clip.outSec}`}
            type="number"
            step="0.01"
            defaultValue={clip.outSec.toFixed(3)}
            onBlur={(e) => applyOut(Number(e.target.value))}
            onKeyDown={commitOnEnter(() => {})}
          />
        </label>
        <div className="kv"><span>片段时长</span><b>{dur.toFixed(3)} s</b></div>
        <div className="kv"><span>时间线终点</span><b>{M.clipEnd(clip).toFixed(3)} s</b></div>
      </div>

      <div className="inspector-actions">
        <button className="btn mini" onClick={() => seek(clip.start)}>定位起点</button>
        <button className="btn mini" onClick={() => splitAtPlayhead().catch(notifyError)}>分割</button>
        <button className="btn mini danger" onClick={() => deleteSelected().catch(notifyError)}>删除</button>
      </div>

      <div className="inspector-section">
        <h3>源文件</h3>
        <div className="path-box" title={media?.path}>{media?.path}</div>
      </div>
    </div>
  );
}
