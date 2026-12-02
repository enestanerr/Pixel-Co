// Level 3 (decision 0029 items 26–29): where the plugin comes from, who runs its commands, and the
// runner. The agent's command is found by looking at PATH, never by running it (decision 0008);
// the commands run without a shell, with a time limit, in the person's home folder, and the key
// reaches them on standard input only, so it never shows in a process list or the log. The runner
// is a port: tests never run the agent's real command.
import { execFile } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { brand } from '@seyir/core';

export interface CommandRun {
  ok: boolean;
  /** The exit code, when the program ran to an end. */
  code?: number;
  /** Why it did not finish well: a non-zero exit, the time limit, or it could not start. */
  reason?: 'exit' | 'timeout' | 'start';
}

export interface CommandRunOptions {
  /** Written to its standard input, which is then closed. */
  input?: string;
  timeoutMs: number;
  /** The folder it starts in: the person's home, never a project's (TH-17). */
  cwd: string;
  env: Readonly<Record<string, string | undefined>>;
}

export interface CommandRunner {
  run(file: string, args: readonly string[], opts: CommandRunOptions): Promise<CommandRun>;
}

/** How long one `claude plugin` command may take. */
export const COMMAND_TIMEOUT_MS = 120_000;
/** What a command prints is never read: it is dropped past this many bytes. */
const OUTPUT_BYTES = 1024 * 1024;

/** `execFile` without a shell; its output is thrown away, never logged. */
export const execFileRunner: CommandRunner = {
  run: (file, args, opts) =>
    new Promise<CommandRun>((resolve) => {
      let child: ReturnType<typeof execFile>;
      try {
        child = execFile(
          file,
          [...args],
          {
            shell: false,
            windowsHide: true,
            timeout: opts.timeoutMs,
            killSignal: 'SIGKILL',
            maxBuffer: OUTPUT_BYTES,
            cwd: opts.cwd,
            env: { ...opts.env },
          },
          (err) => {
            if (!err) {
              resolve({ ok: true, code: 0 });
              return;
            }
            const e = err as { code?: unknown; killed?: boolean; signal?: unknown };
            if (e.killed === true || (typeof e.signal === 'string' && e.signal !== '')) {
              resolve({ ok: false, reason: 'timeout' });
            } else if (typeof e.code === 'number') {
              resolve({ ok: false, code: e.code, reason: 'exit' });
            } else {
              resolve({ ok: false, reason: 'start' });
            }
          },
        );
      } catch {
        resolve({ ok: false, reason: 'start' });
        return;
      }
      child.stdin?.on('error', () => {});
      child.stdin?.end(opts.input ?? '');
    }),
};

/** `.claude-plugin/marketplace.json`, relative to the marketplace's folder. */
export const MARKETPLACE_FILE = path.join('.claude-plugin', 'marketplace.json');
/** The plugin's own manifest, relative to the marketplace's folder. */
export const PLUGIN_MANIFEST = path.join('plugin', '.claude-plugin', 'plugin.json');
/** Where the marketplace file says the plugin is: the `plugin` folder beside it. */
export const PLUGIN_SOURCE = './plugin';
const PACKAGE_JSON = 'package.json';
const WORKSPACE_FILE = 'pnpm-workspace.yaml';
const JSON_MAX = 64 * 1024;

type Obj = Record<string, unknown>;
const isObject = (v: unknown): v is Obj => typeof v === 'object' && v !== null && !Array.isArray(v);

const isFile = (file: string): boolean => {
  try {
    return fs.statSync(file).isFile();
  } catch {
    return false;
  }
};

/** A small JSON file's value; undefined when it is missing, too big or not JSON. */
function readJson(file: string): unknown {
  try {
    const stat = fs.statSync(file);
    if (!stat.isFile() || stat.size > JSON_MAX) return undefined;
    return JSON.parse(fs.readFileSync(file, 'utf8')) as unknown;
  } catch {
    return undefined;
  }
}

/**
 * Whether `root` holds our plugin (TH-11): its marketplace file is named after our marketplace and
 * lists our plugin exactly once, from `./plugin`, and that folder's manifest names our plugin too.
 * A marketplace of another name, or ours pointing elsewhere, is not installed from.
 */
export function isPluginRoot(root: string): boolean {
  const market = readJson(path.join(root, MARKETPLACE_FILE));
  if (!isObject(market) || market.name !== brand.marketplaceName || !Array.isArray(market.plugins)) return false;
  const ours = market.plugins.filter((p: unknown) => isObject(p) && p.name === brand.pluginName);
  if (ours.length !== 1 || !isObject(ours[0]) || ours[0].source !== PLUGIN_SOURCE) return false;
  const manifest = readJson(path.join(root, PLUGIN_MANIFEST));
  return isObject(manifest) && manifest.name === brand.pluginName;
}

/**
 * The folder the engine is installed in: the first one at or above `start` that holds a
 * `package.json` (the published package's root). The walk stops there; nothing above it is looked
 * at. In the repository that first one is the engine's own workspace package (private, under our
 * scope); its workspace root, two folders up, holds `pnpm-workspace.yaml`, or there is none.
 */
export function installRoot(start: string): string | undefined {
  let dir = path.resolve(start);
  while (!isFile(path.join(dir, PACKAGE_JSON))) {
    const parent = path.dirname(dir);
    if (parent === dir) return undefined;
    dir = parent;
  }
  const pkg = readJson(path.join(dir, PACKAGE_JSON));
  const scope = `@${brand.cli}/`;
  if (isObject(pkg) && pkg.private === true && typeof pkg.name === 'string' && pkg.name.startsWith(scope)) {
    const workspace = path.dirname(path.dirname(dir));
    const isWorkspace = isFile(path.join(workspace, WORKSPACE_FILE)) && isFile(path.join(workspace, PACKAGE_JSON));
    return isWorkspace ? workspace : undefined;
  }
  return dir;
}

/** The folder the plugin is installed from: the engine's install root, when it holds our plugin. */
export function findPluginRoot(start: string = path.dirname(fileURLToPath(import.meta.url))): string | undefined {
  const root = installRoot(start);
  return root !== undefined && isPluginRoot(root) ? root : undefined;
}

/**
 * Who runs the commands: the engine when the agent's command is a program it can start without a
 * shell; the person when it is a `.cmd` or `.bat` wrapper (an npm install on Windows) or not on PATH
 * (the VS Code extension carries its own copy, docs/06 §6).
 */
export function commandRunnable(file: string | undefined): 'engine' | 'wrapper' | 'missing' {
  if (file === undefined) return 'missing';
  const ext = path.extname(file).toLowerCase();
  return ext === '.cmd' || ext === '.bat' ? 'wrapper' : 'engine';
}
