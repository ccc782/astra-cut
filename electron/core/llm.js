import { resolveLlmConfig } from './settings.js';

export async function chatCompletion(settings, { messages, tools, temperature = 0.2 } = {}) {
  const cfg = resolveLlmConfig(settings);
  if (!cfg.baseUrl) throw new Error('未配置模型接口地址，请在设置里填写');
  if (!cfg.apiKey) throw new Error('未配置模型 API Key，请在设置里填写');
  const url = `${cfg.baseUrl.replace(/\/+$/, '')}/chat/completions`;
  const body = {
    model: cfg.model,
    messages,
    temperature,
    stream: false,
  };
  if (tools?.length) {
    body.tools = tools;
    body.tool_choice = 'auto';
  }
  const res = await fetch(url, {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      authorization: `Bearer ${cfg.apiKey}`,
    },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(180_000),
  });
  const text = await res.text();
  if (!res.ok) {
    throw new Error(`模型接口 ${res.status}: ${text.slice(0, 800)}`);
  }
  let data;
  try {
    data = JSON.parse(text);
  } catch {
    throw new Error(`模型返回不是 JSON: ${text.slice(0, 300)}`);
  }
  return { data, provider: { baseUrl: cfg.baseUrl, model: cfg.model, source: cfg.source } };
}
