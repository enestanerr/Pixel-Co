// History import from the agents' session files (docs/06 §5, docs/16, decision 0032): discovery per
// adapter, incremental reading and the recognition rate. Append-only JSONL continues from the byte
// where the last import stopped (kept in the `setting` table); only complete lines are read. Two
// other kinds of file come from the adapters (decision 0032 annex 10):
// - a zstd file (Codex's older rollouts) is read whole and once, and not at all when its uncompressed
//   copy was imported; what it holds is capped, so a small file cannot grow without bound in memory;
// - a file read whole each time it changes (Gemini's chats, where a later line can rewind earlier
//   ones) is imported once it has been quiet for 30 minutes; on a later change only the events not
//   sent before are sent, told apart by kind and id (a request's or a tool call's; a session's start
//   once; else the time), since a rewind or a patch can shorten or reorder the list (A12 gate, test
//   finding 4: counting by place lost the messages after a rewind).
// A session the hooks watched is left out when the adapter asks (its tool ids are its own).
import { createHash } from 'node:crypto';
import { open, readFile } from 'node:fs/promises';
import { zstdDecompressSync } from 'node:zlib';
import {
  type AdapterEnv,
  type AgentAdapter,
  claudeCodeAdapter,
  discoverClaudeCodeTranscripts,
  type HistoryFile,
  type HistorySource,
  type LineParser,
  recognitionRate,
  type TranscriptStats,
} from '@seyir/adapters';
import type { AgentKind, Draft } from '@seyir/core';
import type { Pipeline } from '../pipeline/pipeline.ts';
import type { Store } from '../store/store.ts';

export type TranscriptFile = HistoryFile;

/** `<config>/projects/<project>/<session>.jsonl` and `<session>/subagents/agent-<id>.jsonl`. */
export const discoverTranscripts = discoverClaudeCodeTranscripts;

export interface UsageTotal {
  model: string;
  requests: number;
  inputTokens: number;
  outputTokens: number;
  cacheReadTokens: number;
  cacheWriteTokens: number;
}

export interface AgentImport {
  agent: AgentKind;
  files: number;
  lines: number;
  recognized: number;
}

export interface ImportReport {
  files: number;
  /** Files with nothing new since the last import. */
  unchanged: number;
  /** Files read whole that changed in the last 30 minutes: imported once they are quiet. */
  waiting: number;
  /** Files left out: a session the hooks watched, or the compressed copy of a file already imported. */
  skipped: number;
  /** Files that could not be read: a broken or too large compressed file, a file gone or unparsable. */
  unreadable: number;
  lines: number;
  recognized: number;
  /** Recognised share of lines read in this import; undefined when no line was read. */
  rate: number | undefined;
  events: number;
  sessions: string[];
  unknownTypes: Record<string, number>;
  usage: UsageTotal[];
  /** Per agent, in the order the sets came; only agents with files. */
  agents: AgentImport[];
}

interface Progress {
  bytes: number;
  /** Files read whole: the time of the version imported, and how many events it gave. */
  mtimeMs?: number;
  events?: number;
  /** Files read whole: the keys (`eventKey`) of every event sent, rewound ones included. */
  keys?: string[];
}

/** What makes an event of a file read whole the same event at the next read: kind and id, short. */
function eventKey(e: { draft: Draft; ts: number }): string {
  const d = e.draft as { kind: string; sessionId: string; requestId?: unknown; toolUseId?: unknown };
  const id =
    typeof d.requestId === 'string'
      ? d.requestId
      : typeof d.toolUseId === 'string'
        ? d.toolUseId
        : d.kind === 'session.started'
          ? ''
          : String(e.ts);
  return createHash('sha256').update(`${d.kind}\0${d.sessionId}\0${id}`).digest('hex').slice(0, 16);
}

export const IMPORT_PROGRESS_KEY = 'import.transcripts';
/** A file read whole is imported once it has not changed for this long. */
export const WHOLE_QUIET_MS = 30 * 60_000;
/** The most a compressed file may hold once uncompressed. */
export const ZSTD_MAX_BYTES = 512 * 1024 * 1024;
const SLICE = 2_000;
/**
 * How much of a file is turned into text at once. A session file can pass the most a string may hold
 * (about 512 MB): one read as a whole stopped the whole import (Enes's first run, 2026-11-24).
 */
export const READ_WINDOW_BYTES = 16 * 1024 * 1024;

/**
 * Hands the complete lines from `start` to `push` in order, a window at a time, and resolves to the
 * byte offset after the last one. The lines are the ones `text.split('\n')` gives for the text up to
 * that offset, the empty piece after a closing newline included. A last line without a newline is
 * taken only when it is already complete JSON; a line longer than the window is read on to its end.
 */
