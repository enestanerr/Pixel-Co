// group: GUV-YEREL, ENT-API
// The running engine (docs/04 §5, §7, decision 0009): the lock that keeps it single, the port it
// picks, start and stop, and the routes the command line uses. Everything runs in a temporary
// engine home and a temporary agent folder, on a free port.
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { brand, envVar, Health, ImportResult, LimitsReport, Problem } from '@seyir/core';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { EngineClient, findEngine, readToken, signInUrl } from '../src/client/client.ts';
import { LOCK_FILE, LOG_DIR, LOG_FILE } from '../src/files.ts';
import { readConfig, resolvePort } from '../src/runtime/config.ts';
import { type RunningEngine, startEngine } from '../src/runtime/engine.ts';
import { isAlive, liveEngineLock, nothingListens, readLock, releaseLock, takeLock } from '../src/runtime/lock.ts';
import { fileLogger, logLevel } from '../src/runtime/log.ts';

const FIXTURES = fileURLToPath(new URL('../../../fixtures/claude-code/2.1.329/transcripts/', import.meta.url));
const POSIX = process.platform !== 'win32';

let tmp: string;
let home: string;
let engines: RunningEngine[];

beforeEach(() => {
  tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'motor-'));
  home = path.join(tmp, 'engine-home');
  engines = [];
});

afterEach(async () => {
  for (const e of engines) await e.stop();
  fs.rmSync(tmp, { recursive: true, force: true });
});

/** A pid that existed and is gone: a child that already exited. */
function deadPid(): number {
  const r = spawnSync(process.execPath, ['-e', '0']);
  return r.pid ?? 0;
}

async function start(extra: Partial<Parameters<typeof startEngine>[0]> = {}): Promise<RunningEngine> {
  const e = await startEngine({
    home,
    env: { CLAUDE_CONFIG_DIR: path.join(tmp, 'agent') },
    userHome: path.join(tmp, 'user'),
    port: 0,
    version: '0.0.0-test',
    sweepMs: 60_000,
    stopDelayMs: 0,
    ...extra,
  });
  engines.push(e);
  return e;
}

