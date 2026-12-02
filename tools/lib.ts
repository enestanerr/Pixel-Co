// Shared helpers for the development scripts (check, gate, test).
// Scripts run with `node tools/<name>.ts`; no shell strings, argument lists only (K-17).
import { type SpawnSyncReturns, spawnSync } from 'node:child_process';
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import path from 'node:path';

export const root = path.resolve(import.meta.dirname, '..');

const SKIP_DIRS = new Set([
  'node_modules',
  '.git',
  'dist',
  'build',
  'coverage',
  'raporlar',
  'test-results',
  'playwright-report',
  'fixtures',
  'samples',
  '.cache',
]);

/** Absolute path of a package's bin script, read from its package.json. */
export function binPath(pkg: string, bin?: string): string {
  const pkgDir = path.join(root, 'node_modules', ...pkg.split('/'));
  const json = JSON.parse(readFileSync(path.join(pkgDir, 'package.json'), 'utf8')) as {
    bin?: string | Record<string, string>;
  };
  const name = bin ?? pkg.split('/').pop() ?? pkg;
  const rel = typeof json.bin === 'string' ? json.bin : json.bin?.[name];
  if (rel === undefined) throw new Error(`${pkg} has no bin named ${name}`);
  return path.join(pkgDir, rel);
}

export interface RunResult {
  status: number;
  stdout: string;
  stderr: string;
  ms: number;
}

/** Runs a package bin with the current Node executable. */
export function runBin(
  pkg: string,
  args: readonly string[],
  opts: { bin?: string; quiet?: boolean; cwd?: string; env?: NodeJS.ProcessEnv } = {},
): RunResult {
  return runNode(binPath(pkg, opts.bin), args, opts);
}

export function runNode(
  script: string,
  args: readonly string[],
  opts: { quiet?: boolean; cwd?: string; env?: NodeJS.ProcessEnv } = {},
): RunResult {
  const started = performance.now();
  const res: SpawnSyncReturns<string> = spawnSync(process.execPath, [script, ...args], {
    cwd: opts.cwd ?? root,
    encoding: 'utf8',
    stdio: opts.quiet ? 'pipe' : ['ignore', 'inherit', 'inherit'],
    maxBuffer: 256 * 1024 * 1024,
    env: opts.quiet ? { ...(opts.env ?? process.env), FORCE_COLOR: '0', NO_COLOR: '1' } : (opts.env ?? process.env),
  });
  return {
    status: res.status ?? 1,
    stdout: res.stdout ?? '',
    stderr: res.stderr ?? '',
    ms: Math.round(performance.now() - started),
  };
}

/** Walks the repository and returns repo-relative paths with forward slashes. */
export function walk(dir: string, accept: (rel: string) => boolean, skip = SKIP_DIRS): string[] {
  const out: string[] = [];
  const visit = (abs: string): void => {
    for (const entry of readdirSync(abs, { withFileTypes: true })) {
      if (entry.isDirectory()) {
        if (skip.has(entry.name)) continue;
        visit(path.join(abs, entry.name));
      } else if (entry.isFile()) {
        const rel = path.relative(root, path.join(abs, entry.name)).split(path.sep).join('/');
        if (accept(rel)) out.push(rel);
      }
    }
  };
  if (existsSync(dir) && statSync(dir).isDirectory()) visit(dir);
  return out.sort();
}

export type Runner = 'vitest' | 'playwright' | 'live';

export interface TestFile {
  file: string;
  groups: string[];
  runner: Runner;
}

/** Group ids such as BRM-OLAY, ENT-ALICI, U2U-IZLE (docs/19 §4). */
export const GROUP_ID = /^[A-Z0-9]{3}-[A-Z0-9-]+$/;

const GROUP_LINE = /^\s*\/\/\s*group:\s*(.+)$/;

/** Reads `// group: X, Y` from the first lines of a test file. */
export function groupsOf(source: string): string[] {
  for (const line of source.split(/\r?\n/).slice(0, 8)) {
    const m = GROUP_LINE.exec(line);
    if (m?.[1]) {
      return m[1]
        .split(',')
        .map((g) => g.trim())
        .filter((g) => GROUP_ID.test(g));
    }
  }
  return [];
}

export function runnerOf(rel: string): Runner {
  if (rel.startsWith('tools/live/')) return 'live';
  // The plugin's own tests run under `claude plugin test` (CNL-MOD), never under vitest.
  if (rel.startsWith('plugin/')) return 'live';
  if (rel.startsWith('apps/web/e2e/')) return 'playwright';
  return 'vitest';
}

const TEST_FILE = /\.(test|spec)\.tsx?$/;

/** Every test file in the repository with its group labels. */
export function findTests(): TestFile[] {
  const dirs = ['packages', 'apps', 'tools', 'plugin'];
  const files = dirs.flatMap((d) => walk(path.join(root, d), (rel) => TEST_FILE.test(rel)));
  // samples/ and fixtures/ hold sample projects and recorded data; only their top-level
  // test files are ours, matching the vitest include patterns.
  const sampleTests = walk(path.join(root, 'samples'), (rel) => /^samples\/[^/]+\.test\.ts$/.test(rel));
  const fixtureTests = walk(
    path.join(root, 'fixtures'),
    (rel) => /^fixtures\/[^/]+\.test\.ts$/.test(rel),
    new Set(['private']),
  );
  return [...files, ...sampleTests, ...fixtureTests].map((file) => ({
    file,
    groups: groupsOf(readFileSync(path.join(root, file), 'utf8')),
    runner: runnerOf(file),
  }));
}

/** Builds `apps/web/dist`, which the engine serves to the browser. */
export function buildWeb(quiet = false): { status: number; output: string } {
  const web = path.join(root, 'apps', 'web');
  const res = runNode(path.join(web, 'node_modules', 'vite', 'bin', 'vite.js'), ['build', '--logLevel', 'warn'], {
    cwd: web,
    quiet,
  });
  return { status: res.status, output: `${res.stdout}${res.stderr}` };
}
