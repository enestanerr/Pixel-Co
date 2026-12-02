// Codex CLI session files ("rollout" JSONL) -> events (docs/16 §3, decision 0032 items 1, 2, 13).
// The format is internal and not a stable interface (the hooks page says so). Field names follow
// openai/codex main as read on 2026-11-22 for 0.171.0 (A12.1 note [K15]-[K20]): the line envelope
// `{timestamp, ordinal?, type, payload}`; `session_meta` (`cwd`), `turn_context` (`model`);
// `response_item` `function_call {name, arguments, call_id}`, `function_call_output {call_id}`,
// `custom_tool_call {name, input, call_id}`, `custom_tool_call_output {call_id}`; `event_msg`
// `token_count {info, rate_limits}` and `task_complete`. Every line is parsed for its type and the
// fields above only; prompt, answer, reasoning and tool output lines are dropped without keeping
// any of their text. A line of an unknown type or sub-type lowers the recognition rate, nothing else.
//
// Usage (decision 0032 item 2): `info.total_token_usage` is cumulative, so one request's usage is
// the difference of two records in a row; the first record of a reading takes `last_token_usage`;
// a difference below zero (the session started over) counts as a new first record. Codex's
// `input_tokens` holds the cached part (`cached_input_tokens`) and, read the same way, the cache
// writes (`cache_write_input_tokens`): Seyir's `inputTokens` is what is left of it, so nothing is
// counted twice. The request id is made from the cumulative `total_tokens` and the line's time, so
// the live reader and a later import name the same request the same way.
import type { Draft, RateLimit } from '@seyir/core';
import type { LineParser, LiveReader } from '../adapter.ts';
import type { TranscriptEvent, TranscriptStats } from '../claude-code/transcript.ts';
import { type Json, num, obj, str } from '../json.ts';
import { codexToolStartFields } from './hook-map.ts';

const KNOWN_TYPES: ReadonlySet<string> = new Set([
  'session_meta',
  'response_item',
  'event_msg',
  'turn_context',
  'compacted',
  'token_usage_record',
  'dynamic_tools_updated',
  'inter_agent_communication',
  'inter_agent_communication_metadata',
  'world_state',
  'retained_context',
  'security_risk_score',
  'realtime_item',
]);

const RESPONSE_ITEMS: ReadonlySet<string> = new Set([
  'message',
  'reasoning',
  'local_shell_call',
  'function_call',
  'function_call_output',
  'custom_tool_call',
  'custom_tool_call_output',
  'web_search_call',
  'image_generation_call',
  'tool_search_call',
  'tool_search_output',
  'compaction',
  'context_compaction',
  'agent_message',
  'additional_tools',
  'configuration_update',
  'other',
]);

const EVENT_MSGS: ReadonlySet<string> = new Set([
  'token_count',
  'task_started',
  'turn_started',
  'task_complete',
  'turn_complete',
  'turn_aborted',
  'thread_rolled_back',
  'thread_goal_updated',
  'thread_settings_applied',
  'user_message',
  'agent_message',
  'agent_reasoning',
  'agent_reasoning_raw_content',
  'patch_apply_end',
  'mcp_tool_call_end',
  'web_search_end',
  'image_generation_end',
  'context_compacted',
  'entered_review_mode',
  'exited_review_mode',
]);

const TOOL_CALLS: ReadonlySet<string> = new Set(['function_call', 'custom_tool_call']);
const TOOL_OUTPUTS: ReadonlySet<string> = new Set(['function_call_output', 'custom_tool_call_output']);
const TURN_ENDS: ReadonlySet<string> = new Set(['task_complete', 'turn_complete']);

/** The model a request is counted under before any `turn_context` named one (a reading resumed mid-file). */
export const CODEX_UNKNOWN_MODEL = 'unknown';

