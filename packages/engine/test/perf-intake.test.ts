// group: PRF-ALIM
// Intake under load (docs/05 §7, docs/04 §6.1): 200 hooks a second for 60 seconds through the
// real receiver, pipeline, SQLite store, session tracker and live stream. Nothing may be lost,
// 95% of events must be stored and published within 50 ms of the request, and a session update
// must reach a stream client within 200 ms of the hook (the sentence on screen comes with the
// workshop in A3). The duration can be shortened for a quick local run with PRF_ALIM_SECONDS;
// run with --silent=false to see the measured values (one JSON line);
// the gate runs the full minute. The measured values are printed for the gate report.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { claudeCodePricing } from '@seyir/adapters';
import { StreamServerMessage } from '@seyir/core';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { WebSocket } from 'ws';
import { FormatGuard } from '../src/health/guard.ts';
import { SystemClock, UlidSource } from '../src/ids.ts';
import { Pipeline } from '../src/pipeline/pipeline.ts';
import { createApp, type Listening, listen } from '../src/server/app.ts';
import { StreamHub } from '../src/server/stream.ts';
import { SessionTracker } from '../src/sessions/tracker.ts';
import { SqliteStore } from '../src/store/sqlite-store.ts';

const RATE = 200;
const SECONDS = Number(process.env.PRF_ALIM_SECONDS ?? 60);
const SESSIONS = 4;
const TOKEN = 'prf-alim-test-token-0123456789abcdef';
/** One hook in this many is followed on the stream; prime to SESSIONS, so every session is sampled. */
const SAMPLE_EVERY = 21;

let tmp: string;
let store: SqliteStore;
let pipeline: Pipeline;
let tracker: SessionTracker;
let hub: StreamHub;
let server: Listening;

beforeAll(async () => {
  tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'prf-alim-'));
  const clock = new SystemClock();
  store = SqliteStore.open(path.join(tmp, 'perf.db'), { clock });
  pipeline = new Pipeline({ store, clock, ids: new UlidSource(clock) });
  tracker = new SessionTracker({ store, clock, pricing: claudeCodePricing });
  tracker.attach(pipeline);
  let port = 0;
  // The format guard reads every hook as it does in the engine (runtime/engine.ts).
  const guard = new FormatGuard({ clock });
  server = await listen(createApp({ token: TOKEN, port: () => port, pipeline, guard }).fetch, 0);
  port = server.port;
  hub = new StreamHub({ token: TOKEN, port: () => port, store, tracker, clock });
  hub.attach(server.server);
});

afterAll(async () => {
  hub.close();
  await server.close();
  tracker.dispose();
  store.close();
  fs.rmSync(tmp, { recursive: true, force: true });
});

const sessionId = (i: number) => `prf-session-${i % SESSIONS}`;

/** Hook i: each session alternates PreToolUse and PostToolUse of one Read after another. */
function hook(i: number): { body: Record<string, unknown>; key: string } {
  const session = sessionId(i);
  const n = Math.floor(i / SESSIONS);
  const pair = Math.floor(n / 2);
  const toolUseId = `toolu_prf_${i % SESSIONS}_${pair}`;
  const pre = n % 2 === 0;
  const file = `/Users/demo/shop/src/file-${pair % 50}.ts`;
  return {
    key: `${pre ? 'tool.started' : 'tool.finished'}|${toolUseId}`,
    body: {
      session_id: session,
      transcript_path: `/Users/demo/.claude/projects/-Users-demo-shop/${session}.jsonl`,
      cwd: '/Users/demo/shop',
      permission_mode: 'default',
      hook_event_name: pre ? 'PreToolUse' : 'PostToolUse',
      tool_name: 'Read',
      tool_input: { file_path: file },
      tool_use_id: toolUseId,
      ...(pre ? {} : { tool_response: { type: 'text', file: { filePath: file, numLines: 40 } }, duration_ms: 12 }),
    },
  };
}

function p95(values: number[]): number {
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.max(0, Math.ceil(sorted.length * 0.95) - 1)] ?? Number.NaN;
}

const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

