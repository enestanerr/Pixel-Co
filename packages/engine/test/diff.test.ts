// group: ENT-API, GUV-YOL, GUV-SIR, GUV-YEREL
// The diff route (docs/18 §4): what a session's writes changed, from the last commit to the disk
// now. The last commit is a stand-in here (so the tests say exactly which files were asked of it),
// and a real repository once, read with git objects only. Every hunk is worked out by hand from the
// two texts; secrets on either side are filtered before the comparison, so they reach no answer.
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { DIFF_FILE_LINES_MAX, type Draft, FixedClock, lineDiff, Problem, SeqSource, SessionDiff } from '@seyir/core';
import { inThreadAnalyzer } from '@seyir/mapper';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { DiffService } from '../src/map/diff.ts';
import { type BaseReader, findGit, gitBase, type HeadBlob, type HeadFiles, localRepository } from '../src/map/git.ts';
import { MapService } from '../src/map/service.ts';
import { Pipeline } from '../src/pipeline/pipeline.ts';
import { createApp } from '../src/server/app.ts';
import { SessionTracker } from '../src/sessions/tracker.ts';
import { SqliteStore } from '../src/store/index.ts';

// 2026-11-20T12:00:00Z
const T0 = 1_795_176_000_000;
const PORT = 47319;
const TOKEN = 'd'.repeat(43);
const PR = 'p-shop';
const base = `/api/v1/projects/${PR}`;

// Made-up values: two shaped like real keys, two no filter would know (an example file's values).
const STRIPE_HEAD = `sk_live_${'4eC39HqLyjWDarjtT1zdp7dc'}`;
const STRIPE_DISK = `sk_live_${'9zX8wV7uT6sR5qP4oN3mL2kJ'}`;
const GITHUB = `ghp_${'A1b2C3d4E5f6G7h8I9j0K1l2M3n4O5p6Q7r8'}`;
const PLAIN_HEAD = 'correct-horse-battery-staple-4471';
const PLAIN_DISK = 'tr0ub4dor-and-three-1907';
const DOTENV = 'dotenv-value-5518';
const SECRETS = [STRIPE_HEAD, STRIPE_DISK, GITHUB, PLAIN_HEAD, PLAIN_DISK, DOTENV];

const made: string[] = [];
const links: string[] = [];
afterAll(() => {
  // Links go first, on their own: removing a tree must never reach into a link's target.
  for (const l of links.splice(0)) {
    try {
      fs.unlinkSync(l);
    } catch {
      fs.rmSync(l, { force: true });
    }
  }
  for (const d of made.splice(0)) fs.rmSync(d, { recursive: true, force: true });
});

/** The temp folder by its real path: on macOS `/var` is a link, and git is not run through one. */
const TMP = fs.realpathSync.native(os.tmpdir());

function folder(files: Record<string, string | Uint8Array>): string {
  const root = fs.mkdtempSync(path.join(TMP, 'diffsvc-'));
  made.push(root);
  for (const [rel, body] of Object.entries(files)) put(root, rel, body);
  return root;
}

function put(root: string, rel: string, body: string | Uint8Array): void {
  const abs = path.join(root, ...rel.split('/'));
  fs.mkdirSync(path.dirname(abs), { recursive: true });
  fs.writeFileSync(abs, body);
}

/** A folder link that needs no rights on Windows (a junction), a plain link elsewhere. */
function linkDir(target: string, link: string): void {
  fs.symlinkSync(target, link, process.platform === 'win32' ? 'junction' : 'dir');
  links.push(link);
}

/** The last commit as the tests set it; it notes every file it is asked for. */
class FakeBase implements BaseReader {
  readonly asked: string[] = [];
  private readonly files: Record<string, string | Uint8Array>;
  private readonly repo: boolean;
  constructor(files: Record<string, string | Uint8Array>, repo = true) {
    this.files = files;
    this.repo = repo;
  }
  async open(): Promise<HeadFiles | undefined> {
    if (!this.repo) return undefined;
    return {
      blob: async (rel: string): Promise<HeadBlob> => {
        this.asked.push(rel);
        const f = this.files[rel];
        if (f === undefined) return { absent: true };
        return { bytes: typeof f === 'string' ? new TextEncoder().encode(f) : f };
      },
    };
  }
}

/** The working tree of the shop. */
const DISK: Record<string, string | Uint8Array> = {
  'package.json': '{ "name": "shop", "dependencies": { "express": "^4.21.0" } }\n',
  'src/server.js': "const express = require('express');\n",
  'src/util.js': 'a\nb\nc\nD\ne\nf\ng\n',
  'src/new.js': 'export const x = 1;\n',
  'src/keys.js': `const stripe = "${STRIPE_DISK}";\nconst github = "${GITHUB}";\nmodule.exports = { stripe };\n`,
  'lib/util.js': 'module.exports = 1;\n',
  '.env': `GREETING=${DOTENV}\n`,
  '.env.example': `GREETING=${PLAIN_DISK}\nEMPTY=\n`,
  'certs/server.pem': '-----BEGIN CERTIFICATE-----\nAAAA\n-----END CERTIFICATE-----\n',
  'logo.png': new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0]),
  'big.txt': 'a'.repeat(1024 * 1024 + 1),
  'node_modules/left-pad/index.js': 'module.exports = 0;\n',
};

