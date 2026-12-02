// group: ENT-API, ENT-AKIS
// Alert routes and the recorded demo (docs/18 §3, docs/09 §8, docs/17 §6) over the pipeline, the
// tracker and the alert center. Expected alerts are read off the docs/09 §8 table by hand.
import { fileURLToPath } from 'node:url';
import { Alert, type AlertChange, AlertList, DemoStarted, type Draft, FixedClock, SeqSource } from '@seyir/core';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { AlertCenter } from '../src/alerts/center.ts';
import { Pipeline } from '../src/pipeline/pipeline.ts';
import { startDemo } from '../src/replay/demo.ts';
import type { DemoDeps } from '../src/server/alerts.ts';
import { type App, createApp } from '../src/server/app.ts';
import { projectId, resolveProject } from '../src/sessions/project.ts';
import { SessionTracker } from '../src/sessions/tracker.ts';
import { MemoryStore } from '../src/store/index.ts';

const T0 = 1_795_176_000_000;
const S = 1000;
const PORT = 47319;
const TOKEN = 'm'.repeat(43);
const SHOP = projectId('/Users/demo/shop', 'linux');
const FLOW = fileURLToPath(new URL('../../../fixtures/replays/alt-ajan-izin.jsonl', import.meta.url));
const RECORDED = '7d1e2f30-0003-4a5b-8c6d-000000000003';

interface Engine {
  clock: FixedClock;
  store: MemoryStore;
  pipeline: Pipeline;
  tracker: SessionTracker;
  alerts: AlertCenter;
  app: App;
}

function engine(demo?: DemoDeps, schedule?: (run: () => void) => void): Engine {
  const clock = new FixedClock(T0);
  const store = new MemoryStore();
  const pipeline = new Pipeline({ store, clock, ids: new SeqSource('E'), ...(schedule ? { schedule } : {}) });
  const tracker = new SessionTracker({
    store,
    clock,
    pricing: () => undefined,
    resolve: (cwd) => resolveProject(cwd, { exists: () => false, platform: 'linux' }),
    timers: { set: () => 0, clear: () => {} },
  });
  const alerts = new AlertCenter({ tracker, clock });
  alerts.follow();
  tracker.attach(pipeline);
  alerts.attach(pipeline);
  const app = createApp({
    token: TOKEN,
    port: () => PORT,
    pipeline,
    api: { store, tracker },
    alerts: { store, alerts },
    ...(demo ? { demo } : {}),
  });
  return { clock, store, pipeline, tracker, alerts, app };
}

async function call(app: App, method: 'GET' | 'POST', url: string, body?: unknown) {
  const res = await app.fetch(
    new Request(`http://127.0.0.1:${PORT}${url}`, {
      method,
      headers: {
        host: `127.0.0.1:${PORT}`,
        authorization: `Bearer ${TOKEN}`,
        ...(body === undefined ? {} : { 'content-type': 'application/json' }),
      },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    }),
  );
  return { status: res.status, body: (await res.json()) as unknown };
}

describe('[ENT-API] GET /projects/:id/alerts and POST /alerts/:id/dismiss', () => {
  let e: Engine;
  const tasks: Array<() => void> = [];
  const send = (draft: Record<string, unknown>, at: number) => {
    e.clock.set(at);
    e.pipeline.submit({ draft: { sessionId: 's1', agent: 'claude-code', channel: 'hook', ...draft } as Draft, ts: at });
    while (tasks.length > 0) tasks.shift()?.();
    e.tracker.flush();
  };
  beforeEach(() => {
    tasks.length = 0;
    e = engine(undefined, (run) => tasks.push(run));
    send({ kind: 'session.started', source: 'startup', cwd: '/Users/demo/shop' }, T0);
    send({ kind: 'prompt.submitted', length: 5, preview: 'clean' }, T0 + S);
  });

  it('lists the open alerts of a project, most pressing first, and dismisses one', async () => {
    send(
      {
        kind: 'tool.started',
        toolUseId: 't1',
        tool: 'Bash',
        category: 'other',
        target: 'rm -rf dist',
        paths: [],
        shell: true,
      },
      T0 + 2 * S,
    );
    send({ kind: 'permission.requested', tool: 'Bash', target: 'git push --force' }, T0 + 3 * S);
    const listed = await call(e.app, 'GET', `/api/v1/projects/${SHOP}/alerts`);
    expect(listed.status).toBe(200);
    const items = AlertList.parse(listed.body).items;
    expect(items.map((a) => [a.id, a.rule, a.level])).toEqual([
      ['s1:U-01:1', 'U-01', 'urgent'],
      ['s1:U-08:1', 'U-08', 'attention'],
    ]);
    expect(items[1]).toMatchObject({
      subject: 'narrator.cmd.delete-recursive',
      detail: 'rm -rf dist',
      since: T0 + 2 * S,
    });

    const dismissed = await call(e.app, 'POST', '/api/v1/alerts/s1:U-08:1/dismiss', {});
    expect(dismissed.status).toBe(200);
    expect(Alert.parse(dismissed.body).id).toBe('s1:U-08:1');
    expect((await call(e.app, 'POST', '/api/v1/alerts/s1:U-08:1/dismiss', {})).status).toBe(404);
    const after = AlertList.parse((await call(e.app, 'GET', `/api/v1/projects/${SHOP}/alerts`)).body);
    expect(after.items.map((a) => a.id)).toEqual(['s1:U-01:1']);
  });

  it('an unknown project is 404; a project without alerts has an empty list', async () => {
    expect((await call(e.app, 'GET', '/api/v1/projects/nope/alerts')).status).toBe(404);
    expect((await call(e.app, 'GET', `/api/v1/projects/${SHOP}/alerts`)).body).toEqual({ items: [] });
  });

  it('the end of the session closes its alerts', async () => {
    send({ kind: 'permission.requested', tool: 'Bash' }, T0 + 2 * S);
    expect(AlertList.parse((await call(e.app, 'GET', `/api/v1/projects/${SHOP}/alerts`)).body).items).toHaveLength(1);
    send({ kind: 'session.ended', reason: 'logout' }, T0 + 3 * S);
    expect((await call(e.app, 'GET', `/api/v1/projects/${SHOP}/alerts`)).body).toEqual({ items: [] });
  });
});

