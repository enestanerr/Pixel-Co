// group: ENT-DEPO
// A checkpoint's git reference (docs/15 §4, decision 0031 items 11, 12 and 14), on real repositories
// each test makes in its own temp folder: a clean tree names `HEAD`; a dirty one gets a `stash create`
// object made on a copy of the index, while every file of the working tree and of `.git` (but the new
// reference and objects) stay the same bytes; untracked files are counted, not held; no repository, no commit, a submodule and a bad id
// give `none` with the reason; a hostile repository's filters, hooks and fsmonitor never run. The
// store keeps the parts (migration 9); past 200 of a maker the references of the checkpoints let go are
// deleted, and nothing outside the prefix is touched. Expected values are worked out by hand.

import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  CHECKPOINT_PARTS,
  CHECKPOINT_REF_PREFIX,
  CHECKPOINTS_MAX,
  type Checkpoint,
  type CheckpointGit,
  FixedClock,
  type ProjectMap,
  SeqSource,
} from '@seyir/core';
import { afterAll, describe, expect, it } from 'vitest';
import { checkpointRef, findGit, gitCheckpoints } from '../src/map/git.ts';
import { MemoryStore } from '../src/store/memory-store.ts';
import { SqliteStore } from '../src/store/sqlite-store.ts';
import { STORE_VERSION } from '../src/store/store.ts';
import { CheckpointBook, mapCounts, projectUsage, scoresOf } from '../src/tasks/checkpoints.ts';

const made: string[] = [];

afterAll(() => {
  for (const root of made.splice(0)) fs.rmSync(root, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
});

function folder(files: Record<string, string> = {}): string {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'gitcp-'));
  made.push(root);
  for (const [rel, body] of Object.entries(files)) put(root, rel, body);
  return root;
}

function put(root: string, rel: string, body: string): void {
  const abs = path.join(root, ...rel.split('/'));
  fs.mkdirSync(path.dirname(abs), { recursive: true });
  fs.writeFileSync(abs, body);
}

const slashed = (p: string): string => p.replaceAll('\\', '/');

type GitRun = ((...args: string[]) => string) & { env: Record<string, string | undefined> };

/** git as the tests run it: no settings of this machine; `hooks: false` leaves the repository's own hooks on. */
function gitIn(git: string, root: string, opts: { hooks?: boolean } = {}): GitRun {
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
    GIT_AUTHOR_DATE: '1790000000 +0000',
    GIT_COMMITTER_DATE: '1790000000 +0000',
  });
  const head = opts.hooks === false ? [] : ['-c', `core.hooksPath=${quiet}`];
  const run = (...args: string[]) =>
    execFileSync(git, [...head, '-c', 'commit.gpgsign=false', ...args], {
      cwd: root,
      env,
      stdio: 'pipe',
      windowsHide: true,
      timeout: 30_000,
    }).toString();
  return Object.assign(run, { env });
}

/** A repository with these files committed once, on branch `main`. */
function repo(files: Record<string, string>): { root: string; run: GitRun; head: string } {
  const root = folder(files);
  const run = gitIn(GIT as string, root);
  run('init', '-q', '-b', 'main');
  run('add', '-A');
  run('commit', '-q', '--no-verify', '-m', 'First');
  return { root, run, head: run('rev-parse', 'HEAD').trim() };
}

/** Every file of the working tree (`.git` left out) by its bytes' digest, and `.git/index` with its time. */
function snapshot(root: string): { files: Record<string, string>; index: string; indexMtime: number } {
  const files: Record<string, string> = {};
  const walk = (dir: string): void => {
    for (const d of fs.readdirSync(dir, { withFileTypes: true })) {
      const abs = path.join(dir, d.name);
      const rel = slashed(path.relative(root, abs));
      if (rel === '.git') continue;
      if (d.isDirectory()) walk(abs);
      else files[rel] = createHash('sha256').update(fs.readFileSync(abs)).digest('hex');
    }
  };
  walk(root);
  const index = path.join(root, '.git', 'index');
  return {
    files,
    index: createHash('sha256').update(fs.readFileSync(index)).digest('hex'),
    indexMtime: fs.statSync(index).mtimeMs,
  };
}

const digest = (bytes: Buffer | string): string => createHash('sha256').update(bytes).digest('hex');

