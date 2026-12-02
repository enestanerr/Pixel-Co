// group: GUV-YEREL
// No outside request (İ-01, docs/20 §6, docs/24): while the engine takes in a recorded flow,
// imports session logs, answers every read route and plans a setup, nothing in the process
// connects anywhere but the loopback address or looks up a name other than localhost. The fake
// network refuses and records every other attempt; it is shown to work on a documentation
// address first, so the test cannot pass by watching nothing.
import dns from 'node:dns';
import fs from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseReplay } from '@seyir/core';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { EngineClient } from '../src/client/client.ts';
import { startEngine } from '../src/runtime/engine.ts';

const REPLAYS = fileURLToPath(new URL('../../../fixtures/replays/', import.meta.url));
const TRANSCRIPTS = fileURLToPath(new URL('../../../fixtures/claude-code/2.1.329/transcripts/', import.meta.url));
const SESSION = '7d1e2f30-0003-4a5b-8c6d-000000000003';
const LOCAL_HOSTS = new Set(['127.0.0.1', '::1', 'localhost']);

const outside: string[] = [];
let tmp: string;

/** Where a `socket.connect(…)` call goes; a pipe or socket path is local by nature. */
function target(args: unknown[]): { local: boolean; host: string } {
  // `net.connect()` hands its arguments over already normalised, as one `[options, listener]` list.
  const list = Array.isArray(args[0]) ? (args[0] as unknown[]) : args;
  const [first, second] = list;
  if (typeof first === 'string') return { local: true, host: first };
  if (typeof first === 'number') {
    const host = typeof second === 'string' ? second : 'localhost';
    return { local: LOCAL_HOSTS.has(host), host };
  }
  const o = (first ?? {}) as { host?: unknown; path?: unknown };
  if (typeof o.path === 'string') return { local: true, host: o.path };
  const host = typeof o.host === 'string' ? o.host : 'localhost';
  return { local: LOCAL_HOSTS.has(host), host };
}

beforeAll(() => {
  tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'ag-'));
  const connect = net.Socket.prototype.connect;
  vi.spyOn(net.Socket.prototype, 'connect').mockImplementation(function (this: net.Socket, ...args: unknown[]) {
    const to = target(args);
    if (!to.local) {
      outside.push(`connect ${to.host}`);
      throw new Error(`outside connection refused: ${to.host}`);
    }
    return Reflect.apply(connect, this, args) as net.Socket;
  });
  const lookup = dns.lookup;
  vi.spyOn(dns, 'lookup').mockImplementation(((host: string, ...rest: unknown[]) => {
    if (!LOCAL_HOSTS.has(host)) {
      outside.push(`lookup ${host}`);
      const done = rest[rest.length - 1];
      if (typeof done === 'function') queueMicrotask(() => done(new Error(`outside lookup refused: ${host}`)));
      return {};
    }
    return Reflect.apply(lookup, dns, [host, ...rest]);
  }) as typeof dns.lookup);
  const lookupAsync = dns.promises.lookup;
  vi.spyOn(dns.promises, 'lookup').mockImplementation(((host: string, ...rest: unknown[]) => {
    if (LOCAL_HOSTS.has(host)) return Reflect.apply(lookupAsync, dns.promises, [host, ...rest]);
    outside.push(`lookup ${host}`);
    return Promise.reject(new Error(`outside lookup refused: ${host}`));
  }) as typeof dns.promises.lookup);
});

afterAll(() => {
  vi.restoreAllMocks();
  fs.rmSync(tmp, { recursive: true, force: true });
});

describe('[GUV-YEREL] no outside request', () => {
  it('the fake network refuses and records an outside address (documentation range, RFC 5737)', async () => {
    expect(() => net.connect({ host: '192.0.2.1', port: 9 })).toThrow('outside connection refused');
    // fetch goes through the same sockets, by address or by name (port 80: fetch refuses port 9 itself).
    await expect(fetch('http://192.0.2.1/', { signal: AbortSignal.timeout(2000) })).rejects.toThrow();
    await expect(fetch('http://example.invalid/', { signal: AbortSignal.timeout(2000) })).rejects.toThrow();
    await new Promise<void>((resolve) => dns.lookup('example.invalid', () => resolve()));
    expect(outside).toEqual([
      'connect 192.0.2.1',
      'connect 192.0.2.1',
      'connect example.invalid',
      'lookup example.invalid',
    ]);
    outside.length = 0;
  });

  it('taking in a flow, importing logs, every read route and a setup plan reach nothing outside', async () => {
    const agentDir = path.join(tmp, 'agent');
    fs.cpSync(TRANSCRIPTS, agentDir, { recursive: true });
    const e = await startEngine({
      home: path.join(tmp, 'home'),
      env: { CLAUDE_CONFIG_DIR: agentDir },
      userHome: path.join(tmp, 'user'),
      port: 0,
      version: '0.0.0-test',
      sweepMs: 60_000,
      stopDelayMs: 0,
    });
    try {
      const auth = { authorization: `Bearer ${e.token}` };
      const base = `http://127.0.0.1:${e.port}`;
      const { lines } = parseReplay(fs.readFileSync(path.join(REPLAYS, 'alt-ajan-izin.jsonl'), 'utf8'));
      for (const l of lines) {
        const r = await fetch(`${base}${l.endpoint}`, {
          method: 'POST',
          headers: { ...auth, 'content-type': l.contentType ?? 'application/json' },
          body: JSON.stringify(l.body),
        });
        await r.body?.cancel();
      }
      const client = new EngineClient({ port: e.port, token: e.token });
      expect((await client.importNow()).ok).toBe(true);
      const projects = await client.projects();
      if (!projects.ok) throw new Error('no projects');
      const reads = ['/api/v1/health', '/api/v1/limits', '/api/v1/setup?lang=tr', `/api/v1/sessions/${SESSION}`];
      for (const p of projects.data.items) {
        for (const tail of ['', '/sessions', '/plan', '/alerts', '/accuracy', '/usage?by=day']) {
          reads.push(`/api/v1/projects/${p.id}${tail}`);
        }
      }
      for (const tail of ['/feed', '/summary', '/events', '/pace']) reads.push(`/api/v1/sessions/${SESSION}${tail}`);
      for (const route of reads) {
        const r = await fetch(`${base}${route}`, { headers: auth });
        await r.body?.cancel();
        expect([route, r.status]).toEqual([route, 200]);
      }
      // A setup plan works out the change and writes nothing (docs/18 §6).
      expect((await client.setupPlan({ agent: 'claude-code', level: 1, statusLine: true }, 'tr')).ok).toBe(true);
    } finally {
      await e.stop();
    }
    expect(outside).toEqual([]);
  });
});