/** A line kept for what it says: a known type with what its use needs. */
type Line =
  | { type: 'session_meta'; ts: number; payload: Json }
  | { type: 'turn_context'; model: string }
  | { type: 'tool_call'; ts: number; callId: string; name: string; input: Json }
  | { type: 'tool_output'; ts: number; callId: string }
  | { type: 'token_count'; ts: number; payload: Json }
  | { type: 'turn_end'; ts: number }
  | { type: 'other' };

const count = (v: unknown): number => {
  const n = num(v);
  return n !== undefined && n > 0 ? Math.floor(n) : 0;
};

function timeOf(v: unknown): number | undefined {
  const s = str(v);
  if (!s) return undefined;
  const ms = Date.parse(s);
  return Number.isFinite(ms) && ms >= 0 ? ms : undefined;
}

/** `function_call.arguments` is a JSON text; a value of another shape gives no fields. */
function argumentsOf(v: unknown): Json {
  if (typeof v !== 'string') return obj(v);
  try {
    return obj(JSON.parse(v));
  } catch {
    return {};
  }
}

interface Tokens {
  input: number;
  cached: number;
  cacheWrite: number;
  output: number;
  total: number;
}

function tokensOf(v: unknown): Tokens | undefined {
  const t = obj(v);
  if (Object.keys(t).length === 0) return undefined;
  return {
    input: count(t.input_tokens),
    cached: count(t.cached_input_tokens),
    cacheWrite: count(t.cache_write_input_tokens),
    output: count(t.output_tokens),
    total: count(t.total_tokens),
  };
}

const FIELDS = ['input', 'cached', 'cacheWrite', 'output', 'total'] as const;
/** A record that counts no token: the same cumulative record written again (a limits update). */
const isZero = (t: Tokens) => t.input === 0 && t.cached === 0 && t.cacheWrite === 0 && t.output === 0;

function minus(a: Tokens, b: Tokens): Tokens {
  return {
    input: a.input - b.input,
    cached: a.cached - b.cached,
    cacheWrite: a.cacheWrite - b.cacheWrite,
    output: a.output - b.output,
    total: a.total - b.total,
  };
}

/** The two limit windows Codex names, under the names the rest of Seyir reads (`five_hour`, `seven_day`). */
function windowKind(slot: 'primary' | 'secondary', minutes: number | undefined): string {
  if (minutes === 300) return 'five_hour';
  if (minutes === 10_080) return 'seven_day';
  return slot;
}

function rateLimitsOf(v: unknown): RateLimit[] {
  const limits = obj(v);
  const out: RateLimit[] = [];
  for (const slot of ['primary', 'secondary'] as const) {
    const w = obj(limits[slot]);
    const used = num(w.used_percent);
    if (used === undefined || used < 0) continue;
    const resets = num(w.resets_at);
    out.push({
      kind: windowKind(slot, num(w.window_minutes)),
      // As Codex gives it: it can pass 100 (decision 0032 item 2).
      usedPct: used,
      ...(resets !== undefined && resets >= 0 ? { resetsAt: Math.round(resets * 1000) } : {}),
    });
  }
  return out;
}

/**
 * What both readers share, so that they count lines alike and name a request alike: the line
 * classification, the model in effect and the last cumulative usage record.
 */
class RolloutCore {
  readonly stats: TranscriptStats = { lines: 0, recognized: 0, invalid: 0, incomplete: 0, unknownTypes: {} };
  model: string | undefined;
  private last: Tokens | undefined;
  private readonly sessionId: string;

  constructor(sessionId: string) {
    this.sessionId = sessionId;
  }

  private unknown(key: string): undefined {
    this.stats.unknownTypes[key] = (this.stats.unknownTypes[key] ?? 0) + 1;
    return undefined;
  }

  private incomplete(): undefined {
    this.stats.incomplete++;
    return undefined;
  }

