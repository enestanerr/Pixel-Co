// Gemini CLI chat files -> events, for history import (docs/16 §4, decision 0032 item 14).
// The format is the agent's own and is read from its source, not its documentation:
// chatRecordingService.ts and chatRecordingTypes.ts of google-gemini/gemini-cli (main, read on
// 2026-11-22, R-43). A `.jsonl` file is append-only and later lines change earlier ones:
// - a metadata line (`sessionId`, `projectHash`, `startTime`, `lastUpdated`, `kind`);
// - message lines (`id`, `timestamp`, `type`: user, info, error, warning, gemini); a `gemini`
//   message may carry `model`, `tokens` and `toolCalls` (`id`, `name`, `args`, `status`, `timestamp`);
// - `{"$set": {...}}` changes metadata fields;
// - `{"$patch": ...}` changes, removes or reorders messages. Its shape is not documented; an object
//   with an `id` is merged into that message, an object keyed by message ids merges each one (null
//   removes it), a `messages` list replaces the order. Anything else is counted as incomplete;
// - `{"$rewindTo": "<id>"}` removes the messages after that one (decision 0032 item 14).
// So the file is applied line by line and events are made only at the end, from what is left. An
// old `.json` file is one document (`ConversationRecord`, pretty-printed), read whole at the end.
// A message's `content`, `displayContent` and `thoughts`, the call's `result` and the summary are
// never read: only times, ids, the model, token counts, tool names, statuses and paths.
import type { Draft } from '@seyir/core';
import type { LineParser } from '../adapter.ts';
import type { TranscriptStats } from '../claude-code/transcript.ts';
import { arr, type Json, obj, str } from '../json.ts';
import { type GeminiTokenCounts, geminiUsage } from './tokens.ts';
import { geminiToolStartFields } from './tools.ts';

export interface GeminiChatOptions {
  /** Session id from discovery, used when the file names none. */
  sessionId: string;
  /** The project folder from `projects.json`, when it maps the file's folder. */
  cwd?: string;
  transcriptPath?: string;
  /** The session was imported before: its start is not told again. */
  continued?: boolean;
  /** An old `.json` file: one document over many lines. */
  document?: boolean;
}

const MESSAGE_TYPES: ReadonlySet<string> = new Set(['user', 'info', 'error', 'warning', 'gemini']);
/** Metadata fields the parser keeps; the rest (the summary, the scratchpad) is not read. */
const META_FIELDS = ['sessionId', 'startTime', 'kind'] as const;
/** An old document is held as text until the end; past this it is not read. */
const MAX_DOCUMENT = 64 * 1024 * 1024;

/** An id is kept when it is short and has no control character. */
export function idOf(v: unknown): string | undefined {
  const s = str(v);
  if (s === undefined || s.length > 200) return undefined;
  for (let i = 0; i < s.length; i++) if (s.charCodeAt(i) < 32) return undefined;
  return s;
}

function timeOf(v: unknown): number | undefined {
  const s = str(v);
  if (!s) return undefined;
  const ms = Date.parse(s);
  return Number.isFinite(ms) && ms >= 0 ? ms : undefined;
}

interface Call {
  id?: string;
  name: string;
  status?: string;
  ts?: number;
  start: ReturnType<typeof geminiToolStartFields>;
}

interface Message {
  id: string;
  type: string;
  ts: number;
  model?: string;
  tokens?: GeminiTokenCounts;
  calls?: Call[];
}

function callOf(v: unknown): Call {
  const c = obj(v);
  const name = str(c.name) ?? 'unknown';
  const id = idOf(c.id);
  const status = str(c.status);
  const ts = timeOf(c.timestamp);
  return {
    name,
    start: geminiToolStartFields(name, obj(c.args)),
    ...(id ? { id } : {}),
    ...(status ? { status } : {}),
    ...(ts !== undefined ? { ts } : {}),
  };
}

/** The fields of a message record the parser keeps, for those the record has. */
function fieldsOf(o: Json): Partial<Message> {
  const out: Partial<Message> = {};
  const type = str(o.type);
  if (type && MESSAGE_TYPES.has(type)) out.type = type;
  const ts = timeOf(o.timestamp);
  if (ts !== undefined) out.ts = ts;
  const model = idOf(o.model);
  if (model) out.model = model;
  if (o.tokens !== undefined) {
    const t = obj(o.tokens);
    out.tokens = {
      input: t.input,
      output: t.output,
      cached: t.cached,
      thoughts: t.thoughts,
      tool: t.tool,
      total: t.total,
    };
  }
  if (Array.isArray(o.toolCalls)) out.calls = o.toolCalls.map(callOf);
  return out;
}

