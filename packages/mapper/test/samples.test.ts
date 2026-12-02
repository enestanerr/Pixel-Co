// group: ALT-HARITA
// The map of each sample project (samples/*) against its expected.json, written by hand from the
// sample's sources (docs/19 §5). The inventory, stacks, subprojects, unresolved imports, libraries
// (with the "maybe unused" mark of docs/10 §8.1), environment variables with the env lens's three
// lists (docs/10 §8.2), run commands with their kind (docs/10 §6.4) and port (docs/10 §8.3), the UI
// lens's component files and what each lens says it cannot read (`notRead`, docs/10 §10) must match
// exactly; import edges may miss at most 2% and add at most 5%. Endpoints, pages, tables, model
// calls, prompt files, external services and test suites (docs/10 §6–§8) and the handles, reads,
// writes, tests, calls and references edges are compared within the bars below; the facts
// expected.json names for an item it finds must match; no edge is drawn twice. An entry the map is
// known to miss or to add is named in expected.json with its reason (`knownMissing`, `knownExtra`)
// and must still be missed or added. Every difference is listed, not only the first; missing and
// extra are counted apart.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { type EdgeKind, type NodeKind, ProjectMap } from '@seyir/core';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { inThreadAnalyzer, lens, scan } from '../src/index.ts';

const SAMPLES = fileURLToPath(new URL('../../../samples/', import.meta.url));

/** An item the map must hold. Only the facts named here are compared: one the source leaves open is left out. */
interface Item {
  id: string;
  facts?: Record<string, unknown>;
}

type Pair = [string, string];

interface Expected {
  sample: string;
  files: Array<[string, string]>;
  stacks: string[];
  subprojects: Array<{ path: string; name: string }>;
  imports: Array<[string, string]>;
  unresolvedImports: number;
  libraries: Array<{
    ecosystem: string;
    name: string;
    version: string;
    exact: boolean;
    dev: boolean;
    usedIn?: number;
    unused?: true;
  }>;
  /** By ecosystem, the libraries packages/mapper/src/data/libraries.json describes (looked up by hand). */
  purposeKnown?: Record<string, string[]>;
  env: Array<{ name: string; usedIn: string[]; declaredIn: string[]; hasDefault: boolean; clientExposed: boolean }>;
  envLists: { missingFromExample: string[]; unusedInCode: string[]; exposedSecrets: string[] };
  runCommands: Run[];
  endpoints: Item[];
  pages: Item[];
  tables: Item[];
  modelCalls: Item[];
  promptFiles: Item[];
  externalServices: Item[];
  testSuites: Item[];
  handles: Pair[];
  /** `[kind, endpoint, table]`, the kind `reads` or `writes`. */
  readsWrites: Array<[string, string, string]>;
  tests: Pair[];
  calls: Pair[];
  references: Pair[];
  /** The UI lens's component files (docs/10 §8.3); absent: the sample has none. */
  components?: string[];
  /** Per lens, what its `notRead` names (docs/10 §10); a lens left out names nothing. */
  lensNotRead: Partial<Record<NotReadLens, NotRead[]>>;
  /** Entries of the lists above the map is known to miss: they stay in their list. */
  knownMissing?: Known[];
  /** Entries the map is known to add that the source does not hold. */
  knownExtra?: Known[];
}

interface Run {
  kind: string;
  command: string;
  source: string;
  path: string;
  port?: number;
}

interface NotRead {
  what: string;
  files?: number;
}

/** A known difference: the list it is in, the entry as that list writes it, and why. */
interface Known {
  list: ItemList | EdgeList | 'readsWrites';
  entry: unknown;
  reason: string;
}

const NOT_READ_LENSES = ['libraries', 'env', 'api', 'data', 'model', 'ui', 'tests'] as const;
type NotReadLens = (typeof NOT_READ_LENSES)[number];

/**
 * How far the map may be from expected.json, as shares of the expected count, rounded down: how
 * many expected entries may be missing, and how many entries the map may add.
 */
interface Bar {
  missing: number;
  extra: number;
}

/** docs/19 §5: endpoints, tables and model calls: none missing, at most 5% extra. */
const ITEM_BAR: Bar = { missing: 0, extra: 0.05 };
/**
 * Chosen in A6.11 (docs/19 §5 names no bar): pages, prompt files, external services and test
 * suites come from a file's place or name, or from an import, as plainly as the items above.
 */
