// group: ENT-DEPO, GUV-YEREL
// Deleting and exporting the recorded data (docs/20 §5, decision 0034). Every table gets a row for each
// of two projects (or one row when it names no project or session), written straight through SQL from
// the schema itself, so a table added later is covered without this file knowing it. The expected
// counts follow from those rows by hand: after deleting one project each table keeps one row; after
// deleting everything only the settings and the setup records are left. Deleting holds the engine's
// lock and is refused while another process holds it.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { envVar, FixedClock, SeyirEvent } from '@seyir/core';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { findEngine } from '../src/client/client.ts';
import { forwardTarget } from '../src/client/forward.ts';
import { DB_FILE } from '../src/files.ts';
import { deleteData, exportData, exportFileName, findProject } from '../src/runtime/data.ts';
import { readLock, takeLock } from '../src/runtime/lock.ts';
import { loadOrCreateToken } from '../src/server/token.ts';
import { MemoryStore, SqliteStore } from '../src/store/index.ts';
import type { ProjectRow } from '../src/store/store.ts';

const T0 = Date.UTC(2026, 10, 24, 12, 0, 0);
/** Not recorded data: kept by every deletion. */
const KEPT = ['setting', 'setup_change'];

let tmp: string;
let home: string;
beforeEach(() => {
  tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'data-'));
  home = path.join(tmp, 'home');
  fs.mkdirSync(home);
});
afterEach(() => {
  fs.rmSync(tmp, { recursive: true, force: true });
});

const dbFile = () => path.join(home, DB_FILE);

function tables(db: DatabaseSync): string[] {
  return db
    .prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' ORDER BY name")
    .all()
    .map((r) => String(r.name))
    .filter((t) => t !== 'schema_version');
}

/** A row for projects `pa` and `pb` in every table naming a project or a session; one row in the others. */
function seed(): string[] {
  SqliteStore.open(dbFile(), { clock: new FixedClock(T0) }).close();
  const db = new DatabaseSync(dbFile());
  try {
    let n = 0;
    const all = tables(db);
    for (const table of all) {
      const cols = db.prepare(`PRAGMA table_info(${table})`).all() as Array<{ name: unknown; type: unknown }>;
      const names = cols.map((c) => String(c.name));
      const owned = names.includes('project_id') || names.includes('session_id') || table === 'project';
      for (const owner of owned ? ['pa', 'pb'] : ['account']) {
        n++;
        const value = (c: { name: unknown; type: unknown }): string | number => {
          const name = String(c.name);
          if (name === 'project_id') return owner;
          if (name === 'session_id') return `s-${owner}`;
          if (name === 'id')
            return table === 'project' ? owner : table === 'session' ? `s-${owner}` : `${table}-${owner}`;
          if (table === 'project' && name === 'root') return path.join(tmp, 'work', owner);
          if (table === 'project' && name === 'name') return owner;
          return String(c.type).toUpperCase() === 'TEXT' ? `${table}-${name}-${n}` : n;
        };
        db.prepare(`INSERT INTO ${table} (${names.join(', ')}) VALUES (${names.map(() => '?').join(', ')})`).run(
          ...cols.map(value),
        );
      }
    }
    return all;
  } finally {
    db.close();
  }
}

function counts(): Record<string, number> {
  const db = new DatabaseSync(dbFile());
  try {
    return Object.fromEntries(
      tables(db).map((t) => [t, Number((db.prepare(`SELECT COUNT(*) AS n FROM ${t}`).get() as { n: unknown }).n)]),
    );
  } finally {
    db.close();
  }
}

function files(): void {
  for (const f of [
    'shots/pa/cp1/a.png',
    'shots/pb/cp2/b.png',
    'journey/pa/index.json',
    'journey/pa/1795608000000-0a1b2c3d.png',
    'journey/pb/index.json',
    'backups/20261124-120000/settings.json',
    'logs/engine.log',
    'token',
    'config.json',
    'desktop.json',
  ]) {
    const p = path.join(home, f);
    fs.mkdirSync(path.dirname(p), { recursive: true });
    fs.writeFileSync(p, 'x');
  }
}

const exists = (rel: string) => fs.existsSync(path.join(home, rel));