describe('[GUV-YEREL] engine lock', () => {
  it('is taken once; a live holder keeps it, a dead or unreadable one is replaced', () => {
    fs.mkdirSync(home, { recursive: true });
    const mine = { pid: process.pid, port: 47318, startedAt: 1, version: 'x' };
    expect(takeLock(home, mine)).toEqual({ ok: true });
    expect(readLock(home)).toEqual(mine);
    if (POSIX) expect(fs.statSync(path.join(home, LOCK_FILE)).mode & 0o777).toBe(0o600);

    const other = { pid: process.ppid, port: 50000, startedAt: 2, version: 'y' };
    fs.writeFileSync(path.join(home, LOCK_FILE), JSON.stringify(other));
    expect(takeLock(home, mine)).toEqual({ ok: false, holder: other });
    // Only the holder's own release removes the lock.
    releaseLock(home, process.pid);
    expect(readLock(home)).toEqual(other);

    const gone = deadPid();
    expect(isAlive(gone)).toBe(false);
    fs.writeFileSync(path.join(home, LOCK_FILE), JSON.stringify({ ...other, pid: gone }));
    expect(takeLock(home, mine)).toEqual({ ok: true });
    fs.writeFileSync(path.join(home, LOCK_FILE), 'not json');
    expect(readLock(home)).toBeUndefined();
    expect(takeLock(home, mine)).toEqual({ ok: true });
    releaseLock(home, process.pid);
    expect(fs.existsSync(path.join(home, LOCK_FILE))).toBe(false);
  });

  it('a maintenance lock has no port, names no engine, and keeps every start out while its process lives', () => {
    fs.mkdirSync(home, { recursive: true });
    const held = { pid: process.ppid, port: 0, startedAt: 3, version: 'data', maintenance: true as const };
    fs.writeFileSync(path.join(home, LOCK_FILE), JSON.stringify(held));
    expect(readLock(home)).toEqual(held);
    expect(liveEngineLock(home)).toBeUndefined();
    expect(takeLock(home, { pid: process.pid, port: 47318, startedAt: 4, version: 'x' })).toEqual({
      ok: false,
      holder: held,
    });
    // The same lock without the mark is an engine's, and is found.
    const engine = { pid: process.ppid, port: 47318, startedAt: 3, version: 'y' };
    fs.writeFileSync(path.join(home, LOCK_FILE), JSON.stringify(engine));
    expect(liveEngineLock(home)).toEqual(engine);
    // A maintenance mark does not make a bad pid a lock.
    fs.writeFileSync(path.join(home, LOCK_FILE), JSON.stringify({ ...held, pid: 0 }));
    expect(readLock(home)).toBeUndefined();
  });

  it('a stale lock is replaced only under the takeover file, and a takeover file left by an ended process is cleared', () => {
    fs.mkdirSync(home, { recursive: true });
    const lockFile = path.join(home, LOCK_FILE);
    const guard = path.join(home, `${LOCK_FILE}.take`);
    const stale = JSON.stringify({ pid: deadPid(), port: 50000, startedAt: 1, version: 'old' });
    const mine = { pid: process.pid, port: 47318, startedAt: 5, version: 'x' };
    fs.writeFileSync(lockFile, stale);
    // Another live process is replacing it: this start does not touch it.
    fs.writeFileSync(guard, String(process.ppid));
    expect(takeLock(home, mine)).toEqual({ ok: false });
    expect(fs.readFileSync(lockFile, 'utf8')).toBe(stale);
    expect(fs.existsSync(guard)).toBe(true);
    // The takeover file of a process that ended is cleared, then the stale lock is replaced.
    fs.writeFileSync(guard, String(deadPid()));
    expect(takeLock(home, mine)).toEqual({ ok: true });
    expect(readLock(home)).toEqual(mine);
    expect(fs.existsSync(guard)).toBe(false);
  });

  it('a live process named as no engine is replaced only while the file holds exactly that lock', () => {
    fs.mkdirSync(home, { recursive: true });
    const reused = { pid: process.ppid, port: 50001, startedAt: 7, version: 'z' };
    const mine = { pid: process.pid, port: 47318, startedAt: 8, version: 'x' };
    fs.writeFileSync(path.join(home, LOCK_FILE), JSON.stringify(reused));
    expect(takeLock(home, mine, { notEngine: { ...reused, startedAt: 6 } })).toEqual({ ok: false, holder: reused });
    expect(takeLock(home, mine, { notEngine: reused })).toEqual({ ok: true });
    expect(readLock(home)).toEqual(mine);
  });

  it('only a refused connection counts as nothing listening', async () => {
    const server = net.createServer();
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    const port = (server.address() as net.AddressInfo).port;
    expect(await nothingListens(port)).toBe(false);
    await new Promise<void>((resolve) => server.close(() => resolve()));
    expect(await nothingListens(port)).toBe(true);
  });

  it('a bad pid or port is no lock', () => {
    fs.mkdirSync(home, { recursive: true });
    for (const bad of [
      { pid: 0, port: 1 },
      { pid: 5, port: 0 },
      { pid: 5, port: 70000 },
      { pid: 'x', port: 1 },
    ]) {
      fs.writeFileSync(path.join(home, LOCK_FILE), JSON.stringify(bad));
      expect(readLock(home)).toBeUndefined();
    }
  });
});

