// group: ENT-DEPO, GUV-YEREL
// `data export` and `data delete` (docs/20 §5, decision 0034), in a temporary engine home only. Two
// projects with one session and one event each are written through the store; the expected lines
// are the English catalogue's sentences with those counts filled in by hand.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { brand, envVar, FixedClock, SeyirEvent } from '@seyir/core';
import { DB_FILE, readLock, SqliteStore, takeLock } from '@seyir/engine';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { type CliIo, runCli } from '../src/main.ts';

const T0 = Date.UTC(2026, 10, 24, 12, 0, 0);
let root: string;
let home: string;

beforeEach(() => {
  root = fs.mkdtempSync(path.join(os.tmpdir(), 'cli-data-'));
  home = path.join(root, 'home');
});
afterEach(() => {
  fs.rmSync(root, { recursive: true, force: true });
});

const work = (p: string) => path.join(root, 'work', p);

function seed(): void {
  fs.mkdirSync(home, { recursive: true });
  const store = SqliteStore.open(path.join(home, DB_FILE), { clock: new FixedClock(T0) });
  try {
    for (const p of ['pa', 'pb']) {
      store.upsertProject({ id: p, root: work(p), name: `shop-${p}`, firstSeen: T0, lastSeen: T0 });
      store.upsertSession({ id: `s-${p}`, projectId: p, agent: 'claude-code', startedAt: T0, state: 'ended' });
      store.append(
        SeyirEvent.parse({
          id: `01${p.toUpperCase()}`,
          ts: T0,
          sessionId: `s-${p}`,
          agent: 'claude-code',
          channel: 'hook',
          kind: 'session.ended',
          reason: 'clear',
        }),
      );
    }
  } finally {
    store.close();
  }
  for (const f of ['shots/pa/cp1/a.png', 'shots/pb/cp2/b.png', 'logs/engine.log']) {
    fs.mkdirSync(path.dirname(path.join(home, f)), { recursive: true });
    fs.writeFileSync(path.join(home, f), 'x');
  }
}

function left(): { projects: string[]; sessions: string[]; events: string[] } {
  const store = SqliteStore.open(path.join(home, DB_FILE), { clock: new FixedClock(T0) });
  try {
    return {
      projects: store
        .projects()
        .map((p) => p.id)
        .sort(),
      sessions: store
        .sessions()
        .map((s) => s.id)
        .sort(),
      events: store
        .events()
        .map((e) => e.id)
        .sort(),
    };
  } finally {
    store.close();
  }
}

const EVERYTHING = { projects: ['pa', 'pb'], sessions: ['s-pa', 's-pb'], events: ['01PA', '01PB'] };

function io(ask?: (q: string) => Promise<string | undefined>) {
  const out: string[] = [];
  const err: string[] = [];
  const asked: string[] = [];
  const value: CliIo = {
    out: (l) => out.push(l),
    err: (l) => err.push(l),
    env: { [envVar.home]: home, [envVar.lang]: 'en' },
    locale: 'en-US',
    home: path.join(root, 'no-such-home'),
    ...(ask
      ? {
          ask: (q: string) => {
            asked.push(q);
            return ask(q);
          },
        }
      : {}),
  };
  return { io: value, out, err, asked };
}

const USAGE = `Usage: ${brand.cli} data export [--project <folder|id>] --out <file> · ${brand.cli} data delete [--project <folder|id>] [--yes]`;
const WILL_ALL = `Every record on this computer will be deleted: 2 projects, 2 sessions; the screenshots, settings backups and logs too. Your ${brand.name} settings and the setup records stay, so the setup can still be undone.`;

describe('[ENT-DEPO] data export from the command line', () => {
  it('writes every project, session and event to a new file and says how many', async () => {
    seed();
    const file = path.join(root, 'out.json');
    const f = io();
    expect(await runCli(['data', 'export', '--out', file], f.io)).toBe(0);
    expect(f.out).toEqual([`Records exported to ${file} (projects: 2, sessions: 2, events: 2).`]);
    expect(f.err).toEqual([]);
    const body = JSON.parse(fs.readFileSync(file, 'utf8')) as { format: number; events: { id: string }[] };
    expect(body.format).toBe(1);
    expect(body.events.map((e) => e.id).sort()).toEqual(['01PA', '01PB']);
    expect(left()).toEqual(EVERYTHING);
    // Every record in one file: its owner's alone where the system has modes (security finding G8).
    if (process.platform !== 'win32') expect(fs.statSync(file).mode & 0o777).toBe(0o600);
  });

  it('one project by its folder: only its rows', async () => {
    seed();
    const file = path.join(root, 'pb.json');
    const f = io();
    expect(await runCli(['data', 'export', '--project', work('pb'), '--out', file], f.io)).toBe(0);
    expect(f.out).toEqual([`Records exported to ${file} (projects: 1, sessions: 1, events: 1).`]);
    const body = JSON.parse(fs.readFileSync(file, 'utf8')) as { project: string; events: { id: string }[] };
    expect(body.project).toBe('pb');
    expect(body.events.map((e) => e.id)).toEqual(['01PB']);
  });

  it('never writes over a file that is already there', async () => {
    seed();
    const file = path.join(root, 'mine.json');
    fs.writeFileSync(file, 'my own notes');
    const f = io();
    expect(await runCli(['data', 'export', '--out', file], f.io)).toBe(1);
    expect(f.err).toEqual([`This file already exists and was not written over: ${file}`]);
    expect(fs.readFileSync(file, 'utf8')).toBe('my own notes');
  });

  it('wants --out, and refuses a project it does not know', async () => {
    seed();
    const a = io();
    expect(await runCli(['data', 'export'], a.io)).toBe(2);
    expect(a.err).toEqual([USAGE]);
    const b = io();
    expect(await runCli(['data', 'export', '--project', 'nope', '--out', path.join(root, 'x.json')], b.io)).toBe(1);
    expect(b.err).toEqual(['This project is not in the records: nope']);
    expect(fs.existsSync(path.join(root, 'x.json'))).toBe(false);
  });
});