/**
 * Every file under `.git` by its bytes' digest, its folders, and apart from them the object files: what
 * the person's git keeps its state in, all of it, where a checkpoint may add only its own reference and
 * new objects (decision 0031 item 11).
 */
function gitBytes(root: string): { files: Record<string, string>; dirs: string[]; objects: Record<string, string> } {
  const top = path.join(root, '.git');
  const files: Record<string, string> = {};
  const objects: Record<string, string> = {};
  const dirs: string[] = [];
  const walk = (dir: string): void => {
    for (const d of fs.readdirSync(dir, { withFileTypes: true })) {
      const abs = path.join(dir, d.name);
      const rel = slashed(path.relative(top, abs));
      const object = rel === 'objects' || rel.startsWith('objects/');
      if (d.isDirectory()) {
        if (!object) dirs.push(rel);
        walk(abs);
      } else (object ? objects : files)[rel] = digest(fs.readFileSync(abs));
    }
  };
  walk(top);
  return { files, dirs: dirs.sort(), objects };
}

/** The refs of the repository, as `git for-each-ref` lists them. */
const refsOf = (run: GitRun): string[] =>
  run('for-each-ref', '--format=%(refname)')
    .split('\n')
    .filter((l) => l !== '')
    .sort();

const GIT = findGit();
const ID = 'C0000000000000000000000001';
const REF = `${CHECKPOINT_REF_PREFIX}${ID}`;

