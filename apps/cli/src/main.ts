// Entry point of the command line tool (docs/04 §5). Every command talks to the running engine
// through its local API when there is one; `start` runs it, `stop` ends it.
import { brand, envVar, isLang, type Lang, langFromLocale, t } from '@seyir/core';
import type { CommandRunner } from '@seyir/engine';
import pkg from '../package.json' with { type: 'json' };
import { runData } from './data.ts';
import { runDoctor } from './doctor.ts';
import { runStart, runStatus, runStop } from './engine.ts';
import { runHook } from './hook.ts';
import { runImport } from './import.ts';
import { runInit } from './init.ts';
import { runMcp } from './mcp.ts';
import { runReplay } from './replay.ts';
import { runReport } from './report.ts';
import { runScan } from './scan.ts';
import { runSetup } from './setup.ts';
import { runStatusLine } from './statusline.ts';

export interface SpawnedEngine {
  /** Settles with the exit code if the background engine ends. */
  exited: Promise<number | null>;
}

export interface CliIo {
  out: (line: string) => void;
  err: (line: string) => void;
  env: Readonly<Record<string, string | undefined>>;
  locale: string | undefined;
  /** The user's home folder (os.homedir() in the real process). */
  home: string;
  /** Writes text as it is, without a line end (the wrapped status line). */
  write?: (text: string) => void;
  /** One answer from the person; absent when there is nobody to ask. */
  ask?: (question: string) => Promise<string | undefined>;
  /** Opens a link in the default browser. */
  openUrl?: (url: string) => void;
  /** Starts the engine as a background process (`start --foreground` in a detached child). */
  spawnEngine?: () => SpawnedEngine;
  /** Calls `stop` when the person interrupts the foreground engine (Ctrl+C). */
  onInterrupt?: (stop: () => void) => void;
  /** All of standard input (the status line JSON). */
  readStdin?: () => Promise<string>;
  /** Standard input as it arrives (the stdio MCP bridge reads it line by line). */
  stdin?: () => AsyncIterable<Uint8Array | string>;
  /** Runs the user's status line command with `input` on its standard input; gives its output. */
  runShell?: (command: string, input: string) => Promise<string>;
  /** The built workshop. */
  webRoot?: string;
  /** The recorded flow the workshop's demo button plays. */
  demoFile?: string;
  platform?: string;
  /** How the agent's status line runs this CLI (`'<node>' '<cli>' statusline`). */
  statusCommand?: string;
  /** How the other agents' hooks run this CLI's forwarder: Node and the entry file, absolute. */
  hookCommand?: { node: string; cli: string };
  /** Runs the agent's `plugin` commands of setup level 3; `execFile` without a shell when left out. */
  commandRunner?: CommandRunner;
  /** The folder the plugin installs from; found from the engine's own files when left out. */
  pluginRoot?: string;
}

export const version: string = pkg.version;

/** Set by tools/pack.ts to the commit the published package was built from; absent in the repository. */
declare const __BUILD_COMMIT__: string | undefined;
/** What `--version` prints: the version, and the commit when this is a published build (docs/21 §3). */
export const shownVersion: string = typeof __BUILD_COMMIT__ === 'string' ? `${version} (${__BUILD_COMMIT__})` : version;

export function pickLang(io: Pick<CliIo, 'env' | 'locale'>): Lang {
  const fromEnv = io.env[envVar.lang];
  return isLang(fromEnv) ? fromEnv : langFromLocale(io.locale);
}

function help(lang: Lang, write: (line: string) => void): void {
  write(t(lang, 'cli.help.usage', { cli: brand.cli }));
  write(t(lang, 'cli.help.commands'));
  for (const key of [
    'cli.help.start',
    'cli.help.stop',
    'cli.help.status',
    'cli.help.setup',
    'cli.help.init',
    'cli.help.import',
    'cli.help.scan',
    'cli.help.mcp',
    'cli.help.doctor',
    'cli.help.data',
    'cli.help.statusline',
    'cli.help.hook',
    'cli.help.replay',
    'cli.report.help',
  ] as const) {
    write(`  ${t(lang, key)}`);
  }
}

/** Runs one command and returns the process exit code. */
export async function runCli(argv: readonly string[], io: CliIo): Promise<number> {
  const lang = pickLang(io);
  const [command = 'start', ...rest] = argv;
  switch (command) {
    case '--version':
    case '-v':
    case 'version':
      io.out(t(lang, 'cli.version', { app: brand.name, version: shownVersion }));
      return 0;
    case 'help':
    case '--help':
    case '-h':
      help(lang, io.out);
      return 0;
    case 'start':
      return runStart(rest, io, lang);
    case 'stop':
      return runStop(rest, io, lang);
    case 'status':
      return runStatus(rest, io, lang);
    case 'setup':
      return runSetup(rest, io, lang);
    case 'import':
      return runImport(rest, io, lang);
    case 'scan':
      return runScan(rest, io, lang);
    case 'mcp':
      return runMcp(rest, io, lang);
    case 'init':
      return runInit(rest, io, lang);
    case 'doctor':
      return runDoctor(rest, io, lang);
    case 'data':
      return runData(rest, io, lang);
    case 'statusline':
      return runStatusLine(rest, io, lang);
    case 'hook':
      return runHook(rest, io.env, io.home, io.stdin ? io.stdin() : (async function* () {})(), 0);
    case 'replay':
      return runReplay(rest, io, lang);
    case 'report':
      return runReport(rest, io, lang);
    default:
      io.err(t(lang, 'cli.error.unknownCommand', { command }));
      help(lang, io.err);
      return 2;
  }
}
