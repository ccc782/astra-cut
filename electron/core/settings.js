import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { randomBytes } from 'node:crypto';

export const DEFAULT_SETTINGS = {
  ffmpegPath: '',
  ffprobePath: '',
  agentPort: 39217,
  agentToken: '',
  llm: {
    baseUrl: 'https://api.openai.com/v1',
    apiKey: '',
    model: 'gpt-4o-mini',
  },
  // Round-2 analysis stack. Deliberately separate from the chat model: ASR and
  // rough-cut ranking are batch jobs and may point at a local Ollama instance.
  analysis: {
    pythonPath: '',
    asrModel: 'small',
    language: '',
    device: 'cpu',
    computeType: 'int8',
    sceneThreshold: 32,
    minSceneSec: 0.6,
    silenceDb: -32,
    minSilenceSec: 0.45,
    minClipSec: 3.2,
    maxClipSec: 12,
    maxCandidates: 120,
    judgeCandidates: 28,
    judge: {
      provider: 'ollama',
      baseUrl: 'http://127.0.0.1:11434/v1',
      apiKey: '',
      model: 'qwen2.5:3b',
    },
  },
  // Reserved integration point for a MAGPIE gateway. When enabled it takes
  // precedence over `llm`; env vars MAGPIE_BASE_URL / MAGPIE_API_KEY /
  // MAGPIE_MODEL also work without writing anything to disk.
  magpie: {
    enabled: false,
    baseUrl: '',
    apiKey: '',
    model: '',
  },
};

const merge = (base, patch) => ({
  ...base,
  ...patch,
  llm: { ...base.llm, ...(patch?.llm || {}) },
  analysis: {
    ...base.analysis,
    ...(patch?.analysis || {}),
    judge: { ...base.analysis.judge, ...(patch?.analysis?.judge || {}) },
  },
  magpie: { ...base.magpie, ...(patch?.magpie || {}) },
});

export function settingsPath(userDataDir) {
  return path.join(userDataDir, 'settings.json');
}

export function loadSettings(userDataDir) {
  mkdirSync(userDataDir, { recursive: true });
  const file = settingsPath(userDataDir);
  let stored = {};
  if (existsSync(file)) {
    try {
      stored = JSON.parse(readFileSync(file, 'utf8'));
    } catch {
      stored = {};
    }
  }
  const settings = merge(DEFAULT_SETTINGS, stored);
  if (!settings.agentToken) {
    settings.agentToken = randomBytes(16).toString('hex');
    saveSettings(userDataDir, settings);
  }
  return settings;
}

export function saveSettings(userDataDir, settings) {
  mkdirSync(userDataDir, { recursive: true });
  const file = settingsPath(userDataDir);
  const tmp = `${file}.tmp`;
  writeFileSync(tmp, JSON.stringify(settings, null, 2), 'utf8');
  renameSync(tmp, file);
  return settings;
}

export function publicSettings(settings) {
  const masked = (key) => (key ? `${key.slice(0, 4)}****${key.slice(-4)}` : '');
  return {
    ...settings,
    llm: { ...settings.llm, apiKey: masked(settings.llm.apiKey) },
    analysis: {
      ...settings.analysis,
      judge: { ...settings.analysis.judge, apiKey: masked(settings.analysis.judge.apiKey) },
    },
    magpie: { ...settings.magpie, apiKey: masked(settings.magpie.apiKey) },
    llmKeySet: Boolean(settings.llm.apiKey),
    analysisJudgeKeySet: Boolean(settings.analysis.judge.apiKey),
    magpieKeySet: Boolean(settings.magpie.apiKey),
  };
}

export function resolveLlmConfig(settings) {
  const env = process.env;
  if (env.MAGPIE_BASE_URL || env.MAGPIE_API_KEY) {
    return {
      baseUrl: env.MAGPIE_BASE_URL || settings.magpie.baseUrl,
      apiKey: env.MAGPIE_API_KEY || settings.magpie.apiKey,
      model: env.MAGPIE_MODEL || settings.magpie.model || 'magpie',
      source: 'magpie-env',
    };
  }
  if (settings.magpie.enabled && settings.magpie.baseUrl) {
    return {
      baseUrl: settings.magpie.baseUrl,
      apiKey: settings.magpie.apiKey,
      model: settings.magpie.model || 'magpie',
      source: 'magpie',
    };
  }
  return { ...settings.llm, source: 'llm' };
}