describe('[PRF-ALIM] intake under load', () => {
  it(
    `${RATE} hooks a second for ${SECONDS} s: nothing lost, p95 under 50 ms, stream under 200 ms`,
    async () => {
      // A stream client following every project.
      const ws = new WebSocket(`ws://127.0.0.1:${server.port}/api/v1/stream`);
      await new Promise<void>((resolve, reject) => {
        ws.once('open', () => resolve());
        ws.once('error', reject);
      });
      const pending = new Map<string, number[]>();
      const streamLatency: number[] = [];
      let subscribed = false;
      ws.on('message', (raw) => {
        const msg = StreamServerMessage.parse(JSON.parse(String(raw)));
        if (msg.type === 'subscribed') subscribed = true;
        if (msg.type !== 'session.updated') return;
        const now = Date.now();
        const waiting = pending.get(msg.session.id) ?? [];
        const left = waiting.filter((sentAt) => {
          if (msg.session.lastEventAt < sentAt) return true;
          streamLatency.push(now - sentAt);
          return false;
        });
        pending.set(msg.session.id, left);
      });
      ws.send(JSON.stringify({ type: 'auth', token: TOKEN }));
      ws.send(JSON.stringify({ type: 'subscribe' }));
      for (let i = 0; i < 100 && !subscribed; i++) await sleep(10);
      expect(subscribed).toBe(true);

      const sentAt = new Map<string, number>();
      const processing: number[] = [];
      const off = pipeline.subscribe(({ event }) => {
        if (event.kind !== 'tool.started' && event.kind !== 'tool.finished') return;
        const t = sentAt.get(`${event.kind}|${event.toolUseId}`);
        if (t !== undefined) processing.push(performance.now() - t);
      });

      const total = RATE * SECONDS;
      const statuses: number[] = [];
      const requests: Promise<void>[] = [];
      const start = performance.now();
      for (let i = 0; i < total; i++) {
        const wait = start + (i * 1000) / RATE - performance.now();
        if (wait > 1) await sleep(wait);
        const h = hook(i);
        if (i % SAMPLE_EVERY === 0) {
          const list = pending.get(sessionId(i)) ?? [];
          list.push(Date.now());
          pending.set(sessionId(i), list);
        }
        sentAt.set(h.key, performance.now());
        requests.push(
          fetch(`http://127.0.0.1:${server.port}/ingest/claude-code/hooks`, {
            method: 'POST',
            headers: { authorization: `Bearer ${TOKEN}`, 'content-type': 'application/json' },
            body: JSON.stringify(h.body),
          }).then(async (r) => {
            statuses.push(r.status);
            await r.body?.cancel();
          }),
        );
      }
      await Promise.all(requests);
      const elapsed = (performance.now() - start) / 1000;
      await pipeline.idle();
      // Let the last debounce and stream slot pass.
      for (let i = 0; i < 100 && [...pending.values()].some((l) => l.length > 0); i++) await sleep(10);
      off();
      ws.close();

      const stats = pipeline.stats();
      const result = {
        group: 'PRF-ALIM',
        rate: RATE,
        seconds: SECONDS,
        sent: total,
        achievedRate: Math.round(total / elapsed),
        stored: store.countEvents(),
        dropped: stats.dropped,
        compacted: stats.compacted,
        processingP95Ms: Math.round(p95(processing) * 10) / 10,
        processingMaxMs: Math.round(Math.max(...processing) * 10) / 10,
        streamSamples: streamLatency.length,
        streamP95Ms: p95(streamLatency),
        streamMaxMs: Math.max(...streamLatency),
      };
      console.log(JSON.stringify(result));
      // The gate copies the measurement into its report (tools/gate.ts).
      const metrics = process.env.GATE_METRICS_FILE;
      if (metrics) fs.appendFileSync(metrics, `${JSON.stringify(result)}\n`);

      expect(statuses.filter((s) => s !== 204)).toEqual([]);
      expect(result.stored).toBe(total);
      expect(stats).toMatchObject({ dropped: 0, compacted: 0, invalid: 0, storeErrors: 0, listenerErrors: 0 });
      expect(processing).toHaveLength(total);
      expect(result.processingP95Ms).toBeLessThan(50);
      expect([...pending.values()].flat()).toEqual([]);
      expect(result.streamSamples).toBe(Math.ceil(total / SAMPLE_EVERY));
      expect(result.streamP95Ms).toBeLessThan(200);
      // The sender kept up: within 5% of the target rate.
      expect(result.achievedRate).toBeGreaterThanOrEqual(RATE * 0.95);
    },
    (SECONDS + 60) * 1000,
  );
});
