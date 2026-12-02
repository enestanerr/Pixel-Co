// group: GUV-YEREL
// How long vetting a real repository takes (decision 0015, TH-18): a repository a real git makes,
// with 4,000 loose objects added by hand, is listed and its file read well under the 2-second limit
// of a route. A timing, so it runs alone in the perf project (vitest.config.ts), away from the unit
// tests that would share the machine with it; moved here unchanged from git-vet.test.ts.
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import { findGit, gitBase } from '../src/map/git.ts';

/** The temp folder by its real path: on macOS `/var` is a link, and every folder on the way is vetted. */
const TMP = fs.realpathSync.native(os.tmpdir());

const made: string[] = [];
afterAll(() => {
  for (const d of made.splice(0)) fs.rmSync(d, { recursive: true, force: true });
});

function folder(files: Record<string, string>): string {
  const root = fs.mkdtempSync(path.join(TMP, 'gitvet-'));
  made.push(root);
  for (const [rel, body] of Object.entries(files)) {
    const abs = path.join(root, ...rel.split('/'));
    fs.mkdirSync(path.dirname(abs), { recursive: true });
    fs.writeFileSync(abs, body);
  }
  return root;
}

/** git as the tests run it to make a repository: no settings of this machine (no hooks, no signing). */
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

/** Making the repository (git init, add, commit, 4,000 files) is not timed, but takes its time. */
const MAKING_MS = 120_000;

describe('[GUV-YEREL] vetting a real repository stays well under the route limit', () => {
  it(
    'a real repository with 4 000 loose objects is listed in well under the route limit, and its files read',
    async () => {
      const git = findGit();
      if (git === undefined)
        throw new Error('this test needs git on PATH; without it the test fails rather than passing unrun');
      const root = folder({ 'a.js': '1;\n' });
      const run = gitIn(git, root);
      run('init', '-q');
      run('add', '-A');
      run('commit', '-q', '--no-verify', '-m', 'base');
      for (let i = 0; i < 4000; i++) {
        const dir = path.join(root, '.git', 'objects', (i % 256).toString(16).padStart(2, '0'));
        fs.mkdirSync(dir, { recursive: true });
        fs.writeFileSync(path.join(dir, i.toString(16).padStart(38, '0')), '');
      }
      const started = performance.now();
      const head = await gitBase().open(root);
      const blob = (await head?.blob('a.js')) ?? { failed: true };
      const took = performance.now() - started;
      expect('bytes' in blob ? new TextDecoder().decode(blob.bytes) : blob).toBe('1;\n');
      expect(took).toBeLessThan(2000);
    },
    MAKING_MS,
  );
});
