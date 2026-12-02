// group: ENT-MCP
// The stdio bridge (docs/12 §1): a real MCP client spawns `mcp` and talks to a real engine through
// it; without an engine the bridge says so in one line and exits. A stand-in engine checks what
// the bridge sends and that standard output carries nothing but protocol messages. The engine
// home, the agent folder and the user's home are temporary folders, never the real ones.
import { spawn } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { Client } from '@modelcontextprotocol/client';
import { StdioClientTransport } from '@modelcontextprotocol/client/stdio';
import { brand, envVar } from '@seyir/core';
import { findEngine, listen } from '@seyir/engine';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { type CliIo, runCli } from '../src/main.ts';
import { encodeFieldValue, standardHeaders } from '../src/mcp.ts';

const BIN = fileURLToPath(new URL('../src/bin.ts', import.meta.url));
const TOOLS = [
  'ask_user',
  'checkpoint',
  'find',
  'gaps',
  'impact',
  'log_note',
  'next_task',
  'plan_report',
  'project_map',
  'step_update',
];
const NO_ENGINE = `${brand.name} is not running; the MCP bridge found no engine to connect to. To start it: ${brand.cli} start`;

let root: string;
let user: string;
let home: string;
let agent: string;
let foreground: Promise<number> | undefined;

beforeEach(() => {
  root = mkdtempSync(path.join(tmpdir(), 'cli-kopru-'));
  user = path.join(root, 'user');
  home = path.join(user, '.home');
  agent = path.join(user, '.agent');
  mkdirSync(user, { recursive: true });
  foreground = undefined;
});

afterEach(async () => {
  if (findEngine(home)) await runCli(['stop'], make().io);
  if (foreground) await foreground;
  rmSync(root, { recursive: true, force: true });
});

function make(over: Partial<CliIo> = {}) {
  const out: string[] = [];
  const err: string[] = [];
  const io: CliIo = {
    out: (l) => out.push(l),
    err: (l) => err.push(l),
    env: { CLAUDE_CONFIG_DIR: agent, [envVar.home]: home, [envVar.port]: '0', [envVar.lang]: 'en' },
    locale: 'en-US',
    home: user,
    ...over,
  };
  return { io, out, err };
}

async function waitFor<T>(probe: () => T | undefined, ms = 10_000): Promise<T> {
  const until = Date.now() + ms;
  for (;;) {
    const v = probe();
    if (v !== undefined) return v;
    if (Date.now() > until) throw new Error('timed out');
    await new Promise((r) => setTimeout(r, 20));
  }
}

/** The environment the bridge is started with: only the temporary folders and the language. */
function bridgeEnv(): Record<string, string> {
  return { [envVar.home]: home, [envVar.lang]: 'en', CLAUDE_CONFIG_DIR: agent, USERPROFILE: user, HOME: user };
}

describe('[ENT-MCP] the stdio bridge against the engine', () => {
  it('a real client lists the tools and calls one through it, in both protocol eras', async () => {
    foreground = runCli(['start', '--foreground', '--no-open'], make().io);
    await waitFor(() => findEngine(home));

    for (const mode of ['auto', 'legacy'] as const) {
      const transport = new StdioClientTransport({
        command: process.execPath,
        args: [BIN, 'mcp'],
        env: bridgeEnv(),
        cwd: root,
        stderr: 'pipe',
      });
      const stderr: string[] = [];
      transport.stderr?.on('data', (b: Buffer) => stderr.push(b.toString('utf8')));
      const client = new Client({ name: 'bridge-test', version: '1.0.0' }, { versionNegotiation: { mode } });
      try {
        await client.connect(transport);
        const tools = await client.listTools();
        expect(tools.tools.map((t) => t.name).sort()).toEqual(TOOLS);
        const result = await client.callTool({ name: 'project_map', arguments: {} });
        expect(result.isError).toBe(true);
        const first = (result.content as Array<{ type: string; text?: string }>)[0];
        expect(first?.type).toBe('text');
        expect(first?.text).toContain(
          `No agent session is being watched by ${brand.name} now, so the project is not known.`,
        );
      } finally {
        await client.close();
      }
      expect(stderr.join('')).toBe('');
    }
  }, 60_000);

  it('without an engine: one line on standard error, nothing on standard output, exit 1', async () => {
    const child = spawn(process.execPath, [BIN, 'mcp'], {
      env: { ...bridgeEnv(), PATH: process.env.PATH ?? '', SystemRoot: process.env.SystemRoot ?? '' },
      cwd: root,
      stdio: ['pipe', 'pipe', 'pipe'],
      windowsHide: true,
    });
    const out: Buffer[] = [];
    const err: Buffer[] = [];
    child.stdout.on('data', (b: Buffer) => out.push(b));
    child.stderr.on('data', (b: Buffer) => err.push(b));
    child.stdin.on('error', () => {});
    child.stdin.write('{"jsonrpc":"2.0","id":1,"method":"ping"}\n');
    const code = await new Promise<number | null>((resolve) => child.once('close', resolve));
    expect(code).toBe(1);
    expect(Buffer.concat(out).toString('utf8')).toBe('');
    expect(Buffer.concat(err).toString('utf8').replace(/\r\n/g, '\n')).toBe(`${NO_ENGINE}\n`);
  }, 30_000);
});

