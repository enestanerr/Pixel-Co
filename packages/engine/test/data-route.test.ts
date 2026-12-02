// group: ENT-API, GUV-YEREL
// `POST /api/v1/data/export` (docs/18, docs/20 §5, decision 0034): the recorded data as a file, never
// without the token, never stored by the engine. There is no route that deletes: deleting runs from
// the command line with the engine stopped. Expected bodies are the rows below, by hand. The file is
// streamed a page at a time (G7) so other requests are answered while a large store is copied.
import { brand, FixedClock, SeqSource, SeyirEvent } from '@seyir/core';
import { describe, expect, it } from 'vitest';
import { Pipeline } from '../src/pipeline/pipeline.ts';
import { EXPORT_PAGE, type ExportStream, exportData, exportStream } from '../src/runtime/data.ts';
import { type App, createApp } from '../src/server/app.ts';
import { MemoryStore } from '../src/store/index.ts';

const T0 = Date.UTC(2026, 10, 24, 12, 0, 0);
const PORT = 47321;
const TOKEN = 'd'.repeat(43);

function app(): App {
  const clock = new FixedClock(T0);
  const store = new MemoryStore();
  for (const p of ['pa', 'pb']) {
    store.upsertProject({ id: p, root: `/work/${p}`, name: `shop ${p}`, firstSeen: T0, lastSeen: T0 });
    store.upsertSession({ id: `s-${p}`, projectId: p, agent: 'claude-code', startedAt: T0, state: 'ended' });
    store.append(
      SeyirEvent.parse({
        id: `01${p.toUpperCase()}`,
        ts: T0,
        sessionId: `s-${p}`,
        agent: 'claude-code',
        channel: 'hook',
        kind: 'session.ended',
        reason: 'clear',
      }),
    );
  }
  const pipeline = new Pipeline({ store, clock, ids: new SeqSource('E') });
  return createApp({
    token: TOKEN,
    port: () => PORT,
    pipeline,
    data: { store, now: () => clock.now(), version: '0.1.0' },
  });
}

async function call(a: App, method: string, url: string, opts: { body?: unknown; token?: string } = {}) {
  return a.fetch(
    new Request(`http://127.0.0.1:${PORT}${url}`, {
      method,
      headers: {
        host: `127.0.0.1:${PORT}`,
        ...(opts.token === '' ? {} : { authorization: `Bearer ${opts.token ?? TOKEN}` }),
        'content-type': 'application/json',
      },
      ...(opts.body === undefined ? {} : { body: JSON.stringify(opts.body) }),
    }),
  );
}

describe('[ENT-API] POST /api/v1/data/export', () => {
  it('everything, as a file to save: its name, type and every row', async () => {
    const res = await call(app(), 'POST', '/api/v1/data/export', { body: {} });
    expect(res.status).toBe(200);
    expect(res.headers.get('content-type')).toBe('application/json; charset=utf-8');
    expect(res.headers.get('content-disposition')).toMatch(/^attachment; filename="[a-z]+-data-2026-11-24\.json"$/);
    expect(res.headers.get('cache-control')).toBe('no-store');
    const body = (await res.json()) as { format: number; projects: { id: string }[]; events: { id: string }[] };
    expect(body.format).toBe(1);
    expect(body.projects.map((p) => p.id).sort()).toEqual(['pa', 'pb']);
    expect(body.events.map((e) => e.id).sort()).toEqual(['01PA', '01PB']);
  });

  it("one project by its id: only its rows, and its name in the file's", async () => {
    const res = await call(app(), 'POST', '/api/v1/data/export', { body: { project: 'pb' } });
    expect(res.status).toBe(200);
    expect(res.headers.get('content-disposition')).toMatch(/filename="[a-z]+-data-shop-pb-2026-11-24\.json"$/);
    const body = (await res.json()) as { project: string; events: { id: string }[] };
    expect(body.project).toBe('pb');
    expect(body.events.map((e) => e.id)).toEqual(['01PB']);
  });

  it('refuses without the token or with a wrong one', async () => {
    expect((await call(app(), 'POST', '/api/v1/data/export', { body: {}, token: '' })).status).toBe(401);
    expect((await call(app(), 'POST', '/api/v1/data/export', { body: {}, token: 'x'.repeat(43) })).status).toBe(401);
  });

  it('an unknown project is not found; an unknown field is refused', async () => {
    expect((await call(app(), 'POST', '/api/v1/data/export', { body: { project: 'nope' } })).status).toBe(404);
    const extra = await call(app(), 'POST', '/api/v1/data/export', { body: { project: 'pa', all: true } });
    expect(extra.status).toBe(422);
  });

  it('nothing deletes over HTTP', async () => {
    const a = app();
    for (const url of ['/api/v1/data', '/api/v1/data?project=pa', '/api/v1/data/export']) {
      expect((await call(a, 'DELETE', url)).status).toBe(404);
    }
    const res = await call(a, 'POST', '/api/v1/data/export', { body: {} });
    expect(((await res.json()) as { events: unknown[] }).events).toHaveLength(2);
  });
});