/** The settings kept for a project, by their real names, and the import's record of the files it read. */
const KEYS_OF = (id: string) => [
  `advisories.askedAt:${id}`,
  `findings.checkedAt:${id}`,
  `findings.truncated:${id}`,
  `preview.choice.${id}`,
  `preview.pages.${id}`,
];
const FILE_PA = '/Users/demo/.claude/projects/-Users-demo-work-pa/s-pa.jsonl';
const FILE_PB = '/Users/demo/.codex/sessions/2026/11/24/rollout-2026-11-24T12-00-00-s-pb.jsonl';

function seedSettings(): string[] {
  const store = SqliteStore.open(dbFile(), { clock: new FixedClock(T0) });
  try {
    for (const key of [...KEYS_OF('pa'), ...KEYS_OF('pb')]) store.setSetting(key, 1);
    store.setSetting('import.transcripts', { [FILE_PA]: { bytes: 10 }, [FILE_PB]: { bytes: 20 } });
    store.setSetting('guard.levels', { E: 'warn' });
    return store.settingKeys();
  } finally {
    store.close();
  }
}

/** Every setting as stored; a value that is not JSON (the seeded row) is kept as its text. */
function settings(): Record<string, unknown> {
  const db = new DatabaseSync(dbFile());
  try {
    const rows = db.prepare('SELECT key, value FROM setting').all() as Array<{ key: unknown; value: unknown }>;
    return Object.fromEntries(
      rows.map((r) => {
        try {
          return [String(r.key), JSON.parse(String(r.value)) as unknown];
        } catch {
          return [String(r.key), String(r.value)];
        }
      }),
    );
  } finally {
    db.close();
  }
}

describe('[GUV-YEREL] deleting leaves no project name in the settings (security finding G4)', () => {
  it('one project: its own settings and the import entries of its sessions go; the other project’s stay', () => {
    seed();
    const before = seedSettings();
    expect(before).toContain('preview.pages.pa');
    expect(deleteData(home, { project: 'pa', clock: new FixedClock(T0) })).toMatchObject({ ok: true });
    const after = settings();
    for (const key of KEYS_OF('pa')) expect(after).not.toHaveProperty([key]);
    for (const key of KEYS_OF('pb')) expect(after[key]).toBe(1);
    expect(after['import.transcripts']).toEqual({ [FILE_PB]: { bytes: 20 } });
    expect(after['guard.levels']).toEqual({ E: 'warn' });
  });

  it('everything: every project’s settings and the whole import record go; other settings stay', () => {
    seed();
    seedSettings();
    expect(deleteData(home, { clock: new FixedClock(T0) })).toMatchObject({ ok: true });
    const after = settings();
    for (const key of [...KEYS_OF('pa'), ...KEYS_OF('pb'), 'import.transcripts']) {
      expect(after).not.toHaveProperty([key]);
    }
    expect(after['guard.levels']).toEqual({ E: 'warn' });
    // The seeded row of the setting table (no project in its key) stays too.
    expect(Object.keys(after).filter((k) => k.startsWith('setting-'))).toHaveLength(1);
  });
});