describe('[ENT-API] port and settings file', () => {
  it('the variable wins over config.json, which wins over the default', () => {
    fs.mkdirSync(home, { recursive: true });
    expect(resolvePort({}, readConfig(home))).toEqual({ port: brand.defaultPort, source: 'default' });
    fs.writeFileSync(path.join(home, 'config.json'), '{ "port": 50001 }');
    expect(resolvePort({}, readConfig(home))).toEqual({ port: 50001, source: 'config' });
    expect(resolvePort({ [envVar.port]: '50002' }, readConfig(home))).toEqual({ port: 50002, source: 'env' });
    expect(resolvePort({ [envVar.port]: 'abc' }, readConfig(home))).toEqual({ port: 50001, source: 'config' });
    expect(resolvePort({ [envVar.port]: '70000' }, {})).toEqual({ port: brand.defaultPort, source: 'default' });
    fs.writeFileSync(path.join(home, 'config.json'), '[1]');
    expect(readConfig(home)).toEqual({});
    fs.writeFileSync(path.join(home, 'config.json'), '{ "port": "47000" }');
    expect(readConfig(home)).toEqual({ port: 47000 });
  });

  it('reads price rows from config.json; a block with one bad row is left out whole and named', () => {
    fs.mkdirSync(home, { recursive: true });
    const one = { input: 1, cacheWrite5m: 1, cacheWrite1h: 1, cacheRead: 1, output: 1 };
    const prices = { asOf: '2026-12-01', models: { 'claude-opus-5-5': one } };
    fs.writeFileSync(path.join(home, 'config.json'), JSON.stringify({ port: 47000, prices }));
    expect(readConfig(home)).toEqual({ port: 47000, prices });
    const bad = { asOf: '2026-12-01', models: { 'claude-opus-5-5': one, 'claude-x': { ...one, output: -1 } } };
    fs.writeFileSync(path.join(home, 'config.json'), JSON.stringify({ port: 47000, prices: bad }));
    expect(readConfig(home)).toEqual({ port: 47000, ignored: ['prices'] });
  });

  it('prices imported usage with the rows of config.json; other models keep the table (docs/07 §5)', async () => {
    fs.mkdirSync(home, { recursive: true });
    const one = { input: 1, cacheWrite5m: 1, cacheWrite1h: 1, cacheRead: 1, output: 1 };
    fs.writeFileSync(
      path.join(home, 'config.json'),
      JSON.stringify({ prices: { asOf: '2026-12-01', models: { 'claude-opus-5-5': one } } }),
    );
    fs.cpSync(FIXTURES, path.join(tmp, 'agent'), { recursive: true });
    const lines: Record<string, unknown>[] = [];
    const e = await start({ log: (entry) => lines.push({ ...entry }) });
    const client = new EngineClient({ port: e.port, token: e.token });
    expect((await client.importNow()).ok).toBe(true);
    const s = await client.session('5d1a0c2e-7b3f-4c1d-9a2e-000000000001');
    if (!s.ok) throw new Error('the imported session is missing');
    // Opus 5.5 at 1 $ per million for every kind: (18 + 308 + 67100 + 2350) / 1e6 = 0.069776
    // (the table would give (18 × 4 + 2350 × 5 + 67100 × 0.2 + 308 × 20) / 1e6 = 0.031402).
    expect(s.data.usage.byModel['claude-opus-5-5']?.costUsd).toBeCloseTo(0.069776, 10);
    // Haiku 5.5 from the table: (5 × 0.1 + 1200 × 0.125 + 3000 × 0.01 + 40 × 0.5) / 1e6 = 200.5 / 1e6
    expect(s.data.usage.byModel['claude-haiku-5-5']?.costUsd).toBeCloseTo(0.0002005, 10);
    expect(lines.filter((l) => l.msg === 'config key ignored')).toEqual([]);
  });

  it('a bad price block is logged and the table is used', async () => {
    fs.mkdirSync(home, { recursive: true });
    fs.writeFileSync(path.join(home, 'config.json'), JSON.stringify({ prices: { asOf: 'yesterday', models: {} } }));
    const lines: Record<string, unknown>[] = [];
    await start({ log: (entry) => lines.push({ ...entry }) });
    expect(lines.filter((l) => l.msg === 'config key ignored')).toEqual([
      { level: 'warn', msg: 'config key ignored', code: 'prices' },
    ]);
  });
});

