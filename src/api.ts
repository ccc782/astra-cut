import type { Api } from './types';

const missing = new Proxy({} as Api, {
  get() {
    throw new Error('Electron API 不可用：请通过 npm run dev 或 npm start 启动桌面端');
  },
});

export const api: Api = typeof window !== 'undefined' && window.api ? window.api : missing;

export const mediaUrl = (filePath: string | null | undefined): string =>
  filePath ? `aive-media://local/${encodeURIComponent(filePath)}` : '';

export const fmtTime = (seconds: number): string => {
  if (!Number.isFinite(seconds) || seconds < 0) seconds = 0;
  const h = Math.floor(seconds / 3600);
  const m = Math.floor((seconds % 3600) / 60);
  const s = Math.floor(seconds % 60);
  const f = Math.floor((seconds - Math.floor(seconds)) * 30);
  const base = `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
  return h > 0 ? `${h}:${base}:${String(f).padStart(2, '0')}` : `${base}:${String(f).padStart(2, '0')}`;
};

export const fmtDuration = (seconds: number): string => {
  if (!Number.isFinite(seconds)) return '0:00';
  const m = Math.floor(seconds / 60);
  const s = Math.floor(seconds % 60);
  return `${m}:${String(s).padStart(2, '0')}`;
};
