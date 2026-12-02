// group: GUV-SIR
// A default written in Python code beside an environment read never leaves the engine (T2 of the A5 audit, engine
// part; docs/10 §8.2 and decision 0022: a value is read nowhere in the map). A real folder in the system temp folder
// holds one Python file that reads three variables, two of them with a made-up default; the map is built and served
// through the real routes. A variable may be named and may say that it has a default (`hasDefault`); the default
// itself must be in no item, no lens answer, no stored byte and no answer of the file route, which may show the
// line but not the value. The expected rows are worked out by hand from the file below.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { brand, EnvLens, FileSlice, FixedClock, LENS_IDS, SeqSource } from '@seyir/core';
import { inThreadAnalyzer } from '@seyir/mapper';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { rootGuard } from '../src/map/roots.ts';
import { MapService } from '../src/map/service.ts';
import { Pipeline } from '../src/pipeline/pipeline.ts';
import { createApp } from '../src/server/app.ts';
import { SqliteStore } from '../src/store/index.ts';

// 2026-11-20T12:00:00Z
const T0 = 1_795_176_000_000;
const PORT = 47319;
const TOKEN = 'd'.repeat(43);
const P = 'p-pay';
const base = `/api/v1/projects/${P}`;
const FILE = 'app/settings.py';

// Made-up defaults, written in two parts so that no scanner takes this file for a key: one shaped like a live
// payment key, a shape the secret filter knows; one that looks just as secret in a shape no filter knows.
const DEFAULTS: Record<string, string> = {
  'key-shaped': `sk_live_${'Pd7Wq2Lx9Rk4Tz6Vb1Nc8Hs3'}`,
  'no-known-shape': `pt-live-${'7Hq9Zx2Lm4Vb8Nc1Rt5Wd3Ks'}`,
};
/** The names of the defaults found in `text`. */
const leaks = (text: string): string[] =>
  Object.entries(DEFAULTS)
    .filter(([, value]) => text.includes(value))
    .map(([name]) => name);

const SETTINGS = [
  'import os',
  '',
  `payment = os.getenv("PAYMENT_TOKEN", "${DEFAULTS['key-shaped']}")`,
  `webhook = os.environ.get("PAYMENT_WEBHOOK_SECRET", "${DEFAULTS['no-known-shape']}")`,
  'region = os.environ.get("PAYMENT_REGION")',
  '',
].join('\n');

let root: string;
let dbDir: string;
let db: string;
let store: SqliteStore;
let maps: MapService;
let closed = false;
let get: (url: string) => Promise<Response>;

beforeAll(async () => {
  root = fs.mkdtempSync(path.join(os.tmpdir(), 'pydefault-'));
  fs.mkdirSync(path.join(root, 'app'));
  fs.writeFileSync(path.join(root, ...FILE.split('/')), SETTINGS);
  // The database lives apart from the project, so the scan does not list it.
  dbDir = fs.mkdtempSync(path.join(os.tmpdir(), 'pydefault-db-'));
  db = path.join(dbDir, 'store.db');
  const clock = new FixedClock(T0);
  store = SqliteStore.open(db, { clock });
  store.upsertProject({ id: P, root, name: 'pay', firstSeen: T0, lastSeen: T0 });
  maps = new MapService({
    store,
    clock,
    analyzer: inThreadAnalyzer(),
    // Made-up homes: the temp folder is a project whatever this machine's own folders are.
    roots: rootGuard({ userHome: '/Users/demo', engineHome: `/Users/demo/${brand.homeDir}`, env: {} }),
  });
  const pipeline = new Pipeline({ store, clock, ids: new SeqSource('E'), schedule: () => {} });
  const app = createApp({ token: TOKEN, port: () => PORT, pipeline, map: { store, maps } });
  get = async (url) =>
    app.fetch(
      new Request(`http://127.0.0.1:${PORT}${url}`, {
        headers: { host: `127.0.0.1:${PORT}`, authorization: `Bearer ${TOKEN}` },
      }),
    );
  maps.scan(P);
  await maps.idle(P);
});

afterAll(async () => {
  if (!closed) {
    await maps.close();
    store.close();
  }
  fs.rmSync(root, { recursive: true, force: true });
  fs.rmSync(dbDir, { recursive: true, force: true });
});

