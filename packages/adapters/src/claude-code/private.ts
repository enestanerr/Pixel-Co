// The agent's own files the map never reads or serves (decision 0022): its settings, which may carry
// environment values, the local ones, its sign-in file and its transcripts, wherever they sit. The
// core's list of sensitive paths knows no agent (İ-10); the engine adds these to it.

/** Tested against a path with forward slashes, in lower case; no `g` flag, so `test` keeps no state. */
export const CLAUDE_CODE_PRIVATE_FILES: readonly RegExp[] = [
  /(^|\/)\.claude\.json$/,
  /(^|\/)\.claude\/settings(\.local)?\.json$/,
  /(^|\/)\.claude\/.*\.jsonl$/,
];
