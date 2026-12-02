// group: ENT-ALICI, GUV-YEREL
// The Codex and Gemini receivers inside the engine (A12 gate, test finding 1): a Codex hook names its
// session file and the real live reader turns the file into usage; an event the setup does not install
// is dropped before any file is read; a file with over a fifth unknown lines gives no usage (decision
// 0032 item 1); Gemini's telemetry logs become usage; no request passes without the token. The session
// file is written here by hand, every folder is temporary, and the expected numbers are worked out in
// the comments.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { FixedClock, SeqSource } from '@seyir/core';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { FormatGuard } from '../src/health/guard.ts';
import { LiveFiles } from '../src/live/files.ts';
import { Pipeline } from '../src/pipeline/pipeline.ts';
import { createApp } from '../src/server/app.ts';
import { SqliteStore } from '../src/store/index.ts';

const T0 = 1_795_176_000_000;
const PORT = 47_320;
const TOKEN = 'k'.repeat(43);
const SID = '019ab3c4-0000-7000-8000-00000000abcd';
const FIXTURES = new URL('../../../fixtures/', import.meta.url);

let home: string;
let codexHome: string;
let file: string;
let store: SqliteStore;
let pipeline: Pipeline;
let guard: FormatGuard;
let live: LiveFiles;
let app: ReturnType<typeof createApp>;

beforeEach(() => {
  // The real path: on Windows the temp folder may come as a short (8.3) name, which the live reader
  // refuses because its real path differs (a possible link).
  home = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'ingest-agents-')));
  codexHome = path.join(home, '.codex');
  const day = path.join(codexHome, 'sessions', '2026', '11', '22');
  fs.mkdirSync(day, { recursive: true });
  file = path.join(day, `rollout-2026-11-22T10-15-03-${SID}.jsonl`);
  const clock = new FixedClock(T0);
  store = SqliteStore.open(':memory:', { clock });
  pipeline = new Pipeline({ store, clock, ids: new SeqSource('E') });
  guard = new FormatGuard({ clock });
  live = new LiveFiles({
    submit: (items) => pipeline.submit(items),
    env: { env: { CODEX_HOME: codexHome }, home, platform: process.platform },
    schedule: () => () => {},
    onLines: (agent, lines, recognized) => guard.noteLines('transcript', lines, recognized, agent),
    usable: (agent) => !guard.isLow('transcript', agent),
  });
  app = createApp({ token: TOKEN, port: () => PORT, pipeline, guard, hookSeen: (a, p) => live.seen(a, p) });
});

afterEach(async () => {
  live.close();
  await pipeline.idle();
  store.close();
  fs.rmSync(home, { recursive: true, force: true });
});

function post(route: string, body: unknown, auth = true): Promise<Response> {
  return Promise.resolve(
    app.fetch(
      new Request(`http://127.0.0.1:${PORT}${route}`, {
        method: 'POST',
        headers: {
          host: `127.0.0.1:${PORT}`,
          'content-type': 'application/json',
          ...(auth ? { authorization: `Bearer ${TOKEN}` } : {}),
        },
        body: typeof body === 'string' ? body : JSON.stringify(body),
      }),
    ),
  );
}

const settle = async () => {
  await live.idle();
  await pipeline.idle();
};

const usage = (sessionId: string) =>
  store
    .events({ sessionId })
    .flatMap((e) =>
      e.kind === 'usage.request'
        ? [[e.agent, e.channel, e.model, e.inputTokens, e.outputTokens, e.cacheReadTokens, e.cacheWriteTokens]]
        : [],
    );

const hook = (event: string, extra: Record<string, unknown> = {}) => ({
  session_id: SID,
  transcript_path: file,
  cwd: path.join(home, 'shop'),
  hook_event_name: event,
  model: 'gpt-5-codex',
  ...extra,
});

/** A session file of four lines: its start, the model, two cumulative usage records. */
const ROLLOUT = [
  {
    timestamp: '2026-11-22T10:15:03.120Z',
    type: 'session_meta',
    payload: { id: SID, timestamp: '2026-11-22T10:15:03.100Z' },
  },
  { timestamp: '2026-11-22T10:15:05.000Z', type: 'turn_context', payload: { turn_id: 't-1', model: 'gpt-5-codex' } },
  {
    timestamp: '2026-11-22T10:15:31.500Z',
    type: 'event_msg',
    payload: {
      type: 'token_count',
      info: {
        total_token_usage: {
          input_tokens: 30000,
          cached_input_tokens: 20000,
          output_tokens: 1000,
          total_tokens: 31000,
        },
        last_token_usage: { input_tokens: 12020, cached_input_tokens: 11520, output_tokens: 410, total_tokens: 12430 },
        model_context_window: 258400,
      },
      rate_limits: null,
    },
  },
  {
    timestamp: '2026-11-22T10:15:41.500Z',
    type: 'event_msg',
    payload: {
      type: 'token_count',
      info: {
        total_token_usage: {
          input_tokens: 45000,
          cached_input_tokens: 32000,
          cache_write_input_tokens: 200,
          output_tokens: 1600,
          total_tokens: 46600,
        },
        last_token_usage: { input_tokens: 15000, cached_input_tokens: 12000, output_tokens: 600, total_tokens: 15600 },
        model_context_window: 258400,
      },
      rate_limits: null,
    },
  },
]
  .map((l) => JSON.stringify(l))
  .join('\n');

