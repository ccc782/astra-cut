export type { Project, MediaAsset, Clip, Track } from '../shared/model.js';

export interface ExportProgress {
  percent: number;
  seconds: number;
  total: number;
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

export interface AppSettings {
  ffmpegPath: string;
  ffprobePath: string;
  agentPort: number;
  agentToken: string;
  llm: LlmSettings;
  magpie: MagpieSettings;
  llmKeySet?: boolean;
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
