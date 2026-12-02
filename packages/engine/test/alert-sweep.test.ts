// group: ENT-AKIS
// The engine's sweep and the time rules of docs/09 §8 (T9, A3 audit): a running engine with a
// short sweep and a clock the test moves. A permission wait is said again, without sound, once
// five minutes have passed; a working session that says nothing for five minutes turns silent and
// raises U-10; a turn longer than a minute raises U-02 and a shorter one does not. The thresholds
// are written here as numbers from the docs, not read from the code.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { FixedClock } from '@seyir/core';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { WebSocket } from 'ws';
import { type RunningEngine, startEngine } from '../src/runtime/engine.ts';

const T0 = 1_795_176_000_000;
/** docs/09 §8, U-01: "5 dakikada bir yinele". */
const REPEAT_MS = 300_000;
/** docs/07 §2: a working session with no events for 5 minutes (and no tool running) is silent. */
const SILENT_MS = 300_000;
/** docs/09 §8, U-02: "tur 60 saniyeden uzun sürdü". */
const LONG_TURN_MS = 60_000;
/** The sweep runs this often here; a few sweeps pass in every wait below. */
const SWEEP_MS = 20;
const CWD = '/Users/demo/shop';

interface Raised {
  type: 'alert.raised';
  alert: { rule: string; level: string; sessionId: string };
  notify: string;
}

let tmp: string;
let clock: FixedClock;
let engine: RunningEngine;
let ws: WebSocket | undefined;
const messages: unknown[] = [];

beforeEach(async () => {
  tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'supurme-'));
  clock = new FixedClock(T0);
  messages.length = 0;
  engine = await startEngine({
    home: path.join(tmp, 'home'),
    env: { CLAUDE_CONFIG_DIR: path.join(tmp, 'agent') },
    userHome: path.join(tmp, 'user'),
    port: 0,
    version: '0.0.0-test',
    clock,
    sweepMs: SWEEP_MS,
    stopDelayMs: 0,
  });
  const socket = new WebSocket(`ws://127.0.0.1:${engine.port}/api/v1/stream`);
  ws = socket;
  socket.on('message', (data) => messages.push(JSON.parse(String(data))));
  await new Promise<void>((resolve, reject) => {
    socket.on('error', reject);
    socket.on('open', () => {
      socket.send(JSON.stringify({ type: 'auth', token: engine.token }));
      socket.send(JSON.stringify({ type: 'subscribe', lang: 'tr', voice: 'simple' }));
      resolve();
    });
  });
  await until(() => messages.some((m) => (m as { type: string }).type === 'subscribed'));
});

afterEach(async () => {
  ws?.close();
  await engine.stop();
  fs.rmSync(tmp, { recursive: true, force: true });
});

async function until(ok: () => boolean): Promise<void> {
  for (let i = 0; i < 150; i++) {
    if (ok()) return;
    await new Promise((r) => setTimeout(r, SWEEP_MS));
  }
  throw new Error('not reached in 3 s');
}

/** Lets several sweeps run at the current clock. */
const sweeps = () => new Promise((r) => setTimeout(r, SWEEP_MS * 8));

async function hook(sessionId: string, body: Record<string, unknown>): Promise<void> {
  const res = await fetch(`http://127.0.0.1:${engine.port}/ingest/claude-code/hooks`, {
    method: 'POST',
    headers: { authorization: `Bearer ${engine.token}`, 'content-type': 'application/json' },
    body: JSON.stringify({ session_id: sessionId, cwd: CWD, ...body }),
  });
  expect(res.status).toBe(204);
}

const raised = (rule: string, sessionId: string): Raised[] =>
  messages.filter(
    (m): m is Raised =>
      (m as Raised).type === 'alert.raised' &&
      (m as Raised).alert.rule === rule &&
      (m as Raised).alert.sessionId === sessionId,
  );

const prompt = (sid: string) => hook(sid, { hook_event_name: 'UserPromptSubmit', prompt: 'tidy up' });
const start = (sid: string) => hook(sid, { hook_event_name: 'SessionStart', source: 'startup' });

describe('[ENT-AKIS] the sweep and the time rules (docs/09 §8)', () => {
  it('a permission wait is said again without sound after five minutes, not before', async () => {
    await start('wait');
    await prompt('wait');
    await hook('wait', {
      hook_event_name: 'PermissionRequest',
      tool_name: 'Bash',
      tool_input: { command: 'npm publish' },
    });
    await until(() => raised('U-01', 'wait').length === 1);
    expect(raised('U-01', 'wait').map((m) => [m.alert.level, m.notify])).toEqual([['urgent', 'loud']]);

    clock.set(T0 + REPEAT_MS - 1);
    await sweeps();
    expect(raised('U-01', 'wait')).toHaveLength(1);

    clock.set(T0 + REPEAT_MS);
    await until(() => raised('U-01', 'wait').length === 2);
    expect(raised('U-01', 'wait')[1]?.notify).toBe('silent');
    await sweeps();
    expect(raised('U-01', 'wait')).toHaveLength(2);
  });

  it('a working session with nothing for five minutes turns silent and raises U-10', async () => {
    await start('quiet');
    await prompt('quiet');
    clock.set(T0 + SILENT_MS);
    await sweeps();
    expect(raised('U-10', 'quiet')).toEqual([]);

    clock.set(T0 + SILENT_MS + 1);
    await until(() => raised('U-10', 'quiet').length === 1);
    expect(raised('U-10', 'quiet')[0]?.alert.level).toBe('info');
  });

  it('a turn over a minute raises U-02 when it ends; a turn of a minute does not', async () => {
    await start('short');
    await prompt('short');
    clock.set(T0 + LONG_TURN_MS);
    await hook('short', { hook_event_name: 'Stop' });

    clock.set(T0 + 2 * LONG_TURN_MS);
    await start('long');
    await prompt('long');
    clock.set(T0 + 3 * LONG_TURN_MS + 1);
    await hook('long', { hook_event_name: 'Stop' });

    await until(() => raised('U-02', 'long').length === 1);
    expect(raised('U-02', 'long').map((m) => [m.alert.level, m.notify])).toEqual([['attention', 'loud']]);
    await sweeps();
    expect(raised('U-02', 'short')).toEqual([]);
  });
});
