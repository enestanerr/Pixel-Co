// Claude Code session log (transcript JSONL) -> events, for history import (docs/06 §5).
// The format is internal and changes between versions, so the parser is line by line and
// tolerant: a line that is not JSON, has an unknown `type` or lacks what we look for yields
// nothing and only lowers the recognition rate. It reads only: session id and time of each
// line; `message.usage` and `message.model` of assistant messages; `tool_use` blocks
// (`id`, `name`, `input`) and `tool_result` blocks (`tool_use_id`, `is_error`); the length
// of user messages; and `cwd`, which a session needs to find its project (decision 0004).
// Field names as observed in November 2026; not guaranteed.
import type { Draft } from '@seyir/core';
import { arr, type Json, num, obj, str } from '../json.ts';
import { toolStartFields } from './hook-map.ts';

export interface TranscriptEvent {
  draft: Draft;
  ts: number;
}

export interface TranscriptStats {
  /** Non-empty lines seen. */
  lines: number;
  /** Lines of a known type that carried what that type needs. */
  recognized: number;
  /** Lines that were not JSON. */
  invalid: number;
  /** Known types missing the fields we need (session id, time, message). */
  incomplete: number;
  unknownTypes: Record<string, number>;
}

export interface TranscriptOptions {
  /** Session id from the file name, used when a line carries none. */
  sessionId?: string;
  /** Set for `<session>/subagents/agent-<id>.jsonl` files. */
  agentId?: string;
  transcriptPath?: string;
  /** Reading resumes inside a file already imported: its session or subagent has started. */
  continued?: boolean;
}

const KNOWN_TYPES = new Set(['user', 'assistant', 'system', 'summary', 'file-history-snapshot']);

interface UsageAcc {
  ts: number;
  sessionId: string;
  agentId: string | undefined;
  model: string;
  requestId: string | undefined;
  inputTokens: number;
  outputTokens: number;
  cacheReadTokens: number;
  cacheWriteTokens: number;
  cacheWrite1hTokens: number;
}

const count = (v: unknown): number => {
  const n = num(v);
  return n !== undefined && n > 0 ? Math.floor(n) : 0;
};

function timeOf(v: unknown): number | undefined {
  const s = str(v);
  if (!s) return undefined;
  const ms = Date.parse(s);
  return Number.isFinite(ms) ? ms : undefined;
}

export class TranscriptParser {
  private readonly opts: TranscriptOptions;
  private readonly events: TranscriptEvent[] = [];
  private readonly started = new Set<string>();
  private readonly toolNames = new Map<string, { name: string; ts: number }>();
  private readonly finished = new Set<string>();
  private readonly usage = new Map<string, UsageAcc>();
  private readonly stats: TranscriptStats = { lines: 0, recognized: 0, invalid: 0, incomplete: 0, unknownTypes: {} };

  constructor(opts: TranscriptOptions = {}) {
    this.opts = opts;
  }

  push(line: string): void {
    const text = line.trim();
    if (text === '') return;
    this.stats.lines++;
    let parsed: unknown;
    try {
      parsed = JSON.parse(text);
    } catch {
      this.stats.invalid++;
      return;
    }
    const o = obj(parsed);
    const type = str(o.type);
    if (!type || !KNOWN_TYPES.has(type)) {
      const key = type ?? '(none)';
      this.stats.unknownTypes[key] = (this.stats.unknownTypes[key] ?? 0) + 1;
      return;
    }
    if (type !== 'user' && type !== 'assistant') {
      this.stats.recognized++;
      return;
    }
    const ts = timeOf(o.timestamp);
    const sessionId = str(o.sessionId) ?? this.opts.sessionId;
    const message = o.message;
    if (ts === undefined || !sessionId || !message || typeof message !== 'object') {
      this.stats.incomplete++;
      return;
    }
    this.stats.recognized++;
    const agentId = this.opts.agentId ?? (o.isSidechain === true ? str(o.agentId) : undefined);
    this.start(sessionId, agentId, ts, o);
    if (type === 'user') this.user(sessionId, agentId, ts, o, obj(message));
    else this.assistant(sessionId, agentId, ts, o, obj(message));
  }

  finish(): { events: TranscriptEvent[]; stats: TranscriptStats } {
    const events = [...this.events];
    for (const u of this.usage.values()) {
      events.push({
        ts: u.ts,
        draft: {
          ...this.common(u.sessionId, u.agentId),
          kind: 'usage.request',
          model: u.model,
          inputTokens: u.inputTokens,
          outputTokens: u.outputTokens,
          cacheReadTokens: u.cacheReadTokens,
          cacheWriteTokens: u.cacheWriteTokens,
          // The log tells how long each cache write is kept; the hour-long ones cost more (docs/07 §5).
          ...(u.cacheWrite1hTokens > 0
            ? { cacheWrite1hTokens: Math.min(u.cacheWrite1hTokens, u.cacheWriteTokens) }
            : {}),
          querySource: u.agentId ? 'subagent' : 'main',
          ...(u.requestId ? { requestId: u.requestId } : {}),
        },
      });
    }
    return { events, stats: { ...this.stats, unknownTypes: { ...this.stats.unknownTypes } } };
  }

