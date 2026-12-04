import { fmtDuration, mediaUrl } from '../api';
import { notifyError, useStore } from '../store';

export function MediaPool() {
  const media = useStore((s) => s.project.media);
  const { importMediaDialog, addClip, removeMedia, seek } = useStore.getState();

  return (
    <aside className="panel media-panel">
      <div className="panel-head">
        <span>素材池</span>
        <span className="muted">{media.length} 项</span>
      </div>

      <button
        className="import-btn"
        onClick={() => importMediaDialog().catch(notifyError)}
      >
        <span className="plus">＋</span> 导入视频
      </button>

      <div className="media-list">
        {media.length === 0 && (
          <div className="empty-tip">
            <div className="empty-icon">▤</div>
            <p>还没有素材</p>
            <span>导入 MP4 / MOV / MKV / WebM 后双击上时间线</span>
          </div>
        )}
        {media.map((m) => (
          <div
            key={m.id}
            className="media-item"
            draggable
            onDragStart={(e) => {
              e.dataTransfer.setData('application/x-astracut-media', m.id);
              e.dataTransfer.effectAllowed = 'copy';
            }}
            onDoubleClick={() => addClip(m.id).catch(notifyError)}
            title="双击放入时间线，或拖拽到轨道"
          >
            <div
              className="media-thumb"
              style={
                m.thumbnail
                  ? { backgroundImage: `url("${mediaUrl(m.thumbnail)}")` }
                  : undefined
              }
            >
              <span className="media-dur">{fmtDuration(m.duration)}</span>
            </div>
            <div className="media-meta">
              <div className="media-name">{m.name}</div>
              <div className="media-sub">
                {m.width}×{m.height} · {Math.round(m.fps)}fps
                {m.hasAudio ? ' · ♪' : ''}
              </div>
            </div>
            <button
              className="media-remove"
              title="从素材池移除"
              onClick={(e) => {
                e.stopPropagation();
                removeMedia(m.id).catch(notifyError);
              }}
            >
              ×
            </button>
            <button
              className="media-add"
              title="放到播放头位置"
              onClick={(e) => {
                e.stopPropagation();
                addClip(m.id).catch(notifyError);
              }}
            >
              ＋
            </button>
          </div>
        ))}
      </div>

      <div className="panel-foot">
        <button className="link-btn" onClick={() => seek(0)}>
          回到开头
        </button>
        <span className="muted">拖拽素材到轨道</span>
      </div>
    </aside>
  );
}