/** The shop at its last commit. */
const HEAD: Record<string, string | Uint8Array> = {
  'src/util.js': 'a\nb\nc\nd\ne\nf\ng\n',
  'src/gone.js': 'old line\n',
  'src/keys.js': `const stripe = "${STRIPE_HEAD}";\nmodule.exports = { stripe };\n`,
  '.env': `GREETING=${DOTENV}\n`,
  '.env.example': `GREETING=${PLAIN_HEAD}\n`,
  'lib/util.js': 'module.exports = 0;\n',
  'node_modules/left-pad/index.js': 'module.exports = 1;\n',
  'src/blob.js': new Uint8Array([0x61, 0, 0x62]),
};

interface Rig {
  root: string;
  outside: string;
  base: BaseReader & { asked?: string[] };
  get(url: string, headers?: Record<string, string | undefined>): Promise<Response>;
  send(draft: Record<string, unknown>, at: number, sessionId?: string): void;
  abs(rel: string): string;
  store: SqliteStore;
  close(): Promise<void>;
}

/** The shop scanned, a tracker and the diff route; the last commit is `HEAD` above, or git's with `base: 'git'`. */
async function rig(
  files: Record<string, string | Uint8Array> = DISK,
  opts: { base?: BaseReader | 'git'; prepare?: (root: string, outside: string) => void; maxFiles?: number } = {},
): Promise<Rig> {
  const root = folder(files);
  const outside = folder({ 'secret.js': 'module.exports = "outside";\n' });
  opts.prepare?.(root, outside);
  const clock = new FixedClock(T0);
  const store = SqliteStore.open(':memory:', { clock });
  store.upsertProject({ id: PR, root, name: 'shop', firstSeen: T0, lastSeen: T0 });
  const maps = new MapService({
    store,
    clock,
    analyzer: inThreadAnalyzer(),
    ...(opts.maxFiles === undefined ? {} : { maxFiles: opts.maxFiles }),
  });
  maps.scan(PR);
  await maps.idle(PR);
  const tasks: Array<() => void> = [];
  const pipeline = new Pipeline({ store, clock, ids: new SeqSource('E'), schedule: (run) => tasks.push(run) });
  const tracker = new SessionTracker({
    store,
    clock,
    pricing: () => undefined,
    resolve: (cwd) => (cwd === root ? { id: PR, root, name: 'shop' } : { id: 'p-other', root: cwd, name: 'other' }),
    timers: { set: () => 0, clear: () => {} },
  });
  tracker.attach(pipeline);
  const baseReader = opts.base === 'git' ? gitBase() : (opts.base ?? new FakeBase(HEAD));
  const diffs = new DiffService({ clock, sessions: tracker, maps, base: baseReader });
  const app = createApp({ token: TOKEN, port: () => PORT, pipeline, map: { store, maps, diffs } });
  return {
    root,
    outside,
    base: baseReader,
    store,
    get: async (url, headers = {}) => {
      const h: Record<string, string> = { host: `127.0.0.1:${PORT}`, authorization: `Bearer ${TOKEN}` };
      for (const [k, v] of Object.entries(headers)) {
        if (v === undefined) delete h[k];
        else h[k] = v;
      }
      return app.fetch(new Request(`http://127.0.0.1:${PORT}${url}`, { headers: h }));
    },
    send: (draft, at, sessionId = 's1') => {
      clock.set(at);
      pipeline.submit({ draft: { sessionId, agent: 'claude-code', channel: 'hook', ...draft } as Draft, ts: at });
      while (tasks.length > 0) tasks.shift()?.();
      tracker.flush();
    },
    abs: (rel) => path.join(root, ...rel.split('/')),
    close: async () => {
      tracker.dispose();
      await maps.close();
      store.close();
    },
  };
}

let seq = 0;
const write = (p: string, category: 'edit' | 'create' = 'edit') => ({
  kind: 'tool.started',
  toolUseId: `t${++seq}`,
  tool: category === 'edit' ? 'Edit' : 'Write',
  category,
  target: p,
  paths: [p],
});
const readOf = (p: string) => ({
  kind: 'tool.started',
  toolUseId: `t${++seq}`,
  tool: 'Read',
  category: 'read',
  target: p,
  paths: [p],
});
const shell = (command: string) => ({
  kind: 'tool.started',
  toolUseId: `t${++seq}`,
  tool: 'Bash',
  category: 'run',
  target: command,
  paths: [],
  shell: true,
});
const started = (r: Rig) => r.send({ kind: 'session.started', source: 'startup', cwd: r.root }, T0);

const json = async (res: Promise<Response>): Promise<unknown> => (await res).json();
async function problemOf(res: Promise<Response>): Promise<{ status: number } & Problem> {
  const r = await res;
  expect(r.headers.get('content-type')).toContain('application/problem+json');
  return { status: r.status, ...Problem.parse(await r.json()) };
}
const lines = (...shown: string[]) => shown.map((s) => ({ op: s.slice(0, 1), text: s.slice(1) }));

/** The three plain files of the session below, as the route compares them. */
const UTIL = {
  path: 'src/util.js',
  writes: 2,
  lastAt: T0 + 1500,
  before: 'present',
  after: 'present',
  added: 1,
  removed: 1,
  hunks: [
    {
      oldStart: 1,
      oldLines: 7,
      newStart: 1,
      newLines: 7,
      lines: lines(' a', ' b', ' c', '-d', '+D', ' e', ' f', ' g'),
    },
  ],
};
const NEW = {
  path: 'src/new.js',
  writes: 1,
  lastAt: T0 + 1400,
  before: 'absent',
  after: 'present',
  added: 1,
  removed: 0,
  hunks: [{ oldStart: 0, oldLines: 0, newStart: 1, newLines: 1, lines: lines('+export const x = 1;') }],
};
/**
 * A file deleted since the commit: the map no longer holds it, but the walk would keep `src/gone.js`
 * (no rule leaves it out), so its last commit is shown and the viewer says it was deleted (docs/17 §3,
 * decision 0024: a deleted file is said apart). Corrected twice at the A6 gate: the first correction
 * made it `before: 'unknown'` for every file the map lacks, which also hid a committed file the
 * session deleted; now only a file the walk leaves out (vendor/, ignored) stays unknown.
 */
