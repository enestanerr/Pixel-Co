// Gemini CLI hook bodies -> normalized events (docs/16 §4, decision 0032 item 5).
// Field names follow https://geminicli.com/docs/hooks/reference.md and the `HookEventName` and
// value sets of packages/core/src/hooks/types.ts (main), both read on 2026-11-22 (R-42).
// Common fields: `session_id`, `transcript_path`, `cwd`, `hook_event_name`, `timestamp`. The body
// names no model and no tool call id (see tool-match.ts). Nothing the agent printed or answered
// enters an event: `tool_response.llmContent` and `returnDisplay`, `prompt_response` and the
// notification's `message` are not read. The mapper never throws: an unknown event gives no event,
// a missing field a poorer one.
import { type Draft, type FormatCheck, safeName } from '@seyir/core';
import { clipPath, MAX_EVENT_PATH } from '../claude-code/hook-map.ts';
import { obj, str } from '../json.ts';
import { createGeminiToolMatcher, type GeminiToolMatcher, type GeminiToolMatcherOptions } from './tool-match.ts';
import { geminiToolStartFields } from './tools.ts';

/** The events the setup installs (decision 0032 item 5); `BeforeAgent` and the model events never. */
export const GEMINI_HOOK_EVENTS = [
  'SessionStart',
  'BeforeTool',
  'AfterTool',
  'AfterAgent',
  'Notification',
  'PreCompress',
  'SessionEnd',
] as const;

export const GEMINI_HOOK_PATH = '/ingest/gemini-cli/hooks';

const KNOWN: ReadonlySet<string> = new Set(GEMINI_HOOK_EVENTS);

/** Fields each event needs beyond `session_id`, as the mapper reads them. */
const REQUIRED: Readonly<Record<string, readonly string[]>> = {
  SessionStart: ['source'],
  BeforeTool: ['tool_name', 'tool_input'],
  AfterTool: ['tool_name', 'tool_input', 'tool_response'],
  Notification: ['notification_type'],
  PreCompress: ['trigger'],
  SessionEnd: ['reason'],
};

const present = (v: unknown): boolean => str(v) !== undefined || (typeof v === 'object' && v !== null);

/** The format guard's view of a hook body (docs/06 §8): the event name and the first missing field. */
export function checkGeminiHook(payload: unknown): FormatCheck {
  const p = obj(payload);
  const raw = str(p.hook_event_name);
  if (raw === undefined) return { missing: 'hook_event_name' };
  const name = safeName(raw);
  if (!KNOWN.has(raw)) return { name, unknown: true };
  for (const field of ['session_id', ...(REQUIRED[raw] ?? [])]) {
    if (!present(p[field])) return { name, missing: field };
  }
  return { name };
}

/** The body's own time (`timestamp`, ISO 8601), when it has one. */
export function geminiHookTime(payload: unknown): number | undefined {
  const s = str(obj(payload).timestamp);
  if (s === undefined) return undefined;
  const ms = Date.parse(s);
  return Number.isFinite(ms) && ms >= 0 ? ms : undefined;
}

const START_SOURCES = ['startup', 'resume', 'clear'] as const;
const END_REASONS: ReadonlySet<string> = new Set(['exit', 'clear', 'logout', 'prompt_input_exit', 'other']);

/** Maps one hook body; `matcher` pairs `BeforeTool` with its `AfterTool` (tool-match.ts). */
export function mapGeminiHook(payload: unknown, matcher: GeminiToolMatcher): Draft[] {
  const p = obj(payload);
  const sessionId = str(p.session_id);
  const name = str(p.hook_event_name);
  if (!sessionId || !name) return [];
  const common = { sessionId, agent: 'gemini-cli' as const, channel: 'hook' as const };
  const tool = str(p.tool_name) ?? 'unknown';
  const input = obj(p.tool_input);
  const at = geminiHookTime(p);

  switch (name) {
    case 'SessionStart': {
      const source = str(p.source);
      const transcript = str(p.transcript_path);
      return [
        {
          ...common,
          kind: 'session.started',
          source: START_SOURCES.find((s) => s === source) ?? 'startup',
          cwd: str(p.cwd) ?? '',
          ...(transcript ? { transcriptPath: clipPath(transcript, MAX_EVENT_PATH) } : {}),
        },
      ];
    }
    case 'BeforeTool': {
      const toolUseId = matcher.open(sessionId, tool, input, at);
      return [{ ...common, kind: 'tool.started', toolUseId, tool, ...geminiToolStartFields(tool, input) }];
    }
    case 'AfterTool': {
      const call = matcher.close(sessionId, tool, input);
      const response = obj(p.tool_response);
      // `error` is there only when the call failed; its text is not kept.
      const failed = response.error !== undefined && response.error !== null && response.error !== false;
      const duration = call.startedAt !== undefined && at !== undefined ? at - call.startedAt : undefined;
      return [
        {
          ...common,
          kind: 'tool.finished',
          toolUseId: call.id,
          tool,
          ok: !failed,
          interrupted: false,
          ...(duration !== undefined && duration >= 0 ? { durationMs: duration } : {}),
        },
      ];
    }
    case 'AfterAgent':
      // The answer (`prompt_response`) and the prompt are not read.
      return [{ ...common, kind: 'turn.completed', backgroundTasks: 0 }];
    case 'Notification': {
      const type = str(p.notification_type);
      if (type === 'ToolPermission') {
        // The body does not name the tool in a documented field; the message is the agent's text.
        return [{ ...common, kind: 'permission.requested', tool: 'unknown' }];
      }
      return [{ ...common, kind: 'notification', type: safeName(type ?? 'unknown'), message: '' }];
    }
    case 'PreCompress':
      return [{ ...common, kind: 'compact.started', trigger: p.trigger === 'manual' ? 'manual' : 'auto' }];
    case 'SessionEnd': {
      matcher.forget(sessionId);
      const reason = str(p.reason);
      return [{ ...common, kind: 'session.ended', reason: reason && END_REASONS.has(reason) ? reason : 'other' }];
    }
    default:
      return [];
  }
}

/**
 * A hook mapper with its own matcher. The adapter keeps one for the engine's life (it is lost on a
 * restart, decision recorded with A12.5); tests make a new one each.
 */
export function createGeminiHookMap(opts: GeminiToolMatcherOptions = {}): (payload: unknown) => Draft[] {
  const matcher = createGeminiToolMatcher(opts);
  return (payload) => mapGeminiHook(payload, matcher);
}
