// group: BRM-KULLANIM, ENT-API
// The budget brake as the running engine wires it (docs/15 §3, decision 0031 items 1, 3, 7 and 10; T4 of the
// A11 gate). Nothing here is a fake: the engine runs in a temporary home on a free port, the guard hooks are
// written into the agent's settings file of a temporary agent folder as decision 0031 item 3 describes them,
// the thresholds go through the settings route, usage comes in on the telemetry route, and the prompt guard
// hook answers from the engine's own budget service. If the engine stopped handing that service to the guard
// routes, the hook would answer 204 and this file would fail. Every token sum is worked out by hand.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { CLAUDE_CODE_GUARD_PROMPT_PATH, CLAUDE_CODE_GUARD_TOOL_PATH } from '@seyir/adapters';
import {
  BudgetStatus,
  brand,
  envVar,
  FixedClock,
  GUARD_HOOK_TIMEOUT_S,
  GUARD_MATCHER,
  GuardPromptReply,
  SessionSummary,
  Settings,
} from '@seyir/core';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { EngineClient } from '../src/client/client.ts';
import { type RunningEngine, startEngine } from '../src/runtime/engine.ts';

// 2026-11-20T12:00:00Z
const T0 = 1_795_176_000_000;
const OVER = '7c1e9a40-5b2d-4f3a-9e61-00000000a001';
const UNDER = '7c1e9a40-5b2d-4f3a-9e61-00000000a002';

let tmp: string;
let engines: RunningEngine[];

beforeEach(() => {
  tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'kemer-'));
  engines = [];
});