const OTHER_ITEM_BAR: Bar = { missing: 0, extra: 0.05 };
/** docs/19 §5: import edges: at most 2% missing, at most 5% extra. */
const IMPORT_BAR: Bar = { missing: 0.02, extra: 0.05 };
/** Chosen in A6.11: `tests` and `calls` edges are the import edges of test files and of service SDKs. */
const IMPORT_DRAWN_BAR: Bar = IMPORT_BAR;
/** Chosen in A6.11: `handles` (one per endpoint) and `references` (a folder or an import) are as plain as the items. */
const ITEM_EDGE_BAR: Bar = { missing: 0, extra: 0.05 };
/**
 * Set at the A6 gate (A6.11's 20% missing and 50% extra had been chosen after the output was seen):
 * `reads` and `writes` follow the rules of decision 0024 as plainly as the items do, so every
 * expected edge is found but those `knownMissing` names with their reason, and at most 5% are added.
 */
const DATA_EDGE_BAR: Bar = { missing: 0, extra: 0.05 };

type ItemList = 'endpoints' | 'pages' | 'tables' | 'modelCalls' | 'promptFiles' | 'externalServices' | 'testSuites';
type EdgeList = 'handles' | 'tests' | 'calls' | 'references';

const ITEM_CHECKS: ReadonlyArray<{ kind: NodeKind; list: ItemList; bar: Bar }> = [
  { kind: 'endpoint', list: 'endpoints', bar: ITEM_BAR },
  { kind: 'table', list: 'tables', bar: ITEM_BAR },
  { kind: 'model-call', list: 'modelCalls', bar: ITEM_BAR },
  { kind: 'page', list: 'pages', bar: OTHER_ITEM_BAR },
  { kind: 'prompt-file', list: 'promptFiles', bar: OTHER_ITEM_BAR },
  { kind: 'external-service', list: 'externalServices', bar: OTHER_ITEM_BAR },
  { kind: 'test-suite', list: 'testSuites', bar: OTHER_ITEM_BAR },
];

const EDGE_CHECKS: ReadonlyArray<{ kind: EdgeKind; list: EdgeList; bar: Bar }> = [
  { kind: 'handles', list: 'handles', bar: ITEM_EDGE_BAR },
  { kind: 'tests', list: 'tests', bar: IMPORT_DRAWN_BAR },
  { kind: 'calls', list: 'calls', bar: IMPORT_DRAWN_BAR },
  { kind: 'references', list: 'references', bar: ITEM_EDGE_BAR },
];

const A6_LISTS: ReadonlyArray<ItemList | EdgeList | 'readsWrites'> = [
  ...ITEM_CHECKS.map((c) => c.list),
  'readsWrites',
  ...EDGE_CHECKS.map((c) => c.list),
];

const names = fs
  .readdirSync(SAMPLES)
  .filter((n) => fs.existsSync(path.join(SAMPLES, n, 'expected.json')))
  .sort();

const text = (v: unknown): string => JSON.stringify(v);
const sorted = <T>(list: readonly T[]): string[] => list.map(text).sort();

/** What one list has that the other lacks, both ways, as JSON lines. */
function differ<T>(actual: readonly T[], expected: readonly T[]): { missing: string[]; extra: string[] } {
  const a = new Set(sorted(actual));
  const e = new Set(sorted(expected));
  return { missing: [...e].filter((x) => !a.has(x)), extra: [...a].filter((x) => !e.has(x)) };
}

/** The entries a list holds more than once, as JSON lines, each once. */
function twice(list: readonly unknown[]): string[] {
  const seen = new Set<string>();
  const out = new Set<string>();
  for (const line of list.map(text)) {
    if (seen.has(line)) out.add(line);
    seen.add(line);
  }
  return [...out].sort();
}

/** The known differences of one list, as JSON lines. */
const knownIn = (known: readonly Known[] | undefined, list: Known['list']): string[] =>
  (known ?? []).filter((k) => k.list === list).map((k) => text(k.entry));

/**
 * Fails when more is missing or extra than the bar allows, the known differences aside; the message
 * lists both sides. A known miss must be an entry of the list that the map still misses, a known
 * extra one the list lacks that the map still adds: once the map is right, the entry goes.
 */
