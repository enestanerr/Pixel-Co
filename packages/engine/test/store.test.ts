// group: ENT-DEPO
// Store contract (docs/05 §5): migrations, append-only events, filling missing fields
// from a duplicate, retention and rebuild, maps and the file index. Every contract case runs on both stores.
import { copyFileSync, mkdirSync, mkdtempSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { fileURLToPath } from 'node:url';
import { FixedClock, ProjectMap, SeyirEvent } from '@seyir/core';
import { afterEach, describe, expect, it } from 'vitest';
import { SeyirError } from '../src/errors.ts';
import { loadMigrations, MemoryStore, SqliteStore, STORE_VERSION, type Store } from '../src/store/index.ts';

const T0 = 1_795_176_000_000;
const clock = () => new FixedClock(T0);
const dirs: string[] = [];

function tempDir(): string {
  const d = mkdtempSync(path.join(tmpdir(), 'store-test-'));
  dirs.push(d);
  return d;
}

afterEach(() => {
  for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true });
});

const ev = (fields: Record<string, unknown>): SeyirEvent =>
  SeyirEvent.parse({ sessionId: 's1', agent: 'claude-code', ...fields });

const finished = (id: string, channel: string, extra: Record<string, unknown> = {}) =>
  ev({ id, ts: T0 + 10, kind: 'tool.finished', channel, toolUseId: 'tu1', tool: 'Bash', ok: true, ...extra });

const ended = (id: string, ts: number, sessionId = 's1') =>
  ev({ id, ts, sessionId, kind: 'session.ended', channel: 'hook', reason: 'clear' });

const stores: Array<[string, () => Store]> = [
  ['MemoryStore', () => new MemoryStore()],
  ['SqliteStore', () => SqliteStore.open(path.join(tempDir(), 'data.db'), { clock: clock() })],
];

