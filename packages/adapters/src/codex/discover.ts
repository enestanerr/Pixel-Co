// Where Codex CLI keeps its session files (docs/16 §3, decision 0032 items 1, 13), from openai/codex
// `codex-rs/rollout` (main) as read on 2026-11-22 for 0.171.0 (A12.1 note [K6][K7][K8]):
// `$CODEX_HOME/sessions/YYYY/MM/DD/rollout-<YYYY-MM-DDThh-mm-ss>-<thread id>.jsonl`, a reverted
// thread's file `…-<thread id>_<rollout id>.jsonl`, cold files compressed to `.jsonl.zst`, and
// archived ones under `archived_sessions/`, whose layout is not verified. Only `seyir import` reads
// them; this lists them. A folder or file that is a link (symbolic link, junction) is not followed.
// The live path check (`codexLiveAllowed`) is pure: the engine checks for links before it reads.
import { lstatSync, readdirSync, type Stats } from 'node:fs';
import path from 'node:path';
import type { AdapterEnv, HistoryFile } from '../adapter.ts';

export const CODEX_SESSIONS_DIR = 'sessions';
export const CODEX_ARCHIVED_DIR = 'archived_sessions';

/** Folders below a session root that discovery walks: `YYYY/MM/DD` is three, the archive's layout is unknown. */
const MAX_DEPTH = 4;
/** A day folder holds a session per file; a runaway folder is not listed to the end. */
const MAX_FILES = 100_000;

const ROLLOUT =
  /^rollout-\d{4}-\d{2}-\d{2}T\d{2}-\d{2}-\d{2}-([0-9A-Za-z-]{1,128})(?:_[0-9A-Za-z-]{1,128})?\.jsonl(\.zst)?$/;

type PathFlavor = typeof path.posix;

function homeIn(env: AdapterEnv, p: Pick<PathFlavor, 'join'>): string {
  const fromEnv = env.env.CODEX_HOME;
  return fromEnv && fromEnv.trim() !== '' ? fromEnv : p.join(env.home, '.codex');
}

/** Codex's own folder: `CODEX_HOME`, else `~/.codex` (`%USERPROFILE%\.codex` on Windows). */
export function codexHome(env: AdapterEnv): string {
  return homeIn(env, path);
}

/** The session id a rollout file's name carries, and whether it is compressed; undefined for any other name. */
export function codexRolloutName(name: string): { sessionId: string; zstd: boolean } | undefined {
  const m = ROLLOUT.exec(name);
  return m?.[1] ? { sessionId: m[1], zstd: m[2] !== undefined } : undefined;
}

const lstat = (p: string): Stats | undefined => {
  try {
    return lstatSync(p);
  } catch {
    return undefined;
  }
};

const names = (dir: string): string[] => {
  try {
    return readdirSync(dir);
  } catch {
    return [];
  }
};

function walk(dir: string, depth: number, out: HistoryFile[]): void {
  for (const name of names(dir)) {
    if (out.length >= MAX_FILES) return;
    const full = path.join(dir, name);
    const st = lstat(full);
    if (!st || st.isSymbolicLink()) continue;
    if (st.isDirectory()) {
      if (depth < MAX_DEPTH) walk(full, depth + 1, out);
      continue;
    }
    const rollout = st.isFile() ? codexRolloutName(name) : undefined;
    if (!rollout) continue;
    out.push({
      path: full,
      sessionId: rollout.sessionId,
      size: st.size,
      mtimeMs: st.mtimeMs,
      ...(rollout.zstd ? { compression: 'zstd' as const } : {}),
    });
  }
}

/** Every rollout file under `sessions/` and `archived_sessions/`, sorted by path. */
export function discoverCodexRollouts(home: string): HistoryFile[] {
  const out: HistoryFile[] = [];
  for (const sub of [CODEX_SESSIONS_DIR, CODEX_ARCHIVED_DIR]) {
    const root = path.join(home, sub);
    const st = lstat(root);
    if (st?.isDirectory() && !st.isSymbolicLink()) walk(root, 0, out);
  }
  return out.sort((a, b) => (a.path < b.path ? -1 : a.path > b.path ? 1 : 0));
}

/** The session file a hook body names (`transcript_path`), unchecked. */
export function codexTranscriptPath(payload: unknown): string | undefined {
  if (!payload || typeof payload !== 'object' || Array.isArray(payload)) return undefined;
  const v = (payload as { transcript_path?: unknown }).transcript_path;
  return typeof v === 'string' && v.length > 0 ? v : undefined;
}

/**
 * Whether a path from a hook body may be read live (decision 0032 item 1): absolute, inside
 * `CODEX_HOME/sessions` or `CODEX_HOME/archived_sessions` once normalized (case-insensitive on
 * Windows), no `..` part, the extension exactly `.jsonl`; on Windows no UNC or device path, no
 * drive-relative path (`C:x`) and no stream name (`a.jsonl:x`). Links are the engine's check.
 */
export function codexLiveAllowed(file: string, env: AdapterEnv): boolean {
  if (typeof file !== 'string' || file.length === 0 || file.length > 4096 || file.includes('\0')) return false;
  const win = env.platform === 'win32';
  const p: PathFlavor = win ? path.win32 : path.posix;
  if (win) {
    if (/^[\\/]{2}/.test(file)) return false;
    if (!/^[A-Za-z]:[\\/]/.test(file)) return false;
    if (file.indexOf(':', 2) >= 0) return false;
  } else if (!file.startsWith('/')) return false;
  if (file.split(/[\\/]/).includes('..')) return false;
  if (!file.endsWith('.jsonl')) return false;
  const home = homeIn(env, p);
  if (!p.isAbsolute(home) || (win && !/^[A-Za-z]:[\\/]/.test(home))) return false;
  const key = (s: string) => (win ? s.toLowerCase() : s);
  const target = key(p.normalize(file));
  return [CODEX_SESSIONS_DIR, CODEX_ARCHIVED_DIR].some((sub) => target.startsWith(key(p.join(home, sub) + p.sep)));
}