describe('[GUV-YEREL] data delete from the command line', () => {
  it('a project name cannot rewrite the question with control characters (security finding G9)', async () => {
    seed();
    const store = SqliteStore.open(path.join(home, DB_FILE), { clock: new FixedClock(T0) });
    try {
      store.upsertProject({
        id: 'pc',
        root: work('pc\u001b[1A'),
        name: 'shop\u001b[2K\rother',
        firstSeen: T0,
        lastSeen: T0,
      });
    } finally {
      store.close();
    }
    const f = io();
    expect(await runCli(['data', 'delete', '--project', 'pc'], f.io)).toBe(1);
    expect(f.out).toEqual([
      `This project's records will be deleted: shop[2K other (${work('pc[1A')}), 0 sessions and its screenshots.`,
    ]);
    expect(/\p{Cc}/u.test(f.out.join(''))).toBe(false);
  });

  it('with nobody to ask and no --yes it says what would go and deletes nothing', async () => {
    seed();
    const f = io();
    expect(await runCli(['data', 'delete'], f.io)).toBe(1);
    expect(f.out).toEqual([WILL_ALL]);
    expect(f.err).toEqual(['Could not ask for confirmation; add --yes to delete.']);
    expect(left()).toEqual(EVERYTHING);
    expect(fs.existsSync(path.join(home, 'shots', 'pa', 'cp1', 'a.png'))).toBe(true);
  });

  it('asks first; any answer but yes deletes nothing', async () => {
    seed();
    for (const answer of ['n', '', 'yes please']) {
      const f = io(async () => answer);
      expect(await runCli(['data', 'delete'], f.io)).toBe(0);
      expect(f.asked).toEqual(['Delete? This cannot be undone. [y/N] ']);
      expect(f.out).toEqual([WILL_ALL, 'Nothing was deleted.']);
    }
    expect(left()).toEqual(EVERYTHING);
  });

  it('a yes deletes everything, names the folders it removed and how to undo the setup', async () => {
    seed();
    const f = io(async () => 'Evet');
    expect(await runCli(['data', 'delete'], f.io)).toBe(0);
    expect(f.out).toEqual([
      WILL_ALL,
      'Deleted: 2 projects, 2 sessions, 2 events.',
      'Folders removed: shots, logs',
      `The agents' settings still carry their entries; to remove them: ${brand.cli} setup --undo`,
    ]);
    expect(left()).toEqual({ projects: [], sessions: [], events: [] });
    expect(fs.existsSync(path.join(home, 'shots'))).toBe(false);
    expect(readLock(home)).toBeUndefined();
  });

  it('one project by its folder with --yes: its rows and screenshots only', async () => {
    seed();
    const f = io();
    expect(await runCli(['data', 'delete', '--project', work('pa'), '--yes'], f.io)).toBe(0);
    expect(f.out).toEqual([
      `This project's records will be deleted: shop-pa (${work('pa')}), 1 sessions and its screenshots.`,
      'Deleted: 1 projects, 1 sessions, 1 events.',
      `Folders removed: ${path.join('shots', 'pa')}`,
    ]);
    expect(left()).toEqual({ projects: ['pb'], sessions: ['s-pb'], events: ['01PB'] });
    expect(fs.existsSync(path.join(home, 'shots', 'pb', 'cp2', 'b.png'))).toBe(true);
    expect(fs.existsSync(path.join(home, 'logs', 'engine.log'))).toBe(true);
  });

  it('is refused while the engine runs, even with --yes', async () => {
    seed();
    const holder = { pid: process.ppid, port: 47_000, startedAt: T0, version: '0.0.0' };
    expect(takeLock(home, holder)).toEqual({ ok: true });
    const f = io(async () => 'y');
    expect(await runCli(['data', 'delete', '--yes'], f.io)).toBe(1);
    expect(f.err).toEqual([`The engine is running; stop it first with \`${brand.cli} stop\` to delete.`]);
    expect(f.asked).toEqual([]);
    expect(left()).toEqual(EVERYTHING);
    expect(readLock(home)).toEqual(holder);
  });

  it('an unknown project is refused before asking', async () => {
    seed();
    const f = io(async () => 'y');
    expect(await runCli(['data', 'delete', '--project', work('nope')], f.io)).toBe(1);
    expect(f.err).toEqual([`This project is not in the records: ${work('nope')}`]);
    expect(f.asked).toEqual([]);
    expect(left()).toEqual(EVERYTHING);
  });

  it('with nothing recorded there is nothing to do', async () => {
    const f = io();
    expect(await runCli(['data', 'delete', '--yes'], f.io)).toBe(0);
    expect(f.out).toEqual(['Nothing recorded; there is nothing to export or delete.']);
    expect(fs.existsSync(home)).toBe(false);
  });
});

describe('[ENT-DEPO] data command arguments', () => {
  it('anything else prints the usage and exits with 2', async () => {
    seed();
    for (const args of [
      ['data'],
      ['data', 'wipe'],
      ['data', 'export', '--yes', '--out', 'x.json'],
      ['data', 'delete', '--out', 'x.json'],
      ['data', 'delete', '--project'],
      ['data', 'delete', '--project', '--yes'],
    ]) {
      const f = io(async () => 'y');
      expect(await runCli(args, f.io)).toBe(2);
      expect(f.err).toEqual([USAGE]);
      expect(f.asked).toEqual([]);
    }
    expect(left()).toEqual(EVERYTHING);
  });
});
