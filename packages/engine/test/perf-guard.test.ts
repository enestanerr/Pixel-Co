// group: ENT-ALICI
// The guard hooks never hold the agent (docs/15 §1, decision 0031 item 4): an answer later than
// `GUARD_ANSWER_MS` gives the empty `204` well inside the hook's own 3 s, for the tool hook, the
// prompt hook and the mod's question alike, and a busy engine answering many calls at once stays
// inside the 3 s for every one of them. Timing tests, so they run in the `perf` project.
import fs from 'node:fs';
import { request } from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { performance } from 'node:perf_hooks';
import { GUARD_ANSWER_MS, SeqSource } from '@seyir/core';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { patchSettings } from '../src/findings/settings.ts';
import type { PromptBrake } from '../src/guard/ports.ts';
import { engineGuard } from '../src/guard/service.ts';
import { SystemClock } from '../src/ids.ts';
import { Pipeline } from '../src/pipeline/pipeline.ts';
import type { GuardAnswers, GuardRoutesDeps } from '../src/server/guard.ts';
import { createApp, type Listening, listen } from '../src/server/index.ts';
import { SessionTracker } from '../src/sessions/tracker.ts';
import { SqliteStore } from '../src/store/index.ts';

const TOKEN = 'p'.repeat(64);
// docs/15 §2.1: the guard hooks are written with a 3 s timeout, so an answer must come within 3000 ms.
const LIMIT_MS = 3000;
const TOOL = '/guard/claude-code/pre-tool-use';
const PROMPT = '/guard/claude-code/user-prompt-submit';
const CALLS = 200;

let tmp: string;
let proj: string;
let store: SqliteStore;
let pipeline: Pipeline;
let tracker: SessionTracker;
let open: Listening[];
let late: Array<() => void>;

beforeEach(() => {
  tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'perf-guard-'));
  proj = path.join(tmp, 'shop');
  fs.mkdirSync(path.join(proj, '.git'), { recursive: true });
  const clock = new SystemClock();
  store = SqliteStore.open(path.join(tmp, 'perf.db'), { clock });
  pipeline = new Pipeline({ store, clock, ids: new SeqSource('E') });
  tracker = new SessionTracker({ store, clock, pricing: () => undefined });
  tracker.attach(pipeline);
  open = [];
  late = [];
});

afterEach(async () => {
  for (const finish of late) finish();
  for (const s of open) await s.close();
  await pipeline.idle();
  tracker.dispose();
  store.close();
  fs.rmSync(tmp, { recursive: true, force: true });
});

async function serve(belt: GuardRoutesDeps): Promise<number> {
  let at = 0;
  const s = await listen(createApp({ token: TOKEN, port: () => at, pipeline, belt }).fetch, 0);
  at = s.port;
  open.push(s);
  return at;
}

function post(port: number, p: string, body: string): Promise<{ status: number; text: string; ms: number }> {
  const start = performance.now();
  return new Promise((resolve, reject) => {
    const req = request(
      {
        host: '127.0.0.1',
        port,
        path: p,
        method: 'POST',
        headers: {
          host: `127.0.0.1:${port}`,
          authorization: `Bearer ${TOKEN}`,
          'content-type': 'application/json',
        },
      },
      (res) => {
        const chunks: Buffer[] = [];
        res.on('data', (c: Buffer) => chunks.push(c));
        res.on('end', () =>
          resolve({
            status: res.statusCode ?? 0,
            text: Buffer.concat(chunks).toString('utf8'),
            ms: performance.now() - start,
          }),
        );
      },
    );
    req.on('error', reject);
    req.end(body);
  });
}

const bash = (command: string, session = 'sess-perf') =>
  JSON.stringify({
    session_id: session,
    cwd: proj,
    hook_event_name: 'PreToolUse',
    tool_name: 'Bash',
    tool_input: { command },
  });
const prompt = () =>
  JSON.stringify({ session_id: 'sess-perf', cwd: proj, hook_event_name: 'UserPromptSubmit', prompt: 'x' });

/** A promise that settles only when the test ends: the engine is stuck on it. */
function stuck<T>(value: T): Promise<T> {
  return new Promise((resolve) => late.push(() => resolve(value)));
}