function withinBar(
  label: string,
  actual: readonly unknown[],
  expected: readonly unknown[],
  bar: Bar,
  known: { missing: readonly string[]; extra: readonly string[] } = { missing: [], extra: [] },
): void {
  const d = differ(actual, expected);
  const missing = d.missing.filter((m) => !known.missing.includes(m));
  const extra = d.extra.filter((x) => !known.extra.includes(x));
  const stale = [
    ...known.missing.filter((m) => !d.missing.includes(m)).map((m) => `known missing, not missed: ${m}`),
    ...known.extra.filter((x) => !d.extra.includes(x)).map((x) => `known extra, not added: ${x}`),
  ];
  const most = { missing: Math.floor(expected.length * bar.missing), extra: Math.floor(expected.length * bar.extra) };
  const report = [
    `${label}: ${missing.length} missing (at most ${most.missing}), ${extra.length} extra (at most ${most.extra})`,
    'missing:',
    ...missing,
    'extra:',
    ...extra,
    ...stale,
  ].join('\n');
  expect(missing.length <= most.missing && extra.length <= most.extra && stale.length === 0, report).toBe(true);
}

/** A `notRead` list in one order, each entry with only its two fields. */
const notReadOrder = (list: readonly NotRead[]): string[] =>
  sorted(list.map((e) => ({ what: e.what, ...(e.files === undefined ? {} : { files: e.files }) })));

/** A column object by its name; anything else as it is. */
function columnName(column: unknown): unknown {
  return typeof column === 'object' && column !== null && 'name' in column ? column.name : column;
}

/** A fact as it is compared: a column list by its names, any list sorted, an absent list empty. */
function comparable(key: string, value: unknown, list: boolean): unknown {
  if (value === undefined && list) return [];
  if (!Array.isArray(value)) return value;
  const values: unknown[] = key === 'columns' ? value.map(columnName) : value;
  return values.map((v) => (typeof v === 'string' ? v : text(v))).sort();
}

/** For each expected item the map holds, every fact expected.json names that differs, one line each. */
function factDiffs(map: ProjectMap, items: readonly Item[]): string[] {
  const nodes = new Map(map.nodes.map((n) => [n.id, n]));
  return items.flatMap((item) => {
    const node = nodes.get(item.id);
    // An item the map lacks is counted as missing by the id check.
    if (node === undefined) return [];
    return Object.entries(item.facts ?? {}).flatMap(([key, want]) => {
      const list = Array.isArray(want);
      const got = text(comparable(key, node.facts[key], list));
      const wanted = text(comparable(key, want, list));
      return got === wanted ? [] : [`${item.id} ${key}: ${got}, expected ${wanted}`];
    });
  });
}

/** Both sides in one order (folder, file, command, kind), so a wrong kind or port shows as one changed line. */
function runOrder(list: readonly Run[]): Run[] {
  const key = (r: Run): string => [r.path, r.source, r.command, r.kind, r.port ?? ''].join('\n');
  return list
    .map((r) => ({
      kind: r.kind,
      command: r.command,
      source: r.source,
      path: r.path,
      ...(r.port === undefined ? {} : { port: r.port }),
    }))
    .sort((a, b) => {
      const ka = key(a);
      const kb = key(b);
      if (ka === kb) return 0;
      return ka < kb ? -1 : 1;
    });
}

const analyzer = inThreadAnalyzer();
afterAll(() => analyzer.close());

it('[ALT-HARITA] there are samples to compare', () => {
  expect(names.length).toBeGreaterThanOrEqual(7);
});

