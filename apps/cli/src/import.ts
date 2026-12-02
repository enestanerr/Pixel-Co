// `import`: reads agent session logs into the local database (docs/04 §5, docs/06 §5) and prints
// what a user needs to compare with /usage. With an engine running the engine reads them, so its
// live session state sees the same sessions; without one this command opens the database itself.
import path from 'node:path';
import { brand, type ImportResult, type Lang, t } from '@seyir/core';
import {
  ADAPTERS,
  agentDisplayName,
  claudeCodeConfigDir,
  DB_FILE,
  discoverHistory,
  EngineClient,
  ensureHome,
  findEngine,
  importHistory,
  Pipeline,
  SeyirError,
  SqliteStore,
  SystemClock,
  UlidSource,
} from '@seyir/engine';
import { homeOf } from './common.ts';
import type { CliIo } from './main.ts';

/** Below this share of recognised lines the format may have changed (docs/06 §8). */
const LOW_RATE = 0.8;

function print(io: CliIo, lang: Lang, report: ImportResult): void {
  const n = new Intl.NumberFormat(lang === 'tr' ? 'tr-TR' : 'en-US');
  io.out(t(lang, 'cli.import.files', { files: n.format(report.files), unchanged: n.format(report.unchanged) }));
  if (report.rate === undefined) {
    io.out(t(lang, 'cli.import.noLines'));
    return;
  }
  io.out(
    t(lang, 'cli.import.rate', {
      rate: (Math.round(report.rate * 1000) / 10).toLocaleString(lang === 'tr' ? 'tr-TR' : 'en-US'),
      recognized: n.format(report.recognized),
      lines: n.format(report.lines),
    }),
  );
  io.out(t(lang, 'cli.import.result', { sessions: n.format(report.sessions), events: n.format(report.events) }));
  for (const u of report.usage) {
    io.out(
      t(lang, 'cli.import.usage', {
        model: u.model,
        requests: n.format(u.requests),
        input: n.format(u.inputTokens),
        output: n.format(u.outputTokens),
        cacheRead: n.format(u.cacheReadTokens),
        cacheWrite: n.format(u.cacheWriteTokens),
      }),
    );
  }
  if (report.usage.length > 0) io.out(t(lang, 'cli.import.estimate'));
  if (report.waiting) io.out(t(lang, 'cli.import.waiting', { n: n.format(report.waiting) }));
  if (report.skipped) io.out(t(lang, 'cli.import.skipped', { n: n.format(report.skipped) }));
  if (report.unreadable) io.err(t(lang, 'cli.import.unreadable', { n: n.format(report.unreadable) }));
  // One line per agent when more than one had files; the format warning names the agent whose rate is low.
  const agents = report.agents ?? [];
  for (const a of agents) {
    const agent = agentDisplayName(a.agent);
    const rate = a.lines > 0 ? a.recognized / a.lines : undefined;
    if (agents.length > 1) {
      io.out(
        rate === undefined
          ? t(lang, 'cli.import.agent.none', { agent, files: n.format(a.files) })
          : t(lang, 'cli.import.agent', {
              agent,
              files: n.format(a.files),
              rate: (Math.round(rate * 1000) / 10).toLocaleString(lang === 'tr' ? 'tr-TR' : 'en-US'),
              recognized: n.format(a.recognized),
              lines: n.format(a.lines),
            }),
      );
    }
    if (rate !== undefined && rate < LOW_RATE) io.err(t(lang, 'cli.import.lowRate', { agent }));
  }
}

async function importHere(io: CliIo, lang: Lang, configDir: string, named: boolean): Promise<number> {
  const env = { env: io.env, home: io.home, platform: process.platform };
  const sets = discoverHistory(ADAPTERS, env, named ? configDir : undefined);
  if (sets.every((s) => s.files.length === 0)) {
    io.out(t(lang, 'cli.import.none', { dir: configDir }));
    return 0;
  }
  const clock = new SystemClock();
  let store: SqliteStore;
  try {
    store = SqliteStore.open(path.join(ensureHome(homeOf(io)), DB_FILE), { clock });
  } catch (err) {
    if (err instanceof SeyirError && err.code === 'store-too-new') {
      io.err(t(lang, 'cli.error.storeTooNew', { app: brand.name }));
      return 1;
    }
    throw err;
  }
  try {
    const pipeline = new Pipeline({ store, clock, ids: new UlidSource(clock) });
    const report = await importHistory({ sets, pipeline, store, now: clock.now() });
    print(io, lang, {
      dir: configDir,
      files: report.files,
      unchanged: report.unchanged,
      lines: report.lines,
      recognized: report.recognized,
      ...(report.rate !== undefined ? { rate: report.rate } : {}),
      events: report.events,
      sessions: report.sessions.length,
      usage: report.usage,
      waiting: report.waiting,
      skipped: report.skipped,
      unreadable: report.unreadable,
      agents: report.agents,
    });
    return 0;
  } finally {
    store.close();
  }
}

export async function runImport(args: readonly string[], io: CliIo, lang: Lang): Promise<number> {
  let dir: string | undefined;
  for (let i = 0; i < args.length; i++) {
    const a = args[i];
    if (a === '--dir' && args[i + 1]) {
      dir = path.resolve(args[++i] ?? '');
      continue;
    }
    io.err(t(lang, 'cli.error.unknownOption', { option: a ?? '' }));
    return 2;
  }
  const ref = findEngine(homeOf(io));
  if (!ref) return importHere(io, lang, dir ?? claudeCodeConfigDir(io.env, io.home), dir !== undefined);
  const result = await new EngineClient(ref).importNow(dir);
  if (!result.ok) {
    io.err(t(lang, 'cli.engine.noAnswer'));
    return 1;
  }
  if (result.data.files === 0) {
    io.out(t(lang, 'cli.import.none', { dir: result.data.dir }));
    return 0;
  }
  print(io, lang, result.data);
  return 0;
}
