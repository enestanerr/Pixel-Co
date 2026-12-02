// `start`, `stop`, `status` (docs/04 §5). `start` runs the engine in the background and opens
// the workshop with a one-time sign-in code; when an engine already runs it only opens it.
// `--foreground` is the background process itself, and the way to run it in a terminal.
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { brand, envVar, type Lang, t } from '@seyir/core';
import {
  DB_FILE,
  EngineClient,
  type EngineRef,
  engineUrl,
  ensureHome,
  fileLogger,
  findEngine,
  isAlive,
  LOG_DIR,
  LOG_FILE,
  logLevel,
  readConfig,
  readLock,
  resolvePort,
  SeyirError,
  SystemClock,
  signInUrl,
  startEngine,
} from '@seyir/engine';
import { agentLine, flags, homeOf, shownAgents, sleep, tilde } from './common.ts';
import { type CliIo, version } from './main.ts';

const START_WAIT_MS = 10_000;
const STOP_WAIT_MS = 10_000;
const POLL_MS = 100;

/** Prints the address and opens the workshop signed in, unless told not to. */
async function openWorkshop(io: CliIo, lang: Lang, ref: EngineRef, open: boolean): Promise<boolean> {
  const code = await new EngineClient(ref).authCode();
  if (!code.ok) return false;
  const link = signInUrl(ref.port, code.data.code);
  io.out(t(lang, 'cli.start.running', { app: brand.name, url: engineUrl(ref.port) }));
  if (open && io.openUrl) io.openUrl(link);
  io.out(t(lang, 'cli.start.link', { link }));
  return true;
}

function lastLogCode(home: string): string | undefined {
  try {
    const lines = readFileSync(path.join(home, LOG_DIR, LOG_FILE), 'utf8')
      .trim()
      .split('\n');
    const last = JSON.parse(lines[lines.length - 1] ?? '{}') as { msg?: unknown; code?: unknown };
    return last.msg === 'start-failed' && typeof last.code === 'string' ? last.code : undefined;
  } catch {
    return undefined;
  }
}

/** Why the data file kept the engine from starting: newer than this build, or an upgrade that failed. */
function storeWords(io: CliIo, lang: Lang, home: string, code: string): string | undefined {
  if (code === 'store-too-new') return t(lang, 'cli.error.storeTooNew', { app: brand.name });
  if (code === 'store-migration') {
    return t(lang, 'cli.error.storeMigration', { app: brand.name, dir: tilde(io, home), file: DB_FILE });
  }
  return undefined;
}

async function runForeground(io: CliIo, lang: Lang, home: string, open: boolean): Promise<number> {
  const { port } = resolvePort(io.env, readConfig(home));
  const level = logLevel(io.env);
  let engine: Awaited<ReturnType<typeof startEngine>>;
  try {
    engine = await startEngine({
      home,
      env: io.env,
      userHome: io.home,
      port,
      version,
      ...(io.webRoot ? { webRoot: io.webRoot } : {}),
      ...(io.demoFile ? { demoFile: io.demoFile } : {}),
      ...(io.statusCommand ? { statusCommand: io.statusCommand } : {}),
      ...(io.hookCommand ? { hookCommand: io.hookCommand } : {}),
      ...(io.commandRunner ? { commandRunner: io.commandRunner } : {}),
      ...(io.pluginRoot !== undefined ? { pluginRoot: io.pluginRoot } : {}),
      // The engine words the mod's band in the language this command line speaks.
      lang,
      log: fileLogger(home, new SystemClock(), level),
      logLevel: level,
    });
  } catch (err) {
    if (err instanceof SeyirError && err.code === 'port-in-use') {
      io.err(t(lang, 'cli.start.portInUse', { port, env: envVar.port }));
      return 1;
    }
    if (err instanceof SeyirError && err.code === 'already-running') {
      const ref = findEngine(home);
      if (ref) await openWorkshop(io, lang, ref, open);
      // No engine to show: the lock is held while the records are deleted or rebuilt.
      else io.err(t(lang, 'cli.start.busy'));
      return ref ? 0 : 1;
    }
    const store = err instanceof SeyirError ? storeWords(io, lang, home, err.code) : undefined;
    if (store !== undefined) {
      io.err(store);
      return 1;
    }
    throw err;
  }
  io.onInterrupt?.(() => void engine.stop());
  const ref = { port: engine.port, token: engine.token };
  await openWorkshop(io, lang, ref, open);
  io.out(t(lang, 'cli.start.foreground'));
  await engine.stopped;
  io.out(t(lang, 'cli.stop.done', { app: brand.name }));
  return 0;
}

