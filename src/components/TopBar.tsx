import { useStore, notifyError } from '../store';

export function TopBar() {
  const name = useStore((s) => s.project.name);
  const dirty = useStore((s) => s.dirty);
  const exporting = useStore((s) => s.exporting);
  const agentTab = useStore((s) => s.agentTab);
  const {
    newProject,
    renameProject,
    openProject,
    saveProject,
    exportVideo,
    setSettingsOpen,
    setAgentTab,
  } = useStore.getState();

  const guarded = (fn: () => Promise<unknown>) => () => {
    fn().catch(notifyError);
  };

  return (
    <header className="topbar">
      <div className="brand">
        <div className="brand-mark">A</div>
        <div className="brand-text">
          <span className="brand-name">AstraCut</span>
          <span className="brand-badge">AI NLE</span>
        </div>
      </div>

      <div className="project-field">
        <input
          value={name}
          spellCheck={false}
          onChange={(e) => renameProject(e.target.value)}
          aria-label="工程名"
        />
        <span className={`dirty-dot ${dirty ? 'on' : ''}`} title={dirty ? '有未保存修改' : '已保存'} />
      </div>

      <div className="top-actions">
        <button
          className="btn ghost"
          onClick={() => {
            if (dirty && !window.confirm('当前工程有未保存修改，仍要新建吗？')) return;
            newProject();
          }}
        >
          新建
        </button>
        <button className="btn ghost" onClick={guarded(openProject)}>
          打开
        </button>
        <button className="btn ghost" onClick={guarded(() => saveProject(false))}>
          保存
        </button>
        <button
          className="btn primary"
          disabled={Boolean(exporting)}
          onClick={guarded(async () => {
            await exportVideo(null);
          })}
        >
          {exporting ? `导出 ${exporting.percent}%` : '导出 MP4'}
        </button>
        <div className="divider" />
        <button
          className={`btn ghost ${agentTab === 'agent' ? 'active' : ''}`}
          onClick={() => setAgentTab(agentTab === 'agent' ? 'inspector' : 'agent')}
          title="AI 剪辑助手"
        >
          ✦ Agent
        </button>
        <button className="icon-btn" onClick={() => setSettingsOpen(true)} title="设置">
          ⚙
        </button>
      </div>
    </header>
  );
}
