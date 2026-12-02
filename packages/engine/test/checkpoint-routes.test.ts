// group: ENT-API
// A checkpoint with its parts and the difference between two (docs/18 §6, decision 0031 items 12 and
// 15), over real repositories made in temp folders: `GET …/checkpoints/:cid` gives the parts;
// `GET …/checkpoints/:from/diff/:to` lists the files between the two references (added, modified,
// deleted, renamed) with a ready request and the restore command, and with `?path=` gives one file as
// the session diff does, held to the file route's rules (sensitive, left out by the walk, binary) and
// filtered for secrets. Bad ids are 422, unknown ones 404; the shots routes still answer; the token
// is needed. Every expected value is worked out by hand from the files below and the catalog.
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  type Checkpoint,
  CheckpointDetail,
  CheckpointDiff,
  CheckpointShots,
  DiffFile,
  FixedClock,
  redact,
  SeqSource,
} from '@seyir/core';
import { afterAll, describe, expect, it } from 'vitest';
import { CheckpointDiffs, pointStamp, restoreOf } from '../src/map/checkpoint-diff.ts';
import { findGit, gitCheckpoints } from '../src/map/git.ts';
import { Pipeline } from '../src/pipeline/pipeline.ts';
import { FakeBrowser } from '../src/preview/browser.ts';
import { ShotsBook } from '../src/preview/shots.ts';
import { createApp } from '../src/server/app.ts';
import { MemoryStore } from '../src/store/memory-store.ts';
import { CheckpointBook } from '../src/tasks/checkpoints.ts';

const T0 = 1_795_176_000_000;
const PORT = 47391;
const TOKEN = 'k'.repeat(43);
const P = 'P1';
const made: string[] = [];

afterAll(() => {
  for (const dir of made.splice(0)) fs.rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
});

function folder(): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'cproutes-'));
  made.push(dir);
  return dir;
}

function put(root: string, rel: string, body: string | Uint8Array): void {
  const abs = path.join(root, ...rel.split('/'));
  fs.mkdirSync(path.dirname(abs), { recursive: true });
  fs.writeFileSync(abs, body);
}

/** git as the test runs it: no settings of this machine. */
function gitIn(root: string): (...args: string[]) => string {
  const quiet = folder();
  fs.writeFileSync(path.join(quiet, 'gitconfig'), '');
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
  return (...args: string[]) =>
    execFileSync(findGit() as string, ['-c', `core.hooksPath=${quiet}`, ...args], {
      cwd: root,
      env,
      stdio: 'pipe',
      windowsHide: true,
      timeout: 30_000,
    }).toString();
}

// Built here, not written whole: the shape the secret filter knows (an access key id).
const SECRET = `AKIA${'Z'.repeat(16)}`;
const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 1]);

