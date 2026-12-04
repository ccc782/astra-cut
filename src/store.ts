import { create } from 'zustand';
import * as M from '../shared/model.js';
import type {
  AnalysisProgress,
  AnalysisResult,
  Clip,
  MediaAsset,
  Project,
  RoughCutPlan,
  Track,
} from './types';
import { api } from './api';

export type ToastKind = 'info' | 'success' | 'error';

export interface Toast {
  id: number;
  text: string;
  kind: ToastKind;
}

interface State {
  project: Project;
  projectPath: string | null;
  dirty: boolean;
  selectedClipId: string | null;
  playhead: number;
  playing: boolean;
  seekEpoch: number;
  zoom: number;
  exporting: { percent: number } | null;
  toast: Toast | null;
  settingsOpen: boolean;
  agentTab: 'inspector' | 'agent' | 'roughcut';
  analysisRunning: boolean;
  analysisProgress: AnalysisProgress | null;
  analysisResult: AnalysisResult | null;
  roughcutPlan: RoughCutPlan | null;

  newProject(name?: string): void;
  renameProject(name: string): void;
  loadProject(project: Project, path: string): void;
  openProject(): Promise<void>;
  saveProject(saveAs?: boolean): Promise<string | null>;
  importMediaDialog(): Promise<number>;
  importPaths(paths: string[]): Promise<MediaAsset[]>;
  addClip(mediaId: string, trackId?: string, start?: number, autoShift?: boolean): Promise<Clip>;
  moveClip(clipId: string, start: number, trackId?: string): Promise<void>;
  trimClip(clipId: string, edge: 'in' | 'out', delta: number): Promise<void>;
  splitAtPlayhead(): Promise<void>;
  splitClipAt(clipId: string, at: number): Promise<void>;
  deleteSelected(): Promise<void>;
  deleteClip(clipId: string): Promise<void>;
  removeMedia(mediaId: string): Promise<void>;
  addTrack(kind: 'video' | 'audio'): Promise<void>;
  removeTrack(trackId: string): Promise<void>;
  selectClip(id: string | null): void;
  setPlayhead(t: number): void;
  seek(t: number): void;
  setPlaying(playing: boolean): void;
  togglePlay(): void;
  setZoom(z: number): void;
  setExporting(value: { percent: number } | null): void;
  exportVideo(path?: string | null): Promise<{ path: string; total: number; clips: number } | null>;
  showToast(text: string, kind?: ToastKind): void;
  clearToast(): void;
  setSettingsOpen(open: boolean): void;
  setAgentTab(tab: 'inspector' | 'agent' | 'roughcut'): void;
  setAnalysisProgress(progress: AnalysisProgress | null): void;
  runAnalysis(mediaPath: string, targetSeconds?: number, force?: boolean): Promise<AnalysisResult>;
  applyRoughCut(plan?: RoughCutPlan | null, options?: { clear?: boolean }): Promise<number>;
  clearRoughCut(): void;
}

let toastSeq = 0;
export const notifyError = (err: unknown) => {
  const text = err instanceof Error ? err.message : String(err);
  useStore.getState().showToast(text, 'error');
};

const durationOf = (project: Project) => M.projectDuration(project);

const trackEnd = (track: Track) =>
  track.clips.reduce((end, clip) => Math.max(end, M.clipEnd(clip)), 0);

