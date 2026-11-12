import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createServer, request } from 'node:http';
import { once } from 'node:events';
import { WebSocket, WebSocketServer } from 'ws';
import { createPocketProxy } from '../lib/proxy.mjs';

const publicHost = 'pocket.example.com';
const pin = 'pocket-test-123';

function send(port, path, { method = 'GET', headers = {}, body = '' } = {}) {
  return new Promise((resolve, reject) => {
    const req = request({
      host: '127.0.0.1', port, path, method,
      headers: { host: publicHost, accept: 'application/json', ...headers },
      signal: AbortSignal.timeout(3000),
    }, (res) => {
      const chunks = [];
      res.on('data', chunk => chunks.push(chunk));
      res.on('end', () => resolve({ status: res.statusCode, headers: res.headers, body: Buffer.concat(chunks).toString() }));
      res.on('error', reject);
    });
    req.on('error', reject);
    req.end(body);
  });
}

async function fixture(t) {
  const seen = [];
  const upstream = createServer(async (req, res) => {
    let body = '';
    for await (const chunk of req) body += chunk;
    seen.push({ path: req.url, method: req.method, body });
    res.writeHead(req.url.startsWith('/remote/api/') ? 405 : 200, { 'content-type': 'application/json' });
    res.end(JSON.stringify(seen.at(-1)));
  });
  const wss = new WebSocketServer({ noServer: true });
  upstream.on('upgrade', (req, socket, head) => {
    seen.push({ path: req.url, method: req.method });
    if (req.url !== '/api/remote.mux?channel=test%2Fone') {
      socket.end('HTTP/1.1 405 Method Not Allowed\r\nConnection: close\r\n\r\n');
      return;
    }
    wss.handleUpgrade(req, socket, head, ws => ws.on('message', data => ws.send(data)));
  });
  await new Promise(resolve => upstream.listen(0, '127.0.0.1', resolve));
  const proxy = await createPocketProxy({
    port: 0, host: '127.0.0.1',
    upstream: { host: '127.0.0.1', port: upstream.address().port },
    auth: { getToken: () => pin, isProtected: () => true },
  });
  t.after(async () => {
    for (const ws of wss.clients) ws.terminate();
    await proxy.close();
    await new Promise(resolve => wss.close(resolve));
    await new Promise(resolve => upstream.close(resolve));
  });
  const login = await send(proxy.port, '/pocket-login', {
    method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ token: pin }).toString(),
  });
  assert.equal(login.status, 302);
  return { proxy, seen, cookie: login.headers['set-cookie'][0].split(';')[0] };
}

test('公网插件初始化：remote API 在认证后转发到 Host，保留 POST 和 query', async (t) => {
  const { proxy, seen, cookie } = await fixture(t);
  const path = '/remote/api/cotTranslation/limits?cursor=a%2Fb&lang=zh-CN';
  const body = JSON.stringify({ args: [] });
  assert.equal((await send(proxy.port, path, { method: 'POST', body })).status, 401);
  assert.equal(seen.length, 0, '未登录请求不触达上游');
  const response = await send(proxy.port, path, {
    method: 'POST', body, headers: { cookie, 'content-type': 'application/json' },
  });
  assert.equal(response.status, 200);
  assert.deepEqual(JSON.parse(response.body), {
    path: '/api/cotTranslation/limits?cursor=a%2Fb&lang=zh-CN', method: 'POST', body,
  });
});

test('公网侧栏设置使用同一个 Host API 路径兼容规则', async (t) => {
  const { proxy, cookie } = await fixture(t);
  const response = await send(proxy.port, '/remote/sidebar/api/settings.get', {
    method: 'POST', headers: { cookie }, body: '{}',
  });
  assert.equal(response.status, 200);
  assert.deepEqual(JSON.parse(response.body), {
    path: '/sidebar/api/settings.get', method: 'POST', body: '{}',
  });
});

test('路径兼容不改动普通 API、其他 remote 路由和 query 内的 URL', async (t) => {
  const { proxy, cookie } = await fixture(t);
  for (const path of [
    '/api/session/list?next=%2Fremote%2Fapi%2Fsession',
    '/remote/settings?next=/remote/api/session/list',
    '/remote/apiary/list',
  ]) {
    const response = await send(proxy.port, path, { headers: { cookie } });
    assert.equal(response.status, 200);
    assert.equal(JSON.parse(response.body).path, path);
  }
});

test('公网 remote WebSocket：保留认证并连接 Host 流式通道', async (t) => {
  const { proxy, seen, cookie } = await fixture(t);
  const path = '/remote/api/remote.mux?channel=test%2Fone';
  const denied = await send(proxy.port, path, { headers: {
    connection: 'Upgrade', upgrade: 'websocket',
    'sec-websocket-version': '13', 'sec-websocket-key': 'dGhlIHNhbXBsZSBub25jZQ==',
  } });
  assert.equal(denied.status, 401);
  assert.equal(seen.length, 0, '未登录 upgrade 不触达上游');
  const ws = new WebSocket('ws://127.0.0.1:' + proxy.port + path, {
    headers: { host: publicHost, cookie },
  });
  t.after(() => ws.terminate());
  await once(ws, 'open');
  const reply = once(ws, 'message');
  ws.send('stream-ready');
  assert.equal(String((await reply)[0]), 'stream-ready');
  assert.deepEqual(seen, [{ path: '/api/remote.mux?channel=test%2Fone', method: 'GET' }]);
  const closed = once(ws, 'close');
  ws.close();
  await closed;
});