describe('[ENT-DEPO] deleting the recorded data', () => {
  it('everything: every data table empties; settings and setup records stay; shots, journey frames, backups and logs go', () => {
    const all = seed();
    files();
    const done = deleteData(home, { clock: new FixedClock(T0) });
    expect(done).toEqual({
      ok: true,
      deleted: { projects: 2, sessions: 2, events: 2 },
      folders: ['shots', 'journey', 'backups', 'logs'],
      copies: 0,
    });
    expect(counts()).toEqual(Object.fromEntries(all.map((t) => [t, KEPT.includes(t) ? 1 : 0])));
    for (const gone of ['shots', 'journey', 'backups', 'logs']) expect(exists(gone)).toBe(false);
    for (const kept of ['token', 'config.json', 'desktop.json', DB_FILE]) expect(exists(kept)).toBe(true);
  });

  it("one project by its folder: its rows, its screenshots and its journey frames go; the other project's and the account's stay", () => {
    const all = seed();
    files();
    const done = deleteData(home, { project: path.join(tmp, 'work', 'pa'), clock: new FixedClock(T0) });
    expect(done).toMatchObject({
      ok: true,
      deleted: { projects: 1, sessions: 1, events: 1 },
      project: { id: 'pa' },
      folders: [path.join('shots', 'pa'), path.join('journey', 'pa')],
    });
    expect(counts()).toEqual(Object.fromEntries(all.map((t) => [t, 1])));
    const db = new DatabaseSync(dbFile());
    try {
      expect(
        db
          .prepare('SELECT id FROM project')
          .all()
          .map((r) => r.id),
      ).toEqual(['pb']);
      expect(
        db
          .prepare('SELECT session_id FROM usage_rollup')
          .all()
          .map((r) => r.session_id),
      ).toEqual(['s-pb']);
    } finally {
      db.close();
    }
    for (const gone of ['shots/pa', 'journey/pa']) expect(exists(gone)).toBe(false);
    for (const kept of ['shots/pb/cp2/b.png', 'journey/pb/index.json', 'backups', 'logs/engine.log'])
      expect(exists(kept)).toBe(true);
  });

  it("any delete removes the store's copies from before an upgrade: they hold every project's records", () => {
    for (const project of [undefined, 'pa']) {
      seed();
      for (const n of ['7', '8']) fs.writeFileSync(`${dbFile()}.bak-${n}`, 'copy');
      fs.writeFileSync(`${dbFile()}.bak-notes`, 'not a copy');
      const done = deleteData(home, { ...(project ? { project } : {}), clock: new FixedClock(T0) });
      expect(done).toMatchObject({ ok: true, copies: 2 });
      expect(fs.readdirSync(home).filter((n) => n.startsWith(`${DB_FILE}.bak-`))).toEqual([`${DB_FILE}.bak-notes`]);
      fs.rmSync(home, { recursive: true, force: true });
      fs.mkdirSync(home);
    }
  });

  it('leaves no deleted text in the database file or its write-ahead log', () => {
    seed();
    const marker = 'event-data-';
    const raw = () =>
      ['', '-wal']
        .map((s) => (fs.existsSync(dbFile() + s) ? fs.readFileSync(dbFile() + s).toString('latin1') : ''))
        .join('');
    expect(raw()).toContain(marker);
    deleteData(home, { clock: new FixedClock(T0) });
    expect(raw()).not.toContain(marker);
  });

  it('holds a maintenance lock while it deletes, so no client or hook finds an engine to send the token to', () => {
    seed();
    loadOrCreateToken(home);
    const env = { [envVar.home]: home };
    let during: unknown;
    let engine: unknown = 'not asked';
    let forward: unknown = 'not asked';
    deleteData(home, {
      clock: new FixedClock(T0),
      onLocked: () => {
        during = readLock(home);
        engine = findEngine(home);
        forward = forwardTarget(env, tmp);
      },
    });
    // Before A13 this lock carried port 1 and both found an "engine" there (security finding G3).
    expect(during).toEqual({ pid: process.pid, port: 0, startedAt: T0, version: 'data', maintenance: true });
    expect(engine).toBeUndefined();
    expect(forward).toBeUndefined();
    expect(readLock(home)).toBeUndefined();
    // The same token with an engine's lock is found: the lookup itself works here.
    const engineLock = { pid: process.ppid, port: 47_000, startedAt: T0, version: '0.0.0' };
    expect(takeLock(home, engineLock)).toEqual({ ok: true });
    expect(findEngine(home)).toMatchObject({ port: 47_000, pid: process.ppid });
    expect(forwardTarget(env, tmp)).toMatchObject({ port: 47_000 });
  });

  it('is refused while another live process holds the lock, and deletes nothing', () => {
    const all = seed();
    const holder = { pid: process.ppid, port: 47_000, startedAt: T0, version: '0.0.0' };
    expect(takeLock(home, holder)).toEqual({ ok: true });
    expect(() => deleteData(home, { clock: new FixedClock(T0) })).toThrow(
      expect.objectContaining({ code: 'already-running' }),
    );
    expect(readLock(home)).toEqual(holder);
    expect(counts()).toEqual(
      Object.fromEntries(all.map((t) => [t, t === 'setting' || t === 'setup_change' || t === 'limit_sample' ? 1 : 2])),
    );
  });

  it('an unknown project deletes nothing', () => {
    const all = seed();
    files();
    expect(deleteData(home, { project: 'no-such-project', clock: new FixedClock(T0) })).toEqual({
      ok: false,
      reason: 'no-project',
    });
    expect(counts()).toEqual(
      Object.fromEntries(all.map((t) => [t, t === 'setting' || t === 'setup_change' || t === 'limit_sample' ? 1 : 2])),
    );
    expect(exists('shots/pa/cp1/a.png')).toBe(true);
  });

  it('a link in place of a folder is removed itself, never what it points at', () => {
    seed();
    const outside = path.join(tmp, 'outside');
    fs.mkdirSync(outside);
    fs.writeFileSync(path.join(outside, 'keep.txt'), 'x');
    fs.symlinkSync(outside, path.join(home, 'logs'), 'junction');
    deleteData(home, { clock: new FixedClock(T0) });
    expect(exists('logs')).toBe(false);
    expect(fs.existsSync(path.join(outside, 'keep.txt'))).toBe(true);
  });
});