export const useStore = create<State>((set, get) => {
  const put = (project: Project, extra: Partial<State> = {}) => {
    const duration = durationOf(project);
    const playhead = Math.min(get().playhead, duration);
    const selected = get().selectedClipId;
    const stillThere = selected && M.findClip(project, selected);
    set({
      project,
      dirty: true,
      playhead,
      selectedClipId: stillThere ? selected : null,
      ...extra,
    });
  };

  return {
    project: M.createProject({ name: '未命名项目' }),
    projectPath: null,
    dirty: false,
    selectedClipId: null,
    playhead: 0,
    playing: false,
    seekEpoch: 0,
    zoom: 90,
    exporting: null,
    toast: null,
    settingsOpen: false,
    agentTab: 'inspector',
    analysisRunning: false,
    analysisProgress: null,
    analysisResult: null,
    roughcutPlan: null,

    newProject(name = '未命名项目') {
      set({
        project: M.createProject({ name }),
        projectPath: null,
        dirty: false,
        selectedClipId: null,
        playhead: 0,
        playing: false,
      });
      api.setTitle(`AstraCut - ${name}`);
    },

    renameProject(name) {
      const project = { ...get().project, name };
      set({ project, dirty: true });
      api.setTitle(`AstraCut - ${name}`);
    },

    loadProject(project, path) {
      set({
        project,
        projectPath: path,
        dirty: false,
        selectedClipId: null,
        playhead: 0,
        playing: false,
        exporting: null,
        analysisResult: null,
        roughcutPlan: null,
        analysisProgress: null,
      });
      api.setTitle(`AstraCut - ${project.name}`);
    },

    async openProject() {
      const result = await api.openProject();
      if (!result) return;
      get().loadProject(result.project, result.path);
      get().showToast(`已打开 ${result.project.name}`, 'success');
    },

    async saveProject(saveAs = false) {
      const { project, projectPath } = get();
      const saved = await api.saveProject({
        project,
        path: saveAs ? null : projectPath,
      });
      if (!saved) return null;
      set({ projectPath: saved, dirty: false });
      get().showToast('工程已保存', 'success');
      return saved;
    },

    async importMediaDialog() {
      const result = await api.importMediaDialog();
      if (result.errors.length) {
        get().showToast(`有 ${result.errors.length} 个文件导入失败`, 'error');
      }
      if (!result.assets.length) return 0;
      let project = get().project;
      for (const asset of result.assets) {
        project = M.addMedia(project, asset).project;
      }
      put(project, { dirty: false });
      get().showToast(`已导入 ${result.assets.length} 个素材`, 'success');
      return result.assets.length;
    },

    async importPaths(paths) {
      const result = await api.importMediaPaths(paths);
      if (!result.assets.length) {
        throw new Error(result.errors.map((e) => `${e.file}: ${e.error}`).join('\n') || '没有可导入的素材');
      }
      let project = get().project;
      for (const asset of result.assets) {
        project = M.addMedia(project, asset).project;
      }
      put(project);
      return result.assets;
    },

    async addClip(mediaId, trackId, start, autoShift = true) {
      const state = get();
      const media = M.findMedia(state.project, mediaId);
      if (!media) throw new Error(`素材不存在: ${mediaId}`);
      let track = trackId ? state.project.tracks.find((t) => t.id === trackId) : null;
      if (!track) track = state.project.tracks.find((t) => t.kind === 'video');
      if (!track) throw new Error('没有可用的视频轨');
      let at = Math.max(0, start ?? state.playhead);

      try {
        const { project, clip } = M.addClip(state.project, {
          mediaId: media.id,
          trackId: track.id,
          start: at,
          inSec: 0,
          outSec: media.duration,
        });
        put(project, { selectedClipId: clip.id });
        return clip;
      } catch (err) {
        if (autoShift && err instanceof Error && err.message === 'OVERLAP') {
          at = Math.ceil(trackEnd(track) * 100) / 100;
          const { project, clip } = M.addClip(state.project, {
            mediaId: media.id,
            trackId: track.id,
            start: at,
            inSec: 0,
            outSec: media.duration,
          });
          put(project, { selectedClipId: clip.id });
          get().showToast('已放到轨道末尾（原位置有片段）', 'info');
          return clip;
        }
        throw err;
      }
    },

    async moveClip(clipId, start, trackId) {
      const { project } = M.moveClip(get().project, clipId, start, trackId);
      put(project, { selectedClipId: clipId });
    },

    async trimClip(clipId, edge, delta) {
      const { project } = M.trimClip(get().project, clipId, edge, delta);
      put(project, { selectedClipId: clipId });
    },

    async splitAtPlayhead() {
      const { project, selectedClipId, playhead } = get();
      let target = selectedClipId ? M.findClip(project, selectedClipId) : null;
      if (!target || playhead <= target.clip.start || playhead >= M.clipEnd(target.clip)) {
        target = null;
        for (const track of project.tracks) {
          const hit = track.clips.find((c) => playhead > c.start && playhead < M.clipEnd(c));
          if (hit) {
            target = { track, clip: hit };
            break;
          }
        }
      }
      if (!target) {
        get().showToast('播放头不在任何可分割的片段内', 'error');
        return;
      }
      const { project: next, right } = M.splitClip(project, target.clip.id, playhead);
      put(next, { selectedClipId: right.id });
      get().showToast('片段已分割', 'success');
    },

    async splitClipAt(clipId, at) {
      const { project } = M.splitClip(get().project, clipId, at);
      put(project, { selectedClipId: clipId });
    },

    async deleteSelected() {
      const id = get().selectedClipId;
      if (!id) return;
      get().deleteClip(id);
    },

    async deleteClip(clipId) {
      const project = M.deleteClip(get().project, clipId);
      put(project, { selectedClipId: null });
    },

    async removeMedia(mediaId) {
      const project = M.deleteMedia(get().project, mediaId);
      put(project);
    },

    async addTrack(kind) {
      const { project } = M.addTrack(get().project, kind);
      put(project);
    },

    async removeTrack(trackId) {
      const project = M.removeTrack(get().project, trackId);
      put(project);
    },

    selectClip(id) {
      set({ selectedClipId: id, agentTab: id ? 'inspector' : get().agentTab });
    },

    setPlayhead(t) {
      set({ playhead: Math.max(0, t) });
    },

    seek(t) {
      const duration = durationOf(get().project);
      set({ playhead: Math.max(0, Math.min(t, duration)), seekEpoch: get().seekEpoch + 1 });
    },

    setPlaying(playing) {
      set({ playing });
    },

    togglePlay() {
      const { playing, playhead } = get();
      const duration = durationOf(get().project);
      if (!playing && playhead >= duration - 0.01) {
        set({ playhead: 0, seekEpoch: get().seekEpoch + 1, playing: true });
      } else {
        set({ playing: !playing });
      }
    },

    setZoom(z) {
      set({ zoom: Math.max(8, Math.min(420, z)) });
    },

    setExporting(value) {
      set({ exporting: value });
    },

    async exportVideo(path = null) {
      const { project } = get();
      if (M.projectDuration(project) <= 0.05) {
        get().showToast('时间线为空，无法导出', 'error');
        return null;
      }
      set({ exporting: { percent: 0 }, playing: false });
      try {
        const result = await api.exportProject({ project, path, fromAgent: true });
        if (!result) return null;
        get().showToast(`导出完成: ${result.path}`, 'success');
        return result;
      } finally {
        set({ exporting: null });
      }
    },

    showToast(text, kind = 'info') {
      const id = ++toastSeq;
      set({ toast: { id, text, kind } });
      setTimeout(() => {
        if (get().toast?.id === id) set({ toast: null });
      }, 4200);
    },

    clearToast() {
      set({ toast: null });
    },

    setSettingsOpen(open) {
      set({ settingsOpen: open });
    },

    setAgentTab(tab) {
      set({ agentTab: tab });
    },

    setAnalysisProgress(progress) {
      set({ analysisProgress: progress });
    },

    async runAnalysis(mediaPath, targetSeconds, force = false) {
      if (get().analysisRunning) throw new Error('已有分析任务在进行中');
      set({
        analysisRunning: true,
        analysisProgress: { phase: 'start', percent: 0, message: '准备分析素材' },
      });
      try {
        const result = await api.analyzeMedia({ mediaPath, targetSeconds, force });
        set({
          analysisRunning: false,
          analysisResult: result,
          roughcutPlan: result.plan,
          analysisProgress: { phase: 'done', percent: 100, message: '粗剪方案已生成' },
        });
        get().showToast(
          `粗剪方案：${result.plan.segments.length} 段 / ${result.plan.outputDuration}s（${result.plan.engine?.judge as string}）`,
          'success',
        );
        return result;
      } catch (err) {
        set({ analysisRunning: false, analysisProgress: null });
        throw err;
      }
    },

    async applyRoughCut(plan = null, options = {}) {
      const target = plan || get().roughcutPlan;
      if (!target?.segments?.length) throw new Error('没有可应用的粗剪方案');
      const state = get();
      let media = state.project.media.find((m) => m.path === target.mediaPath) || null;
      if (!media) {
        const imported = await state.importPaths([target.mediaPath]);
        media = imported[0];
      }
      if (!media) throw new Error('无法导入方案对应的素材');

      const track = state.project.tracks.find((t) => t.kind === 'video');
      if (!track) throw new Error('没有可用的视频轨');

      let project = get().project;
      const liveTrack = project.tracks.find((t) => t.id === track.id);
      if (options.clear !== false && liveTrack) {
        for (const clip of [...liveTrack.clips]) {
          project = M.deleteClip(project, clip.id);
        }
      }

      let cursor = 0;
      let firstClipId: string | null = null;
      for (const seg of target.segments) {
        const mediaDuration = M.findMedia(project, media.id)?.duration || media.duration;
        const inSec = Math.max(0, Math.min(seg.sourceStart, mediaDuration - 0.05));
        const outSec = Math.max(inSec + 0.05, Math.min(seg.sourceEnd, mediaDuration));
        const { project: next, clip } = M.addClip(project, {
          mediaId: media.id,
          trackId: track.id,
          start: cursor,
          inSec,
          outSec,
        });
        project = next;
        if (!firstClipId) firstClipId = clip.id;
        cursor = Math.round((cursor + (outSec - inSec)) * 100) / 100;
      }
      // Land slightly inside the first clip so the preview shows a real frame
      // instead of a black fade-in at exactly 0.
      put(project, {
        selectedClipId: firstClipId,
        playhead: Math.min(0.15, Math.max(0, cursor - 0.01)),
        seekEpoch: get().seekEpoch + 1,
      });
      get().showToast(`已应用到时间线：${target.segments.length} 段 / ${cursor}s`, 'success');
      return target.segments.length;
    },

    clearRoughCut() {
      set({ analysisResult: null, roughcutPlan: null, analysisProgress: null });
    },
  };
});

export const selectDuration = (s: State) => M.projectDuration(s.project);

