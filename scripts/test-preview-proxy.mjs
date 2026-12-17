import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { setTimeout as delay } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';

const caddyfile = fileURLToPath(new URL('../deploy/preview.Caddyfile', import.meta.url));
const caddy = process.env.CADDY_BIN || 'caddy';
const localhost = '127.0.0.1';

async function listen(server) {
  const ready = once(server, 'listening');
  server.listen(0, localhost);
  await ready;
  return server.address().port;
}

async function availablePort() {
  const server = createServer();
  const port = await listen(server);
  await new Promise((resolve, reject) =>
    server.close((error) => (error ? reject(error) : resolve()))
  );
  return port;
}

async function waitForCaddy(request, child, readLog) {
  for (let attempt = 0; attempt < 40; attempt += 1) {
    if (child.exitCode !== null || child.signalCode !== null) break;
    try {
      await (await request('/demo/')).arrayBuffer();
      return;
    } catch {
      await delay(50);
    }
  }
  assert.fail(`Caddy 本地预览未启动\n${readLog()}`);
}

test('公开工作台代理、API 转发与内部路由隔离', { timeout: 15000 }, async (t) => {
  const root = await mkdtemp(join(tmpdir(), 'qf-preview-proxy-'));
  const webRoot = join(root, 'web');
  const demoRoot = join(root, 'public');
  const demoDir = join(demoRoot, 'demo');
  const receivedPaths = [];
  const api = createServer(async (req, res) => {
    receivedPaths.push(req.url);
    const chunks = [];
    for await (const chunk of req) chunks.push(chunk);
    const body = Buffer.concat(chunks).toString();
    res.writeHead(req.url === '/api/no-such-route' ? 404 : 200, {
      'Content-Type': 'application/json',
    });
    res.end(JSON.stringify({ path: req.url, method: req.method, body }));
  });
  let proxy;
  t.after(async () => {
    try {
      if (proxy?.pid && proxy.exitCode === null && proxy.signalCode === null) {
        const exited = once(proxy, 'exit');
        proxy.kill();
        await exited;
      }
    } finally {
      api.closeAllConnections();
      if (api.listening) await new Promise((resolve) => api.close(resolve));
      await rm(root, { recursive: true, force: true });
    }
  });

  await Promise.all([mkdir(webRoot), mkdir(demoDir, { recursive: true })]);
  await Promise.all([
    writeFile(join(webRoot, 'index.html'), '<title>QuantForge 工作台</title>'),
    writeFile(join(demoDir, 'index.html'), '<title>QuantForge 公开演示</title>'),
    writeFile(join(demoDir, 'report.html'), '<title>QuantForge 样例报告</title>'),
    writeFile(join(demoDir, 'demo.css'), 'body { color: black; }'),
    writeFile(join(demoDir, 'private.html'), '<title>无公开入口</title>'),
  ]);

  const [apiPort, proxyPort] = await Promise.all([listen(api), availablePort()]);
  proxy = spawn(caddy, ['run', '--config', caddyfile, '--adapter', 'caddyfile'], {
    env: {
      ...process.env,
      QF_PREVIEW_PORT: String(proxyPort),
      QF_PREVIEW_API: `${localhost}:${apiPort}`,
      QF_PREVIEW_WEB_ROOT: webRoot.replaceAll('\\', '/'),
      QF_PREVIEW_DEMO_ROOT: demoRoot.replaceAll('\\', '/'),
    },
    stdio: ['ignore', 'ignore', 'pipe'],
    windowsHide: true,
  });
  let log = '';
  proxy.stderr.setEncoding('utf8').on('data', (chunk) => (log += chunk));
  await once(proxy, 'spawn');

  function request(path, { body, method = 'GET' } = {}) {
    const headers = { Host: 'quantforge.yaozhineng.com' };
    if (body) headers['Content-Type'] = 'application/json';
    return fetch(`http://${localhost}:${proxyPort}${path}`, {
      method,
      body,
      headers,
      redirect: 'manual',
      signal: AbortSignal.timeout(3000),
    });
  }

  await waitForCaddy(request, proxy, () => log);

  await t.test('匿名请求保留 API 路径、查询参数、请求方法和 JSON', async () => {
    for (const [path, status] of [
      ['/api', 200],
      ['/api/strategies', 200],
      ['/api/runs?status=queued', 200],
      ['/api/no-such-route', 404],
    ]) {
      const response = await request(path);
      assert.equal(response.status, status, path);
      assert.match(response.headers.get('content-type') ?? '', /^application\/json\b/, path);
      assert.deepEqual(await response.json(), { path, method: 'GET', body: '' });
    }

    for (const [path, method, body] of [
      ['/api/runs/preflight', 'POST', JSON.stringify({ strategy: 'demo' })],
      ['/api/research/sessions/test', 'PUT', JSON.stringify({ title: 'demo' })],
      ['/api/reports/test', 'DELETE', undefined],
    ]) {
      const response = await request(path, { method, body });
      assert.equal(response.status, 200);
      assert.deepEqual(await response.json(), { path, method, body: body ?? '' });
    }
  });

  await t.test('内部接口始终返回 404', async () => {
    const upstreamCount = receivedPaths.length;
    for (const path of ['/api/internal', '/api/internal/tasks/pending']) {
      for (const method of ['GET', 'POST']) {
        const response = await request(path, { method });
        assert.equal(response.status, 404, path);
        await response.arrayBuffer();
      }
    }
    assert.equal(receivedPaths.length, upstreamCount);
  });

  await t.test('仅提供指定演示资源及方法', async () => {
    for (const [path, type, marker] of [
      ['/demo/', /^text\/html\b/, '公开演示'],
      ['/demo/report.html', /^text\/html\b/, '样例报告'],
      ['/demo/demo.css', /^text\/css\b/, 'color: black'],
    ]) {
      const response = await request(path);
      assert.equal(response.status, 200, path);
      assert.match(response.headers.get('content-type') ?? '', type, path);
      assert.ok((await response.text()).includes(marker), path);

      const head = await request(path, { method: 'HEAD' });
      assert.equal(head.status, 200, path);
      assert.equal(await head.text(), '');
    }

    for (const [path, method] of [
      ['/demo/private.html', 'GET'],
      ['/demo/report.html', 'POST'],
    ]) {
      const response = await request(path, { method });
      assert.equal(response.status, 404, path);
      await response.arrayBuffer();
    }
  });

  await t.test('工作台首页和页面回退无需登录', async () => {
    for (const path of ['/', '/workspace-preview']) {
      const response = await request(path);
      assert.equal(response.status, 200);
      assert.equal(response.headers.get('www-authenticate'), null);
      assert.match(response.headers.get('content-type') ?? '', /^text\/html\b/);
      assert.match(await response.text(), /QuantForge 工作台/);
    }
  });
});