describe('[GUV-YEREL] start and stop', () => {
  it('starts on 127.0.0.1, writes the lock and the token, and is found by the command line', async () => {
    const e = await start();
    expect(e.port).toBeGreaterThan(0);
    expect(readLock(home)).toMatchObject({ pid: process.pid, port: e.port, version: '0.0.0-test' });
    expect(readToken(home)).toBe(e.token);
    if (POSIX) expect(fs.statSync(path.join(home, 'token')).mode & 0o777).toBe(0o600);
    expect(findEngine(home)).toEqual({ port: e.port, token: e.token, pid: process.pid });
    const code = await new EngineClient({ port: e.port, token: e.token }).authCode();
    expect(code.ok).toBe(true);
    if (code.ok)
      expect(signInUrl(e.port, code.data.code)).toBe(`http://127.0.0.1:${e.port}/#/auth?t=${code.data.code}`);
  });

  // A running engine listens on the port its lock names (the lock is written once the port listens),
  // so the stand-in here is a live process's lock with a listening port. Before A13 the port was not
  // looked at; since plan finding P8 a lock whose port refuses connections is no engine's.
  it('a second engine while one runs is refused', async () => {
    fs.mkdirSync(home, { recursive: true });
    const server = net.createServer();
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    const port = (server.address() as net.AddressInfo).port;
    try {
      const held = { pid: process.ppid, port, startedAt: 0, version: '' };
      fs.writeFileSync(path.join(home, LOCK_FILE), JSON.stringify(held));
      await expect(start()).rejects.toMatchObject({ code: 'already-running' });
      expect(readLock(home)).toEqual(held);
    } finally {
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }
  });

  it('a lock whose live process listens on nothing is no engine: the new engine takes it over', async () => {
    fs.mkdirSync(home, { recursive: true });
    const server = net.createServer();
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    const port = (server.address() as net.AddressInfo).port;
    await new Promise<void>((resolve) => server.close(() => resolve()));
    fs.writeFileSync(
      path.join(home, LOCK_FILE),
      JSON.stringify({ pid: process.ppid, port, startedAt: 0, version: 'reused pid' }),
    );
    const lines: string[] = [];
    const e = await start({ log: (entry) => lines.push(`${entry.level} ${entry.code ?? ''}`) });
    expect(readLock(home)).toMatchObject({ pid: process.pid, port: e.port, version: '0.0.0-test' });
    expect(lines).toContain('warn stale-lock');
  });

  it('no engine starts while the records are deleted or rebuilt', async () => {
    fs.mkdirSync(home, { recursive: true });
    const held = { pid: process.ppid, port: 0, startedAt: 0, version: 'data', maintenance: true };
    fs.writeFileSync(path.join(home, LOCK_FILE), JSON.stringify(held));
    await expect(start()).rejects.toMatchObject({ code: 'already-running' });
    expect(readLock(home)).toEqual(held);
  });

  it('the stop route needs the token, answers first, then frees the port and the lock', async () => {
    const e = await start();
    const anon = await fetch(`http://127.0.0.1:${e.port}/api/v1/engine/stop`, { method: 'POST' });
    expect(anon.status).toBe(401);
    expect(Problem.parse(await anon.json()).code).toBe('unauthorized');
    const r = await new EngineClient({ port: e.port, token: e.token }).stop();
    expect(r).toEqual({ ok: true, status: 202, data: { stopping: true } });
    await e.stopped;
    expect(fs.existsSync(path.join(home, LOCK_FILE))).toBe(false);
    expect(findEngine(home)).toBeUndefined();
    const after = await new EngineClient({ port: e.port, token: e.token }, 500).authCode();
    expect(after).toEqual({ ok: false, status: undefined });
  });

  it('the log says when it started and stopped, without the token', async () => {
    const lines: unknown[] = [];
    const e = await start({ log: (entry) => lines.push(entry) });
    await e.stop();
    expect(lines).toEqual([
      { level: 'info', msg: 'started', port: e.port },
      { level: 'info', msg: 'stopped' },
    ]);
    const clock = { now: () => 1_795_176_000_000 };
    fileLogger(home, clock)({ level: 'error', msg: 'start-failed', code: 'port-in-use' });
    const text = fs.readFileSync(path.join(home, LOG_DIR, LOG_FILE), 'utf8');
    expect(JSON.parse(text)).toEqual({
      ts: 1_795_176_000_000,
      level: 'error',
      msg: 'start-failed',
      code: 'port-in-use',
    });
    expect(text).not.toContain(e.token);
  });

  it('the log level variable drops the lines below it', () => {
    expect(logLevel({})).toBe('info');
    expect(logLevel({ [envVar.logLevel]: ' WARN ' })).toBe('warn');
    expect(logLevel({ [envVar.logLevel]: 'error' })).toBe('error');
    expect(logLevel({ [envVar.logLevel]: 'verbose' })).toBe('info');
    const clock = { now: () => 1_795_176_000_000 };
    const log = fileLogger(home, clock, 'warn');
    log({ level: 'info', msg: 'started', port: 1 });
    log({ level: 'warn', msg: 'slow' });
    log({ level: 'error', msg: 'internal', code: 'x' });
    const lines = fs
      .readFileSync(path.join(home, LOG_DIR, LOG_FILE), 'utf8')
      .trim()
      .split(/\r?\n/);
    expect(lines.map((l) => JSON.parse(l).msg)).toEqual(['slow', 'internal']);
    expect(logLevel({ [envVar.logLevel]: 'debug' })).toBe('debug');
  });

  it('a busy port is reported, not swapped for another one', async () => {
    const first = await start();
    const otherHome = path.join(tmp, 'other-home');
    await expect(
      startEngine({ home: otherHome, env: {}, userHome: tmp, port: first.port, version: 'x' }),
    ).rejects.toMatchObject({ code: 'port-in-use' });
    expect(fs.existsSync(path.join(otherHome, LOCK_FILE))).toBe(false);
  });
});

