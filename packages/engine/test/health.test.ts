// group: ENT-API, ENT-ALICI
// The format guard (docs/06 §8) and `GET /api/v1/health` (docs/18 §3, docs/04 §11). Rates and
// counts are worked out by hand from the records sent: the 21 sample hooks hold one unknown
// event (SomethingNew2027), the sample telemetry export five known records.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { FixedClock, type Health } from '@seyir/core';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { EngineClient } from '../src/client/client.ts';
import { FormatGuard } from '../src/health/guard.ts';
import { type RunningEngine, startEngine } from '../src/runtime/engine.ts';

const ROOT = fileURLToPath(new URL('../../../fixtures/claude-code/2.1.329/', import.meta.url));
const T0 = 1_795_176_000_000;

describe('[ENT-ALICI] format guard', () => {
  it('keeps another agent’s channels apart from Claude Code’s (decision 0032 annex 4)', () => {
    const guard = new FormatGuard({ clock: new FixedClock(T0) });
    guard.note('hook', { name: 'Stop' });
    for (let i = 0; i < 3; i++) guard.note('hook', { name: 'PostToolUse', unknown: true }, 'codex');
    guard.observe({
      id: 'e-1',
      ts: T0 - 5,
      sessionId: 's-1',
      agent: 'codex',
      channel: 'hook',
      kind: 'session.ended',
      reason: 'other',
    });
    expect(guard.report()).toEqual([
      expect.objectContaining({ channel: 'hook', agent: 'codex', received: 3, recognized: 0, rate: 0 }),
      expect.objectContaining({ channel: 'hook', received: 1, recognized: 1, rate: 1 }),
    ]);
    expect(guard.report()[1]).not.toHaveProperty('agent');
    // Claude Code's first-hook signal (`lastEventAt.hook`) does not move for a Codex hook.
    expect(guard.lastEventAt()).toEqual({ 'codex:hook': T0 - 5 });
  });
  it('takes the rate over the last 200 records and calls a channel low only over 20 of them', () => {
    const guard = new FormatGuard({ clock: new FixedClock(T0) });
    for (let i = 0; i < 9; i++) guard.note('hook', { name: 'Stop' });
    guard.note('hook', { name: 'SomethingNew', unknown: true });
    // 9 of 10: too few records to judge.
    expect(guard.report()[0]).toMatchObject({ channel: 'hook', window: 10, rate: 0.9, low: false });
    for (let i = 0; i < 6; i++) guard.note('hook', { name: 'SomethingNew', unknown: true });
    for (let i = 0; i < 4; i++) guard.note('hook', { name: 'Stop' });
    // 13 of 20 = 0.65, under 0.8 over a large enough window.
    expect(guard.report()[0]).toMatchObject({ window: 20, rate: 0.65, low: true, received: 20, recognized: 13 });
    for (let i = 0; i < 200; i++) guard.note('hook', { name: 'Stop' });
    // The window holds the last 200; the totals keep counting.
    expect(guard.report()[0]).toMatchObject({ window: 200, rate: 1, low: false, received: 220, recognized: 213 });
    expect(guard.report()[0]?.unknownNames).toEqual([{ name: 'SomethingNew', count: 7 }]);
  });

  it('counts missing fields as event.field, unreadable bodies by reason, most frequent first', () => {
    const guard = new FormatGuard({ clock: new FixedClock(T0) });
    guard.note('otel', { name: 'api_request', missing: 'output_tokens' });
    guard.note('otel', { name: 'api_request', missing: 'output_tokens' });
    guard.note('otel', { missing: 'event.name' });
    guard.note('otel', { invalid: 'json' });
    guard.note('otel', { invalid: 'content-type' });
    guard.note('otel', { invalid: 'content-type' });
    const [otel] = guard.report();
    expect(otel).toMatchObject({ channel: 'otel', received: 6, recognized: 0, lastRecordAt: T0 });
    expect(otel?.missingFields).toEqual([
      { name: 'api_request.output_tokens', count: 2 },
      { name: 'event.name', count: 1 },
    ]);
    expect(otel?.invalid).toEqual([
      { name: 'content-type', count: 2 },
      { name: 'json', count: 1 },
    ]);
  });

  it('keeps 50 distinct names and counts the rest together; shows ten', () => {
    const guard = new FormatGuard({ clock: new FixedClock(T0) });
    for (let i = 0; i < 60; i++) guard.note('otel', { name: `e${String(i).padStart(2, '0')}`, unknown: true });
    guard.note('otel', { name: 'e59', unknown: true });
    const names = guard.report()[0]?.unknownNames ?? [];
    // e50..e59 went to <other> (11 records with the repeat); then e00..e08 by name.
    expect(names[0]).toEqual({ name: '<other>', count: 11 });
    expect(names.slice(1).map((n) => n.name)).toEqual(['e00', 'e01', 'e02', 'e03', 'e04', 'e05', 'e06', 'e07', 'e08']);
  });

  it('an import sets the session log channel to that import; an empty import changes nothing', () => {
    const guard = new FormatGuard({ clock: new FixedClock(T0) });
    guard.noteImport(20, 17);
    expect(guard.report()).toEqual([
      expect.objectContaining({ channel: 'transcript', window: 20, rate: 0.85, low: false, received: 20 }),
    ]);
    guard.noteImport(100, 50);
    guard.noteImport(0, 0);
    expect(guard.report()[0]).toMatchObject({ window: 100, rate: 0.5, low: true, received: 120, recognized: 67 });
  });

  it('an import of another agent’s logs is judged on that agent’s channel alone (A12 gate, test finding 16)', () => {
    const guard = new FormatGuard({ clock: new FixedClock(T0) });
    guard.noteImport(30, 12, 'codex');
    guard.noteImport(25, 25);
    // 12 of 30 = 0.4 for Codex; 25 of 25 for Claude Code; Gemini has no channel yet.
    expect(guard.report()).toEqual([
      expect.objectContaining({ channel: 'transcript', agent: 'codex', window: 30, rate: 0.4, low: true }),
      expect.objectContaining({ channel: 'transcript', window: 25, rate: 1, low: false }),
    ]);
    expect(guard.isLow('transcript', 'codex')).toBe(true);
    expect(guard.isLow('transcript', 'claude-code')).toBe(false);
    expect(guard.isLow('transcript', 'gemini-cli')).toBe(false);
    // Lines read live after the import judge the channel from then on: 20 of 20.
    guard.noteLines('transcript', 20, 20, 'codex');
    expect(guard.report()[0]).toMatchObject({ window: 20, rate: 1, low: false, received: 50, recognized: 32 });
    expect(guard.isLow('transcript', 'codex')).toBe(false);
  });

  it('reports a new agent version once; a restored one is not news', () => {
    const clock = new FixedClock(T0);
    const seen: string[] = [];
    const guard = new FormatGuard({ clock, onVersion: (v) => seen.push(`${v.version}/${v.channel}`) });
    guard.restoreVersion({ agent: 'claude-code', version: '2.1.300', channel: 'otel', seenAt: 5 });
    guard.restoreVersion({ agent: 'claude-code', version: 7 });
    expect(guard.agents()).toEqual([{ agent: 'claude-code', version: '2.1.300', channel: 'otel', seenAt: 5 }]);
    guard.seeVersion('claude-code', '2.1.300', 'statusline');
    clock.advance(1000);
    guard.seeVersion('claude-code', '2.1.329', 'statusline');
    guard.seeVersion('claude-code', '2.1.329', 'otel');
    expect(seen).toEqual(['2.1.329/statusline']);
    expect(guard.agents()).toEqual([{ agent: 'claude-code', version: '2.1.329', channel: 'otel', seenAt: T0 + 1000 }]);
  });
});

