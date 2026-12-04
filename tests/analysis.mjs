#!/usr/bin/env node
/**
 * Round-2 integration check for the analysis pipeline, runnable without Electron.
 *
 *   node tests/analysis.mjs "<video path>" [targetSeconds] [--force]
 *
 * Writes test-output/roughcut-plan.json and prints a compact summary.
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { analyzeMedia, planRoughCut } from '../electron/core/analysis/pipeline.js';

const input = process.argv[2];
if (!input) {
  console.error('usage: node tests/analysis.mjs "<video path>" [targetSeconds] [--force]');
  process.exit(2);
}
const targetSeconds = Number(process.argv[3]) || undefined;
const force = process.argv.includes('--force');

const settings = {
  ffmpegPath: process.env.ASTRACUT_FFMPEG || '',
  ffprobePath: process.env.ASTRACUT_FFPROBE || '',
  analysis: {
    pythonPath: '',
    asrModel: process.env.ASTRACUT_ASR_MODEL || 'small',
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
      provider: process.env.ASTRACUT_JUDGE_PROVIDER || 'ollama',
      baseUrl: process.env.ASTRACUT_JUDGE_URL || 'http://127.0.0.1:11434/v1',
      apiKey: process.env.ASTRACUT_JUDGE_KEY || '',
      model: process.env.ASTRACUT_JUDGE_MODEL || 'qwen2.5:3b',
    },
  },
};

const cacheDir = path.resolve('test-output', 'analysis-cache');
mkdirSync(cacheDir, { recursive: true });
const started = Date.now();
const onProgress = (p) => {
  const pct = Number.isFinite(p.percent) ? Math.round(p.percent) : 0;
  process.stdout.write(`\r[${String(pct).padStart(3)}%] ${p.phase.padEnd(8)} ${p.message || ''}          `);
};

try {
  const analysis = await analyzeMedia({ mediaPath: input, settings, cacheDir, onProgress, force });
  const plan = await planRoughCut({
    analysis,
    settings,
    mediaPath: input,
    mediaName: path.basename(input),
    targetSeconds,
    onProgress,
  });
  const out = path.resolve('test-output', 'roughcut-plan.json');
  writeFileSync(out, JSON.stringify({ analysis: { ...analysis, asr: { ...analysis.asr, segments: analysis.asr.segments.length ? '[trimmed]' : [] } }, plan }, null, 2), 'utf8');
  process.stdout.write('\n');
  console.log(`analysis ${analysis.cached ? '(cached)' : ''} ${Math.round((Date.now() - started) / 100) / 10}s`);
  console.log(`asr: ${analysis.asr.segmentCount} segs / ${analysis.asr.wordCount} words / lang=${analysis.asr.language}`);
  console.log(`scenes: ${analysis.scenes.length}, silences: ${analysis.silences.length}`);
  console.log(`plan: "${plan.title}" ${plan.segments.length} segments, ${plan.outputDuration}s, judge=${plan.engine.judge}${plan.judgeError ? ` (error: ${plan.judgeError.slice(0, 80)})` : ''}`);
  for (const s of plan.segments) {
    console.log(`  ${s.sourceStart.toFixed(2)}-${s.sourceEnd.toFixed(2)}  score=${s.score}  ${s.text.slice(0, 42)}`);
  }
  console.log(`wrote ${out}`);
  process.exit(0);
} catch (err) {
  process.stdout.write('\n');
  console.error('ANALYSIS FAILED:', err?.stack || err);
  process.exit(1);
}
