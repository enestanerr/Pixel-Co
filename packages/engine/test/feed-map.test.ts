// group: BRM-ANLATICI, ENT-API
// The narrator asks the map first (docs/08 §2, docs/10 §3), with the engine's own lookup: a file
// the map puts in the `api` layer is told as server side although its path names no server folder.
// Before the map exists the path pattern tells, and the feed is told again once the map comes.
// Every sentence is copied from the catalogs (core i18n/narrator.ts) by hand.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { type Draft, FeedPage, FixedClock, SeqSource } from '@seyir/core';
import { inThreadAnalyzer } from '@seyir/mapper';
import { afterAll, describe, expect, it } from 'vitest';
import { MapService } from '../src/map/service.ts';
import { Pipeline } from '../src/pipeline/pipeline.ts';
import { createApp } from '../src/server/app.ts';
import { FeedService, mapLayers } from '../src/sessions/feed.ts';
import { SessionTracker } from '../src/sessions/tracker.ts';
import { MemoryStore } from '../src/store/index.ts';

const T0 = 1_795_176_000_000;
const PORT = 47319;
const TOKEN = 'n'.repeat(43);
const PR = 'p-shop';

const made: string[] = [];
afterAll(() => {
  for (const d of made.splice(0)) fs.rmSync(d, { recursive: true, force: true });
});

/** `src/server.js` imports express: the map puts it in the `api` layer. Its path says plain code. */
const SHOP: Record<string, string> = {
  'package.json': '{ "name": "shop", "dependencies": { "express": "^4.21.0" } }\n',
  'src/server.js': "const express = require('express');\nconst app = express();\n",
  'src/money.js': 'module.exports = (n) => n.toFixed(2);\n',
};

function setup() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'feedmap-'));
  made.push(root);
  for (const [rel, body] of Object.entries(SHOP)) {
    const abs = path.join(root, ...rel.split('/'));
    fs.mkdirSync(path.dirname(abs), { recursive: true });
    fs.writeFileSync(abs, body);
  }
  const clock = new FixedClock(T0);
  const store = new MemoryStore();
  store.upsertProject({ id: PR, root, name: 'shop', firstSeen: T0, lastSeen: T0 });
  const maps = new MapService({ store, clock, analyzer: inThreadAnalyzer() });
  const tasks: Array<() => void> = [];
  const pipeline = new Pipeline({ store, clock, ids: new SeqSource('E'), schedule: (run) => tasks.push(run) });
  const tracker = new SessionTracker({
    store,
    clock,
    pricing: () => undefined,
    resolve: () => ({ id: PR, root, name: 'shop' }),
    timers: { set: () => 0, clear: () => {} },
  });
  tracker.attach(pipeline);
  const withMap = new FeedService({ tracker, clock, layers: mapLayers(maps) });
  const patternOnly = new FeedService({ tracker, clock });
  const app = createApp({ token: TOKEN, port: () => PORT, pipeline, api: { store, tracker, feed: withMap } });
  const send = (draft: Record<string, unknown>, at: number) => {
    clock.set(at);
    pipeline.submit({ draft: { sessionId: 's1', agent: 'claude-code', channel: 'hook', ...draft } as Draft, ts: at });
    while (tasks.length > 0) tasks.shift()?.();
    tracker.flush();
  };
  const edit = (rel: string, id: string, at: number) => {
    const p = path.join(root, ...rel.split('/'));
    send({ kind: 'tool.started', toolUseId: id, tool: 'Edit', category: 'edit', target: p, paths: [p] }, at);
  };
  const page = async (): Promise<FeedPage> => {
    const res = await app.fetch(
      new Request(`http://127.0.0.1:${PORT}/api/v1/sessions/s1/feed?lang=en`, {
        headers: { host: `127.0.0.1:${PORT}`, authorization: `Bearer ${TOKEN}` },
      }),
    );
    return FeedPage.parse(await res.json());
  };
  return { root, maps, withMap, patternOnly, send, edit, page };
}

const lineTexts = (p: FeedPage) => p.items.flatMap((t) => t.lines.map((l) => l.text));

describe('[BRM-ANLATICI] the feed tells a file by its map layer once the map exists', () => {
  it('server.js is plain code by its path, server side by the map; the feed is told again when the map comes', async () => {
    const r = setup();
    r.send({ kind: 'session.started', source: 'startup', cwd: r.root }, T0);
    r.send({ kind: 'prompt.submitted', length: 9, preview: 'Add a fee' }, T0 + 1000);
    r.edit('src/server.js', 't1', T0 + 2000);
    r.edit('src/money.js', 't2', T0 + 3000);
    // No map yet: the path pattern tells both as code, and two edits told alike are one counted line
    // (docs/08 §5): "{text} ({n} files)".
    expect(lineTexts(await r.page())).toEqual(['The session started', 'Writing code (2 files)']);

    r.maps.scan(PR);
    await r.maps.idle(PR);
    expect(r.maps.current(PR)?.nodes.find((n) => n.id === 'file:src/server.js')?.layer).toBe('api');
    // The same events, told again with the map: server.js is server side; money.js (service) stays code,
    // and the two lines are told apart, so they are no longer merged.
    expect(lineTexts(await r.page())).toEqual([
      'The session started',
      'Changing code on the server side',
      'Writing code',
    ]);
    // Without the map lookup the sentence stays the pattern's.
    expect(r.patternOnly.turns('s1', 'en', 'simple')?.flatMap((t) => t.lines.map((l) => l.text))).toEqual([
      'The session started',
      'Writing code (2 files)',
    ]);
    // The summary counts by the same roles.
    expect(r.withMap.report('s1', 'en')?.lines[0]).toBe('2 files changed (server side: 1, other code: 1)');
    expect(r.patternOnly.report('s1', 'en')?.lines[0]).toBe('2 files changed (other code: 2)');
    await r.maps.close();
  });
});
