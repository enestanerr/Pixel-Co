// Codex CLI's own files the map never reads or serves (decision 0022 item 5, A12 gate security
// finding 1): its sign-in file, its settings (which carry MCP headers, ours among them), its hooks
// file, its session files and its state databases, wherever a `.codex` folder sits. A `CODEX_HOME`
// of another name is kept out whole by the root guard (`ownPaths`). Folder layout from openai/codex
// (main, read on 2026-11-22 for 0.171.0, A12.1 note).
import path from 'node:path';
import type { AdapterEnv } from '../adapter.ts';

/** Tested against a path with forward slashes, in lower case; no `g` flag, so `test` keeps no state. */
export const CODEX_PRIVATE_FILES: readonly RegExp[] = [
  /(^|\/)\.codex\/auth\.json$/,
  /(^|\/)\.codex\/config\.toml$/,
  /(^|\/)\.codex\/hooks\.json$/,
  /(^|\/)\.codex\/.*\.jsonl(\.zst)?$/,
  /(^|\/)\.codex\/.*\.sqlite(-wal|-shm)?$/,
];

/** `CODEX_HOME` when it is an absolute path, and `~/.codex` either way. */
export function codexOwnPaths(env: AdapterEnv): string[] {
  const p = env.platform === 'win32' ? path.win32 : path.posix;
  const fromEnv = env.env.CODEX_HOME?.trim();
  const named = fromEnv && p.isAbsolute(fromEnv) ? [fromEnv] : [];
  return [...named, p.join(env.home, '.codex')];
}