async function rig() {
  const root = folder();
  put(root, 'src/app.js', 'a\nb\nc\n');
  put(root, 'old.txt', 'old\n');
  put(root, 'gone.js', 'x;\n');
  put(root, '.env', 'TOKEN=one\n');
  put(root, '.gitignore', 'dist/\n');
  put(root, 'dist/bundle.js', 'v1;\n');
  put(root, 'logo.png', PNG);
  const git = gitIn(root);
  git('init', '-q', '-b', 'main');
  git('add', '-A');
  git('add', '-f', 'dist/bundle.js');
  git('commit', '-q', '--no-verify', '-m', 'First');

  const clock = new FixedClock(T0);
  const store = new MemoryStore();
  store.upsertProject({ id: P, root, name: 'shop', firstSeen: T0, lastSeen: T0 });
  const cpGit = gitCheckpoints();
  const book = new CheckpointBook({
    store,
    clock,
    ids: new SeqSource('C'),
    parts: { root: () => root },
    git: cpGit,
  });
  const maps = {
    target: (id: string) =>
      id === P ? { root, fold: process.platform === 'win32', excluded: [], locator: undefined } : undefined,
  };
  const diffs = new CheckpointDiffs({ store, maps, git: cpGit, tzOffsetMinutes: () => 180 });
  const shots = new ShotsBook({
    home: folder(),
    store,
    browser: new FakeBrowser(),
    targets: { target: () => undefined },
  });
  book.subscribe((row) => shots.taken(row));
  const pipeline = new Pipeline({ store, clock, ids: new SeqSource('E'), schedule: () => {} });
  const app = createApp({
    token: TOKEN,
    port: () => PORT,
    pipeline,
    checkpoints: { store, checkpoints: book, diffs },
    shots: { store, checkpoints: book, shots, timeline: () => ({ items: [] }), lang: () => 'en' },
  });
  const get = (url: string, token = TOKEN): Promise<Response> =>
    Promise.resolve(
      app.fetch(
        new Request(`http://127.0.0.1:${PORT}/api/v1${url}`, {
          headers: { host: `127.0.0.1:${PORT}`, authorization: `Bearer ${token}` },
        }),
      ),
    );

  // A: the tree as committed.
  const a = book.add(P, 'before', 'person');
  clock.advance(1000);
  await book.idle();
  // B: one line changed and one with a secret added, a file deleted, one renamed (staged), one added
  // (staged), the .env, an ignored file and the picture changed; one untracked file.
  put(root, 'src/app.js', `a\nB\nc\nconst key = '${SECRET}';\n`);
  fs.rmSync(path.join(root, 'gone.js'));
  git('mv', 'old.txt', 'renamed.txt');
  put(root, 'added.js', 'n;\n');
  git('add', 'added.js');
  put(root, '.env', 'TOKEN=two\n');
  put(root, 'dist/bundle.js', 'v2;\n');
  put(root, 'logo.png', new Uint8Array([...PNG, 2]));
  put(root, 'notes.txt', 'not kept\n');
  const b = book.add(P, 'after', 'person');
  await book.idle();
  return { root, store, book, get, a, b, clock };
}

const restoreEn = (object: string): string =>
  "I want to bring the project's files back to how they were at a checkpoint. First show me these and wait for my yes: " +
  'the changes made since the last commit (the command writes over them and they do not come back) and the files ' +
  'git tracks that were not there at that point (the command deletes them). If I say yes, run this command:\n' +
  `\`git restore --source=${object} --worktree -- .\`\n` +
  'Do not touch files never added to git. When done, show me `git status`.';

describe('[ENT-API] GET …/checkpoints/:cid gives the checkpoint with its parts', () => {
  it('the git reference with the untracked count; bad ids 422; unknown ones 404; the token is needed', async () => {
    const r = await rig();
    const res = await r.get(`/projects/${P}/checkpoints/${r.b.id}`);
    expect(res.status).toBe(200);
    const detail = CheckpointDetail.parse(await res.json());
    expect(detail).toMatchObject({ id: r.b.id, projectId: P, label: 'after', by: 'person' });
    expect(detail.git?.reason).toBeUndefined();
    expect(detail.git?.kind).toBe('stash');
    expect(detail.git?.untracked).toBe(1);
    expect(detail.missing).not.toContain('git');
    const first = CheckpointDetail.parse(await (await r.get(`/projects/${P}/checkpoints/${r.a.id}`)).json());
    expect(first.git).toMatchObject({ kind: 'clean', untracked: 0 });
    expect(first.git?.object).toBe(first.git?.head);

    expect((await r.get(`/projects/${P}/checkpoints/C9`)).status).toBe(404);
    expect((await r.get(`/projects/nope/checkpoints/${r.a.id}`)).status).toBe(404);
    expect((await r.get(`/projects/${P}/checkpoints/a.b`)).status).toBe(422);
    expect((await r.get(`/projects/${P}/checkpoints/-x`)).status).toBe(422);
    expect((await r.get(`/projects/${P}/checkpoints/${r.a.id}`, 'w'.repeat(43))).status).toBe(401);
  }, 60_000);

  it('the shots routes still answer under the same path', async () => {
    const r = await rig();
    const res = await r.get(`/projects/${P}/checkpoints/${r.a.id}/shots?lang=en`);
    expect(res.status).toBe(200);
    expect(CheckpointShots.parse(await res.json()).checkpointId).toBe(r.a.id);
    expect((await r.get(`/projects/${P}/checkpoints/${r.a.id}/shots/root-1280.png`)).status).toBe(404);
  }, 60_000);
});

