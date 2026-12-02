// The `reads` and `writes` edges from an endpoint to a table (docs/10 §6.2), joined in build.ts
// once every file is read, the nodes merged and the imports drawn. An endpoint's scope is its
// handler (the function `facts.handler` names in the file its `handles` edge points to, else the
// function written at the route's line) and the functions the handler calls by name that are
// defined in the same file or in a file the handler's file imports directly: one step, not
// further. A use counts on the endpoint's method: a `request.method == 'POST'` branch only on POST.
// Its table: a table name as the table node's id, a model class or table variable in the table's
// `models`, a Prisma client accessor (`db.user` for the model `User`). A name that matches no table
// gives no edge. Every edge is likely: a name seen in code, not a query that ran.
import type { MapEdge, MapNode } from '@seyir/core';
import { type FileUses, lowerBound, type MethodLimit, type NameCall, type TableUse, type UseScope } from './uses.ts';

/** Handler functions one endpoint starts from (an anonymous route may hand over several). */
const MAX_HANDLERS = 4;
/** Functions one endpoint looks at: its handlers and the ones they call. */
const MAX_SCOPES = 64;
/** Edges one endpoint gets. */
const MAX_EDGES = 256;
/** Edges of the whole map. */
const MAX_TOTAL = 50_000;
/** Uses, calls and functions looked at in all: a hostile project cannot make the join run long. */
const BUDGET = 5_000_000;
/** Functions at one line taken as the route's handler. */
const MAX_AT_LINE = 16;