  /** One line: counted, and returned when it says something; undefined for a blank line. */
  take(line: string): Line | undefined {
    const text = line.trim();
    if (text === '') return undefined;
    this.stats.lines++;
    let parsed: unknown;
    try {
      parsed = JSON.parse(text);
    } catch {
      this.stats.invalid++;
      return undefined;
    }
    const o = obj(parsed);
    const type = str(o.type);
    if (!type || !KNOWN_TYPES.has(type)) return this.unknown(type ?? '(none)');
    const payload = obj(o.payload);
    const ts = timeOf(o.timestamp);
    const kept = this.classify(type, str(payload.type), ts, payload);
    if (kept === undefined) return undefined;
    this.stats.recognized++;
    return kept;
  }

  private classify(type: string, sub: string | undefined, ts: number | undefined, payload: Json): Line | undefined {
    switch (type) {
      case 'session_meta':
        return ts === undefined ? this.incomplete() : { type, ts, payload };
      case 'turn_context': {
        const model = str(payload.model);
        if (!model) return this.incomplete();
        this.model = model;
        return { type, model };
      }
      case 'response_item': {
        if (!sub || !RESPONSE_ITEMS.has(sub)) return this.unknown(`response_item:${sub ?? '(none)'}`);
        const callId = str(payload.call_id);
        if (TOOL_CALLS.has(sub)) {
          const name = str(payload.name);
          if (ts === undefined || !callId || !name) return this.incomplete();
          const input = sub === 'function_call' ? argumentsOf(payload.arguments) : { input: payload.input };
          return { type: 'tool_call', ts, callId, name, input };
        }
        if (TOOL_OUTPUTS.has(sub)) {
          return ts === undefined || !callId ? this.incomplete() : { type: 'tool_output', ts, callId };
        }
        return { type: 'other' };
      }
      case 'event_msg': {
        if (!sub || !EVENT_MSGS.has(sub)) return this.unknown(`event_msg:${sub ?? '(none)'}`);
        if (sub === 'token_count') {
          // `info` and `rate_limits` may each be null; an `info` without its cumulative record is a new shape.
          const info = payload.info;
          const shaped = info === null || info === undefined || tokensOf(obj(info).total_token_usage) !== undefined;
          return ts === undefined || !shaped ? this.incomplete() : { type: 'token_count', ts, payload };
        }
        if (TURN_ENDS.has(sub)) return ts === undefined ? this.incomplete() : { type: 'turn_end', ts };
        return { type: 'other' };
      }
      default:
        return { type: 'other' };
    }
  }

  private common() {
    return { sessionId: this.sessionId, agent: 'codex' as const, channel: 'transcript' as const };
  }

  /** The request and the snapshot a `token_count` record gives, in that order. */
  usage(ts: number, payload: Json): TranscriptEvent[] {
    const out: TranscriptEvent[] = [];
    const info = obj(payload.info);
    const total = tokensOf(info.total_token_usage);
    if (total) {
      const prev = this.last;
      this.last = total;
      let request: Tokens | undefined;
      if (prev === undefined) request = tokensOf(info.last_token_usage);
      else {
        const diff = minus(total, prev);
        request = FIELDS.some((f) => diff[f] < 0) ? tokensOf(info.last_token_usage) : diff;
      }
      if (request && !isZero(request)) {
        out.push({
          ts,
          draft: {
            ...this.common(),
            kind: 'usage.request',
            requestId: `total-${total.total}-${ts}`,
            model: this.model ?? CODEX_UNKNOWN_MODEL,
            inputTokens: Math.max(0, request.input - request.cached - request.cacheWrite),
            outputTokens: request.output,
            cacheReadTokens: request.cached,
            cacheWriteTokens: request.cacheWrite,
          },
        });
      }
    }
    const window = num(info.model_context_window);
    const contextWindow = window !== undefined && Number.isInteger(window) && window > 0 ? window : undefined;
    const rateLimits = rateLimitsOf(payload.rate_limits);
    if (contextWindow !== undefined || rateLimits.length > 0) {
      out.push({
        ts,
        draft: {
          ...this.common(),
          kind: 'usage.snapshot',
          ...(contextWindow !== undefined ? { contextWindow } : {}),
          rateLimits,
        },
      });
    }
    return out;
  }