describe('[ENT-DEPO] a checkpoint keeps the code with a reference of its own', () => {
  it('a clean tree: the reference names HEAD; branches, the index and the files stay as they were', async () => {
    expect(GIT).toBeDefined();
    const { root, run, head } = repo({ 'a.js': '1;\n', 'src/b.js': 'let b = 2;\n' });
    const before = snapshot(root);
    const got = await gitCheckpoints().take(root, ID);
    expect(got).toEqual({ kind: 'clean', head, object: head, ref: REF, untracked: 0 });
    expect(run('rev-parse', REF).trim()).toBe(head);
    expect(refsOf(run)).toEqual([REF, 'refs/heads/main'].sort());
    expect(run('rev-parse', '--abbrev-ref', 'HEAD').trim()).toBe('main');
    expect(snapshot(root)).toEqual(before);
    // No reflog for the reference, no stash entry.
    expect(fs.existsSync(path.join(root, '.git', 'logs', ...REF.split('/')))).toBe(false);
    expect(fs.existsSync(path.join(root, '.git', 'refs', 'stash'))).toBe(false);
  }, 60_000);

  it('a dirty tree: a stash object holds the changes; every file and .git/index keep their bytes', async () => {
    const { root, run, head } = repo({ 'a.js': '1;\n', 'src/b.js': 'let b = 2;\n', '.gitignore': 'dist/\n' });
    put(root, 'src/b.js', 'let b = 3;\n');
    run('add', 'src/b.js');
    put(root, 'a.js', '1;\n2;\n');
    put(root, 'notes.txt', 'later\n');
    put(root, 'docs/c.md', '# C\n');
    put(root, 'dist/out.js', 'built;\n');
    const before = snapshot(root);
    const gitEntries = fs.readdirSync(path.join(root, '.git')).sort();

    const got = await gitCheckpoints().take(root, ID);
    expect(got.kind).toBe('stash');
    expect(got.head).toBe(head);
    expect(got.ref).toBe(REF);
    // notes.txt and docs/c.md; dist/ is ignored.
    expect(got.untracked).toBe(2);
    const object = got.object as string;
    expect(object).toMatch(/^[0-9a-f]{40}$/);
    expect(object).not.toBe(head);
    expect(run('rev-parse', REF).trim()).toBe(object);

    expect(snapshot(root)).toEqual(before);
    // Nothing of the copy is left beside the index (its lock, the stash's own index).
    expect(fs.readdirSync(path.join(root, '.git')).sort()).toEqual(gitEntries);

    // The working tree's tracked files as they were, on top of HEAD and the index.
    expect(run('show', `${object}:a.js`)).toBe('1;\n2;\n');
    expect(run('show', `${object}:src/b.js`)).toBe('let b = 3;\n');
    expect(run('show', `${object}^1:a.js`)).toBe('1;\n');
    expect(run('rev-parse', `${object}^1`).trim()).toBe(head);
    expect(run('show', `${object}^2:a.js`)).toBe('1;\n');
    expect(run('show', `${object}^2:src/b.js`)).toBe('let b = 3;\n');
    // Untracked files are not held.
    expect(() => run('cat-file', '-e', `${object}:notes.txt`)).toThrow();
    expect(refsOf(run)).toEqual([REF, 'refs/heads/main'].sort());
    expect(run('stash', 'list')).toBe('');
    // The person's own git still sees the same changes.
    expect(run('diff', '--cached', '--name-only').trim()).toBe('src/b.js');
    expect(run('diff', '--name-only').trim()).toBe('a.js');
  }, 60_000);

  it('a dirty tree: every file of .git keeps its bytes; only the reference and new objects appear, no reflog (T8)', async () => {
    const { root, run } = repo({ 'a.js': '1;\n', 'src/b.js': 'let b = 2;\n' });
    // A tag and the branch packed, then a second commit: `packed-refs` is there and the branch is a loose file again.
    run('tag', 'v1');
    run('pack-refs', '--all');
    run('commit', '-q', '--no-verify', '--allow-empty', '-m', 'Second');
    const head = run('rev-parse', 'HEAD').trim();
    put(root, '.git/info/exclude', '# kept by the person\n*.log\n');
    put(root, 'src/b.js', 'let b = 3;\n');
    run('add', 'src/b.js');
    put(root, 'a.js', '1;\n2;\n');
    put(root, 'notes.txt', 'later\n');
    const before = gitBytes(root);
    // The files git keeps the person's state in are all among those compared.
    for (const f of [
      'config',
      'HEAD',
      'refs/heads/main',
      'packed-refs',
      'info/exclude',
      'index',
      'logs/HEAD',
      'logs/refs/heads/main',
    ])
      expect(Object.keys(before.files), f).toContain(f);
    expect(fs.readFileSync(path.join(root, '.git', 'refs', 'heads', 'main'), 'utf8')).toBe(`${head}\n`);

    const got = await gitCheckpoints().take(root, ID);
    // notes.txt is the one untracked file.
    expect(got).toMatchObject({ kind: 'stash', head, ref: REF, untracked: 1 });
    const object = got.object as string;
    expect(object).toMatch(/^[0-9a-f]{40}$/);

    const after = gitBytes(root);
    // The one new file outside the objects is the reference: a loose ref, the object's name and a line end.
    expect(after.files).toEqual({ ...before.files, [REF]: digest(`${object}\n`) });
    // Its folders are the only new ones; nothing under logs/ is new (the reference has no reflog).
    const [refs, cli, checkpoints] = REF.split('/');
    expect(after.dirs).toEqual([...before.dirs, `${refs}/${cli}`, `${refs}/${cli}/${checkpoints}`].sort());
    expect(Object.keys(after.files).filter((f) => f.startsWith('logs/'))).toEqual(
      Object.keys(before.files).filter((f) => f.startsWith('logs/')),
    );
    // Every object that was there keeps its bytes; the stash's own are added.
    expect(after.objects).toMatchObject(before.objects);
    expect(Object.keys(after.objects).length).toBeGreaterThan(Object.keys(before.objects).length);
    const loose = `objects/${object.slice(0, 2)}/${object.slice(2)}`;
    expect(before.objects[loose]).toBeUndefined();
    expect(after.objects[loose]).toBeDefined();
    expect(run('rev-parse', `${object}^1`).trim()).toBe(head);
  }, 60_000);

  it('no repository, no commit yet, a submodule, a bad id, no git, too slow: none with the reason', async () => {
    const cp = gitCheckpoints();
    expect(await cp.take(folder({ 'a.js': '1;\n' }), ID)).toEqual({ kind: 'none', untracked: 0, reason: 'no-repo' });

    const unborn = folder({ 'a.js': '1;\n' });
    const run = gitIn(GIT as string, unborn);
    run('init', '-q', '-b', 'main');
    run('add', 'a.js');
    expect(await cp.take(unborn, ID)).toEqual({ kind: 'none', untracked: 0, reason: 'no-commit' });
    expect(refsOf(run)).toEqual([]);

    // A gitlink in the index: git would look inside it with the submodule's own settings.
    const withSub = repo({ 'a.js': '1;\n' });
    withSub.run('update-index', '--add', '--cacheinfo', `160000,${withSub.head},vendor/lib`);
    expect(await cp.take(withSub.root, ID)).toEqual({ kind: 'none', untracked: 0, reason: 'refused' });
    expect(refsOf(withSub.run)).toEqual(['refs/heads/main']);

    const plain = repo({ 'a.js': '1;\n' });
    for (const bad of ['../heads/main', 'a/b', '', '-x', 'a.lock']) {
      expect(await cp.take(plain.root, bad)).toEqual({ kind: 'none', untracked: 0, reason: 'failed' });
    }
    expect(checkpointRef('../heads/main')).toBeUndefined();
    expect(checkpointRef(ID)).toBe(REF);
    const noGit = gitCheckpoints({ program: path.join(folder(), 'no-git.exe') });
    expect(await noGit.take(plain.root, ID)).toEqual({ kind: 'none', untracked: 0, reason: 'failed' });
    const slow = gitCheckpoints({ timeoutMs: 1 });
    expect(await slow.take(plain.root, ID)).toEqual({ kind: 'none', untracked: 0, reason: 'timeout' });
    expect(refsOf(plain.run)).toEqual(['refs/heads/main']);
  }, 60_000);

  it('many files git warns about (line ends) and a repository that stops on them: the reference is still taken', async () => {
    const files: Record<string, string> = {};
    for (let i = 0; i < 60; i++) files[`src/file-${i}.js`] = `${i};\n`;
    const { root, run, head } = repo(files);
    run('config', 'core.autocrlf', 'true');
    run('config', 'core.safecrlf', 'true');
    for (let i = 0; i < 60; i++) put(root, `src/file-${i}.js`, `${i};\n${i};\n`);
    // Plain git stops: the repository asks it to refuse a conversion it would make.
    expect(() => run('stash', 'create')).toThrow();
    const before = snapshot(root);
    const got = await gitCheckpoints().take(root, ID);
    expect(got).toMatchObject({ kind: 'stash', head, ref: REF, untracked: 0 });
    expect(snapshot(root)).toEqual(before);
    expect(run('cat-file', 'blob', `${got.object}:src/file-59.js`)).toBe('59;\n59;\n');
  }, 60_000);

  it('drop deletes only the references under the prefix that the ids name', async () => {
    const { root, run, head } = repo({ 'a.js': '1;\n' });
    const cp = gitCheckpoints();
    expect((await cp.take(root, ID)).ref).toBe(REF);
    run('update-ref', 'refs/other/keep', head);
    await cp.drop(root, ['../heads/main', 'heads/main', `${ID}/../x`]);
    expect(refsOf(run)).toEqual([REF, 'refs/heads/main', 'refs/other/keep'].sort());
    await cp.drop(root, [ID]);
    expect(refsOf(run)).toEqual(['refs/heads/main', 'refs/other/keep']);
  }, 60_000);
});

