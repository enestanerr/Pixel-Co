// `init [dir] [--lang tr|en] [--yes]` (docs/12 §6, Ö-46): a trackable project skeleton in an empty
// or missing folder: the plan (phases and work items the plan parser reads), the progress table,
// the instruction file with the contract section, and `.gitignore`. Like `setup`, it shows what it
// will write and asks first. A folder that holds anything is refused and nothing is written there;
// filling the skeleton in from the person's description is the agent's work (`make-trackable`).
import fs from 'node:fs';
import path from 'node:path';
import { brand, isLang, type Lang, t, unifiedDiff, withoutControls } from '@seyir/core';
import { claudeToolPrefix, contractSection, INSTRUCTION_FILES, isRemotePath, rootGuard } from '@seyir/engine';
import { homeOf, tilde } from './common.ts';
import type { CliIo } from './main.ts';

export interface SkeletonFile {
  name: string;
  text: string;
}

const YES = /^(e|evet|y|yes)$/i;
const PLAN_FILE = 'PLAN.md';

/** The progress file's name follows the skeleton's language. */
export function progressFile(lang: Lang): string {
  return lang === 'tr' ? 'ILERLEME.md' : 'PROGRESS.md';
}

/** The files `init` writes, in `lang`; `name` heads the instruction file. */
export function initSkeleton(lang: Lang, name: string): SkeletonFile[] {
  const progress = progressFile(lang);
  const section = contractSection(lang, { prefix: claudeToolPrefix(), planFiles: [PLAN_FILE, progress] });
  return [
    { name: PLAN_FILE, text: `${t(lang, 'init.plan', { app: brand.name })}\n` },
    { name: progress, text: `${t(lang, 'init.progress')}\n` },
    { name: INSTRUCTION_FILES[0], text: `${t(lang, 'init.instructions', { name })}\n\n${section}\n` },
    { name: '.gitignore', text: `${t(lang, 'init.gitignore')}\n` },
  ];
}

const lineCount = (text: string): number => text.replace(/\n$/, '').split('\n').length;

/** Removes what this run wrote: the files, then the folder when this run made it and it is empty. */
function takeBack(dir: string, written: readonly string[], made: string | undefined): void {
  for (const file of written) fs.rmSync(file, { force: true });
  if (made === undefined) return;
  try {
    fs.rmdirSync(made);
  } catch {
    // something else is in it now; it stays
  }
  if (made !== dir) {
    try {
      fs.rmdirSync(dir);
    } catch {
      // not empty, or already gone
    }
  }
}

export async function runInit(args: readonly string[], io: CliIo, cliLang: Lang): Promise<number> {
  let dir: string | undefined;
  let lang = cliLang;
  let yes = false;
  for (let i = 0; i < args.length; i++) {
    const a = args[i] ?? '';
    if (a === '--yes' || a === '-y') yes = true;
    else if (a === '--lang') {
      const value = args[++i];
      if (!isLang(value)) {
        io.err(t(cliLang, 'cli.init.badLang'));
        return 2;
      }
      lang = value;
    } else if (a.startsWith('-') || dir !== undefined) {
      io.err(t(cliLang, 'cli.error.unknownOption', { option: a }));
      io.err(t(cliLang, 'cli.init.usage', { cli: brand.cli }));
      return 2;
    } else dir = a;
  }
  // A network path is checked as written: resolving it would fold `//server` into `/server`.
  const target = dir !== undefined && isRemotePath(dir) ? dir : path.resolve(dir ?? '.');
  const shown = withoutControls(isRemotePath(target) ? target : tilde(io, target));
  // Asked before the folder is looked at: a network path is never touched (decision 0022).
  const refusal = rootGuard({ userHome: io.home, engineHome: homeOf(io), env: io.env }).refusal(target);
  if (refusal) {
    io.err(t(cliLang, `setup.contract.refused.${refusal}`, { dir: shown }));
    return 1;
  }
  const state = folderState(target);
  if (state === 'file') {
    io.err(t(cliLang, 'cli.init.notFolder', { dir: shown }));
    return 1;
  }
  if (state === 'full') {
    io.err(t(cliLang, 'cli.init.notEmpty', { dir: shown, cli: brand.cli }));
    return 1;
  }

  const files = initSkeleton(lang, withoutControls(path.basename(target)).trim() || brand.cli);
  io.out(t(cliLang, 'cli.init.files', { dir: shown }));
  for (const f of files) io.out(`  ${t(cliLang, 'cli.init.file', { file: f.name, lines: lineCount(f.text) })}`);
  for (const f of files) {
    io.out('');
    for (const line of unifiedDiff(undefined, f.text, f.name).replace(/\n$/, '').split('\n')) io.out(line);
  }
  io.out('');
  if (!yes) {
    const answer = io.ask ? await io.ask(`${t(cliLang, 'cli.init.confirm')} `) : undefined;
    if (answer === undefined) {
      io.err(t(cliLang, 'cli.setup.needYes'));
      return 1;
    }
    if (!YES.test(answer.trim())) {
      io.out(t(cliLang, 'cli.setup.cancelled'));
      return 0;
    }
  }

  // The folder may have filled up while the person read the files.
  if (folderState(target) !== 'empty' && folderState(target) !== 'missing') {
    io.err(t(cliLang, 'cli.init.notEmpty', { dir: shown, cli: brand.cli }));
    return 1;
  }
  const written: string[] = [];
  let made: string | undefined;
  try {
    made = fs.mkdirSync(target, { recursive: true });
    for (const f of files) {
      const file = path.join(target, f.name);
      fs.writeFileSync(file, f.text, { flag: 'wx', mode: 0o644 });
      written.push(file);
    }
  } catch {
    takeBack(target, written, made);
    io.err(t(cliLang, 'cli.init.failed', { dir: shown }));
    return 1;
  }
  io.out(t(cliLang, 'cli.init.done', { dir: shown }));
  io.out(t(cliLang, 'cli.init.next', { prompt: `/${claudeToolPrefix()}make-trackable` }));
  return 0;
}

function folderState(dir: string): 'missing' | 'empty' | 'full' | 'file' {
  let st: fs.Stats;
  try {
    st = fs.statSync(dir);
  } catch {
    return 'missing';
  }
  if (!st.isDirectory()) return 'file';
  try {
    return fs.readdirSync(dir).length === 0 ? 'empty' : 'full';
  } catch {
    return 'full';
  }
}
