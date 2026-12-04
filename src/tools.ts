import * as M from '../shared/model.js';
import { api } from './api';
import { useStore } from './store';

const schema = (properties: Record<string, unknown>, required: string[] = []) => ({
  type: 'object',
  properties,
  required,
  additionalProperties: false,
});

export const TOOL_DEFS = [
  {
    type: 'function',
    function: {
      name: 'project.get',
      description: '读取当前工程、轨道、片段、素材与播放头状态',
      parameters: schema({}),
    },
  },
  {
    type: 'function',
    function: {
      name: 'project.create',
      description: '新建空工程',
      parameters: schema(
        {
          name: { type: 'string', description: '工程名' },
          width: { type: 'number' },
          height: { type: 'number' },
          fps: { type: 'number' },
        },
        [],
      ),
    },
  },
  {
    type: 'function',
    function: {
      name: 'project.open',
      description: '按绝对路径打开 .aivep 工程',
      parameters: schema({ path: { type: 'string' } }, ['path']),
    },
  },
  {
    type: 'function',
    function: {
      name: 'project.save',
      description: '保存当前工程到 .aivep 文件',
      parameters: schema({ path: { type: 'string', description: '可选绝对路径' } }),
    },
  },
  {
    type: 'function',
    function: {
      name: 'project.export',
      description: '把真实时间线渲染导出为 MP4',
      parameters: schema({ path: { type: 'string', description: '可选输出绝对路径' } }),
    },
  },
  {
    type: 'function',
    function: {
      name: 'media.import',
      description: '按绝对路径导入本地视频素材并加入素材池',
      parameters: schema({ paths: { type: 'array', items: { type: 'string' } } }, ['paths']),
    },
  },
  {
    type: 'function',
    function: {
      name: 'timeline.add_clip',
      description: '把素材放入时间线轨道；同一轨道不允许重叠',
      parameters: schema(
        {
          mediaId: { type: 'string', description: '素材 id（与 mediaPath 二选一）' },
          mediaPath: { type: 'string', description: '素材绝对路径（与 mediaId 二选一）' },
          trackId: { type: 'string' },
          start: { type: 'number', description: '时间线起点（秒）' },
          inSec: { type: 'number' },
          outSec: { type: 'number' },
        },
        [],
      ),
    },
  },
  {
    type: 'function',
    function: {
      name: 'timeline.add_track',
      description: '新增一条空视频轨或音频轨',
      parameters: schema({ kind: { type: 'string', enum: ['video', 'audio'] } }, ['kind']),
    },
  },
  {
    type: 'function',
    function: {
      name: 'timeline.move_clip',
      description: '移动片段到新的时间线起点或轨道',
      parameters: schema(
        {
          clipId: { type: 'string' },
          start: { type: 'number' },
          trackId: { type: 'string' },
        },
        ['clipId', 'start'],
      ),
    },
  },
  {
    type: 'function',
    function: {
      name: 'timeline.trim_clip',
      description: '裁切片段入点或出点，delta 为正延长、为负缩短',
      parameters: schema(
        {
          clipId: { type: 'string' },
          edge: { type: 'string', enum: ['in', 'out'] },
          delta: { type: 'number' },
        },
        ['clipId', 'edge', 'delta'],
      ),
    },
  },
  {
    type: 'function',
    function: {
      name: 'timeline.split_clip',
      description: '在指定时间点分割片段',
      parameters: schema(
        { clipId: { type: 'string' }, at: { type: 'number' } },
        ['clipId', 'at'],
      ),
    },
  },
  {
    type: 'function',
    function: {
      name: 'timeline.delete_clip',
      description: '删除片段',
      parameters: schema({ clipId: { type: 'string' } }, ['clipId']),
    },
  },
  {
    type: 'function',
    function: {
      name: 'timeline.list',
      description: '列出轨道、片段与素材的当前状态',
      parameters: schema({}),
    },
  },
  {
    type: 'function',
    function: {
      name: 'playhead.set',
      description: '移动播放头',
      parameters: schema({ time: { type: 'number' } }, ['time']),
    },
  },
  {
    type: 'function',
    function: {
      name: 'media.analyze',
      description:
        '对素材跑真实 AI 分析：语音转写（faster-whisper）+ 镜头切点（PySceneDetect）+ 停顿检测，并生成粗剪方案',
      parameters: schema({
        mediaId: { type: 'string', description: '素材 id；不填则用 mediaPath 或当前唯一素材' },
        mediaPath: { type: 'string', description: '素材绝对路径' },
        targetSeconds: { type: 'number', description: '目标成片时长（秒），默认按素材长度估算' },
        force: { type: 'boolean', description: '忽略分析缓存重新跑' },
      }),
    },
  },
  {
    type: 'function',
    function: {
      name: 'roughcut.plan',
      description: '只生成粗剪方案，不改动时间线；返回选中片段、时间戳、评分和理由',
      parameters: schema({
        mediaId: { type: 'string' },
        mediaPath: { type: 'string' },
        targetSeconds: { type: 'number' },
        force: { type: 'boolean' },
      }),
    },
  },
  {
    type: 'function',
    function: {
      name: 'roughcut.apply',
      description: '把粗剪方案真正落到时间线：清空目标视频轨后按方案顺序添加并裁切片段',
      parameters: schema({
        mediaId: { type: 'string' },
        mediaPath: { type: 'string' },
        targetSeconds: { type: 'number' },
        clear: { type: 'boolean', description: '是否先清空目标视频轨，默认 true' },
      }),
    },
  },
];