describe('[ENT-ALICI] a Codex hook leads the engine to its session file', () => {
  it('SessionStart: the hook answers 204, and the file gives two requests with the numbers worked out by hand', async () => {
    fs.writeFileSync(file, `${ROLLOUT}\n`);
    const res = await post('/ingest/codex/hooks', hook('SessionStart', { source: 'startup' }));
    expect(res.status).toBe(204);
    expect(await res.text()).toBe('');
    await settle();
    expect(usage(SID)).toEqual([
      // The first record takes `last_token_usage`: 12020 in, 11520 of it cached, 410 out.
      ['codex', 'transcript', 'gpt-5-codex', 12020 - 11520, 410, 11520, 0],
      // The second minus the first: in 15000, cached 12000, written 200, out 600; 15000-12000-200 = 2800.
      ['codex', 'transcript', 'gpt-5-codex', 2800, 600, 12000, 200],
    ]);
    expect(store.events({ sessionId: SID }).some((e) => e.kind === 'session.started' && e.agent === 'codex')).toBe(
      true,
    );
    expect(guard.report()).toContainEqual(
      expect.objectContaining({ channel: 'transcript', agent: 'codex', received: 4, recognized: 4, low: false }),
    );
  });

  it('an event the setup does not install is dropped: no event, the file not read', async () => {
    fs.writeFileSync(file, `${ROLLOUT}\n`);
    const res = await post('/ingest/codex/hooks', hook('UserPromptSubmit', { prompt: 'never-stored prompt' }));
    expect(res.status).toBe(204);
    await settle();
    expect(app.stats.unmapped).toBe(1);
    expect(live.stats.lines).toBe(0);
    expect(store.events({ sessionId: SID })).toEqual([]);
    expect(JSON.stringify(store.events())).not.toContain('never-stored');
  });

  it('a path outside the session folders is not read, though the hook itself is taken', async () => {
    const outside = path.join(home, 'elsewhere.jsonl');
    fs.writeFileSync(outside, `${ROLLOUT}\n`);
    await post('/ingest/codex/hooks', { ...hook('SessionStart'), transcript_path: outside });
    await settle();
    expect(live.stats.refused).toBe(1);
    expect(usage(SID)).toEqual([]);
    expect(store.events({ sessionId: SID }).map((e) => e.kind)).toContain('session.started');
  });

  it('the hand-built file of the fixtures, 22 of 28 lines known, is over a fifth unknown: its usage stays unknown', async () => {
    const sample = new URL(
      'codex/0.171.0/home/sessions/2026/11/22/rollout-2026-11-22T10-15-03-019ab3c4-0000-7000-8000-000000000001.jsonl',
      FIXTURES,
    );
    fs.copyFileSync(sample, file);
    await post('/ingest/codex/hooks', hook('SessionStart'));
    await settle();
    expect(usage(SID)).toEqual([]);
    expect(guard.isLow('transcript', 'codex')).toBe(true);
    expect(guard.report()).toContainEqual(
      expect.objectContaining({ channel: 'transcript', agent: 'codex', received: 28, recognized: 22, low: true }),
    );
  });
});

describe('[ENT-ALICI] Gemini telemetry logs become usage', () => {
  it('the logs answer 200 with an empty object; two API responses become two requests; metrics and traces store nothing', async () => {
    const logs = fs.readFileSync(new URL('gemini-cli/0.70.0/otlp-logs.json', FIXTURES), 'utf8');
    const res = await post('/ingest/gemini-cli/otlp/v1/logs', logs);
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({});
    for (const signal of ['metrics', 'traces']) {
      const other = await post(`/ingest/gemini-cli/otlp/v1/${signal}`, { resourceMetrics: [] });
      expect(other.status, signal).toBe(200);
    }
    await settle();
    expect(usage('8f2c1a7e-1111-4222-8333-944455556666')).toEqual([
      // 15230 in with 12000 of it cached; out 420 plus 310 of thoughts.
      ['gemini-cli', 'otel', 'gemini-2.5-pro', 15230 - 12000, 420 + 310, 12000, 0],
    ]);
    expect(usage('1a2b3c4d-2222-4333-8444-955566667777')).toEqual([
      // 1000 in with 200 of it cached; 50 out.
      ['gemini-cli', 'otel', 'gemini-2.5-flash', 1000 - 200, 50, 200, 0],
    ]);
    expect(store.events().every((e) => e.kind === 'usage.request')).toBe(true);
  });
});

describe('[GUV-YEREL] the new receivers want the token too', () => {
  it.each([
    '/ingest/codex/hooks',
    '/ingest/gemini-cli/hooks',
    '/ingest/gemini-cli/otlp/v1/logs',
    '/ingest/gemini-cli/otlp/v1/metrics',
    '/ingest/gemini-cli/otlp/v1/traces',
  ])('%s without the token is 401 and stores nothing', async (route) => {
    fs.writeFileSync(file, `${ROLLOUT}\n`);
    const res = await post(route, route.includes('hooks') ? hook('SessionStart') : {}, false);
    expect(res.status).toBe(401);
    await settle();
    expect(store.events()).toEqual([]);
    expect(live.stats.lines).toBe(0);
  });
});
