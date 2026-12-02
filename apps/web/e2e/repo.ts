// Projects a test builds itself, in a temporary folder of their own that `cleanTemp` removes once
// the engines that watched them have stopped, and git history for them: one commit by a demo
// author, with no hooks, no signing, no line-ending changes and none of the caller's GIT_* settings.
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const made: string[] = [];

/** A new empty folder under the system's temporary folder. */
export function tempDir(prefix: string): string {
  const dir = mkdtempSync(path.join(os.tmpdir(), `${prefix}-`));
  made.push(dir);
  return dir;
}

/** Removes every folder `tempDir` made in this worker. */
export function cleanTemp(): void {
  for (const dir of made.splice(0)) rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
}

/** Writes files under `root` (paths with forward slashes), making their folders. */
export function writeTree(root: string, files: Record<string, string | Uint8Array>): void {
  for (const [rel, body] of Object.entries(files)) {
    const abs = path.join(root, ...rel.split('/'));
    mkdirSync(path.dirname(abs), { recursive: true });
    writeFileSync(abs, body);
  }
}

/** `count` lines, each ending in a newline. */
export function lines(count: number, line: (n: number) => string): string {
  return Array.from({ length: count }, (_, i) => `${line(i + 1)}\n`).join('');
}

/** Makes `root` a repository holding one commit of everything in it. */
export function commitAll(root: string): void {
  const hooks = tempDir('hooks');
  const env = Object.fromEntries(Object.entries(process.env).filter(([k]) => !k.toUpperCase().startsWith('GIT_')));
  const git = (...args: string[]) =>
    execFileSync(
      'git',
      [
        '-c',
        'user.name=demo',
        '-c',
        'user.email=demo@example.invalid',
        '-c',
        'commit.gpgsign=false',
        '-c',
        'core.autocrlf=false',
        '-c',
        `core.hooksPath=${hooks}`,
        '-c',
        'init.defaultBranch=main',
        ...args,
      ],
      { cwd: root, env, stdio: 'pipe' },
    );
  git('init', '-q');
  git('add', '-A');
  git('commit', '-q', '-m', 'Start');
}