describe('[ENT-API] import inside the engine', () => {
  it('reads the session logs, and its sessions are in the API at once', async () => {
    fs.cpSync(FIXTURES, path.join(tmp, 'agent'), { recursive: true });
    const e = await start();
    const client = new EngineClient({ port: e.port, token: e.token });
    const r = await client.importNow();
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    // The same files the command line test counts by hand: 2 files, 17 of 20 lines, 1 session.
    expect(ImportResult.parse(r.data)).toMatchObject({
      dir: path.join(tmp, 'agent'),
      files: 2,
      unchanged: 0,
      lines: 20,
      recognized: 17,
      rate: 0.85,
      events: 17,
      sessions: 1,
    });
    const projects = await client.projects();
    expect(projects.ok && projects.data.items.length).toBe(1);
    // The session and its events through the client's own routes.
    const projectId = projects.ok ? (projects.data.items[0]?.id ?? '') : '';
    const sessions = await client.sessions(projectId);
    expect(sessions.ok && sessions.data.items.length).toBe(1);
    const sessionId = sessions.ok ? (sessions.data.items[0]?.id ?? '') : '';
    const one = await client.session(sessionId);
    expect(one.ok && one.data.id).toBe(sessionId);
    const all = await client.events(sessionId);
    expect(all.ok && all.data.items.length).toBe(17);
    const usage = await client.events(sessionId, ['usage.request']);
    const usageKinds = usage.ok ? usage.data.items.map((e) => e.kind) : [];
    expect(usageKinds.length).toBeGreaterThan(0);
    expect(usageKinds.every((k) => k === 'usage.request')).toBe(true);
    expect(usageKinds.length).toBe(all.ok ? all.data.items.filter((e) => e.kind === 'usage.request').length : -1);
    expect((await client.session('no-such-session')).status).toBe(404);
    const again = await client.importNow();
    expect(again.ok && again.data).toMatchObject({ files: 2, unchanged: 2, events: 0 });
  });

  it('at the debug level each accepted event is one line with its kind, channel and session only', async () => {
    fs.cpSync(FIXTURES, path.join(tmp, 'agent'), { recursive: true });
    const lines: Record<string, unknown>[] = [];
    const e = await start({ log: (entry) => lines.push({ ...entry }), logLevel: 'debug' });
    const r = await new EngineClient({ port: e.port, token: e.token }).importNow();
    expect(r.ok && r.data.events).toBe(17);
    const events = lines.filter((l) => l.msg === 'event');
    expect(events).toHaveLength(17);
    for (const l of events) {
      expect(Object.keys(l).sort()).toEqual(['channel', 'kind', 'level', 'msg', 'session']);
      expect(l.level).toBe('debug');
    }
    expect(JSON.stringify(lines)).not.toContain(e.token);
    // Without the debug level nothing is written per event.
    const quiet: unknown[] = [];
    await e.stop();
    const again = await start({ log: (entry) => quiet.push(entry) });
    await new EngineClient({ port: again.port, token: again.token }).importNow();
    expect(quiet.filter((l) => (l as { msg: string }).msg === 'event')).toEqual([]);
  });

  it('refuses a relative folder, and the route needs the token', async () => {
    const e = await start();
    const r = await fetch(`http://127.0.0.1:${e.port}/api/v1/import`, {
      method: 'POST',
      headers: { authorization: `Bearer ${e.token}`, 'content-type': 'application/json' },
      body: JSON.stringify({ dir: 'relative/path' }),
    });
    expect(r.status).toBe(422);
    expect(Problem.parse(await r.json()).detail).toBe('dir');
    const anon = await fetch(`http://127.0.0.1:${e.port}/api/v1/import`, { method: 'POST' });
    expect(anon.status).toBe(401);
  });

  it('two imports at once: one reads, the other is told one is running (T7, A3 audit)', async () => {
    // Enough files that the first import is still reading when the second request comes in.
    const FILES = 200;
    const dir = path.join(tmp, 'agent', 'projects', '-Users-demo-shop');
    fs.mkdirSync(dir, { recursive: true });
    const one = fs.readFileSync(
      path.join(FIXTURES, 'projects', '-Users-demo-shop', '5d1a0c2e-7b3f-4c1d-9a2e-000000000001.jsonl'),
    );
    for (let i = 0; i < FILES; i++) {
      fs.writeFileSync(path.join(dir, `5d1a0c2e-7b3f-4c1d-9a2e-${String(i + 1).padStart(12, '0')}.jsonl`), one);
    }
    const e = await start();
    const post = () =>
      fetch(`http://127.0.0.1:${e.port}/api/v1/import`, {
        method: 'POST',
        headers: { authorization: `Bearer ${e.token}`, 'content-type': 'application/json' },
        body: '{}',
      });
    const both = await Promise.all([post(), post()]);
    expect(both.map((r) => r.status).sort()).toEqual([200, 409]);
    const [ran, refused] = both[0]?.status === 200 ? both : [both[1], both[0]];
    expect(ImportResult.parse(await ran?.json())).toMatchObject({ files: FILES, unchanged: 0 });
    expect(Problem.parse(await refused?.json())).toMatchObject({ code: 'conflict', detail: 'import' });
    // The refused one left nothing half done: the next import finds every file read.
    const after = await post();
    expect(after.status).toBe(200);
    expect(ImportResult.parse(await after.json())).toMatchObject({ files: FILES, unchanged: FILES, events: 0 });
  });
});

