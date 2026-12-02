// Format guard checks for Claude Code's hook and status line payloads (docs/06 §8). The mappers
// stay lenient (a missing number becomes zero, a missing tool name `unknown`); these checks are
// what notices that a payload no longer looks the way the mappers expect. They name the event
// and the first missing required field, never a value.
import { type FormatCheck, safeName } from '@seyir/core';
import { obj, str } from '../json.ts';
import { CLAUDE_CODE_HOOK_EVENTS } from './setup.ts';

const KNOWN_HOOKS: ReadonlySet<string> = new Set(CLAUDE_CODE_HOOK_EVENTS);

const TOOL = ['tool_use_id', 'tool_name'];
/** Fields each hook event needs beyond `session_id`, as the mapper reads them. */
const REQUIRED: Readonly<Record<string, readonly string[]>> = {
  // The fields the session state is read from (docs/07 §2): a rename must show up here.
  SessionStart: ['source'],
  Notification: ['notification_type'],
  Stop: ['background_tasks'],
  StopFailure: ['error'],
  PreToolUse: TOOL,
  PostToolUse: TOOL,
  PostToolUseFailure: TOOL,
  PermissionRequest: ['tool_name'],
  PermissionDenied: ['tool_name'],
  SubagentStart: ['agent_id'],
  SubagentStop: ['agent_id'],
  TaskCreated: ['task_id'],
  TaskCompleted: ['task_id'],
  PostModelSwitch: ['to_model'],
};

export function checkClaudeCodeHook(payload: unknown): FormatCheck {
  const p = obj(payload);
  const raw = str(p.hook_event_name);
  if (raw === undefined) return { missing: 'hook_event_name' };
  const name = safeName(raw);
  if (!KNOWN_HOOKS.has(raw)) return { name, unknown: true };
  for (const field of ['session_id', ...(REQUIRED[raw] ?? [])]) {
    // A text, or a list (`background_tasks`): either way, there.
    if (str(p[field]) === undefined && !Array.isArray(p[field])) return { name, missing: field };
  }
  return { name };
}

export interface StatusLineCheck extends FormatCheck {
  /** Claude Code's version, when the payload carries it. */
  version?: string;
}

/** The status line has no event name; the check is named `statusline`. */
export function checkClaudeCodeStatusLine(payload: unknown): StatusLineCheck {
  const p = obj(payload);
  const version = str(p.version);
  const withVersion = version !== undefined && /^[0-9A-Za-z.+-]{1,32}$/.test(version) ? { version } : {};
  if (str(p.session_id) === undefined) return { name: 'statusline', missing: 'session_id', ...withVersion };
  if (p.model === undefined || p.model === null) return { name: 'statusline', missing: 'model', ...withVersion };
  if (typeof p.context_window !== 'object' || p.context_window === null) {
    return { name: 'statusline', missing: 'context_window', ...withVersion };
  }
  return { name: 'statusline', ...withVersion };
}