const emptyStats = (): TranscriptStats => ({ lines: 0, recognized: 0, invalid: 0, incomplete: 0, unknownTypes: {} });

export class GeminiChatParser implements LineParser {
  private readonly opts: GeminiChatOptions;
  private readonly meta: Partial<Record<(typeof META_FIELDS)[number], unknown>> = {};
  private metaSeen = false;
  private messages: Message[] = [];
  private stats: TranscriptStats = emptyStats();
  private document = '';
  private tooBig = false;

  constructor(opts: GeminiChatOptions) {
    this.opts = opts;
  }

  push(line: string): void {
    if (this.opts.document) {
      if (this.tooBig) return;
      if (this.document.length + line.length > MAX_DOCUMENT) {
        this.tooBig = true;
        this.document = '';
        return;
      }
      this.document += `${line}\n`;
      return;
    }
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
    this.record(parsed);
  }

  finish(): { events: { draft: Draft; ts: number }[]; stats: TranscriptStats } {
    if (this.opts.document) this.readDocument();
    return { events: this.events(), stats: { ...this.stats, unknownTypes: { ...this.stats.unknownTypes } } };
  }

  private unknown(type: string | undefined): void {
    const key = type ?? '(none)';
    this.stats.unknownTypes[key] = (this.stats.unknownTypes[key] ?? 0) + 1;
  }

  /** One line of a `.jsonl` file (or one part of an old document), already parsed. */
  private record(parsed: unknown): void {
    if (parsed === null || typeof parsed !== 'object' || Array.isArray(parsed)) {
      this.unknown(undefined);
      return;
    }
    const o = parsed as Json;
    let ok: boolean;
    if ('$rewindTo' in o) ok = this.rewind(o.$rewindTo);
    else if ('$set' in o) ok = this.set(o.$set);
    else if ('$patch' in o) ok = this.patch(o.$patch);
    else if (str(o.type) !== undefined && MESSAGE_TYPES.has(str(o.type) ?? '')) ok = this.add(o);
    else if (str(o.type) === undefined && idOf(o.sessionId) !== undefined) ok = this.set(o);
    else {
      this.unknown(str(o.type));
      return;
    }
    if (ok) this.stats.recognized++;
    else this.stats.incomplete++;
  }

  private set(v: unknown): boolean {
    if (v === null || typeof v !== 'object' || Array.isArray(v)) return false;
    const o = v as Json;
    for (const field of META_FIELDS) if (field in o) this.meta[field] = o[field];
    this.metaSeen = true;
    return true;
  }

  private find(id: unknown): number {
    const key = idOf(id);
    return key === undefined ? -1 : this.messages.findIndex((m) => m.id === key);
  }

  /** A new message, or a later record of one already there: the later one wins. */
  private add(o: Json): boolean {
    const id = idOf(o.id);
    const fields = fieldsOf(o);
    if (id === undefined || fields.type === undefined || fields.ts === undefined) return false;
    const message: Message = { id, type: fields.type, ts: fields.ts, ...fields };
    const at = this.find(id);
    if (at >= 0) this.messages[at] = message;
    else this.messages.push(message);
    return true;
  }

  private merge(at: number, o: Json): void {
    const current = this.messages[at];
    if (current) this.messages[at] = { ...current, ...fieldsOf(o), id: current.id };
  }

  private patch(v: unknown): boolean {
    if (Array.isArray(v)) return v.map((x) => this.patch(x)).some(Boolean);
    if (v === null || typeof v !== 'object') return false;
    const o = v as Json;
    if (Array.isArray(o.messages)) return this.reorder(o.messages);
    if (o.id !== undefined) {
      const at = this.find(o.id);
      if (at < 0) return false;
      this.merge(at, o);
      return true;
    }
    let changed = false;
    for (const [id, value] of Object.entries(o)) {
      const at = this.find(id);
      if (at < 0) continue;
      if (value === null) this.messages.splice(at, 1);
      else if (typeof value === 'object' && !Array.isArray(value)) this.merge(at, value as Json);
      else continue;
      changed = true;
    }
    return changed;
  }

