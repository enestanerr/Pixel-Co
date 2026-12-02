// Project task lookup for the narrator (docs/08 §3): `npm run deploy` is told by what the
// `deploy` script runs. Only `package.json` and `Makefile` in the session's folder are read;
// nothing is run, network folders are never touched, and large or unreadable files are skipped.
import fs from 'node:fs';
import path from 'node:path';
import type { ClassifyOptions, TaskRunner } from '@seyir/core';
import { isRemotePath } from './project.ts';

/** Larger files are not task files worth reading. */
const MAX_BYTES = 256 * 1024;
const RECIPE_LINES = 5;
/** A longer Makefile line is not a rule worth reading (G2, A3 audit). */
const MAX_LINE = 4096;

export type TaskLookup = NonNullable<ClassifyOptions['task']>;

/**
 * The targets a Makefile rule line names; undefined for any other line. Read without a regular
 * expression over the whole line: a project's file must not be able to make this slow (G2).
 */
export function ruleTargets(line: string): string[] | undefined {
  if (line.length > MAX_LINE) return undefined;
  const first = line.charAt(0);
  if (first === '' || first === ':' || first === '#' || first === '=' || first.trim() === '') return undefined;
  const colon = line.indexOf(':');
  // `A = b:c` sets a variable; so do `A := b` and `A ::= b`.
  if (colon < 0 || line.lastIndexOf('=', colon) >= 0) return undefined;
  const after = line.slice(colon + 1, colon + 3);
  if (after.startsWith('=') || after === ':=') return undefined;
  const targets = line.slice(0, colon).trim().split(/\s+/);
  return targets.length > 0 && targets[0] !== '' ? targets : undefined;
}

/** The commands of a Makefile target, joined with `&&`; undefined when there is no such target. */
export function makeRecipe(text: string, name: string): string | undefined {
  const lines = text.split(/\r?\n/);
  const head = lines.findIndex((l) => ruleTargets(l)?.includes(name) ?? false);
  if (head < 0) return undefined;
  const recipe: string[] = [];
  for (const l of lines.slice(head + 1)) {
    if (!l.startsWith('\t')) break;
    const cmd = l.trim().replace(/^[@+-]+/, '');
    if (cmd !== '') recipe.push(cmd);
    if (recipe.length === RECIPE_LINES) break;
  }
  return recipe.length > 0 ? recipe.join(' && ') : undefined;
}

/** The command of a `package.json` script; undefined when the file has none by that name. */
export function packageScript(text: string, name: string): string | undefined {
  try {
    const scripts = (JSON.parse(text) as { scripts?: unknown }).scripts;
    if (scripts === null || typeof scripts !== 'object') return undefined;
    const cmd = (scripts as Record<string, unknown>)[name];
    return typeof cmd === 'string' ? cmd : undefined;
  } catch {
    return undefined;
  }
}

interface Cached {
  mtimeMs: number;
  size: number;
  text: string | undefined;
  /** What was already found in this text, by name; dropped with the text when the file changes. */
  answers: Map<string, string | undefined>;
}

/** Reads task files on demand and keeps them until their size or time changes. */
export class TaskBook {
  private readonly files = new Map<string, Cached>();
  private readonly maxFiles: number;

  constructor(maxFiles = 200) {
    this.maxFiles = maxFiles;
  }

  /** The lookup for a session's folder; undefined for a network folder or an empty one. */
  lookup(cwd: string): TaskLookup | undefined {
    if (cwd === '' || isRemotePath(cwd) || !path.isAbsolute(cwd)) return undefined;
    return (runner: TaskRunner, name: string) =>
      runner === 'npm'
        ? this.answer(path.join(cwd, 'package.json'), name, packageScript)
        : this.answer(path.join(cwd, 'Makefile'), name, makeRecipe);
  }

  private answer(
    file: string,
    name: string,
    find: (text: string, name: string) => string | undefined,
  ): string | undefined {
    const cached = this.read(file);
    if (cached?.text === undefined) return undefined;
    if (cached.answers.has(name)) return cached.answers.get(name);
    const found = find(cached.text, name);
    if (cached.answers.size < 256) cached.answers.set(name, found);
    return found;
  }

  private read(file: string): Cached | undefined {
    let stat: fs.Stats;
    try {
      stat = fs.statSync(file);
    } catch {
      this.files.delete(file);
      return undefined;
    }
    if (!stat.isFile() || stat.size > MAX_BYTES) return undefined;
    const known = this.files.get(file);
    if (known && known.mtimeMs === stat.mtimeMs && known.size === stat.size) return known;
    let text: string | undefined;
    try {
      text = fs.readFileSync(file, 'utf8');
    } catch {
      text = undefined;
    }
    if (this.files.size >= this.maxFiles) {
      const oldest = this.files.keys().next().value;
      if (oldest !== undefined) this.files.delete(oldest);
    }
    const entry: Cached = { mtimeMs: stat.mtimeMs, size: stat.size, text, answers: new Map() };
    this.files.set(file, entry);
    return entry;
  }
}
