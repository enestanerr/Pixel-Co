// Gemini CLI's own files the map never reads or serves (decision 0022 item 5, A12 gate security
// finding 1): its settings (which carry MCP headers and the telemetry headers, ours among them), its
// sign-in and token files, its project registry and everything under `tmp/` (chat files, logs,
// checkpoints) and `history/`, wherever a `.gemini` folder sits. Layout from storage.ts of
// google-gemini/gemini-cli (main, read on 2026-11-22, R-43).
import path from 'node:path';
import type { AdapterEnv } from '../adapter.ts';

/** Tested against a path with forward slashes, in lower case; no `g` flag, so `test` keeps no state. */
export const GEMINI_PRIVATE_FILES: readonly RegExp[] = [
  /(^|\/)\.gemini\/settings\.json$/,
  /(^|\/)\.gemini\/[^/]*(oauth|token|cred|account)[^/]*$/,
  /(^|\/)\.gemini\/projects\.json$/,
  /(^|\/)\.gemini\/(tmp|history)\//,
];

/** `<GEMINI_CLI_HOME>/.gemini` when that is an absolute path, and `~/.gemini` either way. */
export function geminiOwnPaths(env: AdapterEnv): string[] {
  const p = env.platform === 'win32' ? path.win32 : path.posix;
  const fromEnv = env.env.GEMINI_CLI_HOME?.trim();
  const named = fromEnv && p.isAbsolute(fromEnv) ? [p.join(fromEnv, '.gemini')] : [];
  return [...named, p.join(env.home, '.gemini')];
}