/** A script that writes `marker` when it runs, and passes its input through (a filter's duty). */
function trap(dir: string, name: string): { script: string; marker: string } {
  const marker = path.join(dir, `${name}.ran`);
  const script = path.join(dir, `${name}.sh`);
  fs.writeFileSync(script, `#!/bin/sh\necho ran > '${slashed(marker)}'\ncat\nexit 0\n`, { mode: 0o755 });
  return { script: slashed(script), marker };
}

describe('[ENT-DEPO] a hostile repository: nothing it names runs while a checkpoint is taken', () => {
  it('clean, smudge and process filters, hooks and fsmonitor: plain git springs them, the checkpoint none', async () => {
    const { root, run } = repo({ 'a.js': '1;\n', 'b.txt': 'b\n', '.gitattributes': '*.js filter=x\n*.txt filter=y\n' });
    const traps = folder();
    const clean = trap(traps, 'clean');
    const smudge = trap(traps, 'smudge');
    const proc = trap(traps, 'process');
    const fsmonitor = trap(traps, 'fsmonitor');
    const indexHook = trap(traps, 'post-index-change');
    const refHook = trap(traps, 'reference-transaction');
    run('config', 'filter.x.clean', clean.script);
    run('config', 'filter.x.smudge', smudge.script);
    run('config', 'filter.x.required', 'true');
    run('config', 'filter.y.process', proc.script);
    run('config', 'core.fsmonitor', fsmonitor.script);
    const hooks = path.join(root, '.git', 'hooks');
    fs.mkdirSync(hooks, { recursive: true });
    for (const h of [indexHook, refHook]) {
      const name = path.basename(h.script, '.sh');
      fs.copyFileSync(h.script, path.join(hooks, name));
      fs.chmodSync(path.join(hooks, name), 0o755);
    }
    put(root, 'a.js', '1;\n2;\n');
    put(root, 'b.txt', 'b2\n');

    // The traps work: plain git, with the repository's own hooks, springs each of them.
    const plain = gitIn(GIT as string, root, { hooks: false });
    const tryRun = (...args: string[]) => {
      try {
        plain(...args);
      } catch {
        // a trap may make the command fail; whether it ran is what counts
      }
    };
    tryRun('status');
    tryRun('hash-object', 'a.js');
    tryRun('hash-object', 'b.txt');
    tryRun('checkout', '--', 'a.js');
    put(root, 'probe.md', 'p\n');
    tryRun('add', 'probe.md');
    tryRun('rm', '-q', '--cached', 'probe.md');
    fs.rmSync(path.join(root, 'probe.md'));
    tryRun('update-ref', 'refs/other/probe', 'HEAD');
    tryRun('update-ref', '-d', 'refs/other/probe');
    const all = [clean, smudge, proc, fsmonitor, indexHook, refHook];
    for (const t of all) expect(fs.existsSync(t.marker), t.marker).toBe(true);
    for (const t of all) fs.rmSync(t.marker, { force: true });
    put(root, 'a.js', '1;\n2;\n');
    put(root, 'b.txt', 'b2\n');

    const before = snapshot(root);
    const got = await gitCheckpoints().take(root, ID);
    expect(got.kind).toBe('stash');
    expect(got.ref).toBe(REF);
    for (const t of all) expect(fs.existsSync(t.marker), t.marker).toBe(false);
    expect(snapshot(root)).toEqual(before);
    // The filters did not run, so git kept the files as they are.
    const object = got.object as string;
    expect(run('cat-file', 'blob', `${object}:a.js`)).toBe('1;\n2;\n');
    expect(run('cat-file', 'blob', `${object}:b.txt`)).toBe('b2\n');
    await gitCheckpoints().drop(root, [ID]);
    for (const t of all) expect(fs.existsSync(t.marker), t.marker).toBe(false);
    expect(refsOf(run).filter((r) => r.startsWith(CHECKPOINT_REF_PREFIX))).toEqual([]);
  }, 120_000);
});