describe.each(names)('[ALT-HARITA] %s', (name) => {
  const root = path.join(SAMPLES, name);
  const expected = JSON.parse(fs.readFileSync(path.join(root, 'expected.json'), 'utf8')) as Expected;
  let map: ProjectMap;

  beforeAll(async () => {
    map = await scan(root, { analyzer });
  });

  it('the map passes the schema; the evidence of every item, edge, stack and finding points at a line of a file in the sample (İ-12)', () => {
    const parsed = ProjectMap.safeParse(map);
    expect(parsed.success, parsed.error?.message).toBe(true);
    const lines = new Map<string, number>();
    const linesOf = (rel: string): number => {
      let n = lines.get(rel);
      if (n === undefined) {
        const text = fs.readFileSync(path.join(root, ...rel.split('/')), 'utf8');
        // A last line ending in a newline is not followed by another line (test audit U7).
        n = text.split('\n').length - (text.endsWith('\n') ? 1 : 0);
        lines.set(rel, n);
      }
      return n;
    };
    const wrong: string[] = [];
    const evidence = [
      ...map.nodes.flatMap((n) => n.evidence.map((e) => [n.id, e] as const)),
      ...map.edges.flatMap((e) => (e.evidence ? [[`${e.from} -> ${e.to}`, e.evidence] as const] : [])),
      ...map.stacks.flatMap((s) => s.evidence.map((e) => [`stack ${s.name}`, e] as const)),
      ...(map.findings ?? []).flatMap((f) => f.evidence.map((e) => [f.id, e] as const)),
    ];
    for (const [owner, e] of evidence) {
      const file = path.join(root, ...e.path.split('/'));
      if (e.path === '' || e.path.includes('\\') || !fs.existsSync(file) || !fs.statSync(file).isFile()) {
        wrong.push(`${owner}: ${e.path} is not a file of the sample`);
      } else if (e.line > linesOf(e.path)) {
        wrong.push(`${owner}: ${e.path}:${e.line} is past the end of the file`);
      }
    }
    expect(wrong).toEqual([]);
    expect(map.nodes.every((n) => n.evidence.length > 0)).toBe(true);
  });

  it('inventory: every file with its language', () => {
    const files = map.nodes.filter((n) => n.kind === 'file').map((n) => [n.path, n.facts.lang]);
    expect(differ(files, expected.files)).toEqual({ missing: [], extra: [] });
  });

  it('stacks and subprojects', () => {
    const stacks = [...new Set(map.stacks.map((s) => `${s.kind}:${s.name}`))];
    expect(differ(stacks, expected.stacks)).toEqual({ missing: [], extra: [] });
    const subs = map.subprojects.map((s) => ({ path: s.path, name: s.name }));
    expect(differ(subs, expected.subprojects)).toEqual({ missing: [], extra: [] });
  });

  it('import edges within the thresholds, none twice; unresolved imports exactly', () => {
    const edges = map.edges
      .filter((e) => e.kind === 'imports' && e.from.startsWith('file:') && e.to.startsWith('file:'))
      .map((e) => [e.from.slice(5), e.to.slice(5)]);
    expect(twice(edges)).toEqual([]);
    const d = differ(edges, expected.imports);
    // At most 2% of the expected edges missing, at most 5% more than expected.
    expect(d.missing.length, d.missing.join('\n')).toBeLessThanOrEqual(Math.floor(expected.imports.length * 0.02));
    expect(d.extra.length, d.extra.join('\n')).toBeLessThanOrEqual(Math.floor(expected.imports.length * 0.05));
    expect(map.coverage.unresolvedImports).toBe(expected.unresolvedImports);
  });

  it('libraries: name, version, lock, dev, the files that use them and maybe unused', () => {
    const view = lens(map, 'libraries');
    const rows = view.lens === 'libraries' && 'items' in view ? view.items : [];
    const libs = rows.map((l) => ({
      ecosystem: l.ecosystem,
      name: l.name,
      version: l.version,
      exact: l.exact,
      dev: l.dev,
      ...(l.usedIn === undefined ? {} : { usedIn: l.usedIn }),
      ...(l.unused === undefined ? {} : { unused: l.unused }),
    }));
    expect(differ(libs, expected.libraries)).toEqual({ missing: [], extra: [] });
  });

  const known = expected.purposeKnown;
  if (known !== undefined) {
    it('libraries: each one in the built-in dictionary has its purpose in both languages', () => {
      const view = lens(map, 'libraries');
      const rows = view.lens === 'libraries' && 'items' in view ? view.items : [];
      const empty = Object.entries(known).flatMap(([ecosystem, list]) =>
        list
          .filter((name) => {
            const purpose = rows.find((l) => l.ecosystem === ecosystem && l.name === name)?.purpose;
            return !purpose?.tr.trim() || !purpose.en.trim();
          })
          .map((name) => `${ecosystem}:${name}`),
      );
      expect(empty).toEqual([]);
    });
  }

  it('environment variables: where they are read and declared, defaults and the browser', () => {
    const view = lens(map, 'env');
    const rows = view.lens === 'env' && 'items' in view ? view.items : [];
    const env = rows.map((v) => ({
      name: v.name,
      usedIn: [...new Set(v.usedIn.map((u) => u.path))].sort(),
      declaredIn: [...new Set(v.declaredIn.map((d) => d.path))].sort(),
      hasDefault: v.hasDefault,
      clientExposed: v.clientExposed,
    }));
    const want = expected.env.map((v) => ({
      ...v,
      usedIn: [...v.usedIn].sort(),
      declaredIn: [...v.declaredIn].sort(),
    }));
    expect(differ(env, want)).toEqual({ missing: [], extra: [] });
  });

  it('environment variables: missing from the example, unused in the code, secrets handed to the browser', () => {
    const view = lens(map, 'env');
    expect('missingFromExample' in view, 'the env lens gives its three lists').toBe(true);
    const lists =
      'missingFromExample' in view ? view : { missingFromExample: [], unusedInCode: [], exposedSecrets: [] };
    const none = { missing: [], extra: [] };
    expect({
      missingFromExample: differ(lists.missingFromExample, expected.envLists.missingFromExample),
      unusedInCode: differ(lists.unusedInCode, expected.envLists.unusedInCode),
      exposedSecrets: differ(lists.exposedSecrets, expected.envLists.exposedSecrets),
    }).toEqual({ missingFromExample: none, unusedInCode: none, exposedSecrets: none });
  });

  it('run commands: kind, command, file, folder and port, in any order', () => {
    expect(runOrder(map.runCommands)).toEqual(runOrder(expected.runCommands));
  });

  it('the UI lens: the component files, in path order', () => {
    const view = lens(map, 'ui');
    const want = [...(expected.components ?? [])].sort();
    expect('components' in view ? { components: view.components, total: view.componentsTotal } : undefined).toEqual({
      components: want,
      total: want.length,
    });
  });

  it('what each lens says it cannot read (notRead)', () => {
    const got: Record<string, string[]> = {};
    for (const id of NOT_READ_LENSES) {
      const view = lens(map, id);
      const list = 'notRead' in view ? (view.notRead ?? []) : [];
      if (list.length > 0) got[id] = notReadOrder(list);
    }
    const want = Object.fromEntries(Object.entries(expected.lensNotRead).map(([id, list]) => [id, notReadOrder(list)]));
    expect(got).toEqual(want);
  });

  it('expected.json holds every A6 list, each entry once; each known difference names its list and why', () => {
    const problems = A6_LISTS.flatMap((list) => {
      const entries: unknown = expected[list];
      if (!Array.isArray(entries)) return [`${list}: not a list`];
      const keys = entries.map((e: unknown) => text(typeof e === 'object' && e !== null && 'id' in e ? e.id : e));
      return keys.length === new Set(keys).size ? [] : [`${list}: an entry twice`];
    });
    if (typeof expected.lensNotRead !== 'object' || expected.lensNotRead === null) problems.push('lensNotRead: absent');
    const entries = (list: Known['list']): string[] => {
      const all: unknown = expected[list];
      return Array.isArray(all)
        ? all.map((e: unknown) => text(typeof e === 'object' && e !== null && 'id' in e ? e.id : e))
        : [];
    };
    for (const [side, known] of [
      ['knownMissing', expected.knownMissing],
      ['knownExtra', expected.knownExtra],
    ] as const) {
      for (const k of known ?? []) {
        if (!A6_LISTS.includes(k.list)) problems.push(`${side}: no list ${text(k.list)}`);
        else if (entries(k.list).includes(text(k.entry)) !== (side === 'knownMissing'))
          problems.push(`${side}: ${text(k.entry)} ${side === 'knownMissing' ? 'is not' : 'is'} in ${k.list}`);
        if (typeof k.reason !== 'string' || k.reason.trim() === '')
          problems.push(`${side}: ${text(k.entry)} has no reason`);
      }
    }
    expect(problems).toEqual([]);
  });

  const knownOf = (list: Known['list']) => ({
    missing: knownIn(expected.knownMissing, list),
    extra: knownIn(expected.knownExtra, list),
  });

  for (const { kind, list, bar } of ITEM_CHECKS) {
    it(`${kind} items within the bar, with the facts expected.json names`, () => {
      const items = expected[list];
      const ids = map.nodes.filter((n) => n.kind === kind).map((n) => n.id);
      withinBar(
        kind,
        ids,
        items.map((i) => i.id),
        bar,
        knownOf(list),
      );
      expect(factDiffs(map, items)).toEqual([]);
    });
  }

  it('reads and writes edges within the bar, none twice', () => {
    const edges = map.edges.filter((e) => e.kind === 'reads' || e.kind === 'writes').map((e) => [e.kind, e.from, e.to]);
    expect(twice(edges)).toEqual([]);
    withinBar('reads/writes', edges, expected.readsWrites, DATA_EDGE_BAR, knownOf('readsWrites'));
  });

  for (const { kind, list, bar } of EDGE_CHECKS) {
    it(`${kind} edges within the bar, none twice`, () => {
      const edges = map.edges.filter((e) => e.kind === kind).map((e) => [e.from, e.to]);
      expect(twice(edges)).toEqual([]);
      withinBar(kind, edges, expected[list], bar, knownOf(list));
    });
  }
});