const GONE = {
  path: 'src/gone.js',
  writes: 1,
  lastAt: T0 + 1300,
  before: 'present',
  after: 'absent',
  added: 0,
  removed: 1,
  hunks: [{ oldStart: 1, oldLines: 1, newStart: 0, newLines: 0, lines: lines('-old line') }],
};

/** A read, a command, a write of a file deleted since the commit, a new file and two writes of one file. */
function plainSession(r: Rig): void {
  started(r);
  r.send(write(r.abs('src/util.js')), T0 + 1000);
  r.send(readOf(r.abs('src/server.js')), T0 + 1100);
  r.send(shell('rm src/gone.js'), T0 + 1200);
  r.send(write(r.abs('src/gone.js')), T0 + 1300);
  r.send(write(r.abs('src/new.js'), 'create'), T0 + 1400);
  r.send(write(r.abs('src/util.js')), T0 + 1500);
}

describe('[ENT-API] GET /api/v1/projects/:id/diff?session=', () => {
  it('lists what the session wrote, the last written first, each from the last commit to the disk now', async () => {
    const r = await rig();
    plainSession(r);
    expect(SessionDiff.parse(await json(r.get(`${base}/diff?session=s1`)))).toEqual({
      projectId: PR,
      sessionId: 's1',
      base: 'head',
      files: [UTIL, NEW, GONE],
      outside: 0,
    });
    // Only the written files were asked of the last commit, the deleted one the walk would keep
    // among them (see GONE); the read and the command were not.
    expect([...(r.base.asked ?? [])].sort()).toEqual(['src/gone.js', 'src/new.js', 'src/util.js']);
    // One file of the session only.
    expect(SessionDiff.parse(await json(r.get(`${base}/diff?session=s1&path=src/new.js`))).files).toEqual([NEW]);
    await r.close();
  });

  it('without a repository there is no "before" side and no hunk', async () => {
    const r = await rig(DISK, { base: new FakeBase({}, false) });
    plainSession(r);
    const d = SessionDiff.parse(await json(r.get(`${base}/diff?session=s1`)));
    expect(d.base).toBe('none');
    expect(d.files.map((f) => [f.path, f.before, f.after, f.added, f.removed, f.hunks.length])).toEqual([
      ['src/util.js', 'unknown', 'present', 0, 0, 0],
      ['src/new.js', 'unknown', 'present', 0, 0, 0],
      ['src/gone.js', 'unknown', 'absent', 0, 0, 0],
    ]);
    await r.close();
  });

  it('a session unknown or of another project is 404 session; a path it did not write is 404 path; no map is 409', async () => {
    const r = await rig();
    plainSession(r);
    r.send({ kind: 'session.started', source: 'startup', cwd: '/Users/demo/other' }, T0 + 2000, 's2');
    for (const s of ['nope', 's2']) {
      expect(await problemOf(r.get(`${base}/diff?session=${s}`))).toMatchObject({
        status: 404,
        code: 'not-found',
        detail: 'session',
      });
    }
    expect(await problemOf(r.get(`${base}/diff?session=s1&path=src/server.js`))).toMatchObject({
      status: 404,
      detail: 'path',
    });
    expect(await problemOf(r.get('/api/v1/projects/nope/diff?session=s1'))).toMatchObject({ status: 404 });
    r.store.upsertProject({ id: 'p-new', root: folder({ 'a.js': '1;\n' }), name: 'new', firstSeen: T0, lastSeen: T0 });
    expect(await problemOf(r.get('/api/v1/projects/p-new/diff?session=s1'))).toMatchObject({
      status: 409,
      code: 'conflict',
      detail: 'map-not-ready',
    });
    await r.close();
  });

  it('checkpoints come later: from= and to= are refused by name, and session= is needed', async () => {
    const r = await rig();
    expect(await problemOf(r.get(`${base}/diff?session=s1&from=c1`))).toMatchObject({
      status: 422,
      code: 'invalid-request',
      detail: 'from',
    });
    expect(await problemOf(r.get(`${base}/diff?from=c1&to=c2`))).toMatchObject({
      status: 422,
      detail: 'session, from, to',
    });
    expect(await problemOf(r.get(`${base}/diff`))).toMatchObject({ status: 422, detail: 'session' });
    await r.close();
  });
});