describe.each(stores)('[ENT-DEPO] %s contract', (_name, make) => {
  it('stores a new event and returns it as stored', () => {
    const s = make();
    const e = ended('01A', T0);
    expect(s.append(e)).toEqual({ outcome: 'inserted', event: e });
    expect(s.getEvent('01A')).toEqual(e);
    expect(s.countEvents()).toBe(1);
    s.close();
  });

  it('an id already stored is a replay: nothing is overwritten', () => {
    const s = make();
    s.append(ended('01A', T0));
    const again = { ...ended('01A', T0 + 5), reason: 'other' } as SeyirEvent;
    expect(s.append(again)).toEqual({ outcome: 'duplicate', event: ended('01A', T0) });
    expect(s.events()).toEqual([ended('01A', T0)]);
    s.close();
  });

  it('events without a dedupe key are never merged', () => {
    const s = make();
    s.append(ended('01A', T0));
    s.append(ended('01B', T0));
    expect(s.countEvents()).toBe(2);
    s.close();
  });

  it('a lower-priority duplicate only fills fields the stored event lacks', () => {
    const s = make();
    s.append(finished('01A', 'hook', { exitCode: 0 }));
    const r = s.append(finished('01B', 'transcript', { exitCode: 3, durationMs: 900 }));
    expect(r.outcome).toBe('merged');
    expect(r.event).toMatchObject({ id: '01A', channel: 'hook', exitCode: 0, durationMs: 900 });
    expect(s.getEvent('01A')).toEqual(r.event);
    expect(s.getEvent('01B')).toBeUndefined();
    expect(s.countEvents()).toBe(1);
    s.close();
  });

  it('a higher-priority duplicate takes over values and keeps the stored id', () => {
    const s = make();
    s.append(finished('01A', 'transcript', { exitCode: 3, durationMs: 900 }));
    const r = s.append(finished('01B', 'hook', { exitCode: 1 }));
    expect(r).toMatchObject({ outcome: 'merged', event: { id: '01A', channel: 'hook', exitCode: 1, durationMs: 900 } });
    expect(s.events({ kinds: ['tool.finished'] })).toEqual([r.event]);
    s.close();
  });

  it('a duplicate that adds nothing leaves the stored event as it was', () => {
    const s = make();
    const first = finished('01A', 'hook', { durationMs: 5 });
    s.append(first);
    expect(s.append(finished('01B', 'otel', { durationMs: 7 }))).toEqual({ outcome: 'duplicate', event: first });
    s.close();
  });

  it('appendMany applies the same rule to each event in order', () => {
    const s = make();
    const out = s.appendMany([finished('01A', 'hook'), finished('01B', 'mod', { durationMs: 4 }), ended('01C', T0)]);
    expect(out.map((r) => r.outcome)).toEqual(['inserted', 'merged', 'inserted']);
    expect(s.countEvents()).toBe(2);
    s.close();
  });

  it('filters by session, kind and time and replays in time order', () => {
    const s = make();
    s.append(ended('01C', T0 + 3));
    s.append(ended('01A', T0 + 1));
    s.append(ended('01B', T0 + 1, 's2'));
    s.append(finished('01D', 'hook'));
    expect(s.events().map((e) => e.id)).toEqual(['01A', '01B', '01C', '01D']);
    expect(s.events({ sessionId: 's1' }).map((e) => e.id)).toEqual(['01A', '01C', '01D']);
    expect(s.events({ kinds: ['session.ended'], since: T0 + 2 }).map((e) => e.id)).toEqual(['01C']);
    expect(s.events({ until: T0 + 3 }).map((e) => e.id)).toEqual(['01A', '01B']);
    expect(s.events({ kinds: [] })).toEqual([]);
    expect(s.countEvents({ sessionId: 's1', kinds: ['session.ended'] })).toBe(2);
    s.close();
  });

  it('pages newest first by id with a before cursor', () => {
    const s = make();
    for (const id of ['01A', '01B', '01C', '01D', '01E']) s.append(ended(id, T0));
    const page1 = s.events({ order: 'id-desc', limit: 2 });
    expect(page1.map((e) => e.id)).toEqual(['01E', '01D']);
    const page2 = s.events({ order: 'id-desc', limit: 2, before: page1.at(-1)?.id });
    expect(page2.map((e) => e.id)).toEqual(['01C', '01B']);
    s.close();
  });

  it('pages in time order with an after cursor: a later time, or the same time and a later id', () => {
    const s = make();
    s.append(ended('01E', T0 + 1));
    s.append(ended('01B', T0 + 2));
    s.append(ended('01A', T0 + 2));
    s.append(ended('01C', T0 + 2));
    s.append(ended('01D', T0 + 3, 's2'));
    const page1 = s.events({ limit: 2 });
    expect(page1.map((e) => e.id)).toEqual(['01E', '01A']);
    const page2 = s.events({ limit: 2, after: { ts: T0 + 2, id: '01A' } });
    expect(page2.map((e) => e.id)).toEqual(['01B', '01C']);
    expect(s.events({ limit: 2, after: { ts: T0 + 2, id: '01C' } }).map((e) => e.id)).toEqual(['01D']);
    expect(s.events({ sessionId: 's1', after: { ts: T0 + 2, id: '01B' } }).map((e) => e.id)).toEqual(['01C']);
    // Rejection: neither an earlier time with a later id nor the cursor event itself comes back.
    expect(s.events({ after: { ts: T0 + 3, id: '01D' } })).toEqual([]);
    expect(s.events({ after: { ts: T0 + 2, id: '01Z' } }).map((e) => e.id)).toEqual(['01D']);
    s.close();
  });

  it('retention deletes old events only; usage rollups and sessions stay', () => {
    const s = make();
    s.append(ended('01A', T0));
    s.append(ended('01B', T0 + 100));
    s.upsertSession({ id: 's1', agent: 'claude-code', startedAt: T0, state: 'ended', summary: { tools: 1 } });
    s.upsertUsage(usage('s1'));
    expect(s.purgeEvents(T0 + 50)).toBe(1);
    expect(s.events().map((e) => e.id)).toEqual(['01B']);
    expect(s.usage('s1')).toEqual([usage('s1')]);
    expect(s.getSession('s1')?.summary).toEqual({ tools: 1 });
    s.close();
  });

  it('after retention removes a keyed event, the same fact can be stored again', () => {
    const s = make();
    s.append(finished('01A', 'hook'));
    s.purgeEvents(T0 + 1000);
    expect(s.append(finished('01B', 'hook')).outcome).toBe('inserted');
    s.close();
  });

  it('rebuild: derived tables are cleared, events and projects stay', () => {
    const s = make();
    s.append(ended('01A', T0));
    s.upsertProject(project('p1', T0));
    s.upsertSession({ id: 's1', agent: 'claude-code', startedAt: T0, state: 'ended', summary: { tools: 1 } });
    s.upsertUsage(usage('s1'));
    s.clearDerived();
    expect(s.getSession('s1')).toEqual({ id: 's1', agent: 'claude-code', startedAt: T0, state: 'ended' });
    expect(s.usage()).toEqual([]);
    expect(s.events()).toHaveLength(1);
    expect(s.projects()).toEqual([project('p1', T0)]);
    s.close();
  });

  it('projects and sessions are upserted and listed newest first', () => {
    const s = make();
    s.upsertProject(project('p1', T0));
    s.upsertProject(project('p2', T0 + 5));
    s.upsertProject({ ...project('p1', T0), lastSeen: T0 + 9 });
    expect(s.projects().map((p) => p.id)).toEqual(['p1', 'p2']);
    s.upsertSession({ id: 's1', projectId: 'p1', agent: 'claude-code', cwd: '/w', startedAt: T0, state: 'working' });
    s.upsertSession({ id: 's2', projectId: 'p2', agent: 'codex', startedAt: T0 + 1, state: 'idle' });
    s.upsertSession({
      id: 's1',
      projectId: 'p1',
      agent: 'claude-code',
      startedAt: T0,
      endedAt: T0 + 2,
      state: 'ended',
    });
    expect(s.sessions().map((x) => x.id)).toEqual(['s2', 's1']);
    expect(s.sessions({ projectId: 'p1' })).toEqual([
      { id: 's1', projectId: 'p1', agent: 'claude-code', startedAt: T0, endedAt: T0 + 2, state: 'ended' },
    ]);
    expect(s.sessions({ limit: 1 }).map((x) => x.id)).toEqual(['s2']);
    expect(s.getSession('nope')).toBeUndefined();
    s.close();
  });

  it('usage rollups are keyed by session, model and day', () => {
    const s = make();
    s.upsertUsage(usage('s1'));
    s.upsertUsage({ ...usage('s1'), inputTokens: 99 });
    s.upsertUsage({ ...usage('s1'), day: '2026-11-21' });
    expect(s.usage('s1').map((r) => [r.day, r.inputTokens])).toEqual([
      ['2026-11-20', 99],
      ['2026-11-21', 10],
    ]);
    s.close();
  });

  it('limit samples, setup changes and settings round-trip', () => {
    const s = make();
    s.addLimitSample({ ts: T0 + 2, kind: 'five_hour', usedPct: 30.5, resetsAt: T0 + 9, agent: 'claude-code' });
    s.addLimitSample({ ts: T0 + 1, kind: 'five_hour', usedPct: 20, agent: 'claude-code' });
    s.addLimitSample({ ts: T0 + 3, kind: 'seven_day', usedPct: 4, agent: 'claude-code' });
    expect(s.limitSamples('five_hour').map((r) => r.usedPct)).toEqual([20, 30.5]);
    expect(s.limitSamples(undefined, T0 + 2)).toHaveLength(2);

    s.addSetupChange({ id: 'c1', ts: T0, file: '/h/settings.json', backupPath: '/b/1', summary: 'hooks added' });
    expect(s.markSetupChangeUndone('c1', T0 + 5)).toBe(true);
    expect(s.markSetupChangeUndone('c1', T0 + 6)).toBe(false);
    expect(s.markSetupChangeUndone('nope', T0)).toBe(false);
    expect(s.setupChanges()).toEqual([
      { id: 'c1', ts: T0, file: '/h/settings.json', backupPath: '/b/1', summary: 'hooks added', undoneAt: T0 + 5 },
    ]);

    expect(s.getSetting('lang')).toBeUndefined();
    s.setSetting('lang', 'tr');
    s.setSetting('alerts', { contextPct: 80, on: true });
    s.setSetting('lang', 'en');
    expect(s.getSetting('lang')).toBe('en');
    expect(s.getSetting('alerts')).toEqual({ contextPct: 80, on: true });
    s.close();
  });

  it('a caller changing a returned event does not change the store', () => {
    const s = make();
    s.append(ended('01A', T0));
    const got = s.getEvent('01A') as { reason?: string };
    got.reason = 'changed';
    expect(s.getEvent('01A')).toEqual(ended('01A', T0));
    s.close();
  });

  it('sessions page after a cursor in listing order; an unknown cursor gives nothing', () => {
    const s = make();
    const row = (id: string, startedAt: number, projectId = 'p1') =>
      s.upsertSession({ id, projectId, agent: 'claude-code', startedAt, state: 'working' });
    row('s1', T0);
    row('s2', T0 + 1);
    row('s3', T0 + 1, 'p2');
    row('s4', T0 + 2);
    // Listing order: newest start first, then id: s4, s2, s3, s1.
    expect(s.sessions().map((x) => x.id)).toEqual(['s4', 's2', 's3', 's1']);
    expect(s.sessions({ before: 's4', limit: 2 }).map((x) => x.id)).toEqual(['s2', 's3']);
    expect(s.sessions({ before: 's3' }).map((x) => x.id)).toEqual(['s1']);
    expect(s.sessions({ projectId: 'p1', before: 's2' }).map((x) => x.id)).toEqual(['s1']);
    expect(s.sessions({ before: 's1' })).toEqual([]);
    expect(s.sessions({ before: 'nope' })).toEqual([]);
    s.close();
  });

  it('project stats count the sessions and list the agents seen', () => {
    const s = make();
    s.upsertSession({ id: 's1', projectId: 'p1', agent: 'codex', startedAt: T0, state: 'ended' });
    s.upsertSession({ id: 's2', projectId: 'p1', agent: 'claude-code', startedAt: T0, state: 'working' });
    s.upsertSession({ id: 's3', projectId: 'p1', agent: 'claude-code', startedAt: T0, state: 'working' });
    s.upsertSession({ id: 's4', projectId: 'p2', agent: 'gemini-cli', startedAt: T0, state: 'working' });
    expect(s.projectStats('p1')).toEqual({ sessions: 3, agents: ['claude-code', 'codex'] });
    expect(s.projectStats('none')).toEqual({ sessions: 0, agents: [] });
    s.close();
  });

  it('usage in a range: one project, inclusive days', () => {
    const s = make();
    s.upsertSession({ id: 's1', projectId: 'p1', agent: 'claude-code', startedAt: T0, state: 'working' });
    s.upsertSession({ id: 's2', projectId: 'p2', agent: 'claude-code', startedAt: T0, state: 'working' });
    for (const day of ['2026-11-19', '2026-11-20', '2026-11-21']) s.upsertUsage({ ...usage('s1'), day });
    s.upsertUsage(usage('s2'));
    const keys = (rows: ReturnType<Store['usageRange']>) => rows.map((r) => `${r.sessionId}@${r.day}`);
    expect(keys(s.usageRange({ projectId: 'p1', from: '2026-11-20', to: '2026-11-21' }))).toEqual([
      's1@2026-11-20',
      's1@2026-11-21',
    ]);
    expect(keys(s.usageRange({ from: '2026-11-20', to: '2026-11-20' }))).toEqual(['s1@2026-11-20', 's2@2026-11-20']);
    expect(keys(s.usageRange({ to: '2026-11-19' }))).toEqual(['s1@2026-11-19']);
    expect(s.usageRange({ projectId: 'p3' })).toEqual([]);
    s.close();
  });

  it('the newest limit sample of each kind, with the channel that measured it', () => {
    const s = make();
    s.addLimitSample({ ts: T0 + 1, kind: 'five_hour', usedPct: 20, agent: 'claude-code', channel: 'statusline' });
    s.addLimitSample({ ts: T0 + 2, kind: 'five_hour', usedPct: 30, agent: 'claude-code', channel: 'statusline' });
    s.addLimitSample({ ts: T0 + 2, kind: 'five_hour', usedPct: 31, agent: 'claude-code', channel: 'statusline' });
    s.addLimitSample({ ts: T0 + 3, kind: 'seven_day', usedPct: 4, resetsAt: T0 + 9, agent: 'claude-code' });
    s.addLimitSample({ ts: T0, kind: 'five_hour', usedPct: 99, agent: 'claude-code', channel: 'mod' });
    expect(s.latestLimitSamples()).toEqual([
      { ts: T0 + 2, kind: 'five_hour', usedPct: 31, agent: 'claude-code', channel: 'statusline' },
      { ts: T0 + 3, kind: 'seven_day', usedPct: 4, resetsAt: T0 + 9, agent: 'claude-code' },
    ]);
    s.close();
  });

  it('forecast checks: kept once, settled once, listed open or settled, pruned by age; a rebuild keeps them', () => {
    const s = make();
    const step = {
      id: 'step|p1|tasks|1|One',
      kind: 'step' as const,
      subject: 'p1|tasks|1|One',
      projectId: 'p1',
      madeAt: T0,
      low: 100,
      mid: 200.5,
      high: 300,
    };
    const other = { ...step, id: 'step|p2|tasks|1|One', subject: 'p2|tasks|1|One', projectId: 'p2', madeAt: T0 + 2 };
    const later = { ...step, id: 'step|p1|tasks|2|Two', subject: 'p1|tasks|2|Two', madeAt: T0 + 3 };
    const limit = {
      id: 'limit|w|1',
      kind: 'limit' as const,
      subject: 'claude-code|five_hour',
      madeAt: T0 + 1,
      low: 0,
      mid: 5000,
      resetsAt: T0 + 9000,
    };
    expect(s.addForecastCheck(step)).toBe(true);
    expect(s.addForecastCheck({ ...step, mid: 1 })).toBe(false);
    for (const r of [later, limit, other]) s.addForecastCheck(r);
    expect(s.openForecastChecks('step').map((r) => r.id)).toEqual([step.id, other.id, later.id]);
    expect(s.openForecastChecks('step', 'p1')).toEqual([
      { ...step, censored: false },
      { ...later, censored: false },
    ]);
    expect(s.openForecastChecks('limit')).toEqual([{ ...limit, censored: false }]);

    expect(s.settleForecastCheck(step.id, { actual: 250, censored: false, at: T0 + 10 })).toBe(true);
    expect(s.settleForecastCheck(step.id, { actual: 1, censored: false, at: T0 + 11 })).toBe(false);
    expect(s.settleForecastCheck('nope', { actual: 1, censored: false, at: T0 })).toBe(false);
    s.settleForecastCheck(later.id, { actual: 400, censored: false, at: T0 + 20 });
    s.settleForecastCheck(limit.id, { actual: 8999, censored: true, at: T0 + 9000 });
    expect(s.openForecastChecks('step').map((r) => r.id)).toEqual([other.id]);
    const settledStep = { ...step, actual: 250, censored: false, settledAt: T0 + 10 };
    const settledLater = { ...later, actual: 400, censored: false, settledAt: T0 + 20 };
    expect(s.settledForecastChecks('step', 'p1')).toEqual([settledLater, settledStep]);
    expect(s.settledForecastChecks('step', undefined, 1)).toEqual([settledLater]);
    expect(s.settledForecastChecks('step', 'p2')).toEqual([]);
    expect(s.settledForecastChecks('limit')).toEqual([
      { ...limit, actual: 8999, censored: true, settledAt: T0 + 9000 },
    ]);

    s.clearDerived();
    expect(s.settledForecastChecks('step')).toHaveLength(2);
    // The open one made before T0+3 and the one settled before T0+11 go; the others stay.
    expect(s.pruneForecastChecks(T0 + 3, T0 + 11)).toBe(2);
    expect(s.openForecastChecks('step')).toEqual([]);
    expect(s.settledForecastChecks('step')).toEqual([settledLater]);
    expect(s.settledForecastChecks('limit')).toHaveLength(1);
    s.close();
  });

  it('keeps one map per project, the newest in place of the one before; file rows are written, removed and replaced', () => {
    const s = make();
    expect(s.latestMap('p1')).toBeUndefined();
    expect(s.fileIndex('p1')).toEqual([]);
    const first = mapOf(T0, ['a.ts', 'b.ts']);
    const second = mapOf(T0 + 1, ['a.ts']);
    s.saveMap('p1', first);
    s.saveMap('p2', mapOf(T0, ['z.ts']));
    expect(s.latestMap('p1')).toEqual(first);
    s.saveMap('p1', second);
    expect(s.latestMap('p1')).toEqual(second);
    expect(s.latestMap('p2')?.nodes.map((n) => n.path)).toEqual(['z.ts']);
    // A map taken out and changed does not change the stored one.
    const out = s.latestMap('p1');
    out?.nodes.pop();
    expect(s.latestMap('p1')).toEqual(second);

    const row = (p: string, hash: string) => ({
      path: p,
      size: 10,
      mtimeMs: T0 + 0.5,
      hash,
      lang: 'typescript',
      layer: 'service' as const,
      facts: { v: '1|x', lines: 3 },
    });
    s.writeFileIndex('p1', [row('b.ts', 'h2'), row('a.ts', 'h1')], []);
    s.writeFileIndex('p2', [row('z.ts', 'h9')], []);
    expect(s.fileIndex('p1')).toEqual([row('a.ts', 'h1'), row('b.ts', 'h2')]);
    // An upsert changes a row, a removal drops one, other projects stay.
    s.writeFileIndex('p1', [row('a.ts', 'h3'), row('c.ts', 'h4')], ['b.ts']);
    expect(s.fileIndex('p1')).toEqual([row('a.ts', 'h3'), row('c.ts', 'h4')]);
    s.writeFileIndex('p1', [row('d.ts', 'h5')], [], true);
    expect(s.fileIndex('p1')).toEqual([row('d.ts', 'h5')]);
    expect(s.fileIndex('p2')).toEqual([row('z.ts', 'h9')]);
    // Maps and file rows are not derived from events: a rebuild keeps them.
    s.clearDerived();
    expect(s.latestMap('p1')).toEqual(second);
    expect(s.fileIndex('p1')).toEqual([row('d.ts', 'h5')]);
    s.close();
  });

  it('reports the schema version of the current build', () => {
    const s = make();
    expect(s.schemaVersion()).toBe(STORE_VERSION);
    s.close();
  });
});

