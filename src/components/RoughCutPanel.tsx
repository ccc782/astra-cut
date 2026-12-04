import { useEffect, useMemo, useState } from 'react';
import { fmtDuration } from '../api';
import { notifyError, useStore } from '../store';
import type { RoughCutPlan } from '../types';

const engineLabel = (plan: RoughCutPlan) => {
  const asr = plan.engine?.asr as any;
  const judge = String(plan.engine?.judge || 'rules');
  const scenes = plan.engine?.scenes as any;
  return [
    asr?.model ? `ASR ${asr.model}` : 'ASR —',
    scenes?.version ? `镜头 PySceneDetect ${scenes.version}` : '镜头 —',
    `评估 ${judge}`,
  ].join(' · ');
};

export function RoughCutPanel() {
  const media = useStore((s) => s.project.media);
  const running = useStore((s) => s.analysisRunning);
  const progress = useStore((s) => s.analysisProgress);
  const plan = useStore((s) => s.roughcutPlan);
  const [mediaId, setMediaId] = useState<string>('');
  const [target, setTarget] = useState<string>('');
  const [excluded, setExcluded] = useState<Set<number>>(new Set());

  useEffect(() => {
    if (!mediaId && media.length) setMediaId(media[0].id);
  }, [media, mediaId]);

  useEffect(() => {
    setExcluded(new Set());
  }, [plan?.id]);

  const selected = useMemo(() => (plan ? plan.segments.filter((s) => !excluded.has(s.index)) : []), [plan, excluded]);
  const total = useMemo(() => selected.reduce((sum, s) => sum + s.duration, 0), [selected]);

  const start = async (force = false) => {
    const asset = media.find((m) => m.id === mediaId);
    if (!asset) {
      notifyError(new Error('先在素材池里导入并选择一个视频'));
      return;
    }
    try {
      const targetSeconds = target.trim() ? Number(target) : undefined;
      await useStore.getState().runAnalysis(asset.path, targetSeconds, force);
    } catch (err) {
      notifyError(err);
    }
  };

  const apply = async () => {
    if (!plan) return;
    const filtered: RoughCutPlan = {
      ...plan,
      segments: selected.map((s, i) => ({ ...s, index: i, timelineStart: 0 })),
      outputDuration: Math.round(total * 100) / 100,
    };
    let cursor = 0;
    filtered.segments = filtered.segments.map((s) => {
      const next = { ...s, timelineStart: Math.round(cursor * 100) / 100 };
      cursor += s.duration;
      return next;
    });
    try {
      await useStore.getState().applyRoughCut(filtered, { clear: true });
    } catch (err) {
      notifyError(err);
    }
  };

  return (
    <div className="roughcut">
      <div className="rc-head">
        <b>AI 粗剪</b>
        <span>转写 → 选段 → 真实时间线</span>
      </div>

      <label className="rc-field">
        <span>素材</span>
        <select value={mediaId} onChange={(e) => setMediaId(e.target.value)} disabled={running}>
          {media.length === 0 && <option value="">先导入视频</option>}
          {media.map((m) => (
            <option key={m.id} value={m.id}>
              {m.name} · {fmtDuration(m.duration)}
            </option>
          ))}
        </select>
      </label>

      <label className="rc-field">
        <span>目标时长</span>
        <input
          value={target}
          onChange={(e) => setTarget(e.target.value.replace(/[^\d.]/g, ''))}
          placeholder="留空自动"
          disabled={running}
        />
      </label>

      <div className="rc-actions">
        <button className="primary-btn" disabled={running || !media.length} onClick={() => start(false)}>
          {running ? '分析中…' : plan ? '重新生成' : '分析并生成方案'}
        </button>
        {plan && (
          <button className="ghost-btn" disabled={running} onClick={() => start(true)}>
            忽略缓存重跑
          </button>
        )}
      </div>

      {running && progress && (
        <div className="rc-progress">
          <div className="rc-bar">
            <i style={{ width: `${Math.max(2, Math.min(100, progress.percent))}%` }} />
          </div>
          <div className="rc-progress-text">
            {progress.phase} · {Math.round(progress.percent)}% · {progress.message}
          </div>
        </div>
      )}

      {plan && !running && (
        <>
          <div className="rc-summary">
            <div className="rc-title">{plan.title}</div>
            <div className="rc-sub">{plan.summary}</div>
            <div className="rc-meta">
              {engineLabel(plan)}
              {plan.cached ? ' · 缓存命中' : ''}
              {plan.mode && plan.mode !== 'speech' ? ` · ${plan.mode} 模式` : ''}
            </div>
          </div>

          <div className="rc-segments">
            {plan.segments.map((seg) => (
              <label key={seg.index} className={`rc-seg ${excluded.has(seg.index) ? 'off' : ''}`}>
                <input
                  type="checkbox"
                  checked={!excluded.has(seg.index)}
                  onChange={(e) => {
                    const next = new Set(excluded);
                    if (e.target.checked) next.delete(seg.index);
                    else next.add(seg.index);
                    setExcluded(next);
                  }}
                />
                <div className="rc-seg-body">
                  <div className="rc-seg-top">
                    <span className="rc-time">
                      {seg.sourceStart.toFixed(1)}–{seg.sourceEnd.toFixed(1)}s
                    </span>
                    <span className="rc-score">评分 {seg.score}</span>
                  </div>
                  <div className="rc-text">{seg.text}</div>
                  <div className="rc-reason">{seg.reason}</div>
                </div>
              </label>
            ))}
          </div>

          <div className="rc-apply">
            <span>
              已选 {selected.length}/{plan.segments.length} 段 · {fmtDuration(total)}
            </span>
            <button className="primary-btn" disabled={!selected.length} onClick={apply}>
              应用到时间线
            </button>
          </div>
        </>
      )}
    </div>
  );
}
