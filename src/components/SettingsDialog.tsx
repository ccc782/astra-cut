import { useEffect, useState } from 'react';
import { api } from '../api';
import { notifyError, useStore } from '../store';
import type { AppSettings } from '../types';

export function SettingsDialog() {
  const setOpen = useStore((s) => s.setSettingsOpen);
  const showToast = useStore((s) => s.showToast);
  const [settings, setSettings] = useState<AppSettings | null>(null);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    api.getSettings().then(setSettings).catch(notifyError);
  }, []);

  if (!settings) return null;

  const update = (fn: (draft: AppSettings) => void) => {
    const draft = structuredClone(settings);
    fn(draft);
    setSettings(draft);
  };

  const save = async () => {
    setSaving(true);
    try {
      const next = await api.saveSettings({
        ffmpegPath: settings.ffmpegPath,
        ffprobePath: settings.ffprobePath,
        llm: settings.llm,
        analysis: settings.analysis,
        magpie: settings.magpie,
      });
      setSettings(next);
      showToast('设置已保存', 'success');
      setOpen(false);
    } catch (err) {
      notifyError(err);
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="modal-mask" onPointerDown={(e) => e.target === e.currentTarget && setOpen(false)}>
      <div className="modal">
        <div className="modal-head">
          <h2>设置</h2>
          <button className="icon-btn" onClick={() => setOpen(false)}>×</button>
        </div>
        <div className="modal-body">
          <section>
            <h3>模型接口</h3>
            <p className="hint">OpenAI 兼容的 /chat/completions。Key 只保存在本机 userData/settings.json。</p>
            <label className="field">
              <span>Base URL</span>
              <input
                value={settings.llm.baseUrl}
                onChange={(e) => update((d) => { d.llm.baseUrl = e.target.value; })}
                placeholder="https://api.openai.com/v1"
              />
            </label>
            <label className="field">
              <span>API Key</span>
              <input
                type="password"
                value={settings.llm.apiKey.includes('****') ? '' : settings.llm.apiKey}
                onChange={(e) => update((d) => { d.llm.apiKey = e.target.value; })}
                placeholder={settings.llmKeySet ? '已保存，留空保持不变' : 'sk-...'}
              />
            </label>
            <label className="field">
              <span>模型</span>
              <input
                value={settings.llm.model}
                onChange={(e) => update((d) => { d.llm.model = e.target.value; })}
                placeholder="gpt-4o-mini"
              />
            </label>
          </section>

          <section>
            <h3>AI 分析与粗剪</h3>
            <p className="hint">
              转写走后端 faster-whisper；片段取舍走 OpenAI 兼容接口。本地 Ollama 可填
              http://127.0.0.1:11434/v1，Key 留空。选“关闭”则只用规则评分。
            </p>
            <label className="field">
              <span>语音转写模型</span>
              <input
                value={settings.analysis.asrModel}
                onChange={(e) => update((d) => { d.analysis.asrModel = e.target.value; })}
                placeholder="small / medium / large-v3"
              />
            </label>
            <label className="field">
              <span>片段评分方式</span>
              <select
                value={settings.analysis.judge.provider}
                onChange={(e) => update((d) => { d.analysis.judge.provider = e.target.value; })}
              >
                <option value="ollama">本地 Ollama / 兼容接口</option>
                <option value="openai">云端 OpenAI 兼容接口</option>
                <option value="off">关闭（仅规则评分）</option>
              </select>
            </label>
            <label className="field">
              <span>评分 Base URL</span>
              <input
                value={settings.analysis.judge.baseUrl}
                onChange={(e) => update((d) => { d.analysis.judge.baseUrl = e.target.value; })}
                placeholder="http://127.0.0.1:11434/v1"
              />
            </label>
            <label className="field">
              <span>评分 API Key</span>
              <input
                type="password"
                value={settings.analysis.judge.apiKey.includes('****') ? '' : settings.analysis.judge.apiKey}
                onChange={(e) => update((d) => { d.analysis.judge.apiKey = e.target.value; })}
                placeholder={settings.analysisJudgeKeySet ? '已保存，留空保持不变' : '本地模型留空'}
              />
            </label>
            <label className="field">
              <span>评分模型</span>
              <input
                value={settings.analysis.judge.model}
                onChange={(e) => update((d) => { d.analysis.judge.model = e.target.value; })}
                placeholder="qwen2.5:3b"
              />
            </label>
          </section>

          <section>
            <h3>MAGPIE 网关（预留）</h3>
            <label className="check">
              <input
                type="checkbox"
                checked={settings.magpie.enabled}
                onChange={(e) => update((d) => { d.magpie.enabled = e.target.checked; })}
              />
              <span>启用后优先使用 MAGPIE 配置；也支持 MAGPIE_BASE_URL / MAGPIE_API_KEY / MAGPIE_MODEL 环境变量</span>
            </label>
            <label className="field">
              <span>Base URL</span>
              <input
                value={settings.magpie.baseUrl}
                onChange={(e) => update((d) => { d.magpie.baseUrl = e.target.value; })}
                placeholder="https://your-magpie-gateway/v1"
              />
            </label>
            <label className="field">
              <span>API Key</span>
              <input
                type="password"
                value={settings.magpie.apiKey.includes('****') ? '' : settings.magpie.apiKey}
                onChange={(e) => update((d) => { d.magpie.apiKey = e.target.value; })}
                placeholder={settings.magpieKeySet ? '已保存，留空保持不变' : ''}
              />
            </label>
            <label className="field">
              <span>模型</span>
              <input
                value={settings.magpie.model}
                onChange={(e) => update((d) => { d.magpie.model = e.target.value; })}
                placeholder="magpie"
              />
            </label>
          </section>

          <section>
            <h3>媒体引擎</h3>
            <label className="field">
              <span>ffmpeg 路径</span>
              <input
                value={settings.ffmpegPath}
                onChange={(e) => update((d) => { d.ffmpegPath = e.target.value; })}
                placeholder="留空使用 PATH，例如 D:/ffmpeg/bin/ffmpeg.exe"
              />
            </label>
            <label className="field">
              <span>ffprobe 路径</span>
              <input
                value={settings.ffprobePath}
                onChange={(e) => update((d) => { d.ffprobePath = e.target.value; })}
                placeholder="留空使用 PATH，例如 D:/ffmpeg/bin/ffprobe.exe"
              />
            </label>
          </section>

          <section>
            <h3>Agent 工具口</h3>
            <p className="hint">
              本地 HTTP 服务，只监听 127.0.0.1:{settings.agentPort}。请求头需带 x-agent-token。
            </p>
            <label className="field">
              <span>Token</span>
              <input readOnly value={settings.agentToken} onFocus={(e) => e.currentTarget.select()} />
            </label>
          </section>
        </div>
        <div className="modal-foot">
          <button className="btn ghost" onClick={() => setOpen(false)}>取消</button>
          <button className="btn primary" disabled={saving} onClick={save}>
            {saving ? '保存中…' : '保存设置'}
          </button>
        </div>
      </div>
    </div>
  );
}