describe('[ENT-MCP] what the bridge sends and writes', () => {
  const TOKEN = 'a'.repeat(64);
  interface Seen {
    headers: Record<string, string>;
    body: string;
  }

  /**
   * A stand-in engine on a free port, with this home's lock and token pointing at it. It listens
   * through the engine's own loopback listener: network code stays in the engine (dependency rules).
   */
  async function standIn(answer: (msg: { id?: unknown; method?: string }) => Response) {
    const seen: Seen[] = [];
    const server = await listen(async (req) => {
      const body = await req.text();
      seen.push({ headers: Object.fromEntries(req.headers.entries()), body });
      return answer(JSON.parse(body) as { id?: unknown; method?: string });
    }, 0);
    mkdirSync(home, { recursive: true });
    writeFileSync(path.join(home, 'engine.lock'), JSON.stringify({ pid: process.pid, port: server.port }));
    writeFileSync(path.join(home, 'token'), TOKEN);
    return { seen, port: server.port, close: () => server.close() };
  }

  const reply = (status: number, type: string | undefined, body: string | null) =>
    new Response(body, { status, headers: type ? { 'content-type': type } : {} });

  async function* input(lines: readonly string[]): AsyncGenerator<string> {
    // Two lines in one chunk, and one split across chunks, as a pipe may deliver them.
    yield `${lines[0]}\n${lines[1]}\n${(lines[2] ?? '').slice(0, 10)}`;
    yield `${(lines[2] ?? '').slice(10)}\r\n`;
    for (const l of lines.slice(3)) yield `${l}\n`;
  }

  it('passes each message on with the token and the standard headers, and writes each answer as one line', async () => {
    const engine = await standIn((msg) => {
      if (msg.method === 'tools/call') {
        return reply(
          200,
          'text/event-stream',
          'event: message\ndata: {"jsonrpc":"2.0","method":"notifications/progress","params":{"progress":1}}\n\n' +
            'event: message\ndata: {"jsonrpc":"2.0","id":1,"result":{"content":[]}}\n\n',
        );
      }
      if (msg.method === 'ping') return reply(200, 'application/json', '{"jsonrpc":"2.0","id":"p","result":{}}');
      if (msg.method === 'tools/list') return reply(500, 'text/plain', 'broken');
      return reply(202, undefined, null);
    });
    const call = JSON.stringify({
      jsonrpc: '2.0',
      id: 1,
      method: 'tools/call',
      params: { name: 'find', arguments: {}, _meta: { 'io.modelcontextprotocol/protocolVersion': '2026-07-28' } },
    });
    const ping = '{"jsonrpc":"2.0","id":"p","method":"ping"}';
    const note = '{"jsonrpc":"2.0","method":"notifications/initialized"}';
    const list = '{"jsonrpc":"2.0","id":3,"method":"tools/list"}';
    const f = make({ stdin: () => input([call, ping, note, '   ', list]) });
    try {
      expect(await runCli(['mcp'], f.io)).toBe(0);
    } finally {
      await engine.close();
    }
    expect(f.err).toEqual([]);
    expect([...f.out].sort()).toEqual(
      [
        '{"jsonrpc":"2.0","method":"notifications/progress","params":{"progress":1}}',
        '{"jsonrpc":"2.0","id":1,"result":{"content":[]}}',
        '{"jsonrpc":"2.0","id":"p","result":{}}',
        '{"jsonrpc":"2.0","id":3,"error":{"code":-32603,"message":"The engine did not answer this request (HTTP 500)."}}',
      ].sort(),
    );
    // The progress line comes before the answer it belongs to.
    expect(f.out.indexOf('{"jsonrpc":"2.0","id":1,"result":{"content":[]}}')).toBeGreaterThan(
      f.out.indexOf('{"jsonrpc":"2.0","method":"notifications/progress","params":{"progress":1}}'),
    );
    expect(engine.seen.map((s) => s.body).sort()).toEqual([call, list, note, ping].sort());
    const sent = engine.seen.find((s) => s.body === call);
    expect(sent?.headers).toMatchObject({
      authorization: `Bearer ${TOKEN}`,
      'content-type': 'application/json',
      accept: 'application/json, text/event-stream',
      'mcp-protocol-version': '2026-07-28',
      'mcp-method': 'tools/call',
      'mcp-name': 'find',
    });
    // A request without the version in its body, and a notification, get no standard headers.
    for (const body of [ping, note]) {
      const headers = engine.seen.find((s) => s.body === body)?.headers ?? {};
      expect(headers['mcp-method']).toBeUndefined();
      expect(headers.authorization).toBe(`Bearer ${TOKEN}`);
    }
  });

  it('when the engine goes away: one line on standard error and exit 1, even with input still open', async () => {
    const engine = await standIn(() => reply(202, undefined, null));
    await engine.close();
    let release: () => void = () => {};
    const held = new Promise<void>((resolve) => {
      release = resolve;
    });
    async function* open(): AsyncGenerator<string> {
      yield '{"jsonrpc":"2.0","id":1,"method":"ping"}\n';
      await held;
    }
    const f = make({ stdin: () => open() });
    try {
      expect(await runCli(['mcp'], f.io)).toBe(1);
    } finally {
      release();
    }
    expect(f.err).toEqual(['The connection to the engine was lost; the MCP bridge has closed.']);
    expect(f.out).toEqual([]);
  });

  it('an over-long line is answered with a parse error and the next line still goes through', async () => {
    const engine = await standIn(() => reply(200, 'application/json', '{"jsonrpc":"2.0","id":2,"result":{}}'));
    async function* big(): AsyncGenerator<string> {
      const chunk = 'x'.repeat(1024 * 1024);
      for (let i = 0; i < 5; i++) yield chunk;
      yield '\n{"jsonrpc":"2.0","id":2,"method":"ping"}\n';
    }
    const f = make({ stdin: () => big() });
    try {
      expect(await runCli(['mcp'], f.io)).toBe(0);
    } finally {
      await engine.close();
    }
    expect(f.out).toEqual([
      '{"jsonrpc":"2.0","id":null,"error":{"code":-32700,"message":"The message is too large."}}',
      '{"jsonrpc":"2.0","id":2,"result":{}}',
    ]);
    expect(engine.seen).toHaveLength(1);
  });

  it('encodes names the way the 2026-07-28 revision asks', () => {
    expect(encodeFieldValue('find')).toBe('find');
    expect(encodeFieldValue('café')).toBe('=?base64?Y2Fmw6k=?=');
    expect(encodeFieldValue(' padded')).toBe('=?base64?IHBhZGRlZA==?=');
    expect(
      standardHeaders({
        jsonrpc: '2.0',
        id: 9,
        method: 'resources/read',
        params: { uri: 'map://shop', _meta: { 'io.modelcontextprotocol/protocolVersion': '2026-07-28' } },
      }),
    ).toEqual({ 'mcp-protocol-version': '2026-07-28', 'mcp-method': 'resources/read', 'mcp-name': 'map://shop' });
    expect(standardHeaders({ jsonrpc: '2.0', method: 'notifications/cancelled', params: { _meta: {} } })).toEqual({});
  });
});