describe('[ENT-DEPO] finding the project to delete or export', () => {
  const projects: ProjectRow[] = [
    { id: 'pa', root: path.join(os.tmpdir(), 'Work', 'App'), name: 'App', firstSeen: T0, lastSeen: T0 },
  ];
  it('by its id, or by its folder written another way', () => {
    expect(findProject(projects, 'pa')?.id).toBe('pa');
    expect(findProject(projects, path.join(os.tmpdir(), 'Work', 'App', '.'), 'linux')?.id).toBe('pa');
  });
  it('without case only on Windows', () => {
    const upper = path.join(os.tmpdir(), 'WORK', 'APP');
    expect(findProject(projects, upper, 'win32')?.id).toBe('pa');
    expect(findProject(projects, upper, 'linux')).toBeUndefined();
    expect(findProject(projects, 'p')).toBeUndefined();
  });
});

describe('[ENT-DEPO] exporting the recorded data', () => {
  const ev = (id: string, sessionId: string): SeyirEvent =>
    SeyirEvent.parse({
      id,
      ts: T0,
      sessionId,
      agent: 'claude-code',
      channel: 'hook',
      kind: 'session.ended',
      reason: 'clear',
    });
  function store(): MemoryStore {
    const s = new MemoryStore();
    for (const p of ['pa', 'pb']) {
      s.upsertProject({ id: p, root: `/work/${p}`, name: p, firstSeen: T0, lastSeen: T0 });
      s.upsertSession({ id: `s-${p}`, projectId: p, agent: 'claude-code', startedAt: T0, state: 'ended' });
      s.append(ev(`01${p.toUpperCase()}`, `s-${p}`));
    }
    return s;
  }

  it('everything: every project, session and event, with the version and the moment', () => {
    const out = exportData(store(), { now: T0, version: '0.1.0' });
    expect(out).toMatchObject({ format: 1, version: '0.1.0', exportedAt: '2026-11-24T12:00:00.000Z' });
    expect(out?.project).toBeUndefined();
    expect(out?.projects.map((p) => p.id).sort()).toEqual(['pa', 'pb']);
    expect(out?.sessions.map((s) => s.id).sort()).toEqual(['s-pa', 's-pb']);
    expect(out?.events.map((e) => e.id).sort()).toEqual(['01PA', '01PB']);
  });

  it('one project: only its sessions and their events; an unknown one is nothing', () => {
    const s = store();
    const out = exportData(s, { projectId: 'pb', now: T0, version: '0.1.0' });
    expect(out?.project).toBe('pb');
    expect(out?.projects.map((p) => p.id)).toEqual(['pb']);
    expect(out?.sessions.map((x) => x.id)).toEqual(['s-pb']);
    expect(out?.events.map((e) => e.id)).toEqual(['01PB']);
    expect(exportData(s, { projectId: 'nope', now: T0, version: '0.1.0' })).toBeUndefined();
  });

  it('names the file by the UTC day and, for one project, its name in safe characters', () => {
    expect(exportFileName(T0)).toMatch(/^[a-z]+-data-2026-11-24\.json$/);
    const p = { id: 'x', root: '/w', name: 'my shop/../é', firstSeen: T0, lastSeen: T0 };
    expect(exportFileName(T0, p)).toMatch(/^[a-z]+-data-my-shop-2026-11-24\.json$/);
  });
});