const clipView = (project: M.Project, clip: M.Clip) => {
  const media = M.findMedia(project, clip.mediaId);
  return {
    clipId: clip.id,
    mediaId: clip.mediaId,
    mediaName: media?.name || '(missing)',
    start: clip.start,
    inSec: clip.inSec,
    outSec: clip.outSec,
    duration: M.clipDuration(clip),
    end: M.clipEnd(clip),
  };
};

const resolveMediaPath = (args: any) => {
  const state = useStore.getState();
  if (args.mediaId) {
    const media = M.findMedia(state.project, args.mediaId);
    if (!media) throw new Error(`素材不存在: ${args.mediaId}`);
    return media.path;
  }
  if (args.mediaPath) return String(args.mediaPath);
  if (state.project.media.length === 1) return state.project.media[0].path;
  throw new Error('请提供 mediaId 或 mediaPath');
};

const planSummary = (plan: any) => ({
  id: plan.id,
  title: plan.title,
  summary: plan.summary,
  mediaName: plan.mediaName,
  mediaDuration: plan.mediaDuration,
  targetSeconds: plan.targetSeconds,
  outputDuration: plan.outputDuration,
  mode: plan.mode,
  cached: Boolean(plan.cached),
  judge: plan.engine?.judge,
  judgeError: plan.judgeError,
  stats: plan.stats,
  segments: plan.segments.map((s: any) => ({
    index: s.index,
    sourceStart: s.sourceStart,
    sourceEnd: s.sourceEnd,
    duration: s.duration,
    timelineStart: s.timelineStart,
    score: s.score,
    reason: s.reason,
    text: s.text.slice(0, 120),
  })),
});

export function timelineSnapshot() {
  const { project, projectPath, playhead, selectedClipId } = useStore.getState();
  return {
    path: projectPath,
    name: project.name,
    width: project.width,
    height: project.height,
    fps: project.fps,
    duration: M.projectDuration(project),
    playhead,
    selectedClipId,
    media: project.media.map((m) => ({
      id: m.id,
      name: m.name,
      path: m.path,
      duration: m.duration,
      hasAudio: m.hasAudio,
      hasVideo: m.hasVideo,
    })),
    tracks: project.tracks.map((t) => ({
      trackId: t.id,
      kind: t.kind,
      name: t.name,
      clips: t.clips.map((c) => clipView(project, c)),
    })),
  };
}

