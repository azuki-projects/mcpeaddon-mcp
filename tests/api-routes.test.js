'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { createApp } = require('../index');
const { dbManager, createMemoryStore } = require('../src/db');

let server;
let baseUrl;

test.before(async () => {
  dbManager.useStore(createMemoryStore(), 'test_memory');
  const app = createApp();
  await new Promise((resolve) => {
    server = app.listen(0, '127.0.0.1', () => {
      const addr = server.address();
      baseUrl = `http://127.0.0.1:${addr.port}`;
      resolve();
    });
  });
});

test.after(async () => {
  if (server) await new Promise((resolve) => server.close(resolve));
});

test('serves health, meta, MCP catalog, and no-auth project lifecycle', async () => {
  const health = await fetch(`${baseUrl}/api/health`).then((r) => r.json());
  assert.equal(health.status, 'ok');

  const tools = await fetch(`${baseUrl}/api/mcp/tools`).then((r) => r.json());
  assert.equal(tools.count, 71);

  // Create project without any auth token
  const createRes = await fetch(`${baseUrl}/api/projects`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ name: 'API Suite', edition: 'bedrock', version: '1.21.50' })
  });
  assert.equal(createRes.status, 201);
  const { project } = await createRes.json();

  // Individual file creation & download
  const fileRes = await fetch(`${baseUrl}/api/projects/${project.id}/files`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ path: 'behavior_pack/functions/test.mcfunction', content: 'say hi\n' })
  });
  assert.equal(fileRes.status, 201);

  const dl = await fetch(`${baseUrl}/api/projects/${project.id}/files/download?path=behavior_pack/functions/test.mcfunction`);
  assert.equal(dl.status, 200);
  assert.equal(await dl.text(), 'say hi\n');

  // ZIP export returns valid zip buffer
  const zipRes = await fetch(`${baseUrl}/api/projects/${project.id}/export?format=zip`);
  assert.equal(zipRes.status, 200);
  assert.equal(zipRes.headers.get('content-type'), 'application/zip');
  const buf = Buffer.from(await zipRes.arrayBuffer());
  assert.equal(buf[0], 0x50); // 'P'
  assert.equal(buf[1], 0x4b); // 'K'

  // JSON-RPC 2.0 MCP endpoint
  const rpc = await fetch(`${baseUrl}/mcp`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ jsonrpc: '2.0', id: 9, method: 'tools/call', params: { name: 'inspect_project', arguments: { project_id: project.id } } })
  }).then((r) => r.json());
  assert.equal(rpc.result.structuredContent.success, true);

  // Serve vanilla frontend HTML
  const html = await fetch(`${baseUrl}/`).then((r) => r.text());
  assert.ok(html.includes('Blockforge Studio'));
});