describe('[GUV-YOL] the diff route compares only files of the map, inside the root, never through a link', () => {
  it('paths outside the root are counted, not listed or read: .., absolute, drive letter, UNC', async () => {
    const r = await rig();
    started(r);
    const sep = path.sep;
    for (const [p, at] of [
      // Written as the agent gave it, `..` and all.
      [`${r.root}${sep}..${sep}${path.basename(r.outside)}${sep}secret.js`, 1000],
      [path.join(r.outside, 'secret.js'), 1100],
      ['/etc/passwd', 1200],
      ['C:\\Windows\\win.ini', 1300],
      ['\\\\server\\share\\x.txt', 1400],
      ['//server/share/y.txt', 1500],
    ] as const) {
      r.send(write(p), T0 + at);
    }
    expect(SessionDiff.parse(await json(r.get(`${base}/diff?session=s1`)))).toEqual({
      projectId: PR,
      sessionId: 's1',
      base: 'head',
      files: [],
      outside: 6,
    });
    expect(r.base.asked).toEqual([]);
    await r.close();
  });

  it('a file behind a folder link, or under a folder swapped for one after the scan, is refused unread', async () => {
    const r = await rig(DISK, { prepare: (root, outside) => linkDir(outside, path.join(root, 'vendor')) });
    started(r);
    r.send(write(r.abs('vendor/secret.js')), T0 + 1000);
    fs.renameSync(r.abs('lib'), r.abs('lib-real'));
    linkDir(r.outside, r.abs('lib'));
    r.send(write(r.abs('lib/util.js')), T0 + 1100);
    const d = SessionDiff.parse(await json(r.get(`${base}/diff?session=s1`)));
    expect(d.files).toEqual([
      {
        path: 'lib/util.js',
        writes: 1,
        lastAt: T0 + 1100,
        refused: 'outside-project',
        reason: 'link',
        added: 0,
        removed: 0,
        hunks: [],
      },
      {
        path: 'vendor/secret.js',
        writes: 1,
        lastAt: T0 + 1000,
        refused: 'outside-project',
        reason: 'link',
        added: 0,
        removed: 0,
        hunks: [],
      },
    ]);
    // Neither side was read: the last commit was not asked either.
    expect(r.base.asked).toEqual([]);
    await r.close();
  });

  it('sensitive, binary and large files are listed, not compared; a file the map does not hold is not read', async () => {
    const r = await rig();
    started(r);
    const files = ['.env', 'certs/server.pem', 'logo.png', 'big.txt', 'node_modules/left-pad/index.js'];
    for (const [i, p] of files.entries()) r.send(write(r.abs(p)), T0 + 1000 + i * 100);
    const d = SessionDiff.parse(await json(r.get(`${base}/diff?session=s1`)));
    const entry = (p: string, at: number, refused: string, reason?: string) => ({
      path: p,
      writes: 1,
      lastAt: T0 + at,
      refused,
      ...(reason ? { reason } : {}),
      added: 0,
      removed: 0,
      hunks: [],
    });
    expect(d.files).toEqual([
      entry('node_modules/left-pad/index.js', 1400, 'not-found'),
      entry('big.txt', 1300, 'file-hidden', 'large'),
      entry('logo.png', 1200, 'file-hidden', 'binary'),
      entry('certs/server.pem', 1100, 'file-hidden', 'sensitive'),
      entry('.env', 1000, 'file-hidden', 'sensitive'),
    ]);
    expect(r.base.asked).toEqual([]);
    await r.close();
  });

  it('a committed file the map leaves out (vendor/) is read on neither side, edited or deleted', async () => {
    const atHead = 'vendor-head-text-6152';
    const onDisk = 'vendor-disk-text-3307';
    const r = await rig(
      { ...DISK, 'vendor/lib.js': `module.exports = "${onDisk}";\n` },
      { base: new FakeBase({ ...HEAD, 'vendor/lib.js': `module.exports = "${atHead}";\n` }) },
    );
    started(r);
    r.send(write(r.abs('vendor/lib.js')), T0 + 1000);
    const entry = { path: 'vendor/lib.js', writes: 1, lastAt: T0 + 1000, added: 0, removed: 0, hunks: [] };
    // Edited, on disk: listed, not read (the map never walks vendor/, docs/10 §2.2).
    const edited = await (await r.get(`${base}/diff?session=s1`)).text();
    expect(SessionDiff.parse(JSON.parse(edited)).files).toEqual([{ ...entry, refused: 'not-found' }]);
    // Deleted since: said to be gone, and its last commit is still not asked (docs/18 §4, decision 0022).
    fs.rmSync(r.abs('vendor/lib.js'));
    const gone = await (await r.get(`${base}/diff?session=s1`)).text();
    expect(SessionDiff.parse(JSON.parse(gone)).files).toEqual([{ ...entry, before: 'unknown', after: 'absent' }]);
    const one = await (await r.get(`${base}/diff?session=s1&path=vendor/lib.js`)).text();
    expect(SessionDiff.parse(JSON.parse(one)).files).toEqual([{ ...entry, before: 'unknown', after: 'absent' }]);
    for (const text of [edited, gone, one]) {
      expect(text).not.toContain(atHead);
      expect(text).not.toContain(onDisk);
    }
    expect(r.base.asked).toEqual([]);
    await r.close();
  });

  it('a committed file deleted since, which the walk would keep, is said deleted: its last commit shown, filtered', async () => {
    const key = `sk_live_${'7hG6fE5dC4bA3zY2xW1vU0tS'}`;
    const readme = `# Shop\nconst stripe = "${key}";\nRun it with npm start.\n`;
    const note = 'note-head-text-8841';
    const r = await rig(
      { ...DISK, '.gitignore': 'notes/\n' },
      { base: new FakeBase({ ...HEAD, 'README.md': readme, 'notes/todo.md': `${note}\n` }) },
    );
    started(r);
    // Neither is on disk, so the map holds neither: README.md the walk would keep, notes/ it ignores.
    r.send(write(r.abs('README.md')), T0 + 1000);
    r.send(write(r.abs('notes/todo.md')), T0 + 1100);
    const text = await (await r.get(`${base}/diff?session=s1`)).text();
    expect(text).not.toContain(key);
    expect(text).not.toContain(note);
    const entry = (p: string, at: number) => ({ path: p, writes: 1, lastAt: at });
    expect(SessionDiff.parse(JSON.parse(text)).files).toEqual([
      { ...entry('notes/todo.md', T0 + 1100), before: 'unknown', after: 'absent', added: 0, removed: 0, hunks: [] },
      {
        ...entry('README.md', T0 + 1000),
        before: 'present',
        after: 'absent',
        added: 0,
        removed: 3,
        hunks: [
          {
            oldStart: 1,
            oldLines: 3,
            newStart: 0,
            newLines: 0,
            lines: lines('-# Shop', '-const stripe = "«gizli»";', '-Run it with npm start.'),
          },
        ],
      },
    ]);
    // The ignored file's last commit was not asked.
    expect(r.base.asked).toEqual(['README.md']);
    await r.close();
  });

  it('a map cut short cannot say what the walk would keep: a deleted file it lacks stays unknown', async () => {
    const r = await rig(DISK, { base: new FakeBase({ ...HEAD, 'README.md': '# Shop\n' }), maxFiles: 2 });
    started(r);
    r.send(write(r.abs('README.md')), T0 + 1000);
    const d = SessionDiff.parse(await json(r.get(`${base}/diff?session=s1`)));
    expect(d.files).toEqual([
      {
        path: 'README.md',
        writes: 1,
        lastAt: T0 + 1000,
        before: 'unknown',
        after: 'absent',
        added: 0,
        removed: 0,
        hunks: [],
      },
    ]);
    expect(r.base.asked).toEqual([]);
    await r.close();
  });

  it('a deleted file with a binary name is refused by its name, its last commit not asked', async () => {
    // The commit holds text without a NUL, so only the name can tell: the walk counts a .png, never reads it.
    const r = await rig(DISK, { base: new FakeBase({ ...HEAD, 'assets/logo.png': 'not-really-an-image\n' }) });
    started(r);
    r.send(write(r.abs('assets/logo.png')), T0 + 1000);
    const d = SessionDiff.parse(await json(r.get(`${base}/diff?session=s1`)));
    expect(d.files).toEqual([
      {
        path: 'assets/logo.png',
        writes: 1,
        lastAt: T0 + 1000,
        refused: 'file-hidden',
        reason: 'binary',
        added: 0,
        removed: 0,
        hunks: [],
      },
    ]);
    expect(r.base.asked).toEqual([]);
    await r.close();
  });

  it('a file binary at the last commit is not compared', async () => {
    const r = await rig({ ...DISK, 'src/blob.js': 'ab\n' });
    started(r);
    r.send(write(r.abs('src/blob.js')), T0 + 1000);
    const d = SessionDiff.parse(await json(r.get(`${base}/diff?session=s1`)));
    expect(d.files).toEqual([
      {
        path: 'src/blob.js',
        writes: 1,
        lastAt: T0 + 1000,
        refused: 'file-hidden',
        reason: 'binary',
        added: 0,
        removed: 0,
        hunks: [],
      },
    ]);
    await r.close();
  });
});

