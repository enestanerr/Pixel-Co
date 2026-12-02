// The engine the browser tests talk to: the real command line, started in the foreground in a
// temporary home. The engine's home, the agent's settings folder and the user home are all
// temporary folders, so a test never reads or writes the user's own files (CLAUDE.md).
import { spawn } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { brand, envVar } from '@seyir/core';

export const repoRoot = fileURLToPath(new URL('../../../', import.meta.url));
/** The CLI the engine starts from: the repository's, or with `E2E_CLI` an installed package's (`tools/e2e.ts --packed`). */
const cliBin = process.env.E2E_CLI ?? path.join(repoRoot, 'apps', 'cli', 'src', 'bin.ts');
const LINK = /(http:\/\/127\.0\.0\.1:\d+\/#\/auth\?t=\S+)/;
/** The agent's own variable for its settings folder; pointed at a temporary folder here. */
const AGENT_DIR_VAR = 'CLAUDE_CONFIG_DIR';
/**
 * The other agents' variables for their folders (decision 0032 annex 11): left out, so their folders
 * are in the stand-in user home and a test that sets them up never reaches the person's own.
 */
const OTHER_AGENT_VARS: ReadonlySet<string> = new Set(['CODEX_HOME', 'GEMINI_CLI_HOME']);

export interface RunResult {
  code: number | null;
  out: string;
  err: string;
}

export interface Engine {
  url: string;
  port: number;
  /** The engine's home (store, logs), the agent's settings folder and the user home. */
  home: string;
  agentDir: string;
  userHome: string;
  /** A fresh one-time sign-in link; each link works once. */
  link(): Promise<string>;
  /** Plays a recorded flow into the running engine; resolves when the command line is done. */
  replay(file: string, speed: number): Promise<RunResult>;
  /** Runs any command line command against this engine. */
  cli(args: readonly string[]): Promise<RunResult>;
  stop(): Promise<void>;
}

/** The parent's environment without anything that could point at real folders, plus ours. */
export function engineEnv(dirs: { home: string; agentDir: string; userHome: string }): NodeJS.ProcessEnv {
  const env: NodeJS.ProcessEnv = {};
  for (const [k, v] of Object.entries(process.env)) {
    if (k.startsWith(brand.envPrefix) || k === AGENT_DIR_VAR || OTHER_AGENT_VARS.has(k)) continue;
    env[k] = v;
  }
  env.HOME = dirs.userHome;
  env.USERPROFILE = dirs.userHome;
  // Windows: the per-user folders follow the stand-in profile, so nothing the engine starts (a dev server,
  // the headless browser for screenshots) reads or writes the real ones; the browser will not start
  // without them (startEngine creates both).
  env.APPDATA = path.join(dirs.userHome, 'AppData', 'Roaming');
  env.LOCALAPPDATA = path.join(dirs.userHome, 'AppData', 'Local');
  env[AGENT_DIR_VAR] = dirs.agentDir;
  env[envVar.home] = dirs.home;
  // Port 0: the system picks a free one, and the sign-in link says which.
  env[envVar.port] = '0';
  env[envVar.noOpen] = '1';
  return env;
}

/** The command line against the engine in `env`'s home. */
export function runCli(args: readonly string[], env: NodeJS.ProcessEnv, timeoutMs = 180_000): Promise<RunResult> {
  return new Promise((resolve) => {
    const child = spawn(process.execPath, [cliBin, ...args], {
      env,
      stdio: ['ignore', 'pipe', 'pipe'],
      windowsHide: true,
    });
    let out = '';
    let err = '';
    child.stdout.on('data', (b: Buffer) => {
      out += b.toString('utf8');
    });
    child.stderr.on('data', (b: Buffer) => {
      err += b.toString('utf8');
    });
    const timer = setTimeout(() => child.kill(), timeoutMs);
    child.on('close', (code) => {
      clearTimeout(timer);
      resolve({ code, out, err });
    });
  });
}

export interface StartOptions {
  /** Written to the agent's settings file before the engine starts. */
  agentSettings?: unknown;
}

export interface EngineDirs {
  /** The folder holding the three; removed when the engine stops. */
  root: string;
  home: string;
  agentDir: string;
  userHome: string;
}

/** New temporary folders for one engine, with the agent's settings file when given. */
export function engineDirs(prefix: string, opts: StartOptions = {}): EngineDirs {
  const root = mkdtempSync(path.join(os.tmpdir(), prefix));
  const dirs = {
    home: path.join(root, 'home'),
    agentDir: path.join(root, 'agent'),
    userHome: path.join(root, 'user'),
  };
  for (const d of Object.values(dirs)) mkdirSync(d, { recursive: true });
  for (const sub of ['Local', 'Roaming']) mkdirSync(path.join(dirs.userHome, 'AppData', sub), { recursive: true });
  if (opts.agentSettings !== undefined) {
    writeFileSync(path.join(dirs.agentDir, 'settings.json'), `${JSON.stringify(opts.agentSettings, null, 2)}\n`);
  }
  return { root, ...dirs };
}

export async function startEngine(opts: StartOptions = {}): Promise<Engine> {
  const { root, ...dirs } = engineDirs('e2e-engine-', opts);
  const env = engineEnv(dirs);
  const child = spawn(process.execPath, [cliBin, 'start', '--foreground', '--no-open'], {
    env,
    stdio: ['ignore', 'pipe', 'pipe'],
    windowsHide: true,
  });
  const exited = new Promise<void>((resolve) => child.once('exit', () => resolve()));
  let pending: string | undefined = await new Promise<string>((resolve, reject) => {
    let out = '';
    let err = '';
    const timer = setTimeout(() => reject(new Error(`the engine did not start in 30 s\n${out}${err}`)), 30_000);
    child.stdout.on('data', (b: Buffer) => {
      out += b.toString('utf8');
      const m = LINK.exec(out);
      if (m?.[1]) {
        clearTimeout(timer);
        resolve(m[1]);
      }
    });
    child.stderr.on('data', (b: Buffer) => {
      err += b.toString('utf8');
    });
    child.once('exit', (code) => {
      clearTimeout(timer);
      reject(new Error(`the engine stopped (${code})\n${out}${err}`));
    });
  });

  const port = Number(new URL(pending).port);
  return {
    url: `http://127.0.0.1:${port}`,
    port,
    ...dirs,
    async link() {
      if (pending) {
        const first = pending;
        pending = undefined;
        return first;
      }
      const r = await runCli(['status'], env);
      const m = LINK.exec(r.out);
      if (!m?.[1]) throw new Error(`no sign-in link from status\n${r.out}${r.err}`);
      return m[1];
    },
    replay: (file, speed) => runCli(['replay', file, '--speed', String(speed)], env),
    cli: (args) => runCli(args, env),
    async stop() {
      await runCli(['stop'], env, 20_000);
      const killed = await Promise.race([
        exited.then(() => false),
        new Promise<boolean>((resolve) => setTimeout(() => resolve(true), 10_000)),
      ]);
      if (killed) child.kill();
      rmSync(root, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 });
    },
  };
}