describe('[ENT-API] POST /api/v1/demo', () => {
  it('answers 201 with the session; a body with fields is 422; a demo that cannot play is 503', async () => {
    const start = vi.fn(async () => ({ sessionId: 'd1', projectId: 'p1' }));
    const { app } = engine({ start });
    const ok = await call(app, 'POST', '/api/v1/demo', {});
    expect(ok.status).toBe(201);
    expect(DemoStarted.parse(ok.body)).toEqual({ sessionId: 'd1', projectId: 'p1' });
    expect((await call(app, 'POST', '/api/v1/demo', { flow: 'x' })).status).toBe(422);
    expect(start).toHaveBeenCalledTimes(1);
    const { app: broken } = engine({ start: async () => undefined });
    expect((await call(broken, 'POST', '/api/v1/demo', {})).status).toBe(503);
  });
});

describe('[ENT-AKIS] the recorded demo plays into the engine under a fresh session', () => {
  it('opens a new session in the shop now, plays to its end and shows the permission wait as an alert', async () => {
    const e = engine();
    const changes: AlertChange[] = [];
    e.alerts.subscribe((c) => changes.push(c));
    const sender = async (line: { endpoint: string; contentType?: string; body: unknown }) => {
      const res = await e.app.fetch(
        new Request(`http://127.0.0.1:${PORT}${line.endpoint}`, {
          method: 'POST',
          headers: {
            host: `127.0.0.1:${PORT}`,
            authorization: `Bearer ${TOKEN}`,
            'content-type': line.contentType ?? 'application/json',
          },
          body: JSON.stringify(line.body),
        }),
      );
      await res.body?.cancel();
      // The engine's tracker writes a summary a moment after each event; here, at once.
      e.pipeline.drain();
      e.tracker.flush();
      return res.status;
    };
    const start = () =>
      startDemo({
        file: FLOW,
        send: sender,
        settle: () => {
          e.pipeline.drain();
          e.tracker.flush();
        },
        summary: (id) => e.tracker.summary(id),
        now: () => e.clock.now(),
        speed: 1_000_000,
      });
    const first = await start();
    expect(first?.projectId).toBe(SHOP);
    expect(first?.sessionId).not.toBe(RECORDED);
    await vi.waitFor(() => {
      e.pipeline.drain();
      e.tracker.flush();
      expect(e.tracker.summary(first?.sessionId ?? '')?.state).toBe('ended');
    });
    expect(e.store.getSession(RECORDED)).toBeUndefined();
    expect(changes.map((c) => [c.type, c.alert.rule])).toEqual([
      ['raised', 'U-01'],
      ['cleared', 'U-01'],
    ]);
    const second = await start();
    expect(second?.sessionId).not.toBe(first?.sessionId);
  });

  it('a missing flow gives nothing', async () => {
    const e = engine();
    const result = await startDemo({
      file: `${FLOW}.missing`,
      send: async () => 202,
      settle: () => {},
      summary: (id) => e.tracker.summary(id),
      now: () => e.clock.now(),
    });
    expect(result).toBeUndefined();
  });
});