describe('[GUV-YOL] path= names one of the session files, inside the project', () => {
  let r: Rig;
  beforeAll(async () => {
    r = await rig();
    plainSession(r);
  });
  afterAll(async () => {
    await r.close();
  });

  it.each([
    '../outside.txt',
    'src/../../outside.txt',
    '/etc/passwd',
    'C:/Windows/win.ini',
    'C:\\Windows\\win.ini',
    '\\\\server\\share\\x.txt',
    '//server/share/x.txt',
    'src\\util.js',
    'src/util.js:stream',
    'src/util.js.',
    './src/util.js',
    'a\u0000b',
  ])('%j is outside the project', async (p) => {
    expect(await problemOf(r.get(`${base}/diff?session=s1&path=${encodeURIComponent(p)}`))).toMatchObject({
      status: 403,
      code: 'outside-project',
      detail: 'path',
    });
  });

  it('an encoded traversal is decoded once and refused', async () => {
    expect(await problemOf(r.get(`${base}/diff?session=s1&path=%2e%2e%2f%2e%2e%2fwin.ini`))).toMatchObject({
      status: 403,
      detail: 'path',
    });
  });
});

describe('[GUV-SIR] a secret on either side never reaches the diff', () => {
  it('keys are filtered before the comparison; an example .env shows its names only; .env is not opened', async () => {
    const r = await rig();
    started(r);
    r.send(write(r.abs('src/keys.js')), T0 + 1000);
    r.send(write(r.abs('.env.example')), T0 + 1100);
    r.send(write(r.abs('.env')), T0 + 1200);
    const res = await r.get(`${base}/diff?session=s1`);
    const text = await res.text();
    for (const s of SECRETS) expect(text).not.toContain(s);
    const d = SessionDiff.parse(JSON.parse(text));
    expect(d.files).toEqual([
      {
        path: '.env',
        writes: 1,
        lastAt: T0 + 1200,
        refused: 'file-hidden',
        reason: 'sensitive',
        added: 0,
        removed: 0,
        hunks: [],
      },
      {
        path: '.env.example',
        writes: 1,
        lastAt: T0 + 1100,
        before: 'present',
        after: 'present',
        added: 1,
        removed: 0,
        hunks: [{ oldStart: 1, oldLines: 1, newStart: 1, newLines: 2, lines: lines(' GREETING=«gizli»', '+EMPTY=') }],
      },
      {
        // The key changed on the line, but both sides read «gizli»: only the added line shows.
        path: 'src/keys.js',
        writes: 1,
        lastAt: T0 + 1000,
        before: 'present',
        after: 'present',
        added: 1,
        removed: 0,
        hunks: [
          {
            oldStart: 1,
            oldLines: 2,
            newStart: 1,
            newLines: 3,
            lines: lines(' const stripe = "«gizli»";', '+const github = "«gizli»";', ' module.exports = { stripe };'),
          },
        ],
      },
    ]);
    // The sensitive file was not asked of the last commit either.
    expect([...(r.base.asked ?? [])].sort()).toEqual(['.env.example', 'src/keys.js']);
    await r.close();
  });
});