describe('[ENT-API] GET …/checkpoints/:from/diff/:to: the files between two references', () => {
  it('added, modified, deleted and renamed files; the ready request and the restore command', async () => {
    const r = await rig();
    const res = await r.get(`/projects/${P}/checkpoints/${r.a.id}/diff/${r.b.id}?lang=en`);
    expect(res.status).toBe(200);
    const diff = CheckpointDiff.parse(await res.json());
    const object = r.store.checkpointDetail(P, r.a.id)?.git?.object as string;
    expect(diff.base).toBe('git');
    expect(diff.truncated).toBeUndefined();
    expect([...diff.files].sort((x, y) => (x.path < y.path ? -1 : 1))).toEqual([
      { path: '.env', status: 'modified' },
      { path: 'added.js', status: 'added' },
      { path: 'dist/bundle.js', status: 'modified' },
      { path: 'gone.js', status: 'deleted' },
      { path: 'logo.png', status: 'modified' },
      { path: 'renamed.txt', status: 'renamed', from: 'old.txt' },
      { path: 'src/app.js', status: 'modified' },
    ]);
    expect(diff.restore).toEqual({
      prompt: restoreEn(object),
      command: `git restore --source=${object} --worktree -- .`,
    });

    const tr = CheckpointDiff.parse(
      await (await r.get(`/projects/${P}/checkpoints/${r.a.id}/diff/${r.b.id}?lang=tr`)).json(),
    );
    expect(tr.restore.prompt).toBe(
      'Projedeki dosyaları bir kontrol noktasındaki hâline geri getirmek istiyorum. Önce şunları bana göster ve ' +
        "onayımı bekle: son commit'ten beri yapılmış değişiklikler (komut onların üzerine yazar, geri gelmezler) ve " +
        "git'in izlediği ama o noktada olmayan dosyalar (komut onları siler). Onay verirsem şu komutu çalıştır:\n" +
        `\`git restore --source=${object} --worktree -- .\`\n` +
        "Git'e hiç eklenmemiş dosyalara dokunma. Bitince bana `git status` çıktısını göster.",
    );
    // The other way round: the request goes back to B's object.
    const back = CheckpointDiff.parse(
      await (await r.get(`/projects/${P}/checkpoints/${r.b.id}/diff/${r.a.id}`)).json(),
    );
    const bObject = r.store.checkpointDetail(P, r.b.id)?.git?.object as string;
    expect(back.restore.command).toBe(`git restore --source=${bObject} --worktree -- .`);
    expect(back.files.find((f) => f.path === 'old.txt')).toEqual({
      path: 'old.txt',
      status: 'renamed',
      from: 'renamed.txt',
    });

    expect((await r.get(`/projects/${P}/checkpoints/${r.a.id}/diff/C9`)).status).toBe(404);
    expect((await r.get(`/projects/${P}/checkpoints/${r.a.id}/diff/a.b`)).status).toBe(422);
    expect((await r.get(`/projects/nope/checkpoints/${r.a.id}/diff/${r.b.id}`)).status).toBe(404);
  }, 60_000);

  it('a checkpoint without a reference: nothing to compare, the request without a command', async () => {
    const r = await rig();
    const bare: Checkpoint = {
      id: 'X1',
      projectId: P,
      ts: T0 + 5,
      label: 'old',
      by: 'agent',
      missing: ['git', 'scorecard', 'map', 'shots'],
    };
    r.store.addCheckpoint(bare);
    const diff = CheckpointDiff.parse(
      await (await r.get(`/projects/${P}/checkpoints/X1/diff/${r.b.id}?lang=en`)).json(),
    );
    expect(diff).toEqual({
      projectId: P,
      from: 'X1',
      to: r.b.id,
      base: 'none',
      reason: 'no-git',
      files: [],
      restore: {
        prompt:
          // T0 + 5 ms is 2026-11-20 12:00 UTC; the rig's engine is three hours east.
          'I want to go back to the checkpoint “old” (2026-11-20 15:00 UTC+03:00), but that point has no git record, ' +
          'so there is no ready command. List the files that changed since then. Do not undo anything without asking me.',
      },
    });
    const tr = CheckpointDiff.parse(await (await r.get(`/projects/${P}/checkpoints/X1/diff/${r.b.id}?lang=tr`)).json());
    expect(tr.restore.prompt).toBe(
      '«old» adlı kontrol noktasına (2026-11-20 15:00 UTC+03:00) geri dönmek istiyorum ama o noktanın git kaydı ' +
        'yok, bu yüzden hazır bir komut da yok. O andan bu yana değişen dosyaları listele. Hiçbir şeyi bana sormadan ' +
        'geri alma.',
    );
    const one = await r.get(`/projects/${P}/checkpoints/X1/diff/${r.b.id}?path=src/app.js`);
    expect(one.status).toBe(409);
    expect(((await one.json()) as { detail?: string }).detail).toBe('no-git');
  }, 60_000);
});

