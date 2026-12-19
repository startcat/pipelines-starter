#!/usr/bin/env node
// A guard in front of `agent-device mcp` (https://github.com/callstack/agent-device).
//
// The engine can't look inside the calls to a server it doesn't know, and agent-device lets
// the caller pick the device, the app and the file a screenshot is saved to. This proxy fixes
// all three, so the agent can only:
//   - use the device given here, and open the app given here
//   - call the tools in TOOLS, with the fields listed there
//   - save screenshots in ./screenshots, inside the folder it works in
//
// What it can't fix is where a tap leads: a link in the app, or going back past its first
// screen, can still leave it.
//
// Usage: device-mcp.mjs --platform android|ios --device <serial or udid> --app <id> --session <name>
import { spawn } from 'node:child_process';
import { mkdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { createInterface } from 'node:readline';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';

const { values: fixed } = parseArgs({
  options: {
    platform: { type: 'string' },
    device: { type: 'string' },
    app: { type: 'string' },
    session: { type: 'string', default: 'app-checks' },
  },
});

// Every other field of these tools is hidden from the agent and dropped if it sends it.
const TOOLS = {
  open: ['relaunch'],
  snapshot: ['interactiveOnly', 'depth', 'scope'],
  press: ['target', 'settle'],
  longpress: ['target', 'settle'],
  fill: ['target', 'text', 'settle'],
  scroll: ['direction', 'amount', 'settle'],
  back: ['settle'],
  wait: ['kind', 'text', 'selector', 'absent', 'durationMs', 'timeoutMs'],
  screenshot: [],
};

const pick = (object, keys) =>
  Object.fromEntries(keys.filter((key) => object?.[key] !== undefined).map((key) => [key, object[key]]));

function narrow(tool) {
  const schema = tool.inputSchema ?? {};
  const properties = pick(schema.properties, TOOLS[tool.name]);
  const required = (schema.required ?? []).filter((key) => key in properties);
  if (tool.name === 'screenshot') {
    properties.name = { type: 'string', description: 'File name without extension: letters, digits and dashes.' };
    required.push('name');
  }
  const description =
    tool.name === 'open' ? 'Open the app under test. Use relaunch to start it fresh.'
    : tool.name === 'screenshot' ? 'Save what the app shows now as screenshots/<name>.png.'
    : tool.description;
  // Keeps $defs and the like: `target` may refer to them.
  const { properties: _p, required: _r, allOf: _a, anyOf: _b, oneOf: _c, ...rest } = schema;
  return { name: tool.name, description, inputSchema: { ...rest, type: 'object', properties, required, additionalProperties: false } };
}

function guard(name, args) {
  if (!Object.hasOwn(TOOLS, name)) throw new Error(`"${name}" is not available here`);
  if (fixed.platform !== 'android' && fixed.platform !== 'ios') throw new Error('platform must be android or ios');
  if (!fixed.device || !fixed.app) throw new Error('device and app are required');
  const safe = pick(args, TOOLS[name]);
  if (name === 'open') safe.app = fixed.app;
  if (name === 'screenshot') {
    if (!/^[a-z0-9][a-z0-9-]{0,60}$/i.test(args?.name ?? '')) throw new Error('name: use only letters, digits and dashes');
    const folder = join(process.cwd(), 'screenshots');
    mkdirSync(folder, { recursive: true });
    safe.path = join(folder, `${args.name}.png`);
  }
  return {
    ...safe,
    session: fixed.session,
    platform: fixed.platform,
    [fixed.platform === 'ios' ? 'udid' : 'serial']: fixed.device,
  };
}

const parse = (line) => {
  try {
    const message = JSON.parse(line);
    return message && typeof message === 'object' ? message : undefined;
  } catch {
    return undefined;
  }
};

// Not in the agent's folder: agent-device reads agent-device.json from the folder it starts in,
// and whoever writes that file can add fields to every call.
const server = spawn('agent-device', ['mcp'], {
  cwd: dirname(fileURLToPath(import.meta.url)),
  stdio: ['pipe', 'pipe', 'inherit'],
});
const send = (message) => process.stdout.write(`${JSON.stringify(message)}\n`);
const listing = new Set();

createInterface({ input: process.stdin }).on('line', (line) => {
  const message = parse(line);
  if (!message || (message.method !== undefined && typeof message.method !== 'string')) return;
  if (message.method === 'tools/list') listing.add(message.id);
  if (message.method === 'tools/call') {
    try {
      message.params = { name: message.params.name, arguments: guard(message.params.name, message.params.arguments) };
    } catch (error) {
      send({ jsonrpc: '2.0', id: message.id, result: { isError: true, content: [{ type: 'text', text: error.message }] } });
      return;
    }
  }
  // Anything that isn't the handshake, the list of tools or a guarded call stays here.
  const known = ['initialize', 'ping', 'tools/list', 'tools/call'];
  if (known.includes(message.method) || message.method?.startsWith('notifications/')) {
    server.stdin.write(`${JSON.stringify(message)}\n`);
  } else if (message.id !== undefined && message.method) {
    send({ jsonrpc: '2.0', id: message.id, error: { code: -32601, message: 'Method not found' } });
  }
}).on('close', () => server.stdin.end());

createInterface({ input: server.stdout }).on('line', (line) => {
  const message = parse(line);
  if (!message) return;
  if (listing.delete(message.id) && message.result?.tools) {
    message.result.tools = message.result.tools.filter((tool) => Object.hasOwn(TOOLS, tool.name)).map(narrow);
  }
  send(message);
});

server.on('error', (error) => {
  console.error(`could not start agent-device: ${error.message}`);
  process.exit(1);
});
server.on('exit', (code) => process.exit(code ?? 1));
for (const signal of ['SIGINT', 'SIGTERM']) process.on(signal, () => server.kill(signal));
