// Where Gemini CLI keeps its chat files (docs/16 §4, decision 0032 item 14), from storage.ts,
// projectRegistry.ts and chatRecordingService.ts of google-gemini/gemini-cli (main, read on
// 2026-11-22, R-43): `<.gemini>/tmp/<short name>/chats/session-<time>-<id prefix>.jsonl`, older
// ones as `.json`. The short name maps to the project's folder through `<.gemini>/projects.json`
// (`{"projects": {"<path>": "<short name>"}}`). Only `seyir import` reads these files; this lists
// them. A folder or file that is a link (a symbolic link, a junction) is not followed.
import { closeSync, type Dirent, lstatSync, openSync, readdirSync, readFileSync, readSync, type Stats } from 'node:fs';
import path from 'node:path';
import type { AdapterEnv, HistoryFile } from '../adapter.ts';
import { obj, str } from '../json.ts';
import { idOf } from './chat.ts';

/**
 * The folder `GEMINI_CLI_HOME` stands for. The configuration reference (R-43) calls it the root of
 * the user-level configuration and storage, in place of the home folder: `.gemini` is made inside
 * it. Only an absolute path is taken; anything else leaves the home folder.
 */
export function geminiHome(env: AdapterEnv): string {
  const fromEnv = env.env.GEMINI_CLI_HOME?.trim();
  return fromEnv && path.isAbsolute(fromEnv) ? fromEnv : env.home;
}

/** Gemini CLI's user-level folder: settings, the project registry, the chat files. */
export function geminiDir(env: AdapterEnv): string {
  return path.join(geminiHome(env), '.gemini');
}

const lstat = (p: string): Stats | undefined => {
  try {
    return lstatSync(p);
  } catch {
    return undefined;
  }
};

/** A real folder: there, and not a link to one. */
const realDir = (p: string): boolean => {
  const st = lstat(p);
  return st?.isDirectory() === true && !st.isSymbolicLink();
};

const entries = (p: string): Dirent[] => {
  try {
    return readdirSync(p, { withFileTypes: true });
  } catch {
    return [];
  }
};

const MAX_REGISTRY = 1024 * 1024;
const HEAD = 64 * 1024;

/** Short name -> project folder, from `projects.json`; empty when it is missing, a link or not JSON. */
export function readProjectRegistry(file: string): Map<string, string> {
  const out = new Map<string, string>();
  const st = lstat(file);
  if (!st?.isFile() || st.isSymbolicLink() || st.size > MAX_REGISTRY) return out;
  try {
    const projects = obj(obj(JSON.parse(readFileSync(file, 'utf8'))).projects);
    for (const [folder, slug] of Object.entries(projects)) {
      const name = str(slug);
      if (name !== undefined && !out.has(name) && path.isAbsolute(folder)) out.set(name, folder);
    }
  } catch {
    /* not JSON: no project is known */
  }
  return out;
}

/** The start of a file, as text. */
function head(file: string): string {
  let fd: number | undefined;
  try {
    fd = openSync(file, 'r');
    const buf = Buffer.alloc(HEAD);
    const n = readSync(fd, buf, 0, HEAD, 0);
    return buf.subarray(0, n).toString('utf8');
  } catch {
    return '';
  } finally {
    if (fd !== undefined) closeSync(fd);
  }
}

/** The session id the file's metadata names; the file's own name when it names none. */
function sessionIdOf(file: string, name: string): string {
  const text = head(file);
  let id: string | undefined;
  if (name.endsWith('.jsonl')) {
    const first = text.split('\n', 1)[0] ?? '';
    try {
      id = idOf(obj(JSON.parse(first)).sessionId);
    } catch {
      id = undefined;
    }
  } else {
    id = idOf(/"sessionId"\s*:\s*"([^"\\]{1,200})"/.exec(text)?.[1]);
  }
  return id ?? name.replace(/\.jsonl?$/, '');
}

const CHAT = /^session-.+\.jsonl?$/;

/** Every chat file under the folder, sorted by path. */
export function discoverGeminiChats(dir: string): HistoryFile[] {
  const tmp = path.join(dir, 'tmp');
  if (!realDir(dir) || !realDir(tmp)) return [];
  const registry = readProjectRegistry(path.join(dir, 'projects.json'));
  const out: HistoryFile[] = [];
  for (const project of entries(tmp)) {
    const slugDir = path.join(tmp, project.name);
    const chats = path.join(slugDir, 'chats');
    if (!realDir(slugDir) || !realDir(chats)) continue;
    const names = new Set(entries(chats).map((e) => e.name));
    for (const name of names) {
      if (!CHAT.test(name)) continue;
      // An old file Gemini has already moved to `.jsonl` would count the session twice.
      if (name.endsWith('.json') && names.has(`${name}l`)) continue;
      const file = path.join(chats, name);
      const st = lstat(file);
      if (!st?.isFile() || st.isSymbolicLink()) continue;
      const cwd = registry.get(project.name);
      out.push({
        path: file,
        sessionId: sessionIdOf(file, name),
        ...(cwd ? { cwd } : {}),
        size: st.size,
        mtimeMs: st.mtimeMs,
        whole: true,
      });
    }
  }
  return out.sort((a, b) => (a.path < b.path ? -1 : a.path > b.path ? 1 : 0));
}
