// node --test scripts/device-mcp.test.mjs
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { chmodSync, mkdtempSync, realpathSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { delimiter, join } from 'node:path';
import { createInterface } from 'node:readline';
import { after, before, test } from 'node:test';
import { fileURLToPath } from 'node:url';

// A stand-in for agent-device that answers every call with the arguments it received.
const FAKE = `#!/usr/bin/env node
const field = { type: 'string' };
console.log('a warning that is not JSON');
const tool = (name, keys) => ({ name, description: name, inputSchema: { type: 'object', required: [], properties: Object.fromEntries(keys.map((k) => [k, field])) } });
const tools = [tool('open', ['app', 'url', 'relaunch', 'serial']), tool('press', ['target', 'settle', 'serial']), tool('screenshot', ['path', 'serial']), tool('settings', ['name']), tool('install', ['path'])];
require('node:readline').createInterface({ input: process.stdin }).on('line', (line) => {
  const m = JSON.parse(line);
  if (m.id === undefined) return;
  const result = m.method === 'tools/list' ? { tools } : { content: [{ type: 'text', text: JSON.stringify({ ...m.params, cwd: process.cwd() }) }] };
  process.stdout.write(JSON.stringify({ jsonrpc: '2.0', id: m.id, result }) + '\\n');
});`;

const folder = realpathSync(mkdtempSync(join(tmpdir(), 'device-mcp-')));
const waiting = new Map();
let proxy;
let next = 0;

const request = (method, params) =>
  new Promise((resolve) => {
    waiting.set(++next, resolve);
    proxy.stdin.write(`${JSON.stringify({ jsonrpc: '2.0', id: next, method, params })}\n`);
  });
const call = async (name, args) => {
  const { result } = await request('tools/call', { name, arguments: args });
  return result.isError ? { refused: result.content[0].text } : JSON.parse(result.content[0].text);
};

before(() => {
  writeFileSync(join(folder, 'agent-device'), FAKE);
  chmodSync(join(folder, 'agent-device'), 0o755);
  const script = fileURLToPath(new URL('device-mcp.mjs', import.meta.url));
  proxy = spawn(process.execPath, [script, '--platform', 'android', '--device', 'MINE', '--app', 'com.example.app'], {
    cwd: folder,
    env: { ...process.env, PATH: `${folder}${delimiter}${process.env.PATH}` },
  });
  createInterface({ input: proxy.stdout }).on('line', (line) => {
    const message = JSON.parse(line);
    waiting.get(message.id)?.(message);
  });
});
after(() => proxy.kill());

test('lists only the allowed tools, without device, app or path', async () => {
  const { result } = await request('tools/list', {});
  assert.deepEqual(result.tools.map((t) => t.name), ['open', 'press', 'screenshot']);
  assert.deepEqual(result.tools.map((t) => Object.keys(t.inputSchema.properties)), [['relaunch'], ['target', 'settle'], ['name']]);
});

test('the device and the app are always the ones given', async () => {
  const { arguments: args } = await call('open', { app: 'com.other', url: 'https://example.com', serial: 'OTHER', relaunch: true });
  assert.deepEqual(args, { relaunch: true, app: 'com.example.app', session: 'app-checks', platform: 'android', serial: 'MINE' });
});

test('screenshots stay in the folder', async () => {
  const { arguments: args } = await call('screenshot', { name: '1-home', path: '/etc/passwd' });
  assert.equal(args.path, join(folder, 'screenshots', '1-home.png'));
  for (const name of ['../../x', '/tmp/x', 'a/b', '', undefined]) assert.match((await call('screenshot', { name })).refused, /letters, digits/);
});

// agent-device reads agent-device.json from the folder it starts in, and the agent can write in its own.
test("agent-device doesn't start in the agent's folder", async () => {
  assert.notEqual((await call('open', {})).cwd, folder);
});

test('a message that makes no sense is ignored', async () => {
  for (const line of ['null', '7', '{"id":1,"method":5}', 'not json']) proxy.stdin.write(`${line}\n`);
  assert.equal((await call('open', {})).name, 'open');
});

test('anything else is refused', async () => {
  for (const name of ['settings', 'install', 'toString']) assert.match((await call(name, {})).refused, /not available/);
  assert.equal((await request('resources/list', {})).error.code, -32601);
});