describe('[GUV-YEREL] the diff route', () => {
  it('refuses a missing token, a foreign Host and a foreign Origin', async () => {
    const r = await rig();
    const url = `${base}/diff?session=s1`;
    expect(await problemOf(r.get(url, { authorization: undefined }))).toMatchObject({
      status: 401,
      code: 'unauthorized',
    });
    expect(await problemOf(r.get(url, { host: `evil.example:${PORT}` }))).toMatchObject({
      status: 403,
      code: 'forbidden-origin',
    });
    expect(await problemOf(r.get(url, { origin: 'http://evil.example' }))).toMatchObject({
      status: 403,
      code: 'forbidden-origin',
    });
    await r.close();
  });
});

/** git as the tests run it to make repositories: no settings of this machine (no hooks, no signing). */
function gitIn(git: string, root: string): (...args: string[]) => string {
  const quiet = folder({ gitconfig: '' });
  const env: Record<string, string | undefined> = {};
  for (const [k, v] of Object.entries(process.env)) if (!/^git_/i.test(k)) env[k] = v;
  Object.assign(env, {
    GIT_CONFIG_GLOBAL: path.join(quiet, 'gitconfig'),
    GIT_CONFIG_NOSYSTEM: '1',
    GIT_AUTHOR_NAME: 'Test',
    GIT_AUTHOR_EMAIL: 'test@example.invalid',
    GIT_COMMITTER_NAME: 'Test',
    GIT_COMMITTER_EMAIL: 'test@example.invalid',
  });
  return (...args) =>
    execFileSync(git, ['-c', `core.hooksPath=${quiet}`, '-c', 'commit.gpgsign=false', ...args], {
      cwd: root,
      env,
      stdio: 'pipe',
      windowsHide: true,
      timeout: 30_000,
    }).toString();
}

/** A repository at `root` with everything in it committed once. */
function commitAll(git: string, root: string): (...args: string[]) => string {
  const run = gitIn(git, root);
  run('init', '-q');
  run('add', '-A');
  run('commit', '-q', '--no-verify', '-m', 'base');
  return run;
}

describe('[ENT-API] the last commit, read with git objects only', () => {
  it('a real repository: HEAD against the disk, secrets filtered; a folder without one has no base', async () => {
    const git = findGit();
    const plain = await rig({ 'src/util.js': 'a\n' }, { base: 'git' });
    started(plain);
    plain.send(write(plain.abs('src/util.js')), T0 + 1000);
    // No repository at the root: git is not even asked for the file.
    const none = SessionDiff.parse(await json(plain.get(`${base}/diff?session=s1`)));
    expect([none.base, none.files[0]?.before, none.files[0]?.hunks]).toEqual(['none', 'unknown', []]);
    await plain.close();
    if (git === undefined)
      throw new Error('this test needs git on PATH; without it the test fails rather than passing unrun');

    // A repository made for the test, with no settings of this machine (no hooks, no signing).
    const committed: Record<string, string> = {
      'package.json': String(DISK['package.json']),
      'src/util.js': String(HEAD['src/util.js']),
      'src/keys.js': String(HEAD['src/keys.js']),
    };
    const r = await rig(committed, {
      base: 'git',
      prepare: (root) => {
        commitAll(git, root);
        // The working tree moves on from the commit.
        put(root, 'src/util.js', String(DISK['src/util.js']));
        put(root, 'src/keys.js', String(DISK['src/keys.js']));
        put(root, 'src/new.js', String(DISK['src/new.js']));
      },
    });
    started(r);
    r.send(write(r.abs('src/keys.js')), T0 + 1000);
    r.send(write(r.abs('src/new.js'), 'create'), T0 + 1400);
    r.send(write(r.abs('src/util.js')), T0 + 1500);
    const text = await (await r.get(`${base}/diff?session=s1`)).text();
    for (const s of SECRETS) expect(text).not.toContain(s);
    const d = SessionDiff.parse(JSON.parse(text));
    expect(d.base).toBe('head');
    expect(d.files.map((f) => f.path)).toEqual(['src/util.js', 'src/new.js', 'src/keys.js']);
    expect(d.files[0]).toEqual({ ...UTIL, writes: 1 });
    expect(d.files[1]).toEqual(NEW);
    expect(d.files[2]).toMatchObject({ before: 'present', after: 'present', added: 1, removed: 0 });
    // Nothing in the project was written: the commit is still all git knows of.
    expect(fs.readdirSync(r.root).sort()).toEqual(['.git', 'package.json', 'src']);
    await r.close();
  });
});

