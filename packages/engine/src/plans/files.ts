// A project's plan files (docs/09 §3.2): looked for in the root, then in `docs/`, `.kiro/specs/*/`,
// `specs/*/` and `openspec/`; the first folder that has one holds the plan. Read only: nothing
// here writes, runs or follows a link, neither to a file nor to a folder on the way to it.
// Network folders are not touched; links, large files and anything that is not a plain file are
// skipped.
import fs from 'node:fs';
import path from 'node:path';
import {
  MAX_PLAN_TEXT,
  mergePlan,
  PLAN_DIRS,
  PLAN_FILES,
  type PlanStep,
  PROGRESS_FILES,
  parsePlanFile,
} from '@seyir/core';
import { isRemotePath } from '../sessions/project.ts';

/** A larger file is not a plan: four times what the parser reads. */
export const MAX_PLAN_FILE_BYTES = 4 * MAX_PLAN_TEXT;
/** Folders looked at under one `*`. */
const MAX_SUBDIRS = 64;

const PLAN_NAMES: ReadonlySet<string> = new Set(PLAN_FILES);
const PROGRESS_NAMES: ReadonlySet<string> = new Set(PROGRESS_FILES);

interface Found {
  name: string;
  full: string;
  size: number;
  mtimeMs: number;
}

export interface PlanFiles {
  /** The folder the plan is in, relative to the root with `/` ('' for the root itself). */
  dir: string;
  /** The plan and the progress file, relative to the root; at least one is there. */
  plan?: string;
  progress?: string;
  /** Names, sizes and times of the two: the same stamp means there is nothing new to read. */
  stamp: string;
}

export interface PlanReading extends PlanFiles {
  steps: PlanStep[];
  /** Steps whose written status was not understood. */
  unreadable: string[];
}

function entries(dir: string): fs.Dirent[] {
  try {
    return fs.readdirSync(dir, { withFileTypes: true });
  } catch {
    return [];
  }
}

/** The plan files right in `dir`, by their exact names; links and large files are left out. */
function filesIn(dir: string): Found[] {
  const out: Found[] = [];
  for (const d of entries(dir)) {
    if (!d.isFile() || !PLAN_NAMES.has(d.name)) continue;
    const full = path.join(dir, d.name);
    try {
      const st = fs.lstatSync(full);
      if (st.isFile() && st.size <= MAX_PLAN_FILE_BYTES)
        out.push({ name: d.name, full, size: st.size, mtimeMs: st.mtimeMs });
    } catch {
      // gone meanwhile
    }
  }
  return out;
}

/**
 * Whether each folder from the root down through `parts` is a folder of its own, not a link or a
 * junction: a linked `docs/` would make a plan from outside the project this project's plan, and
 * could point at a network share (decision 0019 item 4, decision 0020).
 */
function ownFolders(root: string, parts: readonly string[]): boolean {
  let at = root;
  for (const part of parts) {
    at = path.join(at, part);
    try {
      const st = fs.lstatSync(at);
      if (st.isSymbolicLink() || !st.isDirectory()) return false;
    } catch {
      return false;
    }
  }
  return true;
}

/** The folders a `PLAN_DIRS` entry names, each with its plan files; under `*`, the latest first. */
function candidates(root: string, pattern: string): Array<{ dir: string; files: Found[] }> {
  const parts = pattern.split('/');
  if (parts.at(-1) !== '*') {
    if (!ownFolders(root, parts)) return [];
    const dir = path.join(root, ...parts);
    return [{ dir, files: filesIn(dir) }];
  }
  if (!ownFolders(root, parts.slice(0, -1))) return [];
  const parent = path.join(root, ...parts.slice(0, -1));
  const subdirs = entries(parent)
    .filter((d) => d.isDirectory())
    .map((d) => d.name)
    .sort()
    .slice(0, MAX_SUBDIRS);
  const latest = (files: Found[]) => Math.max(0, ...files.map((f) => f.mtimeMs));
  return subdirs
    .map((name) => {
      const dir = path.join(parent, name);
      return { dir, files: filesIn(dir) };
    })
    .sort((a, b) => latest(b.files) - latest(a.files));
}

const relative = (root: string, full: string) => path.relative(root, full).split(path.sep).join('/');

/** Where the project's plan is, without reading it; undefined when it has no plan file. */
export function findPlanFiles(root: string): PlanFiles | undefined {
  if (root === '' || !path.isAbsolute(root) || isRemotePath(root)) return undefined;
  const folders = [{ dir: root, files: filesIn(root) }, ...PLAN_DIRS.flatMap((p) => candidates(root, p))];
  const hit = folders.find((f) => f.files.length > 0);
  if (!hit) return undefined;
  const named = (names: readonly string[]) =>
    names.map((n) => hit.files.find((f) => f.name === n)).find((f): f is Found => f !== undefined);
  const plan = named(PLAN_FILES.filter((n) => !PROGRESS_NAMES.has(n)));
  const progress = named(PROGRESS_FILES);
  const stamp = JSON.stringify([plan, progress].map((f) => (f ? [relative(root, f.full), f.size, f.mtimeMs] : null)));
  return {
    dir: relative(root, hit.dir),
    ...(plan ? { plan: relative(root, plan.full) } : {}),
    ...(progress ? { progress: relative(root, progress.full) } : {}),
    stamp,
  };
}

function readText(root: string, rel: string | undefined): string | undefined {
  if (rel === undefined) return undefined;
  const parts = rel.split('/');
  // Looked at again when read: a folder may have been swapped for a link since it was found.
  if (!ownFolders(root, parts.slice(0, -1))) return undefined;
  const full = path.join(root, ...parts);
  try {
    const st = fs.lstatSync(full);
    if (!st.isFile() || st.size > MAX_PLAN_FILE_BYTES) return undefined;
    return fs.readFileSync(full, 'utf8');
  } catch {
    return undefined;
  }
}

/** The plan in `files`: steps from the plan file, states from the progress file (docs/09 §3.2). */
export function readPlanFiles(root: string, files: PlanFiles): PlanReading {
  const plan = readText(root, files.plan);
  const progress = readText(root, files.progress);
  const merged = mergePlan(
    plan === undefined ? [] : parsePlanFile(plan),
    progress === undefined ? [] : parsePlanFile(progress),
  );
  return { ...files, steps: merged.steps, unreadable: merged.unreadable };
}
