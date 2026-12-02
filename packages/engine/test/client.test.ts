// group: ENT-API
// The reads the live test CNL-CC makes through the client (tools/live/cnl-cc.test.ts, docs/19 §7):
// the narrator's page, a project's alerts and the limit windows. A running engine is fed the
// recorded permission flow in the live test's steps, as the agent would send it.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseReplay } from '@seyir/core';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { EngineClient } from '../src/client/client.ts';
import { type RunningEngine, startEngine } from '../src/runtime/engine.ts';

const FLOW = fileURLToPath(new URL('../../../fixtures/replays/alt-ajan-izin.jsonl', import.meta.url));
const SESSION = '7d1e2f30-0003-4a5b-8c6d-000000000003';

let tmp: string;
let engine: RunningEngine | undefined;

beforeEach(() => {
  tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'istemci-'));
});

afterEach(async () => {
  await engine?.stop();
  engine = undefined;
  fs.rmSync(tmp, { recursive: true, force: true });
});

/** Asks until `probe` gives a value: the intake queue works in its own time. */
async function until<T>(probe: () => Promise<T | undefined>): Promise<T> {
  for (const end = Date.now() + 10_000; Date.now() < end; await new Promise((w) => setTimeout(w, 20))) {
    const value = await probe();
    if (value !== undefined) return value;
  }
  throw new Error('never got there');
}

describe('[ENT-API] the client reads what the live test checks', () => {
  it('the narrator page, U-01 while a permission waits, then the windows the status line brought', async () => {
    engine = await startEngine({
      home: path.join(tmp, 'home'),
      env: { CLAUDE_CONFIG_DIR: path.join(tmp, 'agent') },
      userHome: path.join(tmp, 'user'),
      port: 0,
      version: '0.0.0-test',
      sweepMs: 60_000,
      stopDelayMs: 0,
    });
    const e = engine;
    const parsed = parseReplay(fs.readFileSync(FLOW, 'utf8'));
    expect(parsed.invalid).toEqual([]);
    const send = async (from: number, to: number) => {
      for (const l of parsed.lines.slice(from, to)) {
        const r = await fetch(`http://127.0.0.1:${e.port}${l.endpoint}`, {
          method: 'POST',
          headers: { authorization: `Bearer ${e.token}`, 'content-type': l.contentType ?? 'application/json' },
          body: JSON.stringify(l.body),
        });
        await r.body?.cancel();
        expect([l.endpoint, r.status < 300]).toEqual([l.endpoint, true]);
      }
    };
    const client = new EngineClient({ port: e.port, token: e.token });
    const opened = Date.now();

    // Step 2: the prompt and its tool calls (lines 0–12), every call finished.
    await send(0, 13);
    const lines = await until(async () => {
      const r = await client.feed(SESSION, 'tr');
      const all = r.ok ? r.data.items.flatMap((t) => t.lines) : [];
      return all.length > 0 && all.every((l) => l.open === 0) ? all : undefined;
    });
    expect(lines.every((l) => l.key.length > 0)).toBe(true);

    // Step 3: the permission request (lines 13–15); U-01 opens on the wait.
    await send(13, 16);
    const waiting = await until(async () => {
      const s = await client.session(SESSION);
      return s.ok && s.data.state === 'waiting-permission' ? s.data : undefined;
    });
    const alert = await until(async () => {
      const r = await client.alerts(waiting.projectId);
      return r.ok ? r.data.items.find((a) => a.rule === 'U-01' && a.sessionId === SESSION) : undefined;
    });
    expect(alert).toMatchObject({ level: 'urgent', projectId: waiting.projectId });

    // Step 4: the turn ends; the status line after it carries the two windows (21% and 34%).
    await send(16, parsed.lines.length);
    const windows = await until(async () => {
      const r = await client.limits();
      const fresh = r.ok ? r.data.windows.filter((w) => w.source === 'statusline') : [];
      return fresh.length === 2 ? fresh : undefined;
    });
    expect(
      windows
        .map((w) => ({ kind: w.kind, usedPct: w.usedPct, resetsAt: w.resetsAt, agent: w.agent }))
        .sort((a, b) => (a.kind < b.kind ? -1 : 1)),
    ).toEqual([
      { kind: 'five_hour', usedPct: 21, resetsAt: 1_795_190_400_000, agent: 'claude-code' },
      { kind: 'seven_day', usedPct: 34, resetsAt: 1_795_622_400_000, agent: 'claude-code' },
    ]);
    // The reading is stamped when it arrives: the live test keeps only readings after setup.
    for (const w of windows) expect(w.measuredAt).toBeGreaterThanOrEqual(opened);
    // An unknown project has no alerts to give.
    expect((await client.alerts('nope')).status).toBe(404);
  });
});