let tmp: string;
let engines: RunningEngine[];

beforeEach(() => {
  tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'saglik-'));
  engines = [];
});

afterEach(async () => {
  for (const e of engines) await e.stop();
  fs.rmSync(tmp, { recursive: true, force: true });
});

async function start(): Promise<RunningEngine> {
  const e = await startEngine({
    home: path.join(tmp, 'home'),
    env: { CLAUDE_CONFIG_DIR: path.join(tmp, 'agent') },
    userHome: path.join(tmp, 'user'),
    port: 0,
    version: '0.0.0-test',
    sweepMs: 60_000,
    stopDelayMs: 0,
  });
  engines.push(e);
  return e;
}

function post(e: RunningEngine, route: string, body: string, type = 'application/json') {
  return fetch(`http://127.0.0.1:${e.port}${route}`, {
    method: 'POST',
    headers: { authorization: `Bearer ${e.token}`, 'content-type': type },
    body,
  });
}

async function healthWhen(e: RunningEngine, ready: (h: Health) => boolean): Promise<Health> {
  const client = new EngineClient({ port: e.port, token: e.token });
  for (const until = Date.now() + 10_000; Date.now() < until; await new Promise((w) => setTimeout(w, 20))) {
    const r = await client.health();
    if (r.ok && ready(r.data)) return r.data;
  }
  throw new Error('health never got there');
}