export async function feedLines(
  file: string,
  start: number,
  push: (line: string) => void,
  window: number = READ_WINDOW_BYTES,
): Promise<number> {
  const handle = await open(file, 'r');
  try {
    const buf = Buffer.alloc(window);
    // `pos` is where `carry` starts: the bytes after the last newline handed over.
    let pos = start;
    let carry = Buffer.alloc(0);
    for (;;) {
      const { bytesRead } = await handle.read(buf, 0, buf.length, pos + carry.length);
      if (bytesRead === 0) break;
      const data = carry.length > 0 ? Buffer.concat([carry, buf.subarray(0, bytesRead)]) : buf.subarray(0, bytesRead);
      const cut = data.lastIndexOf(0x0a) + 1;
      if (cut === 0) {
        carry = Buffer.from(data);
        continue;
      }
      for (const line of data
        .subarray(0, cut - 1)
        .toString('utf8')
        .split('\n'))
        push(line);
      pos += cut;
      carry = Buffer.from(data.subarray(cut));
    }
    if (carry.length > 0) {
      const tail = carry.toString('utf8');
      try {
        JSON.parse(tail);
        push(tail);
        return pos + carry.length;
      } catch {
        // still being written: leave it for the next import
      }
    }
    push('');
    return pos;
  } finally {
    await handle.close();
  }
}

/** One agent's session files and how to read them. */
export interface HistorySet {
  agent: AgentKind;
  history: HistorySource;
  files: readonly HistoryFile[];
}

/**
 * Every adapter's session files. `claudeDir` reads Claude Code's from another folder (`import --dir`);
 * with it the other agents are left out, since the folder names one agent's data.
 */
export function discoverHistory(adapters: readonly AgentAdapter[], env: AdapterEnv, claudeDir?: string): HistorySet[] {
  const out: HistorySet[] = [];
  for (const a of adapters) {
    if (!a.history) continue;
    if (claudeDir !== undefined) {
      if (a.kind === claudeCodeAdapter.kind)
        out.push({ agent: a.kind, history: a.history, files: discoverTranscripts(claudeDir) });
      continue;
    }
    try {
      out.push({ agent: a.kind, history: a.history, files: a.history.discover(env) });
    } catch {
      // an adapter whose folders cannot be read imports nothing; the others still do
    }
  }
  return out;
}

export interface ImportOptions {
  files: readonly TranscriptFile[];
  pipeline: Pipeline;
  store: Store;
}

/** Claude Code's session files alone (the import test and the old callers). */
export function importTranscripts({ files, pipeline, store }: ImportOptions): Promise<ImportReport> {
  const history = claudeCodeAdapter.history;
  const sets = history ? [{ agent: claudeCodeAdapter.kind, history, files }] : [];
  return importHistory({ sets, pipeline, store, now: 0 });
}

export interface HistoryImportOptions {
  sets: readonly HistorySet[];
  pipeline: Pipeline;
  store: Store;
  /** The clock's time, for the quiet rule of files read whole. */
  now: number;
  /** The most a compressed file may hold once uncompressed; a test gives a small one. */
  zstdMaxBytes?: number;
  /** How much of a plain file is turned into text at once; a test gives a small one. */
  readWindowBytes?: number;
}

const stripZst = (p: string): string => (p.endsWith('.zst') ? p.slice(0, -4) : p);

/** Whether the hooks already told this session (a hook event is stored for it). */
function watched(store: Store, sessionId: string): boolean {
  return store.events({ sessionId }).some((e) => e.channel === 'hook');
}

interface Read {
  /** Hands the lines over in order; resolves to the byte offset after the last one. */
  feed: (push: (line: string) => void) => Promise<number>;
  continued: boolean;
  /** Events of an earlier import of this file to leave out by place (files read whole, an import before keys). */
  already: number;
  /** Keys of the events an earlier import of this file sent (files read whole). */
  keys?: ReadonlySet<string>;
}

