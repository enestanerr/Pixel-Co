// Replaying a recorded flow into a running engine (docs/19 §6): each body goes, in order, to
// the intake path it was recorded on, after the recorded gap divided by the speed. A line for
// any other path is skipped, so a replay file cannot reach the API.
import { type ReplayLine, replayDelays, retimeLine, withoutAgentVersion } from '@seyir/core';
import type { EngineRef } from '../client/client.ts';
import { INGEST_PATHS } from '../server/ingest.ts';

/** Sends one line; the HTTP status, or undefined when no answer came. */
export type ReplaySend = (line: ReplayLine) => Promise<number | undefined>;

export interface ReplayOptions {
  send: ReplaySend;
  /** 1 plays at recorded speed, 10 ten times faster. */
  speed?: number;
  /**
   * Moves the flow to start at this time, its gaps shrunk by the speed (the command line passes
   * now); left out, lines keep their recorded times.
   */
  startAt?: number;
  sleep?: (ms: number) => Promise<void>;
  /** Called just before a line is sent, with the line as it is sent. */
  before?: (line: ReplayLine, index: number) => void;
}

export interface ReplayReport {
  /** Answered with a 2xx status. */
  sent: number;
  failed: number;
  /** Lines for a path that is not an intake path. */
  skipped: number;
}

const wait = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

/**
 * Gaps shorter than this are added up and waited together. A timer waits at least one clock tick
 * (about 16 ms on Windows), so a wait per line would slow a fast replay down to one line a tick.
 */
export const MIN_WAIT_MS = 16;

export async function replay(lines: readonly ReplayLine[], opts: ReplayOptions): Promise<ReplayReport> {
  const delays = replayDelays(lines, opts.speed ?? 1);
  const sleep = opts.sleep ?? wait;
  const report: ReplayReport = { sent: 0, failed: 0, skipped: 0 };
  const from = lines[0]?.ts ?? 0;
  const move = (l: ReplayLine) =>
    opts.startAt === undefined ? l : retimeLine(l, { from, to: opts.startAt, speed: opts.speed ?? 1 });
  let owed = 0;
  for (const [i, recorded] of lines.entries()) {
    if (!INGEST_PATHS.has(recorded.endpoint)) {
      report.skipped++;
      continue;
    }
    owed += delays[i] ?? 0;
    if (owed >= MIN_WAIT_MS) {
      await sleep(owed);
      owed = 0;
    }
    const line = withoutAgentVersion(move(recorded));
    opts.before?.(line, i);
    const status = await opts.send(line);
    if (status !== undefined && status >= 200 && status < 300) report.sent++;
    else report.failed++;
  }
  return report;
}

/** Sends to the engine on 127.0.0.1 with its token, as the agent's own channels do. */
export function httpSender(ref: Pick<EngineRef, 'port' | 'token'>, timeoutMs = 5000): ReplaySend {
  return async (line) => {
    try {
      const res = await fetch(`http://127.0.0.1:${ref.port}${line.endpoint}`, {
        method: 'POST',
        headers: {
          authorization: `Bearer ${ref.token}`,
          'content-type': line.contentType ?? 'application/json',
        },
        body: JSON.stringify(line.body),
        signal: AbortSignal.timeout(timeoutMs),
      });
      await res.body?.cancel();
      return res.status;
    } catch {
      return undefined;
    }
  };
}