const HTTP = new Set(['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'HEAD', 'OPTIONS']);

interface Placed {
  file: FileUses;
  scope: UseScope;
}

/** Whether a use or a call limited to some methods counts on `method`; an `ANY` endpoint takes everything. */
const counts = (l: MethodLimit, method: string): boolean =>
  !HTTP.has(method) || ((l.only === undefined || l.only.includes(method)) && !(l.not?.includes(method) ?? false));

const lowerFirst = (s: string): string => s.charAt(0).toLowerCase() + s.slice(1);
const byText = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0);

/** The index range of a list sorted by `pos` whose items lie inside `scope`. */
const within = (list: readonly { pos: number }[], scope: UseScope): [number, number] => [
  lowerBound(list, scope.from),
  lowerBound(list, scope.to),
];

/** Of several functions with the handler's name, the first at or after the route's line, else the last before it. */
function nearest(list: readonly UseScope[], line: number): UseScope | undefined {
  let after: UseScope | undefined;
  let before: UseScope | undefined;
  for (const s of list) {
    if (s.line >= line) {
      if (!after || s.line < after.line) after = s;
    } else if (!before || s.line > before.line) before = s;
  }
  return after ?? before;
}

function push<K, V>(m: Map<K, V[]>, k: K, v: V, max: number): void {
  const list = m.get(k);
  if (!list) m.set(k, [v]);
  else if (list.length < max) list.push(v);
}

/** Per file, the files each import line resolves to (every import, not only the one that drew an edge). */
export type ImportsAt = ReadonlyMap<string, ReadonlyMap<number, readonly string[]>>;

/** The reads and writes edges of every endpoint whose handler the files' uses reach. */
export function dataEdges(
  nodes: readonly MapNode[],
  edges: readonly MapEdge[],
  files: readonly FileUses[],
  importsAt: ImportsAt,
): MapEdge[] {
  const tables = new Set<string>();
  const byModel = new Map<string, string[]>();
  const byClient = new Map<string, string[]>();
  for (const n of nodes) {
    if (n.kind !== 'table') continue;
    tables.add(n.id);
    const models = n.facts.models;
    if (!Array.isArray(models)) continue;
    for (const m of models.slice(0, 100)) {
      if (typeof m !== 'string' || m === '') continue;
      if (!byModel.get(m)?.includes(n.id)) push(byModel, m, n.id, 16);
      if (!byClient.get(lowerFirst(m))?.includes(n.id)) push(byClient, lowerFirst(m), n.id, 16);
    }
  }
  if (tables.size === 0 || files.length === 0) return [];

  const byRel = new Map<string, FileUses>();
  for (const f of files) if (!byRel.has(f.rel)) byRel.set(f.rel, f);
  // Which file answers each endpoint.
  const handles = new Map<string, string>();
  for (const e of edges) {
    if (e.kind === 'handles' && e.to.startsWith('file:') && !handles.has(e.from)) handles.set(e.from, e.to.slice(5));
  }

  // Per file, on first use: functions by name and by line, imports by local name.
  interface Index {
    named: Map<string, UseScope[]>;
    lines: Map<number, UseScope[]>;
    binds: Map<string, Array<{ name: string; line: number }>>;
  }
  const indexes = new Map<string, Index>();
  const indexOf = (f: FileUses): Index => {
    let idx = indexes.get(f.rel);
    if (idx) return idx;
    idx = { named: new Map(), lines: new Map(), binds: new Map() };
    for (const s of f.scopes) {
      if (s.name !== '') push(idx.named, s.name, s, 32);
      if (!s.class) {
        push(idx.lines, s.line, s, MAX_AT_LINE);
        if (s.at !== undefined && s.at !== s.line) push(idx.lines, s.at, s, MAX_AT_LINE);
      }
    }
    for (const b of f.imports) push(idx.binds, b.local, { name: b.name, line: b.line }, 8);
    indexes.set(f.rel, idx);
    return idx;
  };

  // Every function, call and use looked at costs one: the join's work is bounded whatever the files hold.
  let budget = BUDGET;
  const functionsNamed = (f: FileUses, name: string): Placed[] => {
    const out: Placed[] = [];
    for (const scope of indexOf(f).named.get(name) ?? []) {
      if (--budget <= 0) break;
      if (!scope.class) out.push({ file: f, scope });
    }
    return out;
  };

  /** The functions an imported name stands for: `local` as `f` imports it, or `member` of the module `local` names. */
  const imported = (f: FileUses, local: string, member?: string): Placed[] => {
    const out: Placed[] = [];
    const lines = importsAt.get(f.rel);
    if (!lines) return out;
    for (const b of indexOf(f).binds.get(local) ?? []) {
      const want = member ?? (b.name === '' || b.name === 'default' || b.name === '*' ? local : b.name);
      // The files of the import on the binding's line; a library's import has none.
      for (const rel of (lines.get(b.line) ?? []).slice(0, 64)) {
        const g = byRel.get(rel);
        if (g) out.push(...functionsNamed(g, want));
        if (budget <= 0) return out;
      }
    }
    return out;
  };

  const handlerOf = (ep: MapNode, f: FileUses | undefined): Placed[] => {
    const handler = typeof ep.facts.handler === 'string' ? ep.facts.handler : '';
    const line = ep.line ?? 0;
    if (!f) return [];
    // `views.PostList.as_view`, `controller.list`, `list_orders`: the last part this file or its imports define.
    const parts =
      handler.length > 512
        ? []
        : handler
            .split('.')
            .filter((p) => p !== '')
            .slice(-4);
    for (let i = parts.length - 1; i >= 0; i--) {
      const name = parts[i] ?? '';
      const own = indexOf(f).named.get(name);
      const scope = own ? nearest(own, line) : undefined;
      if (scope) return [{ file: f, scope }];
      const via = imported(f, name);
      if (via.length > 0) return via.slice(0, MAX_HANDLERS);
    }
    // A function written at the route's line: `router.get('/', async (req, res) => …)`, `Deno.serve(async (req) => …)`.
    const at = indexOf(f).lines.get(line) ?? [];
    const outer = at.filter((s) => !at.some((o) => o !== s && o.from <= s.from && s.to <= o.to));
    return outer.slice(0, MAX_HANDLERS).map((scope) => ({ file: f, scope }));
  };

  const callees = (f: FileUses, c: NameCall): Placed[] => {
    if (c.on === undefined) {
      const own = functionsNamed(f, c.name);
      return own.length > 0 ? own : imported(f, c.name);
    }
    if (c.on === 'self' || c.on === 'this') return functionsNamed(f, c.name);
    return imported(f, c.on, c.name);
  };

  const tablesOf = (u: TableUse): readonly string[] => {
    if (u.by === 'table') return tables.has(`table:${u.name}`) ? [`table:${u.name}`] : [];
    return (u.by === 'model' ? byModel.get(u.name) : byClient.get(u.name)) ?? [];
  };

  const out: MapEdge[] = [];
  const endpoints = nodes.filter((n) => n.kind === 'endpoint').sort((a, b) => byText(a.id, b.id));
  for (const ep of endpoints) {
    if (budget <= 0 || out.length >= MAX_TOTAL) break;
    const rel = handles.get(ep.id);
    if (rel === undefined) continue;
    const method = typeof ep.facts.method === 'string' ? ep.facts.method.toUpperCase() : 'ANY';
    const start = handlerOf(ep, byRel.get(rel));
    if (start.length === 0) continue;
    const scopes: Placed[] = [];
    const seen = new Set<string>();
    const add = (p: Placed): void => {
      const key = `${p.file.rel}\u0000${p.scope.from}`;
      if (seen.has(key) || scopes.length >= MAX_SCOPES) return;
      seen.add(key);
      scopes.push(p);
    };
    for (const p of start) add(p);
    // One step: the functions the handler calls by name; what they call is not followed.
    for (const h of start) {
      const calls = h.file.calls;
      const [lo, hi] = within(calls, h.scope);
      for (let i = lo; i < hi && budget > 0 && scopes.length < MAX_SCOPES; i++) {
        budget--;
        const c = calls[i];
        if (c && counts(c, method)) for (const p of callees(h.file, c)) add(p);
      }
    }
    const found = new Map<string, MapEdge>();
    for (const s of scopes) {
      const uses = s.file.uses;
      const [lo, hi] = within(uses, s.scope);
      for (let i = lo; i < hi && budget > 0 && found.size < MAX_EDGES; i++) {
        budget--;
        const u = uses[i];
        if (!u || !counts(u, method)) continue;
        for (const to of tablesOf(u)) {
          const key = `${u.kind}\u0000${to}`;
          if (found.has(key) || found.size >= MAX_EDGES) continue;
          found.set(key, {
            from: ep.id,
            to,
            kind: u.kind,
            evidence: { path: s.file.rel, line: u.line, excerpt: u.excerpt },
          });
        }
      }
    }
    for (const e of found.values()) if (out.length < MAX_TOTAL) out.push(e);
  }
  return out;
}
