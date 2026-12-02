// The recorded demo (docs/17 §6.4): the same flow `replay` plays, sent into the running engine
// under a fresh session id and starting now. The answer waits for the first line, so the session
// and its project exist when the workshop opens it; the rest plays on in the background.
import { randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { type DemoStarted, parseReplay, type ReplayLine, type SessionSummary } from '@seyir/core';
import { type ReplaySend, replay } from './replay.ts';

export interface DemoOptions {
  /** The recorded flow (`fixtures/replays/alt-ajan-izin.jsonl` in the repository). */
  file: string;
  send: ReplaySend;
  /** Processes what was queued and writes the summaries now. */
  settle: () => void;
  summary: (sessionId: string) => SessionSummary | undefined;
  now: () => number;
  /** 2 plays twice as fast as recorded. */
  speed?: number;
  newId?: () => string;
  onError?: (err: unknown) => void;
}

/** The line with every mention of one session id swapped for another. */
export function withSession(line: ReplayLine, from: string, to: string): ReplayLine {
  return { ...line, body: JSON.parse(JSON.stringify(line.body).split(from).join(to)) as unknown };
}

function sessionOf(line: ReplayLine): string | undefined {
  const body = line.body;
  if (typeof body !== 'object' || body === null || !('session_id' in body)) return undefined;
  return typeof body.session_id === 'string' && body.session_id.length > 0 ? body.session_id : undefined;
}

/** Starts the demo; undefined when the flow is missing, empty or its first line was refused. */
export async function startDemo(opts: DemoOptions): Promise<DemoStarted | undefined> {
  let text: string;
  try {
    text = await readFile(opts.file, 'utf8');
  } catch {
    return undefined;
  }
  const { lines } = parseReplay(text);
  const recorded = lines.map(sessionOf).find((id) => id !== undefined);
  if (recorded === undefined) return undefined;
  const sessionId = (opts.newId ?? randomUUID)();
  const moved = lines.map((l) => withSession(l, recorded, sessionId));

  let firstDone: () => void = () => {};
  const first = new Promise<void>((resolve) => {
    firstDone = resolve;
  });
  const send: ReplaySend = async (line) => {
    try {
      return await opts.send(line);
    } finally {
      firstDone();
    }
  };
  replay(moved, { send, speed: opts.speed ?? 2, startAt: opts.now() }).catch((err: unknown) => {
    firstDone();
    opts.onError?.(err);
  });
  await first;
  opts.settle();
  const s = opts.summary(sessionId);
  return s ? { sessionId, projectId: s.projectId } : undefined;
}
