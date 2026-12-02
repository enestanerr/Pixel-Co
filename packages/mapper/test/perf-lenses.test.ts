// group: BRM-DEDEKTOR
// The lens views on a large map and on hostile facts, in bounded time (docs/10 §10): a timing test,
// so it runs in the perf project, alone (moved unchanged from lenses.test.ts at the A9 gate).
import {
  ApiLens,
  DataLens,
  LensView,
  type MapEdge,
  type MapNode,
  MODEL_ENDPOINTS_MAX,
  ModelLens,
  type ProjectMap,
  TestsLens,
  UiLens,
} from '@seyir/core';
import { describe, expect, it } from 'vitest';
import { lens } from '../src/query.ts';
import {
  coverageOf,
  edge,
  file,
  item,
  type Kind,
  type Layer,
  lib,
  mapOf,
  notReadOf,
  stackAt,
} from './lens-fixtures.ts';

// --- Speed --------------------------------------------------------------------------------------

const MINE = ['api', 'data', 'model', 'ui', 'tests'] as const;
const SCHEMA = { api: ApiLens, data: DataLens, model: ModelLens, ui: UiLens, tests: TestsLens };

/** Each of the five lenses on `map`: the time it took, and its view checked against its schema. */
function timed(map: ProjectMap): Record<(typeof MINE)[number], number> {
  const out = { api: 0, data: 0, model: 0, ui: 0, tests: 0 };
  for (const id of MINE) {
    const t0 = performance.now();
    const view = lens(map, id);
    out[id] = performance.now() - t0;
    SCHEMA[id].parse(view);
  }
  return out;
}

