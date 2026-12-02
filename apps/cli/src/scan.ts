// `scan <dir> [--json]` (docs/04 §5): maps a folder in this process, without the engine, and prints
// what the map found: stack, layers, libraries, environment variables, run commands and how much
// was read. Nothing is stored or sent. `--json` prints the map itself, its root shown with `~`.
// Every name and command comes from the scanned project, so none reaches the terminal with a
// character the terminal would obey (TH-11): lines lose them, JSON writes them as escapes.
import fs from 'node:fs';
import path from 'node:path';
import { brand, type Lang, t, withoutControls } from '@seyir/core';
import { type FolderScan, resolveHome, rootGuard, scanFolder } from '@seyir/engine';
import { tilde } from './common.ts';
import type { CliIo } from './main.ts';

/** Run commands printed one per line; the rest are counted. */
const SHOWN_COMMANDS = 12;
/** Run commands are listed under their heading. */
const INDENT = '  ';

/** C1 controls and direction overrides that `JSON.stringify` leaves as they are (it escapes C0). */
const RAW_IN_JSON = /(?![\t\n\r])\p{Cc}|[\u061c\u200e\u200f\u202a-\u202e\u2066-\u2069]/gu;

const jsonOut = (value: unknown): string =>
  JSON.stringify(value, null, 2).replace(RAW_IN_JSON, (c) => `\\u${c.charCodeAt(0).toString(16).padStart(4, '0')}`);

export async function runScan(args: readonly string[], io: CliIo, lang: Lang): Promise<number> {
  let dir: string | undefined;
  let json = false;
  for (const a of args) {
    if (a === '--json') json = true;
    else if (a.startsWith('-') || dir !== undefined) {
      io.err(t(lang, 'cli.error.unknownOption', { option: a }));
      return 2;
    } else dir = a;
  }
  if (dir === undefined) {
    io.err(t(lang, 'cli.scan.usage', { cli: brand.cli }));
    return 2;
  }
  const root = path.resolve(dir);
  const shown = withoutControls(tilde(io, root));
  // Asked before the folder is looked at: a network path is never touched (decision 0022).
  const guard = rootGuard({ userHome: io.home, engineHome: resolveHome(io.env, io.home), env: io.env });
  const refusal = guard.refusal(root);
  if (refusal) {
    io.err(t(lang, `cli.scan.refused.${refusal}`, { dir: shown }));
    return 1;
  }
  let folder = false;
  try {
    folder = fs.statSync(root).isDirectory();
  } catch {
    folder = false;
  }
  if (!folder) {
    io.err(t(lang, 'cli.scan.notFolder', { dir: shown }));
    return 1;
  }
  const began = Date.now();
  let report: FolderScan;
  try {
    report = await scanFolder(root, { excluded: guard.privateUnder(root) });
  } catch {
    io.err(t(lang, 'cli.scan.failed', { dir: shown }));
    return 1;
  }
  if (json) {
    io.out(jsonOut({ ...report.map, root: shown }));
    return 0;
  }
  print(report, shown, io, lang);
  io.out(
    t(lang, 'cli.scan.time', {
      ms: new Intl.NumberFormat(lang === 'tr' ? 'tr-TR' : 'en-US').format(Date.now() - began),
    }),
  );
  return 0;
}

function print({ map, summary, libraries, env }: FolderScan, shown: string, io: CliIo, lang: Lang): void {
  const n = new Intl.NumberFormat(lang === 'tr' ? 'tr-TR' : 'en-US');
  const none = t(lang, 'cli.scan.none');
  const s = withoutControls;
  const list = (items: readonly string[]) => (items.length > 0 ? items.map(s).join(', ') : none);
  io.out(t(lang, 'cli.scan.title', { dir: shown }));
  io.out(
    t(lang, 'cli.scan.files', {
      files: n.format(map.stats.files),
      lines: n.format(map.stats.lines),
      skipped: n.format(map.stats.skipped),
      links: n.format(map.stats.links),
    }),
  );
  const stacks = map.stacks.map((s) => `${s.name}${s.version ? ` ${s.version}` : ''}${s.path ? ` (${s.path})` : ''}`);
  io.out(t(lang, 'cli.scan.stack', { list: list(stacks) }));
  if (map.subprojects.length > 0)
    io.out(t(lang, 'cli.scan.subprojects', { list: list(map.subprojects.map((p) => `${p.name} (${p.path})`)) }));
  const layers = summary.layers
    .filter((l) => l.files > 0)
    .map((l) => `${t(lang, `ui.layer.${l.id}`)} ${n.format(l.files)}`);
  io.out(t(lang, 'cli.scan.layers', { list: list(layers) }));
  io.out(
    t(lang, 'cli.scan.libraries', {
      count: n.format(libraries.length),
      unused: n.format(libraries.filter((l) => l.unused).length),
    }),
  );
  io.out(
    t(lang, 'cli.scan.env', {
      count: n.format(env.items.length),
      missing: list(env.missingFromExample),
      exposed: list(env.exposedSecrets),
    }),
  );
  if (map.runCommands.length > 0) {
    io.out(t(lang, 'cli.scan.run'));
    for (const c of map.runCommands.slice(0, SHOWN_COMMANDS)) {
      io.out(
        INDENT +
          t(lang, 'cli.scan.runLine', {
            kind: t(lang, `ui.run.${c.kind}`),
            command: s(c.command),
            source: s(c.source),
            path: c.path === '' ? t(lang, 'cli.scan.root') : s(c.path),
          }),
      );
    }
    if (map.runCommands.length > SHOWN_COMMANDS)
      io.out(INDENT + t(lang, 'cli.scan.more', { count: n.format(map.runCommands.length - SHOWN_COMMANDS) }));
  }
  const languages = map.coverage.languages.map(
    (l) => `${l.lang} ${n.format(l.files)} (${t(lang, l.support === 'full' ? 'cli.scan.full' : 'cli.scan.inventory')})`,
  );
  io.out(
    t(lang, 'cli.scan.coverage', {
      languages: list(languages),
      unresolved: n.format(map.coverage.unresolvedImports),
      partial: n.format(map.coverage.partiallyParsed.length),
    }),
  );
  const cut = map.coverage.truncated;
  // The root folder is named, not left as an empty word.
  const dirs = cut?.skippedDirs.map((d) => (d === '' ? t(lang, 'cli.scan.root') : d));
  if (cut && dirs) io.out(t(lang, `cli.scan.truncated.${cut.reason}`, { dirs: list(dirs) }));
}