/** The git version, `[major, minor]`, or undefined without git. */
function gitVersion(git: string | undefined): [number, number] | undefined {
  if (git === undefined) return undefined;
  const m = /(\d+)\.(\d+)/.exec(execFileSync(git, ['--version'], { windowsHide: true }).toString());
  return m ? [Number(m[1]), Number(m[2])] : undefined;
}

describe('[GUV-YEREL] a partial clone never fetches what it lacks (no lazy fetch)', () => {
  it("a promisor remote's core.sshCommand never runs; the missing object is unknown, not absent", async () => {
    const git = findGit();
    if (git === undefined)
      throw new Error('this test needs git on PATH; without it the test fails rather than passing unrun');
    const marker = path.join(folder({}), 'fetched');
    const calls: string[][] = [];
    const r = await rig(
      { 'src/util.js': 'a\n' },
      {
        base: gitBase({ onCall: (args) => calls.push([...args]) }),
        prepare: (root) => {
          const run = commitAll(git, root);
          // The commit's blob of src/util.js is taken out of the store, as a partial clone that never
          // fetched it; its remote would fetch it with a command that leaves a mark.
          const oid = run('rev-parse', 'HEAD:src/util.js').trim();
          fs.rmSync(path.join(root, '.git', 'objects', oid.slice(0, 2), oid.slice(2)));
          for (const [key, value] of [
            ['core.repositoryformatversion', '1'],
            ['extensions.partialClone', 'origin'],
            ['remote.origin.url', 'ssh://example.invalid/shop.git'],
            ['remote.origin.promisor', 'true'],
            ['ssh.variant', 'simple'],
            ['core.sshCommand', `echo fetched > '${marker.replaceAll('\\', '/')}'`],
          ] as const)
            run('config', key, value);
          // The trap works: git without the guards runs the remote's command (and fails to fetch).
          expect(() => run('cat-file', 'blob', 'HEAD:src/util.js')).toThrow();
          expect(fs.existsSync(marker)).toBe(true);
          fs.rmSync(marker);
          put(root, 'src/util.js', 'b\n');
        },
      },
    );
    started(r);
    r.send(write(r.abs('src/util.js')), T0 + 1000);
    const d = SessionDiff.parse(await json(r.get(`${base}/diff?session=s1`)));
    expect(fs.existsSync(marker)).toBe(false);
    // git 2.44 and later know --no-lazy-fetch: the commit is there, the object is not, so the
    // "before" side is unknown. An older git stops at the option: no base at all.
    const v = gitVersion(git) ?? [0, 0];
    const known = v[0] > 2 || (v[0] === 2 && v[1] >= 44);
    expect(d.base).toBe(known ? 'head' : 'none');
    expect(d.files).toEqual([
      {
        path: 'src/util.js',
        writes: 1,
        lastAt: T0 + 1000,
        before: 'unknown',
        after: 'present',
        added: 0,
        removed: 0,
        hunks: [],
      },
    ]);
    // Every call is cat-file, and starts with the option that turns lazy fetching off.
    expect(calls.length).toBeGreaterThan(0);
    for (const args of calls) {
      expect(args[0]).toBe('--no-lazy-fetch');
      expect(args).toContain('cat-file');
    }
    await r.close();
  });
});