async function text(made: ExportStream | undefined): Promise<string> {
  if (!made) throw new Error('no export');
  let out = '';
  for await (const c of made.chunks) out += c;
  return out;
}

describe('[GUV-YEREL] the export is written a page at a time', () => {
  it('an empty store: the file as written by hand', async () => {
    const made = exportStream(new MemoryStore(), { now: T0, version: '0.1.0' }, async () => {});
    expect(made?.project).toBeUndefined();
    expect(await text(made)).toBe(
      [
        '{',
        '  "format": 1,',
        `  "app": ${JSON.stringify(brand.name)},`,
        '  "version": "0.1.0",',
        '  "exportedAt": "2026-11-24T12:00:00.000Z",',
        '  "projects": [],',
        '  "sessions": [],',
        '  "events": []',
        '}',
        '',
      ].join('\n'),
    );
  });

  it('one project with no sessions: its row indented two levels, as written by hand', async () => {
    const store = new MemoryStore();
    store.upsertProject({ id: 'pa', root: '/work/pa', name: 'shop pa', firstSeen: T0, lastSeen: T0 + 5 });
    const made = exportStream(store, { projectId: 'pa', now: T0, version: '0.1.0' }, async () => {});
    expect(made?.project?.id).toBe('pa');
    expect(await text(made)).toBe(
      [
        '{',
        '  "format": 1,',
        `  "app": ${JSON.stringify(brand.name)},`,
        '  "version": "0.1.0",',
        '  "exportedAt": "2026-11-24T12:00:00.000Z",',
        '  "project": "pa",',
        '  "projects": [',
        '    {',
        '      "id": "pa",',
        '      "root": "/work/pa",',
        '      "name": "shop pa",',
        `      "firstSeen": ${T0},`,
        `      "lastSeen": ${T0 + 5}`,
        '    }',
        '  ],',
        '  "sessions": [],',
        '  "events": []',
        '}',
        '',
      ].join('\n'),
    );
    // Rejection: a project that is not known has no file.
    expect(exportStream(store, { projectId: 'nope', now: T0, version: '0.1.0' })).toBeUndefined();
  });

  it('pages of events in time order, with a pause after each page; the same file the command line writes', async () => {
    const store = new MemoryStore();
    for (const p of ['pa', 'pb']) {
      store.upsertProject({ id: p, root: `/work/${p}`, name: p, firstSeen: T0, lastSeen: T0 });
      store.upsertSession({ id: `s-${p}`, projectId: p, agent: 'claude-code', startedAt: T0, state: 'ended' });
    }
    const count = EXPORT_PAGE + 2;
    // Ids rise while times fall, so time order is the ids backwards.
    for (let i = 0; i < count; i++) {
      const id = `E${String(i).padStart(4, '0')}`;
      store.append(
        SeyirEvent.parse({
          id,
          ts: T0 + count - i,
          sessionId: 's-pa',
          agent: 'claude-code',
          channel: 'hook',
          kind: 'session.ended',
          reason: 'clear',
        }),
      );
    }
    store.append(
      SeyirEvent.parse({
        id: 'P0',
        ts: T0 + 10_000,
        sessionId: 's-pb',
        agent: 'claude-code',
        channel: 'hook',
        kind: 'session.ended',
        reason: 'clear',
      }),
    );
    let pauses = 0;
    const made = exportStream(store, { now: T0, version: '0.1.0' }, async () => {
      pauses += 1;
    });
    const out = await text(made);
    // projects 1 + sessions 1 + events 2 pages (500 and 3).
    expect(pauses).toBe(4);
    const body = JSON.parse(out) as { events: { id: string }[] };
    const want = [...Array.from({ length: count }, (_, i) => `E${String(count - 1 - i).padStart(4, '0')}`), 'P0'];
    expect(body.events.map((e) => e.id)).toEqual(want);
    expect(out).toBe(`${JSON.stringify(exportData(store, { now: T0, version: '0.1.0' }), null, 2)}\n`);
    // One project: its sessions' events only, the same file the command line writes for it.
    const pb = exportStream(store, { projectId: 'pb', now: T0, version: '0.1.0' }, async () => {});
    const pbText = await text(pb);
    expect((JSON.parse(pbText) as { events: { id: string }[] }).events.map((e) => e.id)).toEqual(['P0']);
    expect(pbText).toBe(
      `${JSON.stringify(exportData(store, { projectId: 'pb', now: T0, version: '0.1.0' }), null, 2)}\n`,
    );
  });

  it('the route answers with a stream: the engine turns to other work before the file is done', async () => {
    const res = await call(app(), 'POST', '/api/v1/data/export', { body: {} });
    expect(res.status).toBe(200);
    expect(res.headers.get('content-length')).toBeNull();
    let done = false;
    const read = res.text().then((t) => {
      done = true;
      return t;
    });
    const doneAtNextTurn = await new Promise<boolean>((resolve) => setImmediate(() => resolve(done)));
    expect(doneAtNextTurn).toBe(false);
    expect((JSON.parse(await read) as { events: unknown[] }).events).toHaveLength(2);
  });
});