  private common(sessionId: string, agentId: string | undefined) {
    return {
      sessionId,
      agent: 'claude-code' as const,
      channel: 'transcript' as const,
      ...(agentId ? { agentId } : {}),
    };
  }

  private emit(ts: number, draft: Draft): void {
    this.events.push({ ts, draft });
  }

  /** The first line of a session starts it; a subagent file starts the subagent instead. */
  private start(sessionId: string, agentId: string | undefined, ts: number, o: Json): void {
    const key = this.opts.agentId ? `${sessionId}|${this.opts.agentId}` : sessionId;
    if (this.started.has(key)) return;
    this.started.add(key);
    if (this.opts.continued) return;
    if (this.opts.agentId) {
      this.emit(ts, { ...this.common(sessionId, agentId), kind: 'subagent.started', subagentId: this.opts.agentId });
      return;
    }
    const model = str(obj(o.message).model);
    this.emit(ts, {
      ...this.common(sessionId, undefined),
      kind: 'session.started',
      source: 'import',
      cwd: str(o.cwd) ?? '',
      ...(model && model !== '<synthetic>' ? { model } : {}),
      ...(this.opts.transcriptPath ? { transcriptPath: this.opts.transcriptPath } : {}),
    });
  }

  private user(sessionId: string, agentId: string | undefined, ts: number, o: Json, message: Json): void {
    const common = this.common(sessionId, agentId);
    const content = message.content;
    // Inside a subagent the "user" is the parent agent, and meta lines are not typed by anyone.
    const human = !agentId && o.isMeta !== true;
    if (typeof content === 'string') {
      if (human) this.emit(ts, { ...common, kind: 'prompt.submitted', length: content.length, preview: '' });
      return;
    }
    let textLength = 0;
    let results = 0;
    for (const block of arr(content)) {
      const b = obj(block);
      const type = str(b.type);
      if (type === 'text') textLength += (str(b.text) ?? '').length;
      if (type !== 'tool_result') continue;
      results++;
      const toolUseId = str(b.tool_use_id);
      if (!toolUseId || this.finished.has(toolUseId)) continue;
      this.finished.add(toolUseId);
      const call = this.toolNames.get(toolUseId);
      this.emit(ts, {
        ...common,
        kind: 'tool.finished',
        toolUseId,
        tool: call?.name ?? 'unknown',
        ok: b.is_error !== true,
        interrupted: false,
        ...(call && ts >= call.ts ? { durationMs: ts - call.ts } : {}),
      });
    }
    if (results === 0 && textLength > 0 && human) {
      this.emit(ts, { ...common, kind: 'prompt.submitted', length: textLength, preview: '' });
    }
  }

  private assistant(sessionId: string, agentId: string | undefined, ts: number, o: Json, message: Json): void {
    const common = this.common(sessionId, agentId);
    for (const block of arr(message.content)) {
      const b = obj(block);
      if (str(b.type) !== 'tool_use') continue;
      const toolUseId = str(b.id);
      if (!toolUseId || this.toolNames.has(toolUseId)) continue;
      const tool = str(b.name) ?? 'unknown';
      this.toolNames.set(toolUseId, { name: tool, ts });
      this.emit(ts, { ...common, kind: 'tool.started', toolUseId, tool, ...toolStartFields(tool, obj(b.input)) });
    }
    // One API answer can be split over several lines; usage counts once per message id.
    const id = str(message.id);
    const model = str(message.model);
    const usage = obj(message.usage);
    if (!id || !model || model === '<synthetic>' || Object.keys(usage).length === 0) return;
    const acc = this.usage.get(id) ?? {
      ts,
      sessionId,
      agentId,
      model,
      requestId: str(o.requestId),
      inputTokens: 0,
      outputTokens: 0,
      cacheReadTokens: 0,
      cacheWriteTokens: 0,
      cacheWrite1hTokens: 0,
    };
    acc.inputTokens = Math.max(acc.inputTokens, count(usage.input_tokens));
    acc.outputTokens = Math.max(acc.outputTokens, count(usage.output_tokens));
    acc.cacheReadTokens = Math.max(acc.cacheReadTokens, count(usage.cache_read_input_tokens));
    acc.cacheWriteTokens = Math.max(acc.cacheWriteTokens, count(usage.cache_creation_input_tokens));
    acc.cacheWrite1hTokens = Math.max(
      acc.cacheWrite1hTokens,
      count(obj(usage.cache_creation).ephemeral_1h_input_tokens),
    );
    acc.requestId ??= str(o.requestId);
    this.usage.set(id, acc);
  }
}

/** Recognised share of lines, or undefined when there were none. */
export function recognitionRate(stats: Pick<TranscriptStats, 'lines' | 'recognized'>): number | undefined {
  return stats.lines === 0 ? undefined : stats.recognized / stats.lines;
}

/** Where Claude Code keeps its settings and transcripts: `CLAUDE_CONFIG_DIR`, else `~/.claude`. */
export function claudeCodeConfigDir(env: Readonly<Record<string, string | undefined>>, home: string): string {
  const fromEnv = env.CLAUDE_CONFIG_DIR;
  return fromEnv && fromEnv.trim() !== '' ? fromEnv : `${home.replace(/[\\/]+$/, '')}/.claude`;
}
