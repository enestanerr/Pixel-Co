// group: ENT-ALICI
// The hook forwarder's client (decision 0032 items 6, 7): it hands the hook body to the engine and
// gives up quietly whatever happens. A small HTTP server stands in for the engine; the engine home is
// a temporary folder with a lock and a token. The forwarder process and its wrappers under the agents'
// real shells are tested from the command line (apps/cli/test/hook.test.ts), against a real engine.
import fs from 'node:fs';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { FORWARD_MAX_BYTES, forwardHook, forwardTarget } from '../src/client/forward.ts';

const TOKEN = 'ab'.repeat(32);
const BODY = '{"hook_event_name":"PreToolUse","session_id":"s-1","tool_name":"Bash","tool_input":{"command":"ls"}}';

interface Got {
  method: string;
  url: string;
  auth: string | undefined;
  type: string | undefined;
  body: string;
  bytes: number;
}

let home: string;
let server: http.Server | undefined;
let got: Got[];

beforeEach(() => {
  home = fs.mkdtempSync(path.join(os.tmpdir(), 'forwarder-'));
  got = [];
});
afterEach(async () => {
  const s = server;
  if (s) await new Promise<void>((r) => s.close(() => r()));
  server = undefined;
  fs.rmSync(home, { recursive: true, force: true });
});

/** A stand-in engine: records each request; `answer: false` never answers. */
async function engine(answer = true): Promise<number> {
  const s = http.createServer((req, res) => {
    const chunks: Buffer[] = [];
    req.on('data', (c: Buffer) => chunks.push(c));
    req.on('end', () => {
      const body = Buffer.concat(chunks);
      got.push({
        method: req.method ?? '',
        url: req.url ?? '',
        auth: req.headers.authorization,
        type: req.headers['content-type'],
        body: body.length < 4096 ? body.toString('utf8') : '',
        bytes: body.length,
      });
      if (answer) res.writeHead(204).end();
    });
  });
  server = s;
  await new Promise<void>((r) => s.listen(0, '127.0.0.1', () => r()));
  const port = (s.address() as AddressInfo).port;
  // The lock names this test's own process: it is alive.
  fs.writeFileSync(
    path.join(home, 'engine.lock'),
    JSON.stringify({ pid: process.pid, port, startedAt: 0, version: '' }),
  );
  fs.writeFileSync(path.join(home, 'token'), TOKEN);
  return port;
}

const env = () => ({ SEYIR_HOME: home });
/** A stand-in user home for the fallback: never the real one, even if the engine folder were not read from env (A12 gate, test finding 13). */
const userHome = () => path.join(home, 'user-home');

async function* chunks(...parts: (string | Uint8Array)[]) {
  for (const p of parts) yield p;
}

/** An input that never ends, as an agent that keeps standard input open. */
async function* forever(): AsyncGenerator<string> {
  yield BODY;
  await new Promise(() => {});
}

describe('[ENT-ALICI] the forwarder hands the hook body to the engine', () => {
  it('posts the body to the agent’s hook route on 127.0.0.1 with the engine token', async () => {
    const port = await engine();
    expect(forwardTarget(env(), userHome())).toEqual({ port, token: TOKEN });
    await forwardHook('codex', chunks(BODY.slice(0, 20), BODY.slice(20)), forwardTarget(env(), userHome()), 2000);
    expect(got).toEqual([
      {
        method: 'POST',
        url: '/ingest/codex/hooks',
        auth: `Bearer ${TOKEN}`,
        type: 'application/json',
        body: BODY,
        bytes: BODY.length,
      },
    ]);
  });

  it('with no engine, a dead engine, or no token it sends nothing and still reads the input to its end', async () => {
    expect(forwardTarget(env(), userHome())).toBeUndefined();
    let read = 0;
    async function* counted() {
      for (const p of ['a', 'b', 'c']) {
        read++;
        yield p;
      }
    }
    await forwardHook('codex', counted(), undefined, 2000);
    expect(read).toBe(3);

    fs.writeFileSync(path.join(home, 'engine.lock'), JSON.stringify({ pid: 2_147_483_000, port: 1, startedAt: 0 }));
    fs.writeFileSync(path.join(home, 'token'), TOKEN);
    expect(forwardTarget(env(), userHome())).toBeUndefined();
    fs.writeFileSync(path.join(home, 'engine.lock'), JSON.stringify({ pid: process.pid, port: 1, startedAt: 0 }));
    fs.writeFileSync(path.join(home, 'token'), 'not-a-token');
    expect(forwardTarget(env(), userHome())).toBeUndefined();
  });

  it('a kind that is not one is never sent', async () => {
    await engine();
    const target = forwardTarget(env(), userHome());
    for (const kind of ['../guard', 'Codex', 'codex/hooks', '', 'a'.repeat(33), undefined]) {
      await forwardHook(kind, chunks(BODY), target, 1000);
    }
    expect(got).toEqual([]);
  });

  it('gives up when its time is up: an engine that never answers, an input that never ends', async () => {
    await engine(false);
    const target = forwardTarget(env(), userHome());
    let t0 = performance.now();
    await forwardHook('codex', chunks(BODY), target, 150);
    expect(performance.now() - t0).toBeLessThan(1000);
    t0 = performance.now();
    await forwardHook('codex', forever(), target, 150);
    expect(performance.now() - t0).toBeLessThan(1000);
    t0 = performance.now();
    await forwardHook('codex', forever(), undefined, 150);
    expect(performance.now() - t0).toBeLessThan(1000);
  });

  it('cuts a body larger than the limit and sends the limit exactly', async () => {
    await engine();
    const big = new Uint8Array(1024 * 1024).fill(0x61);
    const parts = Array.from({ length: FORWARD_MAX_BYTES / big.length + 2 }, () => big);
    await forwardHook('codex', chunks(...parts), forwardTarget(env(), userHome()), 10_000);
    expect(got.map((g) => g.bytes)).toEqual([16 * 1024 * 1024]);
  });
});