describe('[ENT-DEPO] the store keeps a checkpoint with its parts (migration 9)', () => {
  const T0 = 1_795_176_000_000;
  const row = (id: string, ts: number, by: Checkpoint['by'] = 'agent'): Checkpoint => ({
    id,
    projectId: 'P1',
    ts,
    label: `cp ${id}`,
    by,
    missing: [...CHECKPOINT_PARTS],
  });
  const git: CheckpointGit = { kind: 'clean', head: 'a'.repeat(40), object: 'a'.repeat(40), ref: REF, untracked: 3 };

  for (const kind of ['sqlite', 'memory'] as const) {
    it(`${kind}: parts kept, written, read back; the label rewritten; the ones let go named with their reference`, () => {
      const dir = folder();
      const store =
        kind === 'sqlite'
          ? SqliteStore.open(path.join(dir, 'db.sqlite'), { clock: new FixedClock(T0) })
          : new MemoryStore();
      try {
        expect(store.schemaVersion()).toBe(9);
        expect(STORE_VERSION).toBe(9);
        const scorecard = { at: T0 - 5, scores: [80, 70, null, 60, 50, 40, 30, 20] };
        const map = { at: T0 - 9, files: 12, items: 30, edges: 41, kinds: { file: 12, endpoint: 3 } };
        const usage = { tokens: 1500, costUsd: 0.25, sessions: 2 };
        expect(store.addCheckpoint(row(ID, T0), { scorecard, map, usage })).toEqual([]);
        expect(store.checkpointDetail('P1', ID)).toEqual({ ...row(ID, T0), scorecard, map, usage });
        expect(store.checkpointDetail('P2', ID)).toBeUndefined();
        expect(store.setCheckpointParts(ID, { git })).toBe(true);
        expect(store.setCheckpointLabel(ID, 'merged label')).toBe(true);
        expect(store.setCheckpointMissing(ID, ['shots'])).toBe(true);
        expect(store.checkpointDetail('P1', ID)).toEqual({
          ...row(ID, T0),
          label: 'merged label',
          missing: ['shots'],
          git,
          scorecard,
          map,
          usage,
        });
        expect(store.setCheckpointParts('missing-id', { git })).toBe(false);
        expect(store.setCheckpointLabel('missing-id', 'x')).toBe(false);
        // 200 of a maker stay: the 201st agent checkpoint lets the oldest go, and says it held a reference.
        for (let i = 2; i <= CHECKPOINTS_MAX; i++) store.addCheckpoint(row(`C${i}`, T0 + i));
        store.addCheckpoint(row('P-1', T0 + 1, 'person'));
        expect(store.addCheckpoint(row('C201', T0 + 201))).toEqual([{ id: ID, ref: true }]);
        expect(store.addCheckpoint(row('C202', T0 + 202))).toEqual([{ id: 'C2', ref: false }]);
        expect(store.checkpointDetail('P1', ID)).toBeUndefined();
        expect(store.checkpoints('P1')).toHaveLength(CHECKPOINTS_MAX + 1);
      } finally {
        store.close();
      }
    });
  }
});

