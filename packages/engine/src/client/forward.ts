// The hook forwarder's way to the engine (decision 0032 items 6, 7 and annex 3). An agent with
// command hooks (Codex, Gemini) runs `<cli> hook <kind>` on every event and waits for it, so this
// file loads as little as it can: no zod, no catalogs, no adapters. It finds the engine through
// the lock and the token file, streams the hook body to `/ingest/<kind>/hooks` on 127.0.0.1 and
// gives up when its time is up. It never writes to standard output or standard error and never
// throws: whatever happens, the caller exits 0.
import http from 'node:http';
import { resolveHome } from '../home.ts';
import { liveEngineLock } from '../runtime/lock.ts';
import { readToken } from './token.ts';

/** The whole run, from the process start: the agent waits for the hook (docs/16 §2). */
export const FORWARD_BUDGET_MS = 300;
/** A hook body larger than this is cut; the receiver keeps the fields of a cut body (docs/04 §10). */
export const FORWARD_MAX_BYTES = 16 * 1024 * 1024;
/** An agent kind as the route names it; anything else is never sent. */
const KIND = /^[a-z][a-z0-9-]{0,31}$/;

export interface ForwardTarget {
  port: number;
  token: string;
}

/** The running engine of this home, or undefined when there is none. */
export function forwardTarget(
  env: Readonly<Record<string, string | undefined>>,
  home: string,
): ForwardTarget | undefined {
  try {
    const dir = resolveHome(env, home);
    // A maintenance lock names no engine: the hook body and the token go nowhere while it is held.
    const lock = liveEngineLock(dir);
    if (!lock) return undefined;
    const token = readToken(dir);
    return token ? { port: lock.port, token } : undefined;
  } catch {
    return undefined;
  }
}

type Input = AsyncIterable<Uint8Array | string>;

/** Reads the input to its end without keeping it: the agent's write must not fail on a closed pipe. */
async function drain(input: Input, signal: AbortSignal): Promise<void> {
  try {
    for await (const _ of input) if (signal.aborted) return;
  } catch {
    // A broken input is the agent's business, not ours.
  }
}

function send(kind: string, input: Input, target: ForwardTarget, signal: AbortSignal): Promise<void> {
  return new Promise<void>((resolve) => {
    let done = false;
    const finish = () => {
      if (done) return;
      done = true;
      resolve();
    };
    const req = http.request({
      host: '127.0.0.1',
      port: target.port,
      method: 'POST',
      path: `/ingest/${kind}/hooks`,
      headers: { authorization: `Bearer ${target.token}`, 'content-type': 'application/json' },
      signal,
    });
    req.on('response', (res) => {
      res.resume();
      res.on('end', finish);
      res.on('error', finish);
    });
    req.on('error', finish);
    req.on('close', finish);
    void (async () => {
      let sent = 0;
      try {
        for await (const chunk of input) {
          if (signal.aborted) break;
          const bytes = typeof chunk === 'string' ? Buffer.from(chunk, 'utf8') : chunk;
          if (sent >= FORWARD_MAX_BYTES) continue;
          const room = FORWARD_MAX_BYTES - sent;
          const part = bytes.length > room ? bytes.subarray(0, room) : bytes;
          sent += part.length;
          if (!req.write(part)) await new Promise<void>((r) => req.once('drain', () => r()));
        }
      } catch {
        // The input broke: send what came.
      }
      req.end();
    })();
  });
}

/**
 * Hands one hook body to the engine. Resolves when the engine answered, when `budgetMs` ran out,
 * or when anything failed; with no engine, or a kind that is not one, it only drains the input.
 */
export async function forwardHook(
  kind: string | undefined,
  input: Input,
  target: ForwardTarget | undefined,
  budgetMs: number,
): Promise<void> {
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), Math.max(0, budgetMs));
  try {
    const work =
      kind !== undefined && KIND.test(kind) && target
        ? send(kind, input, target, ctl.signal)
        : drain(input, ctl.signal);
    const timeUp = new Promise<void>((resolve) =>
      ctl.signal.addEventListener('abort', () => resolve(), { once: true }),
    );
    await Promise.race([work, timeUp]);
  } catch {
    // Never reaches the agent.
  } finally {
    clearTimeout(timer);
    ctl.abort();
  }
}
