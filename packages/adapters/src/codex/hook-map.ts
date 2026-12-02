// Codex CLI command-hook payload -> normalized events (docs/16 §3, decision 0032 item 5).
// Field names follow https://learn.chatgpt.com/docs/hooks.md and the hook input schemas under
// openai/codex `codex-rs/hooks/schema/generated` (main), as read on 2026-11-22 for Codex CLI 0.171.0
// (A12.1 note [K1][K3]). Common fields: `session_id`, `transcript_path`, `cwd`, `hook_event_name`,
// `model`; tool events add `turn_id`, `tool_name`, `tool_use_id`, `tool_input`. The subagent events'
// own fields are not spelled out there: `agent_id` and `agent_type` are read, the names the tool
// events carry inside a subagent. Only the events the setup installs are mapped; the prompt
// (`UserPromptSubmit`) and the model request events never are. No prompt, answer, file content,
// patch text or tool output enters an event: a shell command only as a filtered, clipped target.
import {
  classifyCommand,
  type Draft,
  type FormatCheck,
  isSensitivePath,
  redactClip,
  safeName,
  type ToolCategory,
} from '@seyir/core';
import { clipPath, MAX_EVENT_PATH, type ToolView } from '../claude-code/hook-map.ts';
import { type Json, obj, str } from '../json.ts';

/** The hook events the setup installs (decision 0032 item 5). */
export const CODEX_HOOK_EVENTS = [
  'SessionStart',
  'PreToolUse',
  'PostToolUse',
  'SubagentStart',
  'SubagentStop',
  'Stop',
  'SessionEnd',
] as const;

export const CODEX_HOOK_PATH = '/ingest/codex/hooks';

const safe = (s: string | undefined, max: number): string | undefined =>
  s === undefined ? undefined : redactClip(s, max);

/** Shell calls: `Bash` in hooks (shell and unified exec), the function names a session file may use. */
const SHELL_TOOLS: ReadonlySet<string> = new Set(['Bash', 'exec_command', 'shell', 'shell_command']);

/** Most paths one tool call carries (docs/05 §2). */
const MAX_PATHS = 64;

/** A command as Codex gives it: a string, or a list of words joined by spaces. */
function commandOf(v: unknown): string | undefined {
  if (typeof v === 'string') return v;
  if (!Array.isArray(v)) return undefined;
  const words = v.filter((w): w is string => typeof w === 'string');
  return words.length > 0 ? words.join(' ') : undefined;
}

const PATCH_FILE = /^\*\*\* (Add|Update|Delete) File: (.+)$/;

/**
 * The files a patch names, from its `*** Add File:`, `*** Update File:` and `*** Delete File:` lines
 * only (decision 0032 item 16). The rest of the patch, the edit itself, is not looked at.
 */
function patchFiles(text: string): { added: boolean; changed: boolean; paths: string[] } {
  const paths = new Set<string>();
  let added = false;
  let changed = false;
  let at = 0;
  while (at <= text.length && paths.size < MAX_PATHS) {
    const nl = text.indexOf('\n', at);
    const end = nl < 0 ? text.length : nl;
    const line = text.slice(at, text[end - 1] === '\r' ? end - 1 : end);
    at = end + 1;
    if (!line.startsWith('*** ')) continue;
    const m = PATCH_FILE.exec(line);
    const file = m?.[2]?.trim();
    if (!m || !file) continue;
    if (m[1] === 'Add') added = true;
    else changed = true;
    paths.add(clipPath(file, MAX_EVENT_PATH));
  }
  return { added, changed, paths: [...paths] };
}

/** What a Codex tool call touches, reduced to what is safe to store and useful to narrate. */
export function describeCodexTool(tool: string, input: Json): ToolView {
  const i = obj(input);
  if (SHELL_TOOLS.has(tool)) {
    const command = commandOf(i.command) ?? commandOf(i.cmd) ?? '';
    const target = safe(command, 300);
    return { category: classifyCommand(command).category, ...(target ? { target } : {}), paths: [], shell: true };
  }
  if (tool === 'apply_patch') {
    // Which field holds the patch is not verified (decision 0032 item 16): whichever text is there.
    const text = commandOf(i.command) ?? str(i.input) ?? str(i.patch);
    const files = text === undefined ? { added: false, changed: false, paths: [] } : patchFiles(text);
    const category: ToolCategory = files.added && !files.changed ? 'create' : 'edit';
    const first = files.paths[0];
    return { category, ...(first ? { target: first } : {}), paths: files.paths };
  }
  if (tool.startsWith('mcp__')) return { category: 'mcp', target: tool.split('__').slice(1).join(' · '), paths: [] };
  if (tool === 'update_plan') return { category: 'plan', paths: [] };
  if (tool === 'spawn_agent') return { category: 'delegate', paths: [] };
  return { category: 'other', paths: [] };
}

