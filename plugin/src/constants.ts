// The routes' timings and limits (packages/core/src/api/mod.ts and guard.ts), copied because the
// mod cannot import those files without bundling zod; tools/mod/manifest.test.ts holds the copies equal.

/** How long the mod waits for the engine's answer to a tick. */
export const MOD_TICK_WAIT_MS = 2000;
/** How long the mod waits before asking again after the engine did not answer or refused. */
export const MOD_RETRY_MS = 30_000;
/** How often the band's time-bound words are asked for again with no event in between. */
export const MOD_REFRESH_MS = 30_000;
/** Tool calls ask for a tick at most this often. */
export const TOOL_TICK_MS = 2000;
/** The pane's id: its `requestId` when drawn. */
export const PANE = 'pane';
/** The one key the mod keeps in `$.store`: the language of the engine's last answer. */
export const LANG_KEY = 'lang';

/** The safety belt's question about a tool call (decision 0031 item 9): `MOD_GUARD_PATH`. */
export const MOD_GUARD_PATH = '/api/v1/mod/guard';
/** How long a held call waits for the engine's answer: `GUARD_ANSWER_MS`. */
export const MOD_GUARD_WAIT_MS = 1500;
/** A longer command is cut to this before it is sent: `MOD_GUARD_INPUT_MAX`. */
export const MOD_GUARD_INPUT_MAX = 8192;
/** The longest text a reply may show: `GUARD_REASON_MAX`. */
export const MOD_GUARD_TEXT_MAX = 1000;
/** A longer path is not sent, and the call goes on unasked: `ModGuardRequest.filePath`'s limit. */
export const MOD_GUARD_PATH_MAX = 4096;
/** The tools the mod asks about: `GUARD_MATCHER`'s. */
export const MOD_GUARD_TOOLS: readonly string[] = ['Bash', 'PowerShell', 'Write', 'Edit'];
/** The rules a reply may name: `GUARD_RULES`. */
export const MOD_GUARD_RULES: readonly string[] = [
  'E-01',
  'E-02',
  'E-03',
  'E-04',
  'E-05',
  'E-06',
  'E-07',
  'E-08',
  'E-09',
];