describe('[ENT-API] the ready request names the point it goes back to', () => {
  it('the time at the offset, named; across midnight and west of UTC', () => {
    // T0 is 2026-11-20 12:00 UTC.
    expect(pointStamp(T0, 0)).toBe('2026-11-20 12:00 UTC+00:00');
    expect(pointStamp(T0, -330)).toBe('2026-11-20 06:30 UTC-05:30');
    expect(pointStamp(Date.UTC(2026, 10, 20, 23, 30), 60)).toBe('2026-11-21 00:30 UTC+01:00');
  });

  it('the label on one line, secrets hidden; the command request does not need it', () => {
    const r = restoreOf(undefined, 'en', { label: 'step one\ndone api_key=sk-live-123', ts: T0 });
    expect(
      r.prompt.startsWith('I want to go back to the checkpoint “step one done api_key=«gizli»” (2026-11-20 12:00'),
    ).toBe(true);
    expect(r.command).toBeUndefined();
    expect(restoreOf('abc123', 'en', { label: 'x', ts: T0 }).command).toBe(
      'git restore --source=abc123 --worktree -- .',
    );
  });
});

describe('[ENT-API] …/diff/:to?path=: one file, as the session diff gives it', () => {
  it('both sides from git, filtered; deleted, added and renamed files; the file route’s refusals', async () => {
    const r = await rig();
    const one = async (rel: string) => {
      const res = await r.get(`/projects/${P}/checkpoints/${r.a.id}/diff/${r.b.id}?path=${encodeURIComponent(rel)}`);
      expect(res.status, rel).toBe(200);
      return DiffFile.parse(await res.json());
    };
    const entry = { writes: 0, lastAt: r.b.ts };
    expect(redact(SECRET).text).not.toContain(SECRET);
    const app = await one('src/app.js');
    expect(app).toMatchObject({
      ...entry,
      path: 'src/app.js',
      before: 'present',
      after: 'present',
      added: 2,
      removed: 1,
    });
    const lines = app.hunks.flatMap((h) => h.lines);
    expect(lines).toContainEqual({ op: '-', text: 'b' });
    expect(lines).toContainEqual({ op: '+', text: 'B' });
    expect(JSON.stringify(app)).not.toContain(SECRET);

    expect(await one('gone.js')).toMatchObject({ ...entry, before: 'present', after: 'absent', added: 0, removed: 1 });
    expect(await one('added.js')).toMatchObject({ ...entry, before: 'absent', after: 'present', added: 1, removed: 0 });
    expect(await one('renamed.txt')).toMatchObject({
      ...entry,
      path: 'renamed.txt',
      before: 'present',
      after: 'present',
      added: 0,
      removed: 0,
      hunks: [],
    });
    expect(await one('.env')).toEqual({
      ...entry,
      path: '.env',
      added: 0,
      removed: 0,
      hunks: [],
      refused: 'file-hidden',
      reason: 'sensitive',
    });
    expect(await one('logo.png')).toMatchObject({ refused: 'file-hidden', reason: 'binary', hunks: [] });
    // Ignored by the walk: the map leaves it out, so its sides are not shown.
    expect(await one('dist/bundle.js')).toEqual({
      ...entry,
      path: 'dist/bundle.js',
      added: 0,
      removed: 0,
      hunks: [],
      before: 'unknown',
      after: 'present',
    });

    const outside = await r.get(`/projects/${P}/checkpoints/${r.a.id}/diff/${r.b.id}?path=..%2Fx.js`);
    expect(outside.status).toBe(403);
    const unknown = await r.get(`/projects/${P}/checkpoints/${r.a.id}/diff/${r.b.id}?path=notes.txt`);
    expect(unknown.status).toBe(404);
    expect(((await unknown.json()) as { detail?: string }).detail).toBe('path');
  }, 60_000);
});