describe('[ENT-DEPO] past 200, the references of the checkpoints let go are deleted', () => {
  it('the oldest agent checkpoint goes with its reference; branches, tags, other refs and the rest stay', async () => {
    const { root, run, head } = repo({ 'a.js': '1;\n' });
    const store = new MemoryStore();
    const T0 = 1_795_176_000_000;
    const ids = Array.from({ length: CHECKPOINTS_MAX }, (_, i) => `K${String(i + 1).padStart(25, '0')}`);
    const refOf = (id: string): string => `${CHECKPOINT_REF_PREFIX}${id}`;
    ids.forEach((id, i) => {
      store.addCheckpoint(
        { id, projectId: 'P1', ts: T0 + i, label: `cp ${i}`, by: 'agent', missing: ['scorecard', 'map', 'shots'] },
        { git: { kind: 'clean', head, object: head, ref: refOf(id), untracked: 0 } },
      );
    });
    // The 200 references, as earlier checkpoints made them, and refs that are not the engine's.
    execFileSync(GIT as string, ['update-ref', '--stdin'], {
      cwd: root,
      env: run.env,
      input: ids.map((id) => `create ${refOf(id)} ${head}\n`).join(''),
      windowsHide: true,
      timeout: 30_000,
    });
    run('tag', 'v1');
    run('branch', 'keep');
    run('update-ref', 'refs/other/x', head);
    run('update-ref', refOf('ORPHAN'), head);

    const clock = new FixedClock(T0 + 10_000);
    const book = new CheckpointBook({
      store,
      clock,
      ids: new SeqSource('N'),
      parts: { root: () => root },
      git: gitCheckpoints(),
    });
    const added = book.add('P1', 'new', 'agent');
    expect(added.missing).toEqual(['git', 'scorecard', 'map', 'shots']);
    await book.idle();

    const refs = refsOf(run);
    const ours = refs.filter((r) => r.startsWith(CHECKPOINT_REF_PREFIX));
    // 199 old ones, the new one and the orphan the store never knew.
    expect(ours).toHaveLength(CHECKPOINTS_MAX + 1);
    expect(ours).not.toContain(refOf(ids[0] as string));
    expect(ours).toContain(refOf(ids[1] as string));
    expect(ours).toContain(refOf(added.id));
    expect(ours).toContain(refOf('ORPHAN'));
    for (const r of ['refs/heads/main', 'refs/heads/keep', 'refs/tags/v1', 'refs/other/x']) expect(refs).toContain(r);
    const detail = store.checkpointDetail('P1', added.id);
    expect(detail?.git).toEqual({ kind: 'clean', head, object: head, ref: refOf(added.id), untracked: 0 });
    expect(detail?.missing).toEqual(['scorecard', 'map', 'shots']);
    expect(store.checkpoints('P1')).toHaveLength(CHECKPOINTS_MAX);
  }, 120_000);

  it('a project without a folder: the git part says refused and git stays among what it lacks', async () => {
    const store = new MemoryStore();
    const book = new CheckpointBook({
      store,
      clock: new FixedClock(1_795_176_000_000),
      ids: new SeqSource('N'),
      parts: { root: () => undefined },
      git: gitCheckpoints(),
    });
    const row = book.add('P1', 'x', 'person');
    await book.idle();
    const detail = store.checkpointDetail('P1', row.id);
    expect(detail?.git).toEqual({ kind: 'none', untracked: 0, reason: 'refused' });
    expect(detail?.missing).toEqual(['git', 'scorecard', 'map', 'shots']);
    // Closed, the book takes no reference any more: the checkpoint is kept, git stays missing.
    await book.close();
    const late = book.add('P1', 'y', 'person');
    await book.idle();
    expect(store.checkpointDetail('P1', late.id)?.git).toBeUndefined();
  });
});