/** The tool.started fields of a call; the target is filtered unless it is only a sensitive path. */
export function codexToolStartFields(
  tool: string,
  input: Json,
): { category: ToolCategory; paths: string[]; target?: string; shell?: true } {
  const view = describeCodexTool(tool, input);
  // A sensitive path stays as it is so that the alert can name it (as for Claude Code, G3).
  const target =
    view.paths.some(isSensitivePath) && view.target !== undefined ? clipPath(view.target, 300) : safe(view.target, 300);
  return {
    category: view.category,
    paths: view.paths,
    ...(target ? { target } : {}),
    ...(view.shell ? { shell: true as const } : {}),
  };
}

const KNOWN_HOOKS: ReadonlySet<string> = new Set(CODEX_HOOK_EVENTS);
const TOOL = ['tool_use_id', 'tool_name'];
/** Fields each installed event needs beyond `session_id`, as the mapper reads them. */
const REQUIRED: Readonly<Record<string, readonly string[]>> = {
  SessionStart: ['source'],
  PreToolUse: TOOL,
  PostToolUse: TOOL,
  SubagentStart: ['agent_id'],
  SubagentStop: ['agent_id'],
};

/** The format guard's look at a hook body (docs/06 §8): its name and the first missing field, never a value. */
export function checkCodexHook(payload: unknown): FormatCheck {
  const p = obj(payload);
  const raw = str(p.hook_event_name);
  if (raw === undefined) return { missing: 'hook_event_name' };
  const name = safeName(raw);
  if (!KNOWN_HOOKS.has(raw)) return { name, unknown: true };
  for (const field of ['session_id', ...(REQUIRED[raw] ?? [])]) {
    if (str(p[field]) === undefined) return { name, missing: field };
  }
  return { name };
}

const SOURCES = ['startup', 'resume', 'clear', 'compact', 'fork'] as const;

export function mapCodexHook(payload: unknown): Draft[] {
  const p = obj(payload);
  const sessionId = str(p.session_id);
  const name = str(p.hook_event_name);
  if (!sessionId || !name) return [];
  // Inside a subagent `session_id` is the parent's and `agent_id` names the subagent.
  const agentId = str(p.agent_id);
  const common = {
    sessionId,
    agent: 'codex' as const,
    channel: 'hook' as const,
    ...(agentId ? { agentId } : {}),
  };
  const tool = str(p.tool_name) ?? 'unknown';
  const toolUseId = str(p.tool_use_id);
  const agentType = str(p.agent_type);

  switch (name) {
    case 'SessionStart': {
      const source = str(p.source);
      const model = str(p.model);
      const transcript = str(p.transcript_path);
      return [
        {
          ...common,
          kind: 'session.started',
          source: SOURCES.find((s) => s === source) ?? 'startup',
          cwd: clipPath(str(p.cwd) ?? '', MAX_EVENT_PATH),
          ...(model ? { model } : {}),
          ...(transcript ? { transcriptPath: clipPath(transcript, MAX_EVENT_PATH) } : {}),
        },
      ];
    }
    case 'SessionEnd':
      return [{ ...common, kind: 'session.ended', reason: safe(str(p.reason), 64) ?? 'other' }];
    case 'PreToolUse':
      if (!toolUseId) return [];
      return [{ ...common, kind: 'tool.started', toolUseId, tool, ...codexToolStartFields(tool, obj(p.tool_input)) }];
    case 'PostToolUse':
      // Codex has no separate failure event in the documents read; the response is not looked at.
      if (!toolUseId) return [];
      return [{ ...common, kind: 'tool.finished', toolUseId, tool, ok: true, interrupted: false }];
    case 'SubagentStart':
      return agentId
        ? [
            {
              ...common,
              kind: 'subagent.started',
              subagentId: agentId,
              ...(agentType ? { subagentType: agentType } : {}),
            },
          ]
        : [];
    case 'SubagentStop':
      // The subagent's last answer is not kept.
      return agentId
        ? [
            {
              ...common,
              kind: 'subagent.stopped',
              subagentId: agentId,
              ...(agentType ? { subagentType: agentType } : {}),
            },
          ]
        : [];
    case 'Stop':
      // `last_assistant_message` is the answer text: it does not enter the event.
      return [{ ...common, kind: 'turn.completed', backgroundTasks: 0 }];
    default:
      return [];
  }
}
