// Gemini CLI's hook bodies carry no tool call id (hooks reference, R-42: `BeforeTool` has
// `tool_name` and `tool_input`, `AfterTool` adds `tool_response`, nothing else names the call).
// The event schema wants one, and the engine drops a second event with the same id as a duplicate.
// This matcher gives each `BeforeTool` a new id and lets the `AfterTool` of the same call close it:
// the key is the session, the tool name and a digest of the input, so two calls running side by
// side with different inputs never mix, and two calls with the same input close oldest first.
//
// It lives in memory only and is bounded: a session keeps at most `maxOpen` open calls (the oldest
// goes first), and at most `maxSessions` sessions are kept (the one heard from longest ago goes).
// The id starts with a per-instance nonce, so ids given after the engine restarts never repeat
// earlier ones; an `AfterTool` whose start was lost then gets an id of its own.
import { createHash, randomBytes } from 'node:crypto';

export interface GeminiToolMatcherOptions {
  /** Start of every id; tests give a fixed one. */
  nonce?: string;
  /** Open calls kept per session (256). */
  maxOpen?: number;
  /** Sessions kept (64). */
  maxSessions?: number;
}

export interface GeminiOpenCall {
  id: string;
  /** The `BeforeTool` body's own time, when it had one. */
  startedAt?: number;
}

export interface GeminiToolMatcher {
  /** A `BeforeTool`: a new id for this call. */
  open(sessionId: string, tool: string, input: unknown, startedAt?: number): string;
  /** An `AfterTool`: the oldest open call with the same key, or a new id when there is none. */
  close(sessionId: string, tool: string, input: unknown): GeminiOpenCall & { matched: boolean };
  /** A `SessionEnd`: the session's open calls are dropped. */
  forget(sessionId: string): void;
  /** Open calls of a session, for tests. */
  openCount(sessionId: string): number;
}

interface Entry extends GeminiOpenCall {
  seq: number;
}

type Session = Map<string, Entry[]>;

const MAX_DEPTH = 64;

/** The input as text with every object's keys sorted, so the same input gives the same text. */
export function stableJson(v: unknown, depth = 0): string {
  if (depth > MAX_DEPTH) return '"…"';
  if (Array.isArray(v)) return `[${v.map((x) => stableJson(x, depth + 1)).join(',')}]`;
  if (v !== null && typeof v === 'object') {
    const o = v as Record<string, unknown>;
    const keys = Object.keys(o).sort();
    return `{${keys.map((k) => `${JSON.stringify(k)}:${stableJson(o[k], depth + 1)}`).join(',')}}`;
  }
  return JSON.stringify(v) ?? 'null';
}

/** Only a digest is kept: the input itself (a file's content, a command) never stays in memory. */
const keyOf = (tool: string, input: unknown): string =>
  `${tool}\u0000${createHash('sha256').update(stableJson(input)).digest('hex').slice(0, 32)}`;

export function createGeminiToolMatcher(opts: GeminiToolMatcherOptions = {}): GeminiToolMatcher {
  const nonce = opts.nonce ?? randomBytes(6).toString('base64url');
  const maxOpen = Math.max(1, opts.maxOpen ?? 256);
  const maxSessions = Math.max(1, opts.maxSessions ?? 64);
  const sessions = new Map<string, Session>();
  let seq = 0;

  const nextId = (): { id: string; seq: number } => {
    seq++;
    return { id: `${nonce}-${seq}`, seq };
  };

  /** The session, moved to the most recent end. */
  const existing = (sessionId: string): Session | undefined => {
    const s = sessions.get(sessionId);
    if (s) {
      sessions.delete(sessionId);
      sessions.set(sessionId, s);
    }
    return s;
  };

  /** The session, made when new; a new one may push the oldest out. */
  const touch = (sessionId: string): Session => {
    const s = existing(sessionId);
    if (s) return s;
    const fresh: Session = new Map();
    sessions.set(sessionId, fresh);
    while (sessions.size > maxSessions) {
      const oldest = sessions.keys().next().value;
      if (oldest === undefined) break;
      sessions.delete(oldest);
    }
    return fresh;
  };

  const count = (s: Session): number => {
    let n = 0;
    for (const list of s.values()) n += list.length;
    return n;
  };

  /** Drops the session's oldest open call. */
  const evictOldest = (s: Session): void => {
    let at: { key: string; seq: number } | undefined;
    for (const [key, list] of s) {
      const first = list[0];
      if (first && (at === undefined || first.seq < at.seq)) at = { key, seq: first.seq };
    }
    if (!at) return;
    const list = s.get(at.key);
    list?.shift();
    if (list && list.length === 0) s.delete(at.key);
  };

  return {
    open(sessionId, tool, input, startedAt) {
      const s = touch(sessionId);
      const key = keyOf(tool, input);
      const { id, seq: n } = nextId();
      const list = s.get(key) ?? [];
      list.push({ id, seq: n, ...(startedAt !== undefined ? { startedAt } : {}) });
      s.set(key, list);
      while (count(s) > maxOpen) evictOldest(s);
      return id;
    },
    close(sessionId, tool, input) {
      const s = existing(sessionId);
      const key = keyOf(tool, input);
      const list = s?.get(key);
      const first = list?.shift();
      if (s && list && list.length === 0) s.delete(key);
      if (first) {
        return {
          id: first.id,
          matched: true,
          ...(first.startedAt !== undefined ? { startedAt: first.startedAt } : {}),
        };
      }
      return { id: nextId().id, matched: false };
    },
    forget(sessionId) {
      sessions.delete(sessionId);
    },
    openCount(sessionId) {
      const s = sessions.get(sessionId);
      return s ? count(s) : 0;
    },
  };
}