export async function executeTool(name: string, args: any = {}): Promise<unknown> {
  const store = useStore.getState();

  switch (name) {
    case 'project.get':
      return timelineSnapshot();
    case 'project.create': {
      store.newProject(args.name || '未命名项目');
      return timelineSnapshot();
    }
    case 'project.open': {
      if (!args.path) throw new Error('path is required');
      const result = await api.openProjectPath(args.path);
      useStore.getState().loadProject(result.project, result.path);
      return timelineSnapshot();
    }
    case 'project.save': {
      const project = useStore.getState().project;
      const target = args.path || useStore.getState().projectPath || null;
      const saved = await api.saveProject({ project, path: target, fromAgent: true });
      if (saved) useStore.setState({ projectPath: saved, dirty: false });
      return { path: saved };
    }
    case 'project.export': {
      const result = await useStore.getState().exportVideo(args.path || null);
      return result;
    }
    case 'media.import': {
      const paths = Array.isArray(args.paths) ? args.paths : [args.paths].filter(Boolean);
      if (!paths.length) throw new Error('paths is required');
      const assets = await useStore.getState().importPaths(paths);
      return { imported: assets.map((a) => ({ id: a.id, name: a.name, duration: a.duration })) };
    }
    case 'timeline.add_clip': {
      let media: M.MediaAsset | null = null;
      if (args.mediaId) media = M.findMedia(useStore.getState().project, args.mediaId);
      if (!media && args.mediaPath) {
        const assets = await useStore.getState().importPaths([args.mediaPath]);
        media = assets[0];
      }
      if (!media) throw new Error('mediaId or mediaPath is required');
      const project = useStore.getState().project;
      const track = args.trackId
        ? project.tracks.find((t) => t.id === args.trackId)
        : project.tracks.find((t) => t.kind === 'video');
      if (!track) throw new Error('track not found');
      const clip = await useStore.getState().addClip(
        media.id,
        track.id,
        args.start ?? 0,
        false,
      );
      if (args.inSec != null || args.outSec != null) {
        const current = M.findClip(useStore.getState().project, clip.id);
        if (current) {
          if (args.inSec != null) {
            await useStore.getState().trimClip(clip.id, 'in', Number(args.inSec) - current.clip.inSec);
          }
          if (args.outSec != null) {
            const now = M.findClip(useStore.getState().project, clip.id);
            if (now) await useStore.getState().trimClip(clip.id, 'out', Number(args.outSec) - now.clip.outSec);
          }
        }
      }
      const final = M.findClip(useStore.getState().project, clip.id);
      return final ? clipView(useStore.getState().project, final.clip) : clip;
    }
    case 'timeline.add_track': {
      const kind = args.kind === 'audio' ? 'audio' : 'video';
      await useStore.getState().addTrack(kind);
      const tracks = useStore.getState().project.tracks;
      const track = kind === 'video' ? tracks[0] : tracks[tracks.length - 1];
      return { trackId: track.id, name: track.name, kind: track.kind };
    }
    case 'timeline.move_clip': {
      if (!args.clipId) throw new Error('clipId is required');
      await useStore.getState().moveClip(args.clipId, Number(args.start), args.trackId);
      const found = M.findClip(useStore.getState().project, args.clipId);
      return found ? clipView(useStore.getState().project, found.clip) : null;
    }
    case 'timeline.trim_clip': {
      if (!args.clipId) throw new Error('clipId is required');
      await useStore.getState().trimClip(args.clipId, args.edge, Number(args.delta));
      const found = M.findClip(useStore.getState().project, args.clipId);
      return found ? clipView(useStore.getState().project, found.clip) : null;
    }
    case 'timeline.split_clip': {
      if (!args.clipId) throw new Error('clipId is required');
      await useStore.getState().splitClipAt(args.clipId, Number(args.at));
      return { ok: true };
    }
    case 'timeline.delete_clip': {
      if (!args.clipId) throw new Error('clipId is required');
      await useStore.getState().deleteClip(args.clipId);
      return { deleted: args.clipId };
    }
    case 'timeline.list':
      return timelineSnapshot();
    case 'playhead.set': {
      useStore.getState().seek(Number(args.time) || 0);
      return { playhead: useStore.getState().playhead };
    }
    case 'media.analyze': {
      const mediaPath = resolveMediaPath(args);
      const result = await useStore.getState().runAnalysis(
        mediaPath,
        args.targetSeconds ? Number(args.targetSeconds) : undefined,
        Boolean(args.force),
      );
      return { analysis: result.analysis, plan: planSummary(result.plan) };
    }
    case 'roughcut.plan': {
      const mediaPath = resolveMediaPath(args);
      const result = await useStore.getState().runAnalysis(
        mediaPath,
        args.targetSeconds ? Number(args.targetSeconds) : undefined,
        Boolean(args.force),
      );
      return planSummary(result.plan);
    }
    case 'roughcut.apply': {
      const mediaPath = resolveMediaPath(args);
      const state = useStore.getState();
      let plan = state.roughcutPlan;
      if (!plan || plan.mediaPath !== mediaPath || args.targetSeconds) {
        const result = await state.runAnalysis(
          mediaPath,
          args.targetSeconds ? Number(args.targetSeconds) : undefined,
          Boolean(args.force),
        );
        plan = result.plan;
      }
      const count = await useStore.getState().applyRoughCut(plan, { clear: args.clear !== false });
      return { applied: count, timeline: timelineSnapshot() };
    }
    default:
      throw new Error(`unknown tool: ${name}`);
  }
}