  statsCopy(): TranscriptStats {
    return { ...this.stats, unknownTypes: { ...this.stats.unknownTypes } };
  }
}

export interface CodexRolloutOptions {
  /** The session id from the file name. */
  sessionId: string;
  transcriptPath?: string;
  /** Reading resumes inside a file already imported: its session has started. */
  continued?: boolean;
}

/** History import (docs/06 §5): the session, its tool calls, turns and usage, in file order. */
export class CodexRolloutParser implements LineParser {
  private readonly core: RolloutCore;
  private readonly events: TranscriptEvent[] = [];
  private readonly calls = new Map<string, { name: string; ts: number }>();
  private readonly finished = new Set<string>();
  private started: boolean;
  private readonly opts: CodexRolloutOptions;

  constructor(opts: CodexRolloutOptions) {
    this.opts = opts;
    this.core = new RolloutCore(opts.sessionId);
    this.started = opts.continued === true;
  }

  private common() {
    return { sessionId: this.opts.sessionId, agent: 'codex' as const, channel: 'transcript' as const };
  }

  private emit(ts: number, draft: Draft): void {
    this.events.push({ ts, draft });
  }

  /** The session starts at its `session_meta` line, or at the first line that says something. */
  private start(ts: number, cwd: string | undefined): void {
    if (this.started) return;
    this.started = true;
    this.emit(ts, {
      ...this.common(),
      kind: 'session.started',
      source: 'import',
      cwd: cwd ?? '',
      ...(this.opts.transcriptPath ? { transcriptPath: this.opts.transcriptPath } : {}),
    });
  }

  push(line: string): void {
    const l = this.core.take(line);
    if (!l) return;
    switch (l.type) {
      case 'session_meta':
        this.start(l.ts, str(l.payload.cwd));
        return;
      case 'tool_call': {
        if (this.calls.has(l.callId)) return;
        this.start(l.ts, undefined);
        this.calls.set(l.callId, { name: l.name, ts: l.ts });
        this.emit(l.ts, {
          ...this.common(),
          kind: 'tool.started',
          toolUseId: l.callId,
          tool: l.name,
          ...codexToolStartFields(l.name, l.input),
        });
        return;
      }
      case 'tool_output': {
        if (this.finished.has(l.callId)) return;
        this.start(l.ts, undefined);
        this.finished.add(l.callId);
        const call = this.calls.get(l.callId);
        this.emit(l.ts, {
          ...this.common(),
          kind: 'tool.finished',
          toolUseId: l.callId,
          tool: call?.name ?? 'unknown',
          // The output is not read: a session file tells no failure the hooks would not.
          ok: true,
          interrupted: false,
          ...(call && l.ts >= call.ts ? { durationMs: l.ts - call.ts } : {}),
        });
        return;
      }
      case 'token_count': {
        const usage = this.core.usage(l.ts, l.payload);
        if (usage.length > 0) this.start(l.ts, undefined);
        this.events.push(...usage);
        return;
      }
      case 'turn_end':
        this.start(l.ts, undefined);
        this.emit(l.ts, { ...this.common(), kind: 'turn.completed', backgroundTasks: 0 });
        return;
      default:
        return;
    }
  }

  finish(): { events: TranscriptEvent[]; stats: TranscriptStats } {
    return { events: [...this.events], stats: this.core.statsCopy() };
  }
}

/**
 * The live tail of a session file (decision 0032 item 1): only `session_meta`, `turn_context` and
 * `token_count` lines are used, for the model and the usage; every other line is counted and dropped.
 * Fed from the file's start, it learns the model before the first request.
 */
export class CodexLiveReader implements LiveReader {
  private readonly core: RolloutCore;

  constructor(sessionId: string) {
    this.core = new RolloutCore(sessionId);
  }

  push(line: string): TranscriptEvent[] {
    const l = this.core.take(line);
    return l?.type === 'token_count' ? this.core.usage(l.ts, l.payload) : [];
  }

  stats(): TranscriptStats {
    return this.core.statsCopy();
  }
}
