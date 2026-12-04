import { useEffect, useRef, useState } from 'react';
import { api } from '../api';
import { notifyError, useStore } from '../store';
import { executeTool, TOOL_DEFS } from '../tools';
import type { AgentInfo, AppSettings } from '../types';

interface ChatItem {
  id: number;
  role: 'user' | 'assistant' | 'tool' | 'error' | 'note';
  text: string;
  meta?: string;
}

const SYSTEM_PROMPT = `你是 AstraCut 的剪辑 Agent，直接操作真实工程与时间线。
规则：
1. 开始前先调用 project.get 或 timeline.list 了解当前状态。
2. 只用工具执行真实操作，不要声称完成了没有调用工具的事情。
3. 添加片段前先确认素材 id；同轨重叠会失败，需要换时间或换轨。
4. 每次关键修改后用 timeline.list 复查。
5. 最后用中文给出简短结果：用了哪些片段、时间线长度、导出路径（如导出）。
不要编造文件路径、片段 id 或时长。`;

let seq = 0;

export function AgentPanel() {
  const [items, setItems] = useState<ChatItem[]>([
    {
      id: ++seq,
      role: 'note',
      text: '把素材拖入时间线，然后让我“把第 1 段裁到 3 秒并导出”。我会调用真实工具修改工程。',
    },
  ]);
  const [input, setInput] = useState('');
  const [busy, setBusy] = useState(false);
  const [info, setInfo] = useState<AgentInfo | null>(null);
  const [settings, setSettings] = useState<AppSettings | null>(null);
  const [showEndpoint, setShowEndpoint] = useState(false);
  const apiMessages = useRef<any[]>([]);
  const listRef = useRef<HTMLDivElement>(null);
  const setSettingsOpen = useStore((s) => s.setSettingsOpen);

  const load = () => {
    api.info().then((i) => setInfo(i.agent)).catch(() => {});
    api.getSettings().then(setSettings).catch(() => {});
  };

  useEffect(() => {
    load();
  }, []);

  useEffect(() => {
    listRef.current?.scrollTo({ top: listRef.current.scrollHeight, behavior: 'smooth' });
  }, [items, busy]);

  const push = (role: ChatItem['role'], text: string, meta?: string) =>
    setItems((prev) => [...prev, { id: ++seq, role, text, meta }]);

  const send = async () => {
    const text = input.trim();
    if (!text || busy) return;
    setInput('');
    push('user', text);
    if (!apiMessages.current.length) {
      apiMessages.current.push({ role: 'system', content: SYSTEM_PROMPT });
    }
    apiMessages.current.push({ role: 'user', content: text });
    setBusy(true);

    try {
      for (let round = 0; round < 8; round += 1) {
        const { data, provider } = await api.llmChat({
          messages: apiMessages.current,
          tools: TOOL_DEFS,
        });
        const msg = data?.choices?.[0]?.message;
        if (!msg) throw new Error('模型返回为空');

        if (msg.tool_calls?.length) {
          apiMessages.current.push(msg);
          if (msg.content) push('assistant', String(msg.content));
          for (const call of msg.tool_calls) {
            const name = call.function?.name || 'unknown';
            let args: any = {};
            try {
              args = JSON.parse(call.function?.arguments || '{}');
            } catch {
              args = {};
            }
            push('tool', `调用 ${name}`, JSON.stringify(args).slice(0, 300));
            let result: unknown;
            let errorText: string | null = null;
            try {
              result = await executeTool(name, args);
            } catch (err) {
              errorText = err instanceof Error ? err.message : String(err);
              result = { ok: false, error: errorText };
            }
            apiMessages.current.push({
              role: 'tool',
              tool_call_id: call.id,
              content: JSON.stringify(result).slice(0, 20000),
            });
            if (errorText) {
              push('error', `${name} 失败: ${errorText}`);
            } else {
              push('tool', `${name} 完成`, JSON.stringify(result).slice(0, 260));
            }
          }
          continue;
        }

        apiMessages.current.push(msg);
        push('assistant', String(msg.content || '（无内容）'), `${provider.model} · ${provider.source}`);
        break;
      }
    } catch (err) {
      push('error', err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
      load();
    }
  };

  const copy = (text: string) => {
    navigator.clipboard?.writeText(text).then(
      () => push('note', '已复制到剪贴板'),
      () => push('note', text),
    );
  };

  const curl = info
    ? `curl -s ${info.url}/tool -H "content-type: application/json" -H "x-agent-token: ${info.token}" -d '{"name":"timeline.list","args":{}}'`
    : '';

  return (
    <div className="agent-panel">
      <div className="agent-status">
        <span className={`dot ${info?.running ? 'ok' : 'off'}`} />
        <span>{info?.running ? `工具口 ${info.url}` : '工具口未启动'}</span>
        <button className="link-btn" onClick={() => setShowEndpoint((v) => !v)}>
          {showEndpoint ? '收起' : '接入信息'}
        </button>
      </div>

      {showEndpoint && info && (
        <div className="endpoint-box">
          <div className="endpoint-row">
            <span>端口</span>
            <code>{info.port}</code>
          </div>
          <div className="endpoint-row">
            <span>Token</span>
            <code className="ellipsis">{info.token}</code>
            <button className="icon-btn" onClick={() => copy(info.token)}>⧉</button>
          </div>
          <div className="endpoint-row">
            <span>工具</span>
            <code>{info.tools.length} 个</code>
          </div>
          <pre className="curl">{curl}</pre>
          <button className="btn mini" onClick={() => copy(curl)}>复制 curl</button>
        </div>
      )}

      {settings && !settings.llmKeySet && (
        <div className="key-hint">
          <b>未配置模型 Key</b>
          <span>支持 OpenAI 兼容接口，也可启用 MAGPIE 网关。</span>
          <button className="btn mini primary" onClick={() => setSettingsOpen(true)}>
            打开设置
          </button>
        </div>
      )}

      <div className="chat-list" ref={listRef}>
        {items.map((item) => (
          <div key={item.id} className={`chat-item ${item.role}`}>
            <div className="chat-role">
              {item.role === 'user'
                ? '你'
                : item.role === 'assistant'
                  ? 'Agent'
                  : item.role === 'tool'
                    ? '工具'
                    : item.role === 'error'
                      ? '错误'
                      : '提示'}
            </div>
            <div className="chat-text">{item.text}</div>
            {item.meta && <div className="chat-meta">{item.meta}</div>}
          </div>
        ))}
        {busy && (
          <div className="chat-item assistant">
            <div className="chat-role">Agent</div>
            <div className="chat-text typing">正在调用工具…</div>
          </div>
        )}
      </div>

      <div className="chat-input">
        <textarea
          value={input}
          placeholder="例如：把第一段裁到 3 秒，再加一段第二段，导出 MP4"
          rows={3}
          onChange={(e) => setInput(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) {
              e.preventDefault();
              send();
            }
          }}
        />
        <div className="chat-actions">
          <span className="muted">Ctrl+Enter 发送</span>
          <button className="btn primary" disabled={busy} onClick={send}>
            {busy ? '执行中…' : '发送'}
          </button>
        </div>
      </div>
    </div>
  );
}
