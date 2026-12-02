// `statusline [--wrap <command>]` (docs/06 §4): the agent runs this as its status line. The input
// goes to the engine (waiting at most 150 ms); with `--wrap` the user's own command then runs on
// the same input and its output is printed as it is. It never fails the status line: whatever
// goes wrong, it prints something and exits 0.
import { brand, type Lang, t } from '@seyir/core';
import { EngineClient, findEngine } from '@seyir/engine';
import { homeOf } from './common.ts';
import type { CliIo } from './main.ts';

/** The status line input is a small JSON object; more than this is not one. */
const MAX_INPUT = 1024 * 1024;

export async function runStatusLine(args: readonly string[], io: CliIo, lang: Lang): Promise<number> {
  let wrap: string | undefined;
  if (args[0] === '--wrap' && args.length === 2) wrap = args[1];
  else if (args.length > 0) {
    io.err(t(lang, 'cli.error.unknownOption', { option: args[0] ?? '' }));
    return 2;
  }
  let input = '';
  try {
    input = (io.readStdin ? await io.readStdin() : '').slice(0, MAX_INPUT);
  } catch {
    input = '';
  }
  let delivered = false;
  try {
    const ref = findEngine(homeOf(io));
    if (ref && input.trim() !== '') delivered = await new EngineClient(ref).statusLine(input);
  } catch {
    delivered = false;
  }
  if (wrap !== undefined && io.runShell) {
    let output = '';
    try {
      output = await io.runShell(wrap, input);
    } catch {
      output = '';
    }
    (io.write ?? io.out)(output);
    return 0;
  }
  io.out(t(lang, delivered ? 'cli.statusline.on' : 'cli.statusline.off', { app: brand.name }));
  return 0;
}