export async function importHistory({
  sets,
  pipeline,
  store,
  now,
  zstdMaxBytes = ZSTD_MAX_BYTES,
  readWindowBytes = READ_WINDOW_BYTES,
}: HistoryImportOptions): Promise<ImportReport> {
  const progress = { ...((store.getSetting(IMPORT_PROGRESS_KEY) as Record<string, Progress> | undefined) ?? {}) };
  const totals: TranscriptStats = { lines: 0, recognized: 0, invalid: 0, incomplete: 0, unknownTypes: {} };
  const sessions = new Set<string>();
  const usage = new Map<string, UsageTotal>();
  const agents: AgentImport[] = [];
  let events = 0;
  let files = 0;
  let unchanged = 0;
  let waiting = 0;
  let skipped = 0;
  let unreadable = 0;

  const keep = (file: HistoryFile, p: Progress) => {
    progress[file.path] = p;
    store.setSetting(IMPORT_PROGRESS_KEY, progress);
  };

  for (const set of sets) {
    if (set.files.length === 0) continue;
    const mine: AgentImport = { agent: set.agent, files: set.files.length, lines: 0, recognized: 0 };
    agents.push(mine);
    files += set.files.length;
    const plain = new Set(set.files.filter((f) => f.compression === undefined).map((f) => f.path));

    for (const file of set.files) {
      const before = progress[file.path];
      let read: Read;
      if (file.compression === 'zstd') {
        if (before) {
          unchanged++;
          continue;
        }
        const copy = stripZst(file.path);
        if (progress[copy] || plain.has(copy)) {
          skipped++;
          keep(file, { bytes: file.size });
          continue;
        }
        try {
          const text = zstdDecompressSync(await readFile(file.path), { maxOutputLength: zstdMaxBytes }).toString(
            'utf8',
          );
          const lines = text.split('\n');
          read = {
            feed: async (push) => {
              for (const line of lines) push(line);
              return file.size;
            },
            continued: false,
            already: 0,
          };
        } catch {
          unreadable++;
          continue;
        }
      } else if (file.whole) {
        if (before && before.bytes === file.size && before.mtimeMs === file.mtimeMs) {
          unchanged++;
          continue;
        }
        if (now - file.mtimeMs < WHOLE_QUIET_MS) {
          waiting++;
          continue;
        }
        const feed = (push: (line: string) => void) => feedLines(file.path, 0, push, readWindowBytes);
        read = before?.keys
          ? { feed, continued: false, already: 0, keys: new Set(before.keys) }
          : { feed, continued: false, already: before?.events ?? 0 };
      } else {
        const start = (before?.bytes ?? 0) <= file.size ? (before?.bytes ?? 0) : 0;
        if (start === file.size) {
          unchanged++;
          continue;
        }
        read = {
          feed: (push) => feedLines(file.path, start, push, readWindowBytes),
          continued: start > 0,
          already: 0,
        };
      }
      const first = !read.continued && read.already === 0 && (read.keys?.size ?? 0) === 0;
      if (set.history.skipWatched && first && watched(store, file.sessionId)) {
        skipped++;
        keep(file, { bytes: file.size, mtimeMs: file.mtimeMs });
        continue;
      }

      // A file that cannot be read or parsed (gone since discovery, a line past the most a string may
      // hold) is counted and left; the other files are still imported.
      let result: ReturnType<LineParser['finish']>;
      let end: number;
      try {
        const parser = set.history.parser(file, read.continued);
        end = await read.feed((line) => parser.push(line));
        result = parser.finish();
      } catch {
        unreadable++;
        continue;
      }
      totals.lines += result.stats.lines;
      totals.recognized += result.stats.recognized;
      totals.invalid += result.stats.invalid;
      totals.incomplete += result.stats.incomplete;
      mine.lines += result.stats.lines;
      mine.recognized += result.stats.recognized;
      for (const [k, n] of Object.entries(result.stats.unknownTypes)) {
        totals.unknownTypes[k] = (totals.unknownTypes[k] ?? 0) + n;
      }
      const sent = read.keys;
      const fresh = sent ? result.events.filter((e) => !sent.has(eventKey(e))) : result.events.slice(read.already);
      for (const e of fresh) {
        sessions.add(e.draft.sessionId);
        if (e.draft.kind !== 'usage.request') continue;
        const u = usage.get(e.draft.model) ?? {
          model: e.draft.model,
          requests: 0,
          inputTokens: 0,
          outputTokens: 0,
          cacheReadTokens: 0,
          cacheWriteTokens: 0,
        };
        u.requests++;
        u.inputTokens += e.draft.inputTokens;
        u.outputTokens += e.draft.outputTokens;
        u.cacheReadTokens += e.draft.cacheReadTokens;
        u.cacheWriteTokens += e.draft.cacheWriteTokens;
        usage.set(e.draft.model, u);
      }
      // Small slices keep the queue far from its compaction limit (docs/05 §6).
      for (let i = 0; i < fresh.length; i += SLICE) {
        pipeline.submit(fresh.slice(i, i + SLICE));
        await pipeline.idle();
      }
      events += fresh.length;
      if (file.whole) {
        // Every key sent so far: a message rewound away and written again is not sent twice.
        const keys = new Set([...(read.keys ?? []), ...result.events.map(eventKey)]);
        keep(file, { bytes: file.size, mtimeMs: file.mtimeMs, events: result.events.length, keys: [...keys] });
      } else {
        keep(file, { bytes: end });
      }
    }
  }

  return {
    files,
    unchanged,
    waiting,
    skipped,
    unreadable,
    lines: totals.lines,
    recognized: totals.recognized,
    rate: recognitionRate(totals),
    events,
    sessions: [...sessions].sort(),
    unknownTypes: totals.unknownTypes,
    usage: [...usage.values()].sort((a, b) => (a.model < b.model ? -1 : a.model > b.model ? 1 : 0)),
    agents,
  };
}

/** Re-exported for the apps, which may only import the engine and core (docs/04 §3). */
export { ADAPTERS, agentDisplayName, claudeCodeConfigDir, claudeCodeDisplayName } from '@seyir/adapters';