describe('[GUV-YEREL] the demo is not the person’s data (G1, A3 audit)', () => {
  const FLOW = fileURLToPath(new URL('../../../fixtures/replays/alt-ajan-izin.jsonl', import.meta.url));

  it('its recorded limits are not stored and its hooks do not make the channel look alive', async () => {
    const e = await start({ demoFile: FLOW, demoSpeed: 1_000_000 });
    const get = async (p: string) =>
      (await fetch(`http://127.0.0.1:${e.port}${p}`, { headers: { authorization: `Bearer ${e.token}` } })).json();
    const started = (await (
      await fetch(`http://127.0.0.1:${e.port}/api/v1/demo`, {
        method: 'POST',
        headers: { authorization: `Bearer ${e.token}`, 'content-type': 'application/json' },
        body: '{}',
      })
    ).json()) as { sessionId: string };
    // The flow carries a status line with the five-hour and weekly limits, and ends the session.
    await vi.waitFor(
      async () =>
        expect(((await get(`/api/v1/sessions/${started.sessionId}`)) as { state: string }).state).toBe('ended'),
      { timeout: 5000 },
    );
    expect(LimitsReport.parse(await get('/api/v1/limits')).windows).toEqual([]);
    expect(Health.parse(await get('/api/v1/health')).lastEventAt).toEqual({});
  });
});