export async function runStart(args: readonly string[], io: CliIo, lang: Lang): Promise<number> {
  const f = flags(args, ['--foreground', '--no-open']);
  if (f.unknown !== undefined) {
    io.err(t(lang, 'cli.error.unknownOption', { option: f.unknown }));
    return 2;
  }
  const home = ensureHome(homeOf(io));
  const noOpenEnv = io.env[envVar.noOpen];
  const open = !f.set.has('--no-open') && !(noOpenEnv !== undefined && noOpenEnv !== '' && noOpenEnv !== '0');
  if (f.set.has('--foreground') || !io.spawnEngine) return runForeground(io, lang, home, open);

  const running = findEngine(home);
  if (running && (await openWorkshop(io, lang, running, open))) return 0;

  const child = io.spawnEngine();
  let exited = false;
  void child.exited.then(() => {
    exited = true;
  });
  const deadline = Date.now() + START_WAIT_MS;
  while (Date.now() < deadline) {
    const ref = findEngine(home);
    if (ref && (await openWorkshop(io, lang, ref, open))) return 0;
    if (exited) break;
    await sleep(POLL_MS);
  }
  const failed = lastLogCode(home);
  if (failed === 'port-in-use') {
    io.err(t(lang, 'cli.start.portInUse', { port: resolvePort(io.env, readConfig(home)).port, env: envVar.port }));
    return 1;
  }
  const store = failed === undefined ? undefined : storeWords(io, lang, home, failed);
  if (store !== undefined) {
    io.err(store);
    return 1;
  }
  io.err(
    t(lang, 'cli.start.timeout', { seconds: START_WAIT_MS / 1000, log: tilde(io, path.join(home, LOG_DIR, LOG_FILE)) }),
  );
  return 1;
}

export async function runStop(args: readonly string[], io: CliIo, lang: Lang): Promise<number> {
  if (args.length > 0) {
    io.err(t(lang, 'cli.error.unknownOption', { option: args[0] ?? '' }));
    return 2;
  }
  const home = homeOf(io);
  const ref = findEngine(home);
  if (!ref) {
    io.out(t(lang, 'cli.stop.notRunning', { app: brand.name }));
    return 0;
  }
  const answer = await new EngineClient(ref).stop();
  if (!answer.ok) {
    io.err(t(lang, 'cli.stop.noAnswer', { pid: ref.pid ?? '?', port: ref.port }));
    return 1;
  }
  const deadline = Date.now() + STOP_WAIT_MS;
  while (Date.now() < deadline) {
    const lock = readLock(home);
    if (!lock || lock.pid !== ref.pid || !isAlive(lock.pid)) {
      io.out(t(lang, 'cli.stop.done', { app: brand.name }));
      return 0;
    }
    await sleep(POLL_MS);
  }
  io.err(t(lang, 'cli.stop.noAnswer', { pid: ref.pid ?? '?', port: ref.port }));
  return 1;
}

export async function runStatus(args: readonly string[], io: CliIo, lang: Lang): Promise<number> {
  if (args.length > 0) {
    io.err(t(lang, 'cli.error.unknownOption', { option: args[0] ?? '' }));
    return 2;
  }
  const ref = findEngine(homeOf(io));
  if (!ref) {
    io.out(t(lang, 'cli.status.notRunning', { app: brand.name, cli: brand.cli }));
    return 1;
  }
  const client = new EngineClient(ref);
  const [projects, setup, code] = await Promise.all([client.projects(), client.setupStatus(lang), client.authCode()]);
  if (!projects.ok || !setup.ok || !code.ok) {
    io.err(t(lang, 'cli.engine.noAnswer'));
    return 1;
  }
  io.out(t(lang, 'cli.status.running', { app: brand.name, pid: ref.pid ?? '?', url: engineUrl(ref.port) }));
  const open = projects.data.items.reduce((n, p) => n + p.openSessions, 0);
  io.out(t(lang, 'cli.status.sessions', { count: open }));
  for (const agent of shownAgents(setup.data.agents)) io.out(agentLine(lang, agent));
  io.out(t(lang, 'cli.start.link', { link: signInUrl(ref.port, code.data.code) }));
  return 0;
}
