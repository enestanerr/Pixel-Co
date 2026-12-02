// What Claude Code sends to the guard hooks (decision 0031 items 3–4), read defensively: a body that
// is not what the hook sends gives nothing, and the engine answers that with the empty `204`.
// Field names follow https://code.claude.com/docs/en/hooks.md (PreToolUse, UserPromptSubmit) as read
// on 2026-11-20; `fixtures/claude-code/*/hooks/pre-tool-use-bash.json` is a recorded body.
import { type Json, obj, str } from '../json.ts';

/** One tool call the `PreToolUse` guard hook was asked about. */
export interface ClaudeCodeGuardCall {
  sessionId: string;
  cwd?: string;
  tool: string;
  command?: string;
  filePath?: string;
}

/** Longest id or tool name taken from a body; longer ones are not what Claude Code sends. */
const ID_MAX = 200;
const short = (v: unknown): string | undefined => {
  const s = str(v);
  return s !== undefined && s.length <= ID_MAX ? s : undefined;
};

export function readClaudeCodeGuardCall(body: unknown): ClaudeCodeGuardCall | undefined {
  const b: Json = obj(body);
  if (b.hook_event_name !== 'PreToolUse') return undefined;
  const sessionId = short(b.session_id);
  const tool = short(b.tool_name);
  if (sessionId === undefined || tool === undefined) return undefined;
  const input = obj(b.tool_input);
  const command = str(input.command);
  const filePath = str(input.file_path);
  const cwd = str(b.cwd);
  return {
    sessionId,
    tool,
    ...(cwd === undefined ? {} : { cwd }),
    ...(command === undefined ? {} : { command }),
    ...(filePath === undefined ? {} : { filePath }),
  };
}

/** The session of a `UserPromptSubmit` guard call; the prompt itself is never read. */
export function readClaudeCodeGuardPrompt(body: unknown): { sessionId: string; cwd?: string } | undefined {
  const b: Json = obj(body);
  if (b.hook_event_name !== 'UserPromptSubmit') return undefined;
  const sessionId = short(b.session_id);
  if (sessionId === undefined) return undefined;
  const cwd = str(b.cwd);
  return { sessionId, ...(cwd === undefined ? {} : { cwd }) };
}

/**
 * The agent's own working files outside any project: its plans, its to-do lists and its memory.
 * Writing them is not E-07. Tested on the path relative to the agent's folder (`~/.claude`, or
 * `CLAUDE_CONFIG_DIR`), resolved, with forward slashes and in lower case.
 */
export const CLAUDE_CODE_WORK_FILES: readonly RegExp[] = [/^(plans|todos|tasks)\//, /^projects\/[^/]+\/memory\//];