describe('[ENT-ALICI] a slow or busy engine never holds the agent', () => {
  it('a late answer gives the empty 204 after the answer time and well inside the hook’s 3 s', async () => {
    const real = engineGuard({
      store,
      tracker,
      clock: new SystemClock(),
      submit: (draft) => pipeline.submit({ draft }),
      hook: () => 'on',
      userHome: path.join(tmp, 'home'),
    });
    const slow: GuardAnswers = {
      toolReply: (call, lang) => stuck(real.toolReply(call, lang)),
      promptReply: () => stuck({ decision: 'block' as const, reason: 'Used up.' }),
      modReply: (req, lang) => stuck(real.modReply(req, lang)),
      allow: (b) => real.allow(b),
      state: () => real.state(),
    };
    const brake: PromptBrake = { check: () => ({ block: true, thresholdId: 'day', reason: 'Used up.' }) };
    patchSettings(store, { guard: { levels: { 'E-01': 'stop' } } });
    const port = await serve({ guard: slow, brake, lang: () => 'en' });

    const [tool, promptReply, mod] = await Promise.all([
      post(port, TOOL, bash('rm -rf node_modules')),
      post(port, PROMPT, prompt()),
      post(port, '/api/v1/mod/guard', JSON.stringify({ sessionId: 'sess-perf', tool: 'Bash', command: 'rm -rf x' })),
    ]);
    for (const r of [tool, promptReply]) {
      expect(r.status).toBe(204);
      expect(r.text).toBe('');
    }
    expect(mod.status).toBe(200);
    expect(JSON.parse(mod.text)).toEqual({});
    for (const r of [tool, promptReply, mod]) {
      // A timer never fires early; 50 ms covers the rounding of the clock that measures it.
      expect(r.ms).toBeGreaterThanOrEqual(GUARD_ANSWER_MS - 50);
      expect(r.ms).toBeLessThan(LIMIT_MS);
    }
  });

  it(`${CALLS} calls at once to the real engine: each is answered (ask or 204) within 3 s`, async () => {
    patchSettings(store, { guard: { levels: { 'E-01': 'ask' } } });
    const guard = engineGuard({
      store,
      tracker,
      clock: new SystemClock(),
      submit: (draft) => pipeline.submit({ draft }),
      hook: () => 'on',
      userHome: path.join(tmp, 'home'),
    });
    const port = await serve({ guard, lang: () => 'en' });
    const replies = await Promise.all(
      Array.from({ length: CALLS }, (_, i) =>
        post(port, TOOL, bash(i % 2 === 0 ? `rm -rf build-${i}` : `npm test -- ${i}`, `sess-${i % 7}`)),
      ),
    );
    const statuses = replies.map((r, i) => [i % 2 === 0 ? 'rm' : 'npm', r.status]);
    expect(statuses).toEqual(Array.from({ length: CALLS }, (_, i) => (i % 2 === 0 ? ['rm', 200] : ['npm', 204])));
    const slowest = Math.max(...replies.map((r) => r.ms));
    expect(slowest).toBeLessThan(LIMIT_MS);
    for (const r of replies) if (r.status === 200) expect(r.text).toContain('"permissionDecision":"ask"');
  });

  it('a 16 MB write to .env is still judged (ask) within 3 s', async () => {
    patchSettings(store, { guard: { levels: { 'E-06': 'ask' } } });
    const guard = engineGuard({
      store,
      tracker,
      clock: new SystemClock(),
      submit: (draft) => pipeline.submit({ draft }),
      hook: () => 'on',
      userHome: path.join(tmp, 'home'),
    });
    const port = await serve({ guard, lang: () => 'en' });
    const body = JSON.stringify({
      session_id: 'sess-perf',
      cwd: proj,
      hook_event_name: 'PreToolUse',
      tool_name: 'Write',
      tool_input: { content: 'x'.repeat(16 * 1024 * 1024), file_path: path.join(proj, '.env') },
    });
    const r = await post(port, TOOL, body);
    expect(r.status).toBe(200);
    expect(r.text).toContain('"permissionDecision":"ask"');
    expect(r.ms).toBeLessThan(LIMIT_MS);
  });
});