describe('[BRM-DEDEKTOR] the lenses on a large map and on hostile facts', () => {
  it('20 000 files, 2 000 endpoints, 200 model calls and 60 000 imports: each lens well under 1.5 s', () => {
    const CODE = 19_000;
    const FILES = 20_000;
    const layers: Layer[] = ['frontend', 'api', 'service', 'data', 'ai'];
    const pathOf = (i: number): string =>
      i >= CODE ? `tests/t${i}.test.ts` : i % 10 === 0 ? `src/components/C${i}.tsx` : `src/m${i}.ts`;
    const nodes: MapNode[] = [];
    const edges: MapEdge[] = [];
    for (let i = 0; i < FILES; i++) nodes.push(file(pathOf(i), i >= CODE ? 'test' : (layers[i % 5] ?? 'service')));
    // Three imports from each file; every fourth code file imports file 0, a hub.
    for (let i = 0; i < FILES; i++) {
      const targets =
        i >= CODE
          ? [(i * 7) % CODE, (i * 11) % CODE, (i * 13) % CODE]
          : [(i + 1) % CODE, (i * 7 + 3) % CODE, i % 4 === 0 ? 0 : (i + 13) % CODE];
      for (const t of targets) edges.push(edge(`file:${pathOf(i)}`, `file:${pathOf(t)}`, 'imports'));
      if (i >= CODE) edges.push(edge(`file:${pathOf(i)}`, `file:${pathOf(targets[0] ?? 0)}`, 'tests'));
    }
    for (let j = 0; j < 2000; j++) {
      const at = pathOf(j * 9 + 1);
      const id = `endpoint:${at}#GET /r${j}`;
      nodes.push(
        item(id, 'endpoint', 'api', {
          path: at,
          line: 1,
          facts: { method: 'GET', path: `/r${j}`, handler: `h${j}`, framework: 'express', params: [] },
        }),
      );
      edges.push(edge(id, `file:${at}`, 'handles'), edge(id, `table:t${j % 100}`, 'reads'));
      edges.push(edge(id, `table:t${(j * 3) % 100}`, 'writes'));
    }
    // The first call is in the hub: three steps reach nearly every file.
    for (let k = 0; k < 200; k++) {
      const at = pathOf((k * 95) % CODE);
      const id = `model-call:${at}:${k + 1}`;
      nodes.push(
        item(id, 'model-call', 'ai', { path: at, line: k + 1, facts: { provider: 'openai', model: `m${k % 7}` } }),
      );
      edges.push(edge(id, `prompt-file:prompts/p${k % 50}.md`, 'references'));
    }
    for (let q = 0; q < 50; q++)
      nodes.push(item(`prompt-file:prompts/p${q}.md`, 'prompt-file', 'ai', { path: `prompts/p${q}.md` }));
    for (let v = 0; v < 100; v++)
      nodes.push(
        item(`env-var:KEY_${v}_TOKEN`, 'env-var', 'config', {
          facts: { name: `KEY_${v}_TOKEN`, usedIn: [{ path: pathOf(v * 190), line: 1 }], clientExposed: v % 2 === 0 },
        }),
      );
    for (let t = 0; t < 100; t++)
      nodes.push(
        item(`table:t${t}`, 'table', 'data', {
          path: 'db/schema.sql',
          line: t + 1,
          facts: { columns: [{ name: 'id' }, { name: 'parent_id', references: { table: `t${(t + 1) % 120}` } }] },
        }),
      );
    for (let g = 0; g < 500; g++)
      nodes.push(item(`page:app/p${g}/page.tsx#/p${g}`, 'page', 'frontend', { path: `app/p${g}/page.tsx` }));
    for (let s = 0; s < 10; s++) nodes.push(item(`test-suite:pkg${s}#vitest`, 'test-suite', 'test'));
    expect(edges.filter((e) => e.kind === 'imports')).toHaveLength(60_000);
    const map = mapOf(nodes, edges, { stacks: [{ kind: 'framework', name: 'next', path: '', evidence: [] }] });

    const took = timed(map);
    for (const id of MINE) expect(took[id], id).toBeLessThan(1500);
    const model = lens(map, 'model') as ModelLens;
    expect(model.items).toHaveLength(200);
    // The hub's call: every endpoint's file reaches it in at most three imports. The row names the
    // first MODEL_ENDPOINTS_MAX and counts them all.
    const hub = model.items.find((c) => c.file === pathOf(0));
    expect(hub?.endpointsTotal).toBeGreaterThan(1000);
    expect(hub?.endpoints).toHaveLength(MODEL_ENDPOINTS_MAX);
    expect((lens(map, 'ui') as UiLens).componentsTotal).toBe(1900);
  });

  it('hostile facts: long texts, long lists, wrong types and odd ids are read in bounded time', () => {
    // As large as a map the detectors could write and larger: names past their 128 characters,
    // lists past their caps, every fact of a type it should not have.
    const long = 'x'.repeat(100_000);
    const mixed = (n: number): unknown[] =>
      Array.from({ length: n }, (_, i) => [i, { name: i }, null, `v${i}`, [i], long][i % 6]);
    const odd = '#'.repeat(300);
    const facts = (i: number): Record<string, unknown> => ({
      method: { toString: 'GET' },
      path: mixed(5000),
      handler: [[[long]]],
      framework: long,
      router: null,
      params: mixed(5000),
      auth: long,
      provider: mixed(1000),
      model: long,
      models: mixed(5000),
      streaming: long,
      route: [long],
      format: 1,
      files: Number.MAX_VALUE,
      tests: Number.NaN,
      config: mixed(10),
      coverage: { percent: Number.POSITIVE_INFINITY, path: long },
      columns: Array.from({ length: 3000 }, (_, c) =>
        c % 3 === 0 ? { name: `c${c}`, references: { table: `${'T'.repeat(200)}${i}.${c}`, column: c } } : [c, long],
      ),
      indexes: Array.from({ length: 500 }, (_, x) => ({ name: x % 2 ? long : 5, columns: mixed(50), unique: long })),
      rls: mixed(10),
      policies: Array.from({ length: 300 }, (_, p) => ({
        name: `p${p}`,
        command: 'ALL',
        roles: mixed(50),
        using: long,
        path: long,
        line: p,
      })),
      definedIn: mixed(5000),
      mismatches: mixed(5000),
      usedIn: Array.from({ length: 5000 }, (_, u) => ({ path: u % 2 === 0 ? `f${u % 100}.ts` : u, line: long })),
      name: `${long}_TOKEN`,
      clientExposed: long,
      importedBy: Number.NaN,
    });
    const shared = Array.from({ length: 20 }, (_, i) => facts(i));
    const kinds: Kind[] = ['endpoint', 'table', 'model-call', 'env-var', 'page', 'test-suite', 'prompt-file', 'file'];
    const nodes: MapNode[] = [];
    for (const kind of kinds)
      for (let i = 0; i < 20; i++)
        nodes.push(item(`${kind}:${odd}${i}`, kind, 'api', { path: `f${i}.ts`, facts: shared[i] ?? {} }));
    const edges: MapEdge[] = [];
    for (let i = 0; i < 20; i++)
      for (const kind of ['handles', 'reads', 'writes', 'tests', 'imports', 'references'] as const)
        for (let j = 0; j < 20; j++) edges.push(edge(`endpoint:${odd}${i}`, `file:f${j}.ts`, kind));
    const took = timed(mapOf(nodes, edges));
    for (const id of MINE) expect(took[id], id).toBeLessThan(1500);
  });

  it('notRead on a hostile map: 50 000 libraries and manifests, odd names, in bounded time and size', () => {
    const nodes: MapNode[] = [];
    for (let i = 0; i < 50_000; i++) {
      // Go modules whose major version is a long run of digits or whose name is a run of `/v`, and
      // a library the data rule names, again and again.
      if (i % 3 === 0) nodes.push(lib('go', `github.com/go-chi/chi/v${'9'.repeat(i % 400)}${i}`));
      else if (i % 3 === 1) nodes.push(lib('go', `x${'/v'.repeat(i % 2000)}${i}`));
      else nodes.push(lib('npm', 'typeorm'));
      nodes.push(file(`d${i}/setup.py`, 'config'));
    }
    const stacks = Array.from({ length: 5000 }, (_, i) =>
      stackAt('framework', i % 2 ? 'svelte' : '__proto__', `p${i % 50}`),
    );
    // A coverage of 2 000 rows: names past the bound, a language no lens names, SQL that none shows,
    // and Go again and again (from its first row, of one file).
    const langs = (n: number) =>
      Array.from({ length: n }, (_, i) => ({
        lang: ['x'.repeat(300), 'go', 'sql', `l${i}`][i % 4] ?? '',
        files: i,
        support: 'inventory-only' as const,
      }));
    for (const count of [0, 2000]) {
      const map = mapOf(nodes, [], { stacks, coverage: coverageOf(langs(count)) });
      // The bound is per lens (1.5 s each); each lens is built once and its answer checked below.
      const views = new Map<string, LensView>();
      for (const id of [...MINE, 'env', 'libraries'] as const) {
        const t0 = performance.now();
        const view = LensView.parse(lens(map, id));
        expect(performance.now() - t0, id).toBeLessThan(1500);
        views.set(id, view);
        const notRead = 'notRead' in view ? (view.notRead ?? []) : [];
        // Each name once and at most 100: Go once, Chi once whatever its versions, TypeORM once, Svelte once.
        expect(notRead.length, id).toBeLessThanOrEqual(100);
        expect(new Set(notRead.map((e) => e.what)).size, id).toBe(notRead.length);
      }
      const of = (id: string): unknown => {
        const view = views.get(id);
        expect(view, id).toBeDefined();
        return view === undefined ? 'missing' : notReadOf(view);
      };
      const go = count === 0 ? [] : [{ what: 'go', files: 1 }];
      expect(of('api')).toEqual([...go, { what: 'github.com/go-chi/chi/v0' }]);
      expect(of('data')).toEqual([...go, { what: 'typeorm' }]);
      expect(of('ui')).toEqual([...go, { what: 'svelte' }]);
      for (const id of ['model', 'tests', 'env'] as const) expect(of(id), id).toEqual(count === 0 ? undefined : go);
      expect(of('libraries')).toEqual([{ what: 'setup.py', files: 50_000 }]);
    }
    // The whole test builds 18 lenses of a 100 000-item map; under the gate's parallel load that takes
    // longer than vitest's 5 s default, while each lens stays within its own bound above.
  }, 30_000);
});
