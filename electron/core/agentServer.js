import http from 'node:http';

const MAX_BODY = 2 * 1024 * 1024;

function send(res, status, payload) {
  const body = JSON.stringify(payload);
  res.writeHead(status, {
    'content-type': 'application/json; charset=utf-8',
    'content-length': Buffer.byteLength(body),
    'access-control-allow-origin': 'http://127.0.0.1',
    'access-control-allow-headers': 'content-type, x-agent-token',
  });
  res.end(body);
}

/**
 * Local tool endpoint for external agents. Requests are forwarded to the
 * renderer, which owns the live project and applies the same store actions the
 * UI uses. No model calls happen here.
 */
export function createAgentServer({ token, dispatch, toolNames }) {
  const server = http.createServer((req, res) => {
    if (req.method === 'OPTIONS') {
      send(res, 204, {});
      return;
    }
    if (req.method === 'GET' && req.url === '/health') {
      send(res, 200, { ok: true, app: 'AstraCut', tools: toolNames.length });
      return;
    }
    if (req.method === 'GET' && req.url === '/tools') {
      if (req.headers['x-agent-token'] !== token) {
        send(res, 401, { ok: false, error: 'bad token' });
        return;
      }
      send(res, 200, { ok: true, tools: toolNames });
      return;
    }
    if (req.method !== 'POST' || req.url !== '/tool') {
      send(res, 404, { ok: false, error: 'not found' });
      return;
    }
    if (req.headers['x-agent-token'] !== token) {
      send(res, 401, { ok: false, error: 'bad token' });
      return;
    }
    let size = 0;
    const chunks = [];
    req.on('data', (chunk) => {
      size += chunk.length;
      if (size > MAX_BODY) {
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', async () => {
      try {
        const body = JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}');
        if (!body.name) throw new Error('missing tool name');
        const result = await dispatch(body.name, body.args || {});
        send(res, 200, { ok: true, result });
      } catch (err) {
        send(res, 400, { ok: false, error: err?.message || String(err) });
      }
    });
  });
  server.on('error', () => {});
  return server;
}