describe('[ENT-API] health', () => {
  it('reports the channels, the guard and the agent version from what arrived', async () => {
    const e = await start();
    const hooks = fs.readdirSync(path.join(ROOT, 'hooks')).filter((f) => f.endsWith('.json'));
    expect(hooks).toHaveLength(21);
    for (const f of hooks)
      await post(e, '/ingest/claude-code/hooks', fs.readFileSync(path.join(ROOT, 'hooks', f), 'utf8'));
    await post(e, '/ingest/claude-code/hooks', '{ not json');
    await post(
      e,
      '/ingest/claude-code/statusline',
      fs.readFileSync(path.join(ROOT, 'statusline', 'statusline.json'), 'utf8'),
    );
    await post(e, '/ingest/otlp/v1/logs', fs.readFileSync(path.join(ROOT, 'otlp', 'logs.json'), 'utf8'));
    await post(e, '/ingest/otlp/v1/logs', 'x', 'application/x-protobuf');

    const h = await healthWhen(e, (x) => ['hook', 'otel', 'statusline'].every((c) => c in x.lastEventAt));
    expect(h).toMatchObject({ version: '0.0.0-test', queue: 0, dropped: 0 });
    expect(h.storeBytes).toBeGreaterThan(0);
    const byChannel = Object.fromEntries(h.format.map((f) => [f.channel, f]));
    // 21 sample hooks and one broken body: 20 recognised of 22.
    expect(byChannel.hook).toMatchObject({ received: 22, recognized: 20, window: 22, low: false });
    expect(byChannel.hook?.rate).toBeCloseTo(20 / 22, 9);
    expect(byChannel.hook?.unknownNames).toEqual([{ name: 'SomethingNew2027', count: 1 }]);
    expect(byChannel.hook?.invalid).toEqual([{ name: 'json', count: 1 }]);
    // Five sample records and one protobuf body the receiver does not read.
    expect(byChannel.otel).toMatchObject({ received: 6, recognized: 5, window: 6 });
    expect(byChannel.otel?.invalid).toEqual([{ name: 'content-type', count: 1 }]);
    expect(byChannel.statusline).toMatchObject({ received: 1, recognized: 1, rate: 1 });
    // The telemetry export came last: its resource version is the one kept.
    expect(h.agents).toEqual([
      { agent: 'claude-code', version: '2.1.329', channel: 'otel', seenAt: expect.any(Number) },
    ]);

    const anon = await fetch(`http://127.0.0.1:${e.port}/api/v1/health`);
    expect(anon.status).toBe(401);
  });

  it('the agent version survives a restart; an import fills the session log channel', async () => {
    const first = await start();
    await post(
      first,
      '/ingest/claude-code/statusline',
      fs.readFileSync(path.join(ROOT, 'statusline', 'statusline.json'), 'utf8'),
    );
    await healthWhen(first, (x) => x.agents.length === 1);
    await first.stop();

    fs.cpSync(path.join(ROOT, 'transcripts'), path.join(tmp, 'agent'), { recursive: true });
    const second = await start();
    const client = new EngineClient({ port: second.port, token: second.token });
    const before = await client.health();
    expect(before.ok && before.data.agents).toEqual([
      { agent: 'claude-code', version: '2.1.90', channel: 'statusline', seenAt: expect.any(Number) },
    ]);
    expect(before.ok && before.data.format).toEqual([]);
    expect((await client.importNow()).ok).toBe(true);
    const after = await client.health();
    // The same session logs the import test counts: 17 of 20 lines.
    expect(after.ok && after.data.format).toEqual([
      expect.objectContaining({
        channel: 'transcript',
        received: 20,
        recognized: 17,
        window: 20,
        rate: 0.85,
        low: false,
      }),
    ]);
    expect(after.ok && Object.keys(after.data.lastEventAt)).toEqual(['transcript']);
  });
});