  /** A new message list: ids keep the message they name, whole records are read anew. */
  private reorder(list: unknown[]): boolean {
    const next: Message[] = [];
    for (const item of list) {
      const at = this.find(typeof item === 'string' ? item : obj(item).id);
      const current = at >= 0 ? this.messages[at] : undefined;
      if (typeof item === 'string') {
        if (current) next.push(current);
        continue;
      }
      const o = obj(item);
      if (current) {
        next.push({ ...current, ...fieldsOf(o), id: current.id });
        continue;
      }
      const id = idOf(o.id);
      const fields = fieldsOf(o);
      if (id !== undefined && fields.type !== undefined && fields.ts !== undefined) {
        next.push({ id, type: fields.type, ts: fields.ts, ...fields });
      }
    }
    this.messages = next;
    return true;
  }

  /** Back to a message: the ones after it go (decision 0032 item 14). */
  private rewind(v: unknown): boolean {
    const at = this.find(v);
    if (at < 0) return false;
    this.messages = this.messages.slice(0, at + 1);
    return true;
  }

  /** An old `.json` file: the document's metadata, then each message as one record. */
  private readDocument(): void {
    this.stats = emptyStats();
    if (this.tooBig) {
      this.stats.lines = 1;
      this.stats.invalid = 1;
      return;
    }
    if (this.document.trim() === '') return;
    let parsed: unknown;
    try {
      parsed = JSON.parse(this.document);
    } catch {
      this.stats.lines = 1;
      this.stats.invalid = 1;
      return;
    } finally {
      this.document = '';
    }
    const doc = obj(parsed);
    const messages = arr(doc.messages);
    this.stats.lines = 1 + messages.length;
    if (this.set(idOf(doc.sessionId) ? doc : undefined)) this.stats.recognized++;
    else this.stats.incomplete++;
    for (const m of messages) {
      const o = obj(m);
      if (this.add(o)) this.stats.recognized++;
      else if (str(o.type) !== undefined && !MESSAGE_TYPES.has(str(o.type) ?? '')) this.unknown(str(o.type));
      else this.stats.incomplete++;
    }
  }

  private events(): { draft: Draft; ts: number }[] {
    const sessionId = idOf(this.meta.sessionId) ?? this.opts.sessionId;
    const common = { sessionId, agent: 'gemini-cli' as const, channel: 'transcript' as const };
    const out: { draft: Draft; ts: number }[] = [];
    const start = timeOf(this.meta.startTime) ?? this.messages[0]?.ts;
    if (!this.opts.continued && start !== undefined && (this.metaSeen || this.messages.length > 0)) {
      const model = this.messages.find((m) => m.type === 'gemini' && m.model)?.model;
      out.push({
        ts: start,
        draft: {
          ...common,
          kind: 'session.started',
          source: 'import',
          cwd: this.opts.cwd ?? '',
          ...(model ? { model } : {}),
          ...(this.opts.transcriptPath ? { transcriptPath: this.opts.transcriptPath } : {}),
        },
      });
    }
    const querySource = this.meta.kind === 'subagent' ? ('subagent' as const) : ('main' as const);
    const seen = new Set<string>();
    for (const m of this.messages) {
      if (m.type !== 'gemini') continue;
      (m.calls ?? []).forEach((call, i) => {
        const toolUseId = call.id ?? `${m.id}:${i}`;
        if (seen.has(toolUseId)) return;
        seen.add(toolUseId);
        const ts = call.ts ?? m.ts;
        out.push({ ts, draft: { ...common, kind: 'tool.started', toolUseId, tool: call.name, ...call.start } });
        if (call.status === 'success' || call.status === 'error' || call.status === 'cancelled') {
          out.push({
            ts,
            draft: {
              ...common,
              kind: 'tool.finished',
              toolUseId,
              tool: call.name,
              ok: call.status === 'success',
              interrupted: call.status === 'cancelled',
            },
          });
        }
      });
      const usage = m.tokens ? geminiUsage(m.tokens) : undefined;
      if (usage) {
        out.push({
          ts: m.ts,
          draft: {
            ...common,
            kind: 'usage.request',
            requestId: m.id,
            model: m.model ?? 'unknown',
            ...usage,
            cacheWriteTokens: 0,
            querySource,
          },
        });
      }
    }
    return out;
  }
}
