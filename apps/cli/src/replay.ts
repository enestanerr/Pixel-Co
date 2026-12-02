// `replay <file> [--speed N]` (docs/19 §6): plays a recorded flow into the running engine, each
// body to the intake path it was recorded on, with the recorded gaps divided by the speed. The
// flow is moved to start now, so a demo reads as happening today. Only intake paths are sent to.
// `--print-feed tr|en` needs no engine: it plays the flow in memory and prints the narration.
import fs from 'node:fs';
import path from 'node:path';
import { brand, isLang, type Lang, parseReplay, t } from '@seyir/core';
import { feedText, findEngine, httpSender, playOffline, replay } from '@seyir/engine';
import { homeOf } from './common.ts';
import type { CliIo } from './main.ts';

const MAX_SPEED = 1000;
/** Line numbers named when some lines cannot be read. */
const SHOWN = 5;

export async function runReplay(args: readonly string[], io: CliIo, lang: Lang): Promise<number> {
  let file: string | undefined;
  let speed = 1;
  let printFeed: Lang | undefined;
  for (let i = 0; i < args.length; i++) {
    const a = args[i] ?? '';
    if (a === '--print-feed') {
      const value = args[++i] ?? '';
      if (!isLang(value)) {
        io.err(t(lang, 'cli.replay.badLang'));
        return 2;
      }
      printFeed = value;
    } else if (a === '--speed') {
      const value = Number(args[++i]);
      if (!Number.isFinite(value) || value <= 0 || value > MAX_SPEED) {
        io.err(t(lang, 'cli.replay.badSpeed'));
        return 2;
      }
      speed = value;
    } else if (a.startsWith('-') || file !== undefined) {
      io.err(t(lang, 'cli.error.unknownOption', { option: a }));
      return 2;
    } else {
      file = a;
    }
  }
  if (file === undefined) {
    io.err(t(lang, 'cli.replay.usage', { cli: brand.cli }));
    return 2;
  }

  let text: string;
  try {
    text = fs.readFileSync(path.resolve(file), 'utf8');
  } catch {
    io.err(t(lang, 'cli.replay.unreadable', { file }));
    return 1;
  }
  const parsed = parseReplay(text);
  if (parsed.invalid.length > 0) {
    const shown = parsed.invalid.slice(0, SHOWN).join(', ');
    io.err(
      t(lang, 'cli.replay.invalid', {
        count: parsed.invalid.length,
        lines: parsed.invalid.length > SHOWN ? `${shown}, …` : shown,
      }),
    );
  }
  if (parsed.lines.length === 0) {
    io.err(t(lang, 'cli.replay.empty', { file }));
    return 1;
  }
  if (printFeed !== undefined) {
    const run = await playOffline(parsed.lines);
    io.out(
      run
        .sessions(printFeed)
        .map((s) => feedText(s).join('\n'))
        .join('\n\n'),
    );
    return run.failed > 0 ? 1 : 0;
  }
  const ref = findEngine(homeOf(io));
  if (!ref) {
    io.err(t(lang, 'cli.status.notRunning', { app: brand.name, cli: brand.cli }));
    return 1;
  }
  const report = await replay(parsed.lines, { send: httpSender(ref), speed, startAt: Date.now() });
  io.out(t(lang, 'cli.replay.done', { sent: report.sent, failed: report.failed, skipped: report.skipped }));
  return report.failed > 0 ? 1 : 0;
}