function usage(sessionId: string) {
  return {
    sessionId,
    model: 'model-a',
    day: '2026-11-20',
    inputTokens: 10,
    outputTokens: 5,
    cacheReadTokens: 100,
    cacheCreationTokens: 7,
    costUsd: 0.0123,
    sourceChannel: 'otel' as const,
  };
}

/** A small map that passes the shared schema: one service layer of the files given. */
function mapOf(generatedAt: number, paths: string[]): ProjectMap {
  return ProjectMap.parse({
    root: '/w/p',
    generatedAt,
    stacks: [],
    layers: [{ id: 'service', files: paths.length, entryPoints: [] }],
    nodes: paths.map((p) => ({
      id: `file:${p}`,
      kind: 'file',
      layer: 'service',
      title: p,
      path: p,
      facts: { lang: 'typescript', size: 1 },
      evidence: [{ path: p, line: 1, excerpt: '' }],
      confidence: 'certain',
    })),
    edges: [],
    runCommands: [],
    subprojects: [],
    stats: { files: paths.length, lines: 0, byLanguage: { typescript: paths.length }, skipped: 0, links: 0 },
    coverage: { languages: [], unresolvedImports: 0, partiallyParsed: [], detectorsRun: [], detectorsSkipped: [] },
  });
}

function project(id: string, lastSeen: number) {
  return { id, root: `/w/${id}`, name: id, firstSeen: T0, lastSeen };
}