describe('[GUV-YEREL] git is not started when what it follows from .git leaves the machine (TH-18)', () => {
  const share = '//server.invalid/share';
  /** Each repository below points git at another machine, one way or another. */
  const AWAY: Array<[string, () => string]> = [
    ['a pointer file to a share', () => folder({ '.git': `gitdir: ${share}/shop.git\n` })],
    [
      'a pointer file to a WebDAV folder',
      () => folder({ '.git': 'gitdir: \\\\server.invalid@SSL\\DavWWWRoot\\shop\r\n' }),
    ],
    ['a pointer file to a share, with spaces in front', () => folder({ '.git': 'gitdir:  \\\\server.invalid\\s\n' })],
    [
      'commondir to a share',
      () => folder({ '.git/HEAD': 'ref: refs/heads/main\n', '.git/commondir': '\\\\server.invalid\\share\\common\n' }),
    ],
    [
      'commondir to an NT network path',
      () => folder({ '.git/commondir': '\\??\\UNC\\server.invalid\\share\\common\n' }),
    ],
    [
      "a worktree whose own folder's commondir is a share",
      () => {
        const worktree = folder({ HEAD: 'ref: refs/heads/main\n', commondir: `${share}/common\n` });
        return folder({ '.git': `gitdir: ${worktree}\n` });
      },
    ],
    [
      'alternates to a share',
      () => folder({ '.git/objects/info/alternates': `# borrowed objects\n${share}/objects\n` }),
    ],
    [
      'alternates, C-quoted',
      () => folder({ '.git/objects/info/alternates': String.raw`"\\\\server.invalid\\share\\objects"` }),
    ],
    [
      'alternates, quoted with octal escapes',
      () => folder({ '.git/objects/info/alternates': String.raw`"\134\134server.invalid\134share\134objects"` }),
    ],
    [
      "an alternate whose own alternates are a share's",
      () => {
        const other = folder({ 'objects/info/alternates': `${share}/objects\n` });
        return folder({ '.git/objects/info/alternates': `${path.join(other, 'objects')}\n` });
      },
    ],
    [
      "a worktree's common folder that borrows from a share",
      () => {
        const common = folder({ 'objects/info/alternates': `${share}/objects\n` });
        const worktree = folder({ commondir: `${common}\n` });
        return folder({ '.git': `gitdir: ${worktree}\n` });
      },
    ],
  ];

  it.each(AWAY)('%s: no base, and git is not started', async (_name, make) => {
    const root = make();
    expect(await localRepository(root)).toBe(false);
    // Any program will do: it must not be started at all (a real git when there is one).
    const calls: string[][] = [];
    const reader = gitBase({ program: findGit() ?? process.execPath, onCall: (args) => calls.push([...args]) });
    expect(await reader.open(root)).toBeUndefined();
    expect(calls).toEqual([]);
  });

  it('pointers, commondir and alternates that stay on this machine are followed as git reads them', async () => {
    const elsewhere = folder({ 'objects/info/alternates': '' });
    // A worktree's folder by absolute path, CRLF; its alternates: a comment naming a share, a
    // relative store, an absolute one, and a quoted line git takes as written (`\q` is no escape).
    const worktree = folder({
      HEAD: 'ref: refs/heads/main\n',
      'objects/info/alternates': `# ${share}/objects\n../../x/objects\n${path.join(elsewhere, 'objects')}\n"\\q${share}"\n`,
    });
    expect(await localRepository(folder({ '.git': `gitdir: ${worktree}\r\n` }))).toBe(true);
    // A pointer relative to the root, and a commondir relative to the folder it is in.
    const relative = folder({
      '.git': 'gitdir: inner/wt\n',
      'inner/wt/commondir': '../common\n',
      'inner/common/HEAD': 'x',
    });
    expect(await localRepository(relative)).toBe(true);
    // A plain `.git` folder, with or without objects.
    expect(await localRepository(folder({ '.git/HEAD': 'ref: refs/heads/main\n' }))).toBe(true);
  });

  it('nothing is followed through a link, and files too long to vet are not used', async () => {
    const target = folder({ alternates: '' });
    const linked = folder({ '.git/objects/HEAD': 'x' });
    linkDir(target, path.join(linked, '.git', 'objects', 'info'));
    expect(await localRepository(linked)).toBe(false);
    const gitLink = folder({});
    linkDir(folder({ HEAD: 'x' }), path.join(gitLink, '.git'));
    expect(await localRepository(gitLink)).toBe(false);
    // A pointer file over 4 KiB and an alternates file over 64 KiB.
    expect(await localRepository(folder({ '.git': `gitdir: ${'a'.repeat(5000)}\n` }))).toBe(false);
    expect(await localRepository(folder({ '.git/objects/info/alternates': `#${'x'.repeat(70_000)}\n` }))).toBe(false);
    // A `.git` that is no pointer, or none at all.
    expect(await localRepository(folder({ '.git': 'not a pointer\n' }))).toBe(false);
    expect(await localRepository(folder({ 'a.js': '1;\n' }))).toBe(false);
  });

  it('hostile pointer files are read in bounded time', async () => {
    const started = performance.now();
    // 65 000 empty lines; one quoted line of 32 000 escaped backslashes (a path that starts with two
    // of them once unquoted); 30 000 stores; a pointer of 4 000 backslashes.
    expect(await localRepository(folder({ '.git/objects/info/alternates': '\n'.repeat(65_000) }))).toBe(true);
    const quoted = `"${'\\\\'.repeat(32_000)}"`;
    expect(await localRepository(folder({ '.git/objects/info/alternates': quoted }))).toBe(false);
    expect(await localRepository(folder({ '.git/objects/info/alternates': 'a\n'.repeat(30_000) }))).toBe(false);
    expect(await localRepository(folder({ '.git': `gitdir: ${'\\'.repeat(4000)}` }))).toBe(false);
    expect(performance.now() - started).toBeLessThan(2000);
  });

  it('through the diff route: no base, the files without a "before" side', async () => {
    const calls: string[][] = [];
    const r = await rig(
      { 'src/util.js': 'a\n' },
      {
        base: gitBase({ program: findGit() ?? process.execPath, onCall: (args) => calls.push([...args]) }),
        prepare: (root) => put(root, '.git', `gitdir: ${share}/shop.git\n`),
      },
    );
    started(r);
    r.send(write(r.abs('src/util.js')), T0 + 1000);
    const d = SessionDiff.parse(await json(r.get(`${base}/diff?session=s1`)));
    expect([d.base, d.files.map((f) => [f.path, f.before, f.after, f.hunks.length])]).toEqual([
      'none',
      [['src/util.js', 'unknown', 'present', 0]],
    ]);
    expect(calls).toEqual([]);
    await r.close();
  });
});

describe('[ENT-API] the line diff stays bounded on hostile texts', () => {
  it('two 100 000-line texts that line up badly cost milliseconds: shown coarse, cut at the file limit', () => {
    const a = Array.from({ length: 100_000 }, (_, i) => (i % 2 === 0 ? 'x' : 'y'));
    const b = Array.from({ length: 100_000 }, (_, i) => (i % 3 === 0 ? 'x' : 'y'));
    const t = performance.now();
    const d = lineDiff(a, b, { maxLines: DIFF_FILE_LINES_MAX });
    const ms = performance.now() - t;
    // The first two lines are the same (x, y); the rest is past the edit limit.
    expect([d.coarse, d.truncated, d.added, d.removed]).toEqual([true, true, 99_998, 99_998]);
    expect(d.hunks.reduce((n, h) => n + h.lines.length, 0)).toBe(DIFF_FILE_LINES_MAX);
    // About 100 ms here; a quadratic comparison of these texts needs minutes.
    expect(ms).toBeLessThan(3000);
  });
});
