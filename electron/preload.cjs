const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('api', {
  info: () => ipcRenderer.invoke('app:info'),
  getSettings: () => ipcRenderer.invoke('settings:get'),
  saveSettings: (patch) => ipcRenderer.invoke('settings:save', patch),

  openProject: () => ipcRenderer.invoke('project:open'),
  openProjectPath: (path) => ipcRenderer.invoke('project:open-path', path),
  saveProject: (payload) => ipcRenderer.invoke('project:save', payload),

  importMediaDialog: () => ipcRenderer.invoke('media:import-dialog'),
  importMediaPaths: (paths) => ipcRenderer.invoke('media:import-paths', paths),
  exportProject: (payload) => ipcRenderer.invoke('export:run', payload),

  llmChat: (payload) => ipcRenderer.invoke('llm:chat', payload),
  analyzeMedia: (payload) => ipcRenderer.invoke('analysis:run', payload),
  onAnalysisProgress: (handler) => {
    const listener = (_event, payload) => handler(payload);
    ipcRenderer.on('analysis:progress', listener);
    return () => ipcRenderer.removeListener('analysis:progress', listener);
  },
  reveal: (target) => ipcRenderer.invoke('shell:reveal', target),
  openExternal: (url) => ipcRenderer.invoke('shell:open-external', url),
  setTitle: (title) => ipcRenderer.send('window:set-title', title),

  onAgentRequest: (handler) => {
    const listener = (_event, payload) => handler(payload);
    ipcRenderer.on('agent:request', listener);
    return () => ipcRenderer.removeListener('agent:request', listener);
  },
  agentRespond: (id, result, error) => ipcRenderer.send('agent:response', { id, result, error }),
  onExportProgress: (handler) => {
    const listener = (_event, payload) => handler(payload);
    ipcRenderer.on('export:progress', listener);
    return () => ipcRenderer.removeListener('export:progress', listener);
  },
});