describe('[GUV-SIR] a default written in Python code never leaves the engine', () => {
  it('the env lens names the three variables and says which have a default, not what it is', async () => {
    const res = await get(`${base}/map/lens/env`);
    expect(res.status).toBe(200);
    const text = await res.text();
    const env = EnvLens.parse(JSON.parse(text));
    const rows = [...env.items].sort((a, b) => (a.name < b.name ? -1 : 1));
    expect(rows.map((r) => [r.name, r.usedIn, r.hasDefault])).toEqual([
      ['PAYMENT_REGION', [{ path: FILE, line: 5 }], false],
      ['PAYMENT_TOKEN', [{ path: FILE, line: 3 }], true],
      ['PAYMENT_WEBHOOK_SECRET', [{ path: FILE, line: 4 }], true],
    ]);
    expect(leaks(text)).toEqual([]);
  });

  it('each variable is shown by how the code reads it: a default is "…", never itself', () => {
    const nodes = (maps.current(P)?.nodes ?? []).filter((n) => n.kind === 'env-var');
    expect(Object.fromEntries(nodes.map((n) => [n.title, n.evidence]))).toEqual({
      PAYMENT_TOKEN: [{ path: FILE, line: 3, excerpt: 'os.getenv("PAYMENT_TOKEN", …)' }],
      PAYMENT_WEBHOOK_SECRET: [{ path: FILE, line: 4, excerpt: 'os.environ.get("PAYMENT_WEBHOOK_SECRET", …)' }],
      PAYMENT_REGION: [{ path: FILE, line: 5, excerpt: 'os.environ.get("PAYMENT_REGION")' }],
    });
  });

  it('not in the map, the stored map or the file index', () => {
    expect(leaks(JSON.stringify(maps.current(P)))).toEqual([]);
    expect(leaks(JSON.stringify(store.latestMap(P)))).toEqual([]);
    expect(leaks(JSON.stringify(store.fileIndex(P)))).toEqual([]);
  });

  it('not in any map route answer: the summary, the item pages and each item, every lens, the impact', async () => {
    const nodes = maps.current(P)?.nodes ?? [];
    const files = nodes.filter((n) => n.kind === 'file').map((n) => encodeURIComponent(n.path ?? ''));
    expect(files).toEqual([encodeURIComponent(FILE)]);
    const urls = [
      `${base}/map`,
      `${base}/map/nodes?limit=500`,
      ...LENS_IDS.map((l) => `${base}/map/lens/${l}`),
      ...nodes.map((n) => `${base}/map/nodes/${encodeURIComponent(n.id)}`),
      ...files.map((p) => `${base}/map/impact?path=${p}`),
    ];
    for (const url of urls) {
      const res = await get(url);
      expect(res.status, url).toBe(200);
      expect(leaks(await res.text()), url).toEqual([]);
    }
  });

  it('the file route shows the lines of the file, but neither default in them', async () => {
    const res = await get(`${base}/file?path=${encodeURIComponent(FILE)}`);
    expect(res.status).toBe(200);
    const text = await res.text();
    const slice = FileSlice.parse(JSON.parse(text));
    expect(slice).toMatchObject({ path: FILE, from: 1, to: 5, totalLines: 5 });
    expect(slice.lines[0]).toBe('import os');
    expect(slice.lines[2]).toMatch(/^payment = os\.getenv\("PAYMENT_TOKEN", /);
    expect(slice.lines[3]).toMatch(/^webhook = os\.environ\.get\("PAYMENT_WEBHOOK_SECRET", /);
    expect(slice.lines[4]).toBe('region = os.environ.get("PAYMENT_REGION")');
    // Line by line first, so a failure names the line that carries a default.
    for (const [i, line] of slice.lines.entries()) expect(leaks(line), `line ${i + 1}: ${line}`).toEqual([]);
    expect(leaks(text)).toEqual([]);
  });

  it('not in the database file', async () => {
    await maps.close();
    store.close();
    closed = true;
    const files = [db, `${db}-wal`].filter((f) => fs.existsSync(f));
    const bytes = files.map((f) => fs.readFileSync(f).toString('latin1')).join('');
    expect(bytes.length).toBeGreaterThan(0);
    expect(leaks(bytes)).toEqual([]);
  });
});
