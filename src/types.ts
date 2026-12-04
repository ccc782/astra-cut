export type { Project, MediaAsset, Clip, Track } from '../shared/model.js';

export interface ExportProgress {
  percent: number;
  seconds: number;
  total: number;
}

export interface AnalysisProgress {
  phase: string;
  percent: number;
  message?: string;
  detail?: unknown;
}

export interface AnalysisSummary {
  key: string;
  cached: boolean;
  probe: {
    duration: number;
    width: number;
    height: number;
    fps: number;
    hasAudio: boolean;
    hasVideo: boolean;
  };
  engines: Record<string, { engine?: string; model?: string | null; version?: string | null; count?: number; error?: string | null }>;
  language: string | null;
  segmentCount: number;
  wordCount: number;
  sceneCount: number;
  silenceCount: number;
  transcript: string;
}

export interface RoughCutSegment {
  index: number;
  sourceStart: number;
  sourceEnd: number;
  duration: number;
  timelineStart: number;
  text: string;
  score: number;
  reason: string;
  ruleScore: number;
}

export interface RoughCutPlan {
  version: number;
  id: string;
  createdAt: string;
  mediaPath: string;
  mediaName: string;
  mediaDuration: number;
  targetSeconds: number;
  title: string;
  summary: string;
  outputDuration: number;
  engine: Record<string, unknown>;
  stats: { candidates: number; picked: number; coverage: number };
  segments: RoughCutSegment[];
  mode?: string;
  cached?: boolean;
  judgeError?: string | null;
}

export interface AnalysisResult {
  analysis: AnalysisSummary;
  plan: RoughCutPlan;
}

export interface AgentInfo {
  running: boolean;
  port: number;
  token: string;
  url: string;
  tools: string[];
}

export interface AppInfo {
  version: string;
  platform: string;
  userData: string;
  agent: AgentInfo;
}

export interface LlmSettings {
  baseUrl: string;
  apiKey: string;
  model: string;
}

export interface MagpieSettings {
  enabled: boolean;
  baseUrl: string;
  apiKey: string;
  model: string;
}

export interface AnalysisJudgeSettings {
  provider: string;
  baseUrl: string;
  apiKey: string;
  model: string;
}

export interface AnalysisSettings {
  pythonPath: string;
  asrModel: string;
  language: string;
  device: string;
  computeType: string;
  sceneThreshold: number;
  minSceneSec: number;
  silenceDb: number;
  minSilenceSec: number;
  minClipSec: number;
  maxClipSec: number;
  maxCandidates: number;
  judgeCandidates: number;
  judge: AnalysisJudgeSettings;
}

export interface AppSettings {
  ffmpegPath: string;
  ffprobePath: string;
  agentPort: number;
  agentToken: string;
  llm: LlmSettings;
  analysis: AnalysisSettings;
  magpie: MagpieSettings;
  llmKeySet?: boolean;
  analysisJudgeKeySet?: boolean;
  magpieKeySet?: boolean;
}

export interface Api {
  info(): Promise<AppInfo>;
  getSettings(): Promise<AppSettings>;
  saveSettings(patch: Partial<AppSettings>): Promise<AppSettings>;
  openProject(): Promise<{ path: string; project: import('../shared/model.js').Project } | null>;
  openProjectPath(path: string): Promise<{ path: string; project: import('../shared/model.js').Project }>;
  saveProject(payload: { project: unknown; path?: string | null; fromAgent?: boolean }): Promise<string | null>;
  importMediaDialog(): Promise<{ assets: import('../shared/model.js').MediaAsset[]; errors: { file: string; error: string }[] }>;
  importMediaPaths(paths: string[]): Promise<{ assets: import('../shared/model.js').MediaAsset[]; errors: { file: string; error: string }[] }>;
  exportProject(payload: { project: unknown; path?: string | null; fromAgent?: boolean }): Promise<{ path: string; total: number; clips: number } | null>;
  llmChat(payload: { messages: unknown[]; tools?: unknown[] }): Promise<{ data: any; provider: { baseUrl: string; model: string; source: string } }>;
  analyzeMedia(payload: { mediaPath: string; targetSeconds?: number; force?: boolean }): Promise<AnalysisResult>;
  onAnalysisProgress(handler: (payload: AnalysisProgress) => void): () => void;
  reveal(target: string): Promise<void>;
  openExternal(url: string): Promise<void>;
  setTitle(title: string): void;
  onAgentRequest(handler: (payload: { id: number; name: string; args: any }) => void): () => void;
  agentRespond(id: number, result: unknown, error?: string): void;
  onExportProgress(handler: (payload: ExportProgress) => void): () => void;
}

declare global {
  interface Window {
    api: Api;
  }
}