describe('[ENT-DEPO] the scorecard, the map and the usage are copied as the checkpoint is taken', () => {
  it('the last scores, the map counted, the project usage at list price; each part leaves `missing`', () => {
    const T0 = 1_795_176_000_000;
    const store = new MemoryStore();
    store.addScorePoint('P1', { at: T0 - 100, scores: [10, 20, 30, 40, 50, 60, 70, 80] });
    store.addScorePoint('P1', { at: T0 - 50, scores: [11, null, 33, 44, 55, 66, 77, 88] });
    for (const id of ['s1', 's2'])
      store.upsertSession({ id, projectId: 'P1', agent: 'claude-code', startedAt: T0, state: 'done' });
    store.upsertSession({ id: 's3', projectId: 'P2', agent: 'claude-code', startedAt: T0, state: 'done' });
    const usage = (sessionId: string, input: number, costUsd?: number) => ({
      sessionId,
      model: 'm',
      day: '2026-11-20',
      inputTokens: input,
      outputTokens: 10,
      cacheReadTokens: 1000,
      cacheCreationTokens: 5,
      ...(costUsd === undefined ? {} : { costUsd }),
      sourceChannel: 'transcript' as const,
    });
    store.upsertUsage(usage('s1', 100, 0.5));
    store.upsertUsage(usage('s2', 200, 0.25));
    store.upsertUsage(usage('s3', 999, 9));
    // 100+10+5 and 200+10+5 tokens (cache reads are not counted), 0.5 + 0.25 dollars, two sessions.
    expect(projectUsage(store, 'P1')).toEqual({ tokens: 330, costUsd: 0.75, sessions: 2 });
    store.upsertUsage(usage('s2', 1, undefined));
    expect(projectUsage(store, 'P1')).toBeUndefined();
    expect(scoresOf(store, 'P1')).toEqual({ at: T0 - 50, scores: [11, null, 33, 44, 55, 66, 77, 88] });
    expect(scoresOf(store, 'P9')).toBeUndefined();
    const node = (id: string, kind: string) => ({ id, kind }) as ProjectMap['nodes'][number];
    const map = {
      generatedAt: T0 - 9,
      stats: { files: 4 },
      nodes: [node('f1', 'file'), node('f2', 'file'), node('e1', 'endpoint')],
      edges: [{}, {}],
    } as unknown as ProjectMap;
    expect(mapCounts(map)).toEqual({ at: T0 - 9, files: 4, items: 3, edges: 2, kinds: { file: 2, endpoint: 1 } });
    expect(mapCounts(undefined)).toBeUndefined();

    const book = new CheckpointBook({
      store,
      clock: new FixedClock(T0),
      ids: new SeqSource('N'),
      parts: {
        root: () => undefined,
        scorecard: (id) => scoresOf(store, id),
        map: (id) => (id === 'P1' ? mapCounts(map) : undefined),
        usage: () => ({ tokens: 7, costUsd: 0.01, sessions: 1 }),
      },
    });
    const row = book.add('P1', 'with parts', 'agent', 's1');
    expect(row.missing).toEqual(['git', 'shots']);
    expect(book.detail('P1', row.id)).toEqual({
      ...row,
      scorecard: { at: T0 - 50, scores: [11, null, 33, 44, 55, 66, 77, 88] },
      map: { at: T0 - 9, files: 4, items: 3, edges: 2, kinds: { file: 2, endpoint: 1 } },
      usage: { tokens: 7, costUsd: 0.01, sessions: 1 },
    });
    // No scorecard and no map yet: both stay missing, and the checkpoint is valid as it is.
    const bare = book.add('P9', 'bare', 'person');
    expect(bare.missing).toEqual(['git', 'scorecard', 'map', 'shots']);
    expect(book.detail('P9', bare.id)).toEqual({ ...bare, usage: { tokens: 7, costUsd: 0.01, sessions: 1 } });
  });
});
