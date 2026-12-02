// `pnpm test:e2e` (docs/19 §1): builds the workshop, then runs the browser tests against it.
// Each test starts its own engine in temporary folders; no agent is needed. Arguments after the
// command go to Playwright: a file, `--grep`, `--reporter=json`; `--packed` runs them on the published package.
// The desktop app's tests build the app first.
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { brand } from '@seyir/core/brand';
import { buildWeb, runBin } from './lib.ts';

export { buildWeb };

export const E2E_CONFIG = 'apps/web/playwright.config.ts';

export function runPlaywright(args: readonly string[], opts: { quiet?: boolean; env?: NodeJS.ProcessEnv } = {}) {
  return runBin('@playwright/test', ['test', '--config', E2E_CONFIG, ...args], { bin: 'playwright', ...opts });
}

/**
 * The desktop app's tests (A13): they need the built app, which tools/desktop.ts makes first and
 * names in `E2E_DESKTOP`. The published package's run leaves them out: the app carries that package.
 */
export const DESKTOP_SPEC = /masaustu\.spec\.ts$/;

/** The timing tests' titles: they run after the others, alone, on one worker. */
const TIMED = '\\[PRF-';

/**
 * `--packed` (A13, docs/21 §6): the published package is built, installed into a temporary folder
 * with no network, and every engine of the run starts from it; the workshop is the package's own.
 */
export async function installPacked(): Promise<{ cli: string; folder: string }> {
  const { npmCli, npmEnv, packTarball, stage } = await import('./pack.ts');
  await stage();
  const { file } = packTarball();
  const folder = fs.mkdtempSync(path.join(os.tmpdir(), 'e2e-packed-'));
  const res = spawnSync(
    process.execPath,
    [npmCli(), 'install', '--prefix', folder, '--offline', '--no-audit', '--no-fund', file],
    { encoding: 'utf8', env: npmEnv(folder) },
  );
  if (res.status !== 0) throw new Error(`the package did not install:\n${res.stderr}`);
  return { cli: path.join(folder, 'node_modules', brand.cli, 'bin', 'cli.js'), folder };
}

async function main(): Promise<number> {
  const all = process.argv.slice(2);
  const packed = all.includes('--packed');
  const args = all.filter((a) => a !== '--packed');
  let env: NodeJS.ProcessEnv | undefined;
  let folder: string | undefined;
  if (packed) {
    const installed = await installPacked();
    env = { ...process.env, E2E_CLI: installed.cli };
    folder = installed.folder;
  } else {
    const build = buildWeb();
    if (build.status !== 0) return build.status;
    // The desktop app is built for Windows alone (decision 0033); elsewhere its tests are left out.
    if (process.platform === 'win32' && (args.length === 0 || args.some((a) => a.includes('masaustu')))) {
      const { buildDesktopApart, DESKTOP_EXE } = await import('./desktop.ts');
      const app = buildDesktopApart();
      if (app.status !== 0) {
        process.stderr.write(`the desktop app did not build:\n${app.stdout}${app.stderr}`);
        return app.status;
      }
      env = { ...process.env, E2E_DESKTOP: DESKTOP_EXE };
    }
  }
  try {
    if (args.length > 0) return runPlaywright(args, env ? { env } : {}).status;
    // As in the gate (T3, A3 audit): beside a second browser at work a timing says something about
    // the machine, not the page.
    const rest = runPlaywright(['--grep-invert', TIMED], env ? { env } : {}).status;
    const timed = runPlaywright(['--workers=1', '--grep', TIMED], env ? { env } : {}).status;
    return rest !== 0 ? rest : timed;
  } finally {
    if (folder) fs.rmSync(folder, { recursive: true, force: true });
  }
}

if (import.meta.main) process.exitCode = await main();