describe('[ENT-DEPO] SqliteStore file and migrations', () => {
  const migrationsDir = fileURLToPath(new URL('../src/store/migrations/', import.meta.url));

  it('a new file gets every migration recorded once, in WAL mode', () => {
    const file = path.join(tempDir(), 'data.db');
    const s = SqliteStore.open(file, { clock: clock() });
    expect(s.schemaVersion()).toBe(loadMigrations().length);
    expect(s.journalMode()).toBe('wal');
    s.close();
    const again = SqliteStore.open(file, { clock: new FixedClock(T0 + 1) });
    expect(again.schemaVersion()).toBe(STORE_VERSION);
    expect(loadMigrations()).toHaveLength(STORE_VERSION);
    again.close();
  });

  it('data survives closing and reopening the file', () => {
    const file = path.join(tempDir(), 'data.db');
    const s = SqliteStore.open(file, { clock: clock() });
    s.append(finished('01A', 'hook'));
    s.setSetting('k', [1, 2]);
    s.close();
    const again = SqliteStore.open(file, { clock: clock() });
    expect(again.getEvent('01A')).toEqual(finished('01A', 'hook'));
    expect(again.append(finished('01B', 'hook')).outcome).toBe('duplicate');
    expect(again.getSetting('k')).toEqual([1, 2]);
    again.close();
  });

  it('only the missing migrations run when the build adds one', () => {
    const dir = tempDir();
    const file = path.join(dir, 'data.db');
    SqliteStore.open(file, { clock: clock() }).close();
    const next = path.join(dir, 'migrations');
    mkdirSync(next);
    for (const name of readdirSync(migrationsDir)) copyFileSync(path.join(migrationsDir, name), path.join(next, name));
    const extra = `${String(STORE_VERSION + 1).padStart(3, '0')}-extra.sql`;
    writeFileSync(path.join(next, extra), 'CREATE TABLE extra (id TEXT PRIMARY KEY) STRICT;');
    const s = SqliteStore.open(file, { clock: clock(), migrations: loadMigrations(next) });
    expect(s.schemaVersion()).toBe(STORE_VERSION + 1);
    s.close();
  });

  it('a file from before migration 2 keeps its limit samples, without a channel', () => {
    const file = path.join(tempDir(), 'data.db');
    SqliteStore.open(file, { clock: clock(), migrations: loadMigrations().slice(0, 1) }).close();
    const db = new DatabaseSync(file);
    db.prepare('INSERT INTO limit_sample (ts, kind, used_pct, resets_at, agent) VALUES (?, ?, ?, ?, ?)').run(
      T0,
      'five_hour',
      12.5,
      null,
      'claude-code',
    );
    db.close();
    const s = SqliteStore.open(file, { clock: clock() });
    expect(s.schemaVersion()).toBe(STORE_VERSION);
    expect(s.limitSamples()).toEqual([{ ts: T0, kind: 'five_hour', usedPct: 12.5, agent: 'claude-code' }]);
    s.addLimitSample({ ts: T0 + 1, kind: 'five_hour', usedPct: 13, agent: 'claude-code', channel: 'statusline' });
    expect(s.latestLimitSamples()).toEqual([
      { ts: T0 + 1, kind: 'five_hour', usedPct: 13, agent: 'claude-code', channel: 'statusline' },
    ]);
    s.close();
  });

  it('a failing migration is rolled back and reported', () => {
    const file = path.join(tempDir(), 'data.db');
    const next = STORE_VERSION + 1;
    const broken = [...loadMigrations(), { version: next, name: 'broken', sql: 'CREATE TABLE x (a TEXT); NOT SQL;' }];
    expect(() => SqliteStore.open(file, { clock: clock(), migrations: broken })).toThrow(SeyirError);
    const s = SqliteStore.open(file, { clock: clock() });
    expect(s.schemaVersion()).toBe(STORE_VERSION);
    s.close();
    // Table x of the failed step is gone too: a valid next step can create the same name.
    const fixed = [...loadMigrations(), { version: next, name: 'fixed', sql: 'CREATE TABLE x (a TEXT) STRICT;' }];
    const again = SqliteStore.open(file, { clock: clock(), migrations: fixed });
    expect(again.schemaVersion()).toBe(next);
    again.close();
  });

  it('an upgrade copies the file first and keeps the newest two copies; a new file gets none', () => {
    const dir = tempDir();
    const file = path.join(dir, 'data.db');
    SqliteStore.open(file, { clock: clock(), migrations: loadMigrations().slice(0, 7) }).close();
    const db = new DatabaseSync(file);
    db.prepare('INSERT INTO limit_sample (ts, kind, used_pct, resets_at, agent) VALUES (?, ?, ?, ?, ?)').run(
      T0,
      'five_hour',
      12.5,
      null,
      'claude-code',
    );
    db.close();
    writeFileSync(path.join(dir, 'data.db.bak-3'), 'older');
    writeFileSync(path.join(dir, 'data.db.bak-5'), 'old');
    writeFileSync(path.join(dir, 'data.db.bak-notes'), 'not a copy');
    const s = SqliteStore.open(file, { clock: clock() });
    expect(s.schemaVersion()).toBe(STORE_VERSION);
    s.close();
    // Copies 7 (this upgrade's) and 5 stay; 3 goes; a name that is not a copy is left alone.
    expect(
      readdirSync(dir)
        .filter((n) => n.startsWith('data.db.bak-'))
        .sort(),
    ).toEqual(['data.db.bak-5', 'data.db.bak-7', 'data.db.bak-notes']);
    const copy = new DatabaseSync(path.join(dir, 'data.db.bak-7'), { readOnly: true });
    expect({ ...copy.prepare('SELECT MAX(version) AS v FROM schema_version').get() }).toEqual({ v: 7 });
    expect(
      copy
        .prepare('SELECT used_pct FROM limit_sample')
        .all()
        .map((r) => r.used_pct),
    ).toEqual([12.5]);
    copy.close();
    // Rejection: a new file, and an open with nothing to add, take no copy.
    const fresh = path.join(dir, 'fresh.db');
    SqliteStore.open(fresh, { clock: clock() }).close();
    SqliteStore.open(fresh, { clock: clock() }).close();
    expect(readdirSync(dir).filter((n) => n.startsWith('fresh.db.bak-'))).toEqual([]);
  });

  it('a failing upgrade leaves the file as it was before it: every step of it is undone', () => {
    const dir = tempDir();
    const file = path.join(dir, 'data.db');
    SqliteStore.open(file, { clock: clock() }).close();
    const next = STORE_VERSION + 1;
    const steps = [
      ...loadMigrations(),
      { version: next, name: 'good', sql: 'CREATE TABLE good (a TEXT) STRICT;' },
      { version: next + 1, name: 'broken', sql: 'NOT SQL;' },
    ];
    let error: unknown;
    try {
      SqliteStore.open(file, { clock: clock(), migrations: steps });
    } catch (err) {
      error = err;
    }
    expect(error).toBeInstanceOf(SeyirError);
    expect((error as SeyirError).code).toBe('store-migration');
    expect((error as SeyirError).message).toContain(`${next + 1}-broken`);
    const db = new DatabaseSync(file, { readOnly: true });
    expect({ ...db.prepare('SELECT MAX(version) AS v FROM schema_version').get() }).toEqual({ v: STORE_VERSION });
    expect(db.prepare("SELECT name FROM sqlite_master WHERE name = 'good'").all()).toEqual([]);
    db.close();
    expect(readdirSync(dir)).toContain(`data.db.bak-${STORE_VERSION}`);
  });

  it('a database written by a newer build is refused, not changed', () => {
    const file = path.join(tempDir(), 'data.db');
    const newer = [
      ...loadMigrations(),
      { version: STORE_VERSION + 1, name: 'newer', sql: 'CREATE TABLE newer (a TEXT) STRICT;' },
    ];
    SqliteStore.open(file, { clock: clock(), migrations: newer }).close();
    let error: unknown;
    try {
      SqliteStore.open(file, { clock: clock() });
    } catch (err) {
      error = err;
    }
    expect(error).toBeInstanceOf(SeyirError);
    expect((error as SeyirError).code).toBe('store-too-new');
  });

  it('migration files must be numbered without gaps', () => {
    const dir = tempDir();
    writeFileSync(path.join(dir, '001-a.sql'), 'SELECT 1;');
    writeFileSync(path.join(dir, '003-c.sql'), 'SELECT 1;');
    writeFileSync(path.join(dir, 'notes.txt'), 'ignored');
    expect(() => loadMigrations(dir)).toThrow(/without gaps/);
  });

  it('the file is readable by its owner only on POSIX', () => {
    const file = path.join(tempDir(), 'nested', 'data.db');
    SqliteStore.open(file, { clock: clock() }).close();
    const mode = statSync(file).mode & 0o777;
    if (process.platform === 'win32') expect(statSync(file).isFile()).toBe(true);
    else expect(mode).toBe(0o600);
  });
});