afterEach(async () => {
  for (const e of engines) await e.stop();
  fs.rmSync(tmp, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
});

async function start(): Promise<RunningEngine> {
  const e = await startEngine({
    home: path.join(tmp, 'engine-home'),
    env: { CLAUDE_CONFIG_DIR: path.join(tmp, 'agent') },
    userHome: path.join(tmp, 'user'),
    port: 0,
    version: '0.0.0-test',
    clock: new FixedClock(T0),
    lang: 'en',
    sweepMs: 60_000,
    stopDelayMs: 0,
  });
  engines.push(e);
  return e;
}

async function until(ok: () => Promise<boolean>, what: string): Promise<void> {
  for (let i = 0; i < 250; i++) {
    if (await ok()) return;
    await new Promise((r) => setTimeout(r, 20));
  }
  throw new Error(`not reached in 5 s: ${what}`);
}

function api(e: RunningEngine) {
  const url = (p: string) => `http://127.0.0.1:${e.port}${p}`;
  const auth = { authorization: `Bearer ${e.token}` };
  const send = (method: string, p: string, body: unknown) =>
    fetch(url(p), {
      method,
      headers: { ...auth, 'content-type': 'application/json' },
      body: JSON.stringify(body),
    });
  return {
    get: (p: string) => fetch(url(p), { headers: auth }),
    post: (p: string, body: unknown) => send('POST', p, body),
    patch: (p: string, body: unknown) => send('PATCH', p, body),
  };
}

/**
 * The two guard entries as decision 0031 item 3 has them in the user settings file: `PreToolUse` with
 * the matcher and `UserPromptSubmit`, each an HTTP hook to this engine with the token header and a 3 s
 * timeout, and the token the header names.
 */
function installGuardHooks(e: RunningEngine): void {
  const handler = (route: string) => ({
    type: 'http',
    url: `http://127.0.0.1:${e.port}${route}`,
    timeout: GUARD_HOOK_TIMEOUT_S,
    headers: { Authorization: `Bearer $${envVar.token}` },
    allowedEnvVars: [envVar.token],
  });
  const settings = {
    env: { [envVar.token]: e.token },
    hooks: {
      PreToolUse: [{ matcher: GUARD_MATCHER, hooks: [handler(CLAUDE_CODE_GUARD_TOOL_PATH)] }],
      UserPromptSubmit: [{ hooks: [handler(CLAUDE_CODE_GUARD_PROMPT_PATH)] }],
    },
  };
  fs.mkdirSync(path.join(tmp, 'agent'), { recursive: true });
  fs.writeFileSync(path.join(tmp, 'agent', 'settings.json'), `${JSON.stringify(settings, null, 2)}\n`);
}

interface Tokens {
  input: number;
  output: number;
  cacheRead: number;
  cacheWrite: number;
}

const attr = (key: string, value: string | number) =>
  typeof value === 'number' ? { key, value: { intValue: String(value) } } : { key, value: { stringValue: value } };

/** One `api_request` log record as Claude Code exports it (fixtures/claude-code/2.1.329/otlp/logs.json). */
function apiRequest(sessionId: string, requestId: string, ts: number, t: Tokens) {
  return {
    timeUnixNano: `${ts}000000`,
    observedTimeUnixNano: `${ts}000000`,
    body: { stringValue: 'claude_code.api_request' },
    attributes: [
      attr('event.name', 'api_request'),
      attr('session.id', sessionId),
      attr('model', 'claude-opus-5-5'),
      attr('request_id', requestId),
      attr('query_source', 'main'),
      attr('input_tokens', t.input),
      attr('output_tokens', t.output),
      attr('cache_read_tokens', t.cacheRead),
      attr('cache_creation_tokens', t.cacheWrite),
    ],
  };
}

const exportOf = (records: unknown[]) => ({
  resourceLogs: [
    {
      resource: { attributes: [attr('service.name', 'claude-code')] },
      scopeLogs: [{ scope: { name: 'com.anthropic.claude_code.events' }, logRecords: records }],
    },
  ],
});

/** The session as the API gives it once its usage counts `requests` requests. */
async function sessionWith(e: RunningEngine, sessionId: string, requests: number): Promise<SessionSummary> {
  let last: SessionSummary | undefined;
  await until(async () => {
    const res = await api(e).get(`/api/v1/sessions/${sessionId}`);
    if (res.status !== 200) {
      await res.body?.cancel();
      return false;
    }
    last = SessionSummary.parse(await res.json());
    return last.usage.requests === requests;
  }, `session ${sessionId} with ${requests} requests`);
  if (!last) throw new Error(`no session ${sessionId}`);
  return last;
}

const promptHook = (e: RunningEngine, sessionId: string) =>
  api(e).post(CLAUDE_CODE_GUARD_PROMPT_PATH, {
    session_id: sessionId,
    hook_event_name: 'UserPromptSubmit',
    prompt: 'go on with the next step',
  });

async function budgetOf(e: RunningEngine, sessionId: string): Promise<BudgetStatus> {
  const res = await api(e).get(`/api/v1/budget?session=${sessionId}`);
  expect(res.status).toBe(200);
  return BudgetStatus.parse(await res.json());
}

describe('[BRM-KULLANIM] the budget brake in the running engine (T4)', () => {
  it('a session past a stop threshold gets block on its next prompt; one under it, and a warn threshold, get 204', async () => {
    const e = await start();
    installGuardHooks(e);
    const client = new EngineClient({ port: e.port, token: e.token });
    const guard = await client.guard();
    expect(guard.ok && guard.data.hook).toBe('on');

    // Over: (300 + 200 + 100) + (250 + 120 + 80) = 600 + 450 = 1050 tokens; the cache reads (5000 and
    // 9000) are not counted (docs/07 §4 rule 2). Under: 400 + 100 + 50 = 550; its 50 000 cache reads,
    // were they counted, would put it past every threshold.
    const sent = await api(e).post(
      '/ingest/otlp/v1/logs',
      exportOf([
        apiRequest(OVER, 'req_over_1', T0 - 60_000, { input: 300, output: 200, cacheRead: 5000, cacheWrite: 100 }),
        apiRequest(OVER, 'req_over_2', T0 - 30_000, { input: 250, output: 120, cacheRead: 9000, cacheWrite: 80 }),
        apiRequest(UNDER, 'req_under_1', T0 - 45_000, { input: 400, output: 100, cacheRead: 50_000, cacheWrite: 50 }),
      ]),
    );
    expect(sent.status).toBe(200);
    expect(await sent.json()).toEqual({});
    const over = await sessionWith(e, OVER, 2);
    expect([over.usage.input, over.usage.output, over.usage.cacheWrite]).toEqual([550, 320, 180]);
    const under = await sessionWith(e, UNDER, 1);
    expect([under.usage.input, under.usage.output, under.usage.cacheWrite]).toEqual([400, 100, 50]);

    // No threshold yet: the prompt hook has nothing to stop.
    const before = await promptHook(e, OVER);
    expect(before.status).toBe(204);
    expect(await before.text()).toBe('');

    // A warn threshold both sessions pass, and a stop threshold only one of them passes.
    const thresholds = [
      { id: 'uyari', kind: 'sessionTokens', limit: 500, action: 'warn' },
      { id: 'dur', kind: 'sessionTokens', limit: 1000, action: 'stop' },
    ];
    const set = await api(e).patch('/api/v1/settings', { budget: { thresholds } });
    expect(set.status).toBe(200);
    expect(Settings.parse(await set.json()).budget.thresholds).toEqual(thresholds);

    // 1050 / 500 = 210 %, 1050 / 1000 = 105 %: the stop threshold is used up.
    expect(await budgetOf(e, OVER)).toEqual({
      items: [
        {
          thresholdId: 'uyari',
          kind: 'sessionTokens',
          action: 'warn',
          limit: 500,
          effectiveLimit: 500,
          used: 1050,
          pct: 210,
          sessionId: OVER,
          known: true,
        },
        {
          thresholdId: 'dur',
          kind: 'sessionTokens',
          action: 'stop',
          limit: 1000,
          effectiveLimit: 1000,
          used: 1050,
          pct: 105,
          sessionId: OVER,
          known: true,
        },
      ],
      blocking: true,
    });
    // 550 / 500 = 110 % of the warn threshold (a warning never stops), 550 / 1000 = 55 % of the stop one.
    expect(await budgetOf(e, UNDER)).toEqual({
      items: [
        {
          thresholdId: 'uyari',
          kind: 'sessionTokens',
          action: 'warn',
          limit: 500,
          effectiveLimit: 500,
          used: 550,
          pct: 110,
          sessionId: UNDER,
          known: true,
        },
        {
          thresholdId: 'dur',
          kind: 'sessionTokens',
          action: 'stop',
          limit: 1000,
          effectiveLimit: 1000,
          used: 550,
          pct: 55,
          sessionId: UNDER,
          known: true,
        },
      ],
      blocking: false,
    });

    const blocked = await promptHook(e, OVER);
    expect(blocked.status).toBe(200);
    expect(blocked.headers.get('cache-control')).toBe('no-store');
    const reply = GuardPromptReply.parse(await blocked.json());
    expect(reply.decision).toBe('block');
    // The engine's language (English here), the stop threshold's figures, never the warn one's. Soft, so a
    // wrong reason still lets the checks below run; the test fails all the same.
    expect.soft(reply.reason.startsWith(`${brand.name}: `)).toBe(true);
    expect.soft(reply.reason).toContain('1,050');
    expect.soft(reply.reason).toContain('1,000');
    expect.soft(reply.reason).not.toContain('500');
    // The reason is the engine's own sentence: the secret filter has nothing to hide in it.
    expect.soft(reply.reason).not.toContain('«');

    const free = await promptHook(e, UNDER);
    expect(free.status).toBe(204);
    expect(await free.text()).toBe('');

    // The block is a `guard.blocked` event of the session: rule `budget:<threshold>`, tool `prompt`.
    let recorded: unknown[] = [];
    await until(async () => {
      const page = await client.events(OVER, ['guard.blocked']);
      recorded = page.ok ? page.data.items : [];
      return recorded.length > 0;
    }, 'guard.blocked');
    expect(recorded).toEqual([
      expect.objectContaining({
        kind: 'guard.blocked',
        sessionId: OVER,
        channel: 'hook',
        rule: 'budget:dur',
        tool: 'prompt',
        decision: 'block',
      }),
    ]);
    const quiet = await client.events(UNDER, ['guard.blocked']);
    expect(quiet.ok && quiet.data.items).toEqual([]);

    // "Continue this once": the limit becomes 1000 × (1 + 0.2) = 1200; 1050 / 1200 = 87.5 %, shown as 87.
    const raised = await api(e).post('/api/v1/budget/continue', { sessionId: OVER });
    expect(raised.status).toBe(200);
    const status = BudgetStatus.parse(await raised.json());
    expect(status.blocking).toBe(false);
    expect(status.items.find((i) => i.thresholdId === 'dur')).toMatchObject({
      limit: 1000,
      effectiveLimit: 1200,
      used: 1050,
      pct: 87,
    });
    const after = await promptHook(e, OVER);
    expect(after.status).toBe(204);
    expect(await after.text()).toBe('');
  }, 30_000);
});
