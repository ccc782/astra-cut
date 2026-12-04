import { useEffect } from 'react';
import { api } from './api';
import { AgentPanel } from './components/AgentPanel';
import { Inspector } from './components/Inspector';
import { MediaPool } from './components/MediaPool';
import { Player } from './components/Player';
import { RoughCutPanel } from './components/RoughCutPanel';
import { SettingsDialog } from './components/SettingsDialog';
import { Timeline } from './components/Timeline';
import { TopBar } from './components/TopBar';
import { notifyError, useStore } from './store';
import { executeTool } from './tools';

export default function App() {
  const agentTab = useStore((s) => s.agentTab);
  const settingsOpen = useStore((s) => s.settingsOpen);
  const toast = useStore((s) => s.toast);
  const setAgentTab = useStore((s) => s.setAgentTab);

  useEffect(() => {
    const off = api.onAgentRequest(async ({ id, name, args }) => {
      try {
        const result = await executeTool(name, args);
        api.agentRespond(id, result);
      } catch (err) {
        api.agentRespond(id, null, err instanceof Error ? err.message : String(err));
      }
    });
    return off;
  }, []);

  useEffect(() => {
    const off = api.onExportProgress((progress) => {
      useStore.getState().setExporting({ percent: progress.percent });
    });
    return off;
  }, []);

  useEffect(() => {
    const off = api.onAnalysisProgress((progress) => {
      useStore.getState().setAnalysisProgress(progress);
    });
    return off;
  }, []);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const el = e.target as HTMLElement;
      if (el && (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA' || el.isContentEditable)) return;
      const s = useStore.getState();
      if (e.code === 'Space') {
        e.preventDefault();
        s.togglePlay();
      } else if (e.key.toLowerCase() === 's' && !e.ctrlKey && !e.metaKey) {
        s.splitAtPlayhead().catch(notifyError);
      } else if (e.key === 'Delete' || e.key === 'Backspace') {
        e.preventDefault();
        s.deleteSelected().catch(notifyError);
      } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's') {
        e.preventDefault();
        s.saveProject(false).catch(notifyError);
      } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'o') {
        e.preventDefault();
        s.openProject().catch(notifyError);
      } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'e') {
        e.preventDefault();
        s.exportVideo(null).catch(notifyError);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  return (
    <div className="app">
      <TopBar />
      <main className="workspace">
        <MediaPool />
        <Player />
        <aside className="panel right-panel">
          <div className="right-tabs">
            <button
              className={agentTab === 'inspector' ? 'active' : ''}
              onClick={() => setAgentTab('inspector')}
            >
              属性
            </button>
            <button
              className={agentTab === 'agent' ? 'active' : ''}
              onClick={() => setAgentTab('agent')}
            >
              ✦ AI 剪辑
            </button>
            <button
              className={agentTab === 'roughcut' ? 'active' : ''}
              onClick={() => setAgentTab('roughcut')}
            >
              ✂ 粗剪
            </button>
          </div>
          {agentTab === 'agent' && <AgentPanel />}
          {agentTab === 'roughcut' && <RoughCutPanel />}
          {agentTab === 'inspector' && <Inspector />}
        </aside>
      </main>
      <Timeline />

      {toast && (
        <div className={`toast ${toast.kind}`} onPointerDown={() => useStore.getState().clearToast()}>
          {toast.text}
        </div>
      )}
      {settingsOpen && <SettingsDialog />}
    </div>
  );
}
