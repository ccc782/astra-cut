// Minimal OpenAI-compatible /chat/completions mock used to verify the
// renderer's agent tool loop without a real cloud key.
import http from 'node:http';

const PORT = Number(process.env.MOCK_LLM_PORT || 8899);
let calls = 0;

const json = (res, status, payload) => {
  const body = JSON.stringify(payload);
  res.writeHead(status, { 'content-type': 'application/json', 'content-length': Buffer.byteLength(body) });
  res.end(body);
};

const toolCall = (id, name, args) => ({
  id: 'chatcmpl-mock',
  object: 'chat.completion',
  choices: [
    {
      index: 0,
      message: {
        role: 'assistant',
        content: null,
        tool_calls: [
          { id, type: 'function', function: { name, arguments: JSON.stringify(args) } },
        ],
      },
      finish_reason: 'tool_calls',
    },
  ],
});

const final = (content) => ({
  id: 'chatcmpl-mock',
  object: 'chat.completion',
  choices: [{ index: 0, message: { role: 'assistant', content }, finish_reason: 'stop' }],
});

const server = http.createServer((req, res) => {
  if (req.method === 'GET' && req.url === '/health') {
    json(res, 200, { ok: true, calls });
    return;
  }
  if (req.method !== 'POST' || !req.url.endsWith('/chat/completions')) {
    json(res, 404, { error: 'not found' });
    return;
  }
  const auth = req.headers.authorization || '';
  if (auth !== 'Bearer test-key') {
    json(res, 401, { error: 'bad key' });
    return;
  }
  const chunks = [];
  req.on('data', (c) => chunks.push(c));
  req.on('end', () => {
    calls += 1;
    const body = JSON.parse(Buffer.concat(chunks).toString('utf8'));
    const messages = body.messages || [];
    const toolMessages = messages.filter((m) => m.role === 'tool');
    const last = messages[messages.length - 1];
    console.log(`[mock] call#${calls} last=${last?.role} tools=${toolMessages.length}`);

    if (last?.role === 'user') {
      json(res, 200, toolCall('call_list', 'timeline.list', {}));
      return;
    }
    if (last?.role === 'tool' && toolMessages.length === 1) {
      let snap = {};
      try {
        snap = JSON.parse(last.content);
      } catch {}
      const clip = snap?.tracks?.flatMap((t) => t.clips || [])[0];
      if (!clip) {
        json(res, 200, final('时间线是空的，先导入素材再让我剪。'));
        return;
      }
      const at = Number((clip.start + Math.min(1, clip.duration / 2)).toFixed(2));
      json(res, 200, toolCall('call_split', 'timeline.split_clip', { clipId: clip.clipId, at }));
      return;
    }
    json(res, 200, final('已完成：读取了时间线，并在第一段素材上执行了一次真实分割。'));
  });
});

server.listen(PORT, '127.0.0.1', () => console.log(`mock llm listening on ${PORT}`));
