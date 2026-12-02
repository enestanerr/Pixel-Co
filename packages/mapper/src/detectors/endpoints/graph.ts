// The cross-file join of `finalize` (docs/10 §6.2, A6.1). A route is declared on an object (an app,
// a router, a plugin's instance); the object gets its prefix where it is mounted, often in another
// file, through a chain that ends at an app. Each object is found from the name the code uses: a
// variable of the same file, or an import followed to the file and the name it exports. A chain that
// cannot be followed to an app keeps the path as found and is unsure. Every walk is bounded: a cycle
// of mounts, a long chain of re-exports or a mount fan-out costs a fixed amount of work.
import type { Confidence, Evidence } from '@seyir/core';
import type { Finding, ScanContext } from '../detector.ts';
import { type Hit, hitOf, routerLike, scopeOf, verdictOf } from './auth.ts';
import { type Modules, modulesOf } from './modules.ts';
import {
  type Binding,
  collector,
  type EndpointRow,
  type ExportDecl,
  flaskJoin,
  type GateDecl,
  type MountDecl,
  type MountHow,
  type ObjDecl,
  type ObjKind,
  type ParamStyle,
  pathParams,
  type Ref,
  type RouteDecl,
  type RouterScan,
  scansOf,
  trimEndSlashes,
  trimStartSlashes,
} from './shape.ts';

/** Imports followed one after another before a name is given up. */
const MAX_HOPS = 8;
/** Mounts followed from an object towards the app. */
const MAX_DEPTH = 12;
/** Prefixes one object may get (a router mounted under several paths). */
const MAX_PREFIXES = 16;
/**
 * Steps of one `finalize`, shared by every walk: a name followed through an import, a re-export or an
 * `export *`, and a step of prefix search. Past it every further name or parent counts as unresolved
 * and every prefix not yet worked out is the object's own, unsure.
 */
const MAX_STEPS = 200_000;

export interface GraphRules {
  /** The route's full path from its object's prefix. */
  join(prefix: string, path: string): string;
  params: ParamStyle;
  /** Whether a route whose object reaches no app is still written, as unsure. */
  loose(route: RouteDecl, scan: RouterScan, obj: ObjDecl | undefined, ctx: ScanContext): boolean;
  /** The framework of a route whose chain reaches no app. */
  guess(scan: RouterScan, ctx: ScanContext): string;
  /** FastAPI: every endpoint lists its dependencies. */
  deps?: boolean;
}

/** The kinds of object each way of mounting takes. */
const MOUNTS: Record<MountHow, readonly ObjKind[]> = {
  include: ['router'],
  mount: ['app'],
  blueprint: ['router'],
  use: ['router', 'app'],
  route: ['app'],
  base: ['app', 'router', 'plugin'],
  plugin: ['plugin'],
  call: ['plugin'],
};

/** `a` then `b` as a prefix; `''` stays the root. */
function joinPrefix(a: string, b: string): string {
  const tail = trimEndSlashes(trimStartSlashes(b));
  const head = trimEndSlashes(a);
  return tail === '' ? head : `${head}/${tail}`;
}

/** The prefix an object gets from one mount, by how the framework joins them. */
function combine(how: MountHow, parent: string, mount: string | undefined, own: ObjDecl): string {
  const op = own.prefix ?? '';
  switch (how) {
    case 'include':
      return parent + (mount ?? '') + op;
    case 'mount':
      return parent + (mount ?? '');
    case 'blueprint':
      // A prefix given at registration replaces the blueprint's own.
      return flaskJoin(parent, mount ?? op);
    case 'route':
      return joinPrefix(joinPrefix(parent, mount ?? ''), op);
    case 'call':
      return parent;
    default:
      return joinPrefix(parent, mount ?? '');
  }
}

/** `spec` then `name` as one Python module name: `.` + `views` is `.views`. */
export const joinModule = (spec: string, name: string): string =>
  spec.endsWith('.') ? `${spec}${name}` : `${spec}.${name}`;

/** The Python module a name path leads to through a binding: `views.detail` → the file of `views`. */
export function pyModuleFile(mods: Modules, from: string, b: Binding, rest: readonly string[]): string | undefined {
  let module = b.spec;
  let parts = [...rest];
  if (b.name !== '') {
    const sub = joinModule(b.spec, b.name);
    if (mods.py(from, sub)) module = sub;
    else parts = [];
  }
  while (parts.length > 0) {
    const next = joinModule(module, parts[0] ?? '');
    if (!mods.py(from, next)) break;
    module = next;
    parts = parts.slice(1);
  }
  return mods.py(from, module);
}

/** The file whose code a handler reference names; the declaring file when it is local or unknown. */
export function fileOfRef(
  mods: Modules,
  rel: string,
  py: boolean,
  bindings: ReadonlyMap<string, Binding>,
  ref: Ref | undefined,
): string {
  if (!ref || 'obj' in ref) return rel;
  if ('spec' in ref) return (py ? mods.py(rel, ref.spec) : mods.js(rel, ref.spec)) ?? rel;
  const [head, ...rest] = ref.name;
  const b = head === undefined ? undefined : bindings.get(head);
  if (!b) return rel;
  return (py ? pyModuleFile(mods, rel, b, rest) : mods.js(rel, b.spec)) ?? rel;
}

export const bindingMap = (list: readonly Binding[]): Map<string, Binding> => {
  const m = new Map<string, Binding>();
  for (const b of list) if (!m.has(b.local)) m.set(b.local, b);
  return m;
};

interface Place {
  scan: RouterScan;
  obj: ObjDecl;
}

interface Prefix {
  prefix: string;
  sure: boolean;
  deps: string[];
  ev: Evidence[];
  /** The app the chain ended at. */
  root?: ObjDecl;
  mounted: boolean;
  /** D-19: the chain was followed to an app, every object on the way known. */
  whole: boolean;
  /** D-19: what may check the caller above the route's own object, and that object's own dependencies. */
  gates: Hit[];
}

/** Hits one chain carries; past it the rest counts as one that cannot be compared (`unsure`, never `no`). */
const MAX_HITS = 32;

const capHits = (list: Hit[]): Hit[] => {
  if (list.length <= MAX_HITS) return list;
  const last = list[MAX_HITS - 1];
  return last ? [...list.slice(0, MAX_HITS - 1), { kind: 'maybe', ev: last.ev }] : list.slice(0, MAX_HITS);
};

const dedupe = (list: readonly string[]): string[] => [...new Set(list)];

/** What `joinRoutes` gives: the findings, and each endpoint with the file of its handler (G-04, G-15–G-17). */
export interface Joined {
  findings: Finding[];
  rows: EndpointRow[];
}

/** Joins the routes of every file with the mounts of every other file into endpoints. */
export function joinRoutes(all: readonly Finding[], ctx: ScanContext, rules: GraphRules): Finding[] {
  return joinEndpoints(all, ctx, rules).findings;
}

/** `joinRoutes`, with the endpoint rows the security checks read. */
export function joinEndpoints(all: readonly Finding[], ctx: ScanContext, rules: GraphRules): Joined {
  const scans = scansOf<RouterScan>(all).filter((s) => typeof s.rel === 'string');
  const mods = modulesOf(ctx);
  const byRel = new Map(scans.map((s) => [s.rel, s]));
  const ids = new Map<RouterScan, Map<string, ObjDecl>>();
  const names = new Map<RouterScan, Map<string, ObjDecl>>();
  const binds = new Map<RouterScan, Map<string, Binding>>();
  for (const s of scans) {
    const byId = new Map<string, ObjDecl>();
    const byName = new Map<string, ObjDecl>();
    for (const o of s.objects ?? []) {
      if (!byId.has(o.id)) byId.set(o.id, o);
      if (o.name !== '' && !byName.has(o.name)) byName.set(o.name, o);
    }
    for (const o of s.objects ?? []) for (const a of o.aliases ?? []) if (!byName.has(a)) byName.set(a, o);
    ids.set(s, byId);
    names.set(s, byName);
    binds.set(s, bindingMap(s.imports ?? []));
  }

  const scanAt = (rel: string | undefined): RouterScan | undefined => (rel === undefined ? undefined : byRel.get(rel));

  let steps = 0;
  /** Whether the shared budget ran out: an answer given after that is unresolved, never a guess. */
  let starved = false;
  const spend = (n: number): boolean => {
    steps += n;
    if (steps > MAX_STEPS) starved = true;
    return !starved;
  };

  function exportPy(g: RouterScan, name: string, depth: number): Place | undefined {
    const o = names.get(g)?.get(name);
    if (o) return { scan: g, obj: o };
    const b = binds.get(g)?.get(name);
    return b ? viaPython(g, b, [], depth + 1) : undefined;
  }

  function viaPython(s: RouterScan, b: Binding, rest: readonly string[], depth: number): Place | undefined {
    // One binding per name: a Python chain never branches, so the hop cap bounds it.
    if (depth > MAX_HOPS || !spend(1)) return undefined;
    let module = b.spec;
    let parts = [...rest];
    if (b.name !== '') {
      const sub = joinModule(b.spec, b.name);
      if (mods.py(s.rel, sub)) module = sub;
      else {
        const g = scanAt(mods.py(s.rel, b.spec));
        return g && rest.length === 0 ? exportPy(g, b.name, depth) : undefined;
      }
    }
    while (parts.length > 1) {
      const next = joinModule(module, parts[0] ?? '');
      if (!mods.py(s.rel, next)) break;
      module = next;
      parts = parts.slice(1);
    }
    const last = parts[0];
    if (parts.length !== 1 || last === undefined) return undefined;
    const g = scanAt(mods.py(s.rel, module));
    return g ? exportPy(g, last, depth) : undefined;
  }

  /** A name looked up in one file's exports. */
  interface Hop {
    scan: RouterScan;
    name: string;
  }

  /** The file and name a JavaScript import binding leads to: `import { a } from './x'` is `a` of `x`. */
  function scriptTarget(s: RouterScan, b: Binding, rest: readonly string[]): Hop | undefined {
    const g = scanAt(mods.js(s.rel, b.spec));
    if (!g) return undefined;
    const [first] = rest;
    if (b.name === '*') {
      if (rest.length === 0) return { scan: g, name: 'default' };
      return rest.length === 1 && first !== undefined ? { scan: g, name: first } : undefined;
    }
    if (rest.length === 0) return { scan: g, name: b.name };
    // A default import of a CommonJS object: `users.router` of `module.exports = { router }`.
    return rest.length === 1 && first !== undefined && b.name === 'default' ? { scan: g, name: first } : undefined;
  }

  const exportsByName = new Map<RouterScan, Map<string, ExportDecl[]>>();
  const exportsNamed = (g: RouterScan, name: string): readonly ExportDecl[] => {
    let m = exportsByName.get(g);
    if (!m) {
      m = new Map();
      for (const e of g.exports ?? []) {
        const list = m.get(e.name);
        if (list) list.push(e);
        else m.set(e.name, [e]);
      }
      exportsByName.set(g, m);
    }
    return m.get(name) ?? [];
  };

  // The files of a file's `export *` lines, each once however it is spelled; kept only when whole.
  const starsByScan = new Map<RouterScan, RouterScan[]>();
  const starsOf = (g: RouterScan): RouterScan[] | undefined => {
    const known = starsByScan.get(g);
    if (known) return known;
    const out: RouterScan[] = [];
    const seen = new Set<RouterScan>();
    for (const spec of g.stars ?? []) {
      if (!spend(1)) return undefined;
      const h = scanAt(mods.js(g.rel, spec));
      if (h && !seen.has(h)) {
        seen.add(h);
        out.push(h);
      }
    }
    starsByScan.set(g, out);
    return out;
  };

  /**
   * One name in one file: the object it is, or the names it leads to with the hops each costs. A
   * named export decides alone (it shadows every `export *`); only a name no export gives is looked up
   * in the star modules.
   */
  function stepJs(g: RouterScan, name: string): { hit: Place } | { next: Array<{ hop: Hop; cost: number }> } {
    for (const e of exportsNamed(g, name)) {
      if (e.obj !== undefined) {
        const o = ids.get(g)?.get(e.obj);
        if (o) return { hit: { scan: g, obj: o } };
      }
      if (e.local !== undefined) {
        const o = names.get(g)?.get(e.local);
        if (o) return { hit: { scan: g, obj: o } };
        const b = binds.get(g)?.get(e.local);
        if (b) {
          // Through the import of this file: one hop to the binding, one to the other file's export.
          const t = scriptTarget(g, b, []);
          return { next: t ? [{ hop: t, cost: 2 }] : [] };
        }
      }
      if (e.spec !== undefined && e.imported !== '*') {
        const h = scanAt(mods.js(g.rel, e.spec));
        if (h) return { next: [{ hop: { scan: h, name: e.imported ?? name }, cost: 1 }] };
      }
    }
    return { next: (starsOf(g) ?? []).map((h) => ({ hop: { scan: h, name }, cost: 1 })) };
  }

  // Answers of whole lookups, by file, name and the hop the lookup starts at; `null` is "not exported".
  const lookups = new Map<string, Place | null>();

  /**
   * The object a file exports under a name, `depth` hops from where the name was used. Each (file,
   * name) is looked at once per lookup, at the fewest hops it is reached in, so a cycle of re-exports
   * or a lattice of `export *` costs work in proportion to its files, not to its paths. A lookup cut
   * by the shared budget answers "not found" and is not kept.
   */
  function exportJs(g: RouterScan, name: string, depth: number): Place | undefined {
    if (depth > MAX_HOPS) return undefined;
    const key = `${g.rel}\u0000${name}\u0000${depth}`;
    const known = lookups.get(key);
    if (known !== undefined) return known ?? undefined;
    const levels: Hop[][] = [[{ scan: g, name }]];
    const best = new Map<string, number>([[`${g.rel}\u0000${name}`, 0]]);
    let found: Place | undefined;
    for (let level = 0; level <= MAX_HOPS - depth && found === undefined && !starved; level++) {
      for (const h of levels[level] ?? []) {
        const at = `${h.scan.rel}\u0000${h.name}`;
        if (best.get(at) !== level) continue;
        if (!spend(1)) break;
        const r = stepJs(h.scan, h.name);
        if ('hit' in r) {
          found = r.hit;
          break;
        }
        if (!spend(r.next.length)) break;
        for (const { hop, cost } of r.next) {
          const to = level + cost;
          const k = `${hop.scan.rel}\u0000${hop.name}`;
          if (to > MAX_HOPS - depth || (best.get(k) ?? Number.POSITIVE_INFINITY) <= to) continue;
          best.set(k, to);
          let bucket = levels[to];
          if (!bucket) {
            bucket = [];
            levels[to] = bucket;
          }
          bucket.push(hop);
        }
      }
    }
    if (found !== undefined || !starved) lookups.set(key, found ?? null);
    return found;
  }

  function viaScript(s: RouterScan, b: Binding, rest: readonly string[], depth: number): Place | undefined {
    const t = scriptTarget(s, b, rest);
    return t ? exportJs(t.scan, t.name, depth + 1) : undefined;
  }

  function resolve(s: RouterScan, ref: Ref): Place | undefined {
    if ('obj' in ref) {
      const o = ids.get(s)?.get(ref.obj);
      return o ? { scan: s, obj: o } : undefined;
    }
    if ('spec' in ref) {
      if (s.py || !spend(1)) return undefined;
      const g = scanAt(mods.js(s.rel, ref.spec));
      return g ? exportJs(g, ref.member ?? 'default', 1) : undefined;
    }
    const [head, ...rest] = ref.name;
    if (head === undefined) return undefined;
    const local = names.get(s)?.get(head);
    if (local) return rest.length === 0 ? { scan: s, obj: local } : undefined;
    const b = binds.get(s)?.get(head);
    if (!b || !spend(1)) return undefined;
    return s.py ? viaPython(s, b, rest, 1) : viaScript(s, b, rest, 1);
  }

  const keyOf = (p: Place): string => `${p.scan.rel}\u0000${p.obj.id}`;

  // Which mount gives each object a prefix; Hono mounts whose child is unknown make every app unsure.
  const mountsOf = new Map<string, Array<{ scan: RouterScan; mount: MountDecl }>>();
  let lostAppMount = false;
  for (const s of scans) {
    for (const m of s.mounts ?? []) {
      for (const c of m.child ?? []) {
        const p = resolve(s, c);
        if (p && MOUNTS[m.how]?.includes(p.obj.kind)) {
          const key = keyOf(p);
          const list = mountsOf.get(key) ?? [];
          list.push({ scan: s, mount: m });
          mountsOf.set(key, list);
        } else if (!p && m.how === 'route') lostAppMount = true;
      }
    }
  }
  // A child the budget left unresolved may be an app mounted under another. That never leaves a root
  // sure: prefix search starts only now, and with the budget spent each object gets its own prefix,
  // unsure (`prefixesOf` spends a step before every answer it has not kept).

  // D-19: the `use` calls and hooks on each object that may check the caller. An argument that is a
  // router or an app of the map is mounted, not run; one known to check nobody is left out.
  interface Gate {
    scan: RouterScan;
    gate: GateDecl;
    kind: 'auth' | 'unknown';
  }
  const gatesOf = new Map<string, Gate[]>();
  for (const s of scans) {
    for (const g of s.gates ?? []) {
      const p = resolve(s, g.on);
      if (!p) continue;
      let auth = false;
      let unknown = false;
      for (const item of g.items ?? []) {
        if (item.child && resolve(s, item.child)) continue;
        // A router the map could not follow, named for sign-in (`app.use('/api', authRouter)`): its
        // name alone is no check of the caller for everything under the prefix, so it is unknown.
        const nameOnly =
          item.kind === 'auth' && item.child !== undefined && typeof item.name === 'string' && routerLike(item.name);
        if (item.kind === 'auth' && !nameOnly) auth = true;
        else if (item.kind === 'unknown' || nameOnly) unknown = true;
      }
      if (!auth && !unknown) continue;
      const key = keyOf(p);
      const list = gatesOf.get(key) ?? [];
      if (list.length < MAX_HITS) list.push({ scan: s, gate: g, kind: auth ? 'auth' : 'unknown' });
      gatesOf.set(key, list);
    }
  }
  /** The gates of an object that run before something declared at `rel`:`line`, as hits under `base`. */
  const gateHits = (p: Place, rel: string, line: number, base: string): Hit[] => {
    const out: Hit[] = [];
    for (const e of gatesOf.get(keyOf(p)) ?? []) {
      if (!(e.gate.always || e.scan.rel !== rel || e.gate.line <= line)) continue;
      const sc = scopeOf(base, e.gate.path);
      const kind = e.gate.open || sc.maybe ? 'maybe' : e.kind;
      out.push(hitOf(kind, e.scan.rel, e.gate, sc.scope));
    }
    return out;
  };
  /** An object's own dependencies (FastAPI `APIRouter(dependencies=…)`): they apply to all it answers. */
  const ownHits = (p: Place): Hit[] => (p.obj.auth ? [hitOf('auth', p.scan.rel, p.obj.auth)] : []);

  const memo = new Map<string, Prefix[]>();

  /**
   * The prefixes of an object `depth` mounts above a route's own; `cut` when a cycle or the depth
   * cap was met below, so the answer is not kept. Answers are kept per depth: a chain is followed
   * at most `MAX_DEPTH` mounts from the route whatever order the files come in.
   */
  function prefixesOf(p: Place, depth: number, onPath: Set<string>): { list: Prefix[]; cut: boolean } {
    const key = keyOf(p);
    const memoKey = `${key}\u0000${depth}`;
    const known = memo.get(memoKey);
    if (known) return { list: known, cut: false };
    if (onPath.has(key)) return { list: [], cut: true };
    const own = p.obj;
    const ownEv: Evidence[] = own.prefix ? [{ path: p.scan.rel, line: own.line, excerpt: own.excerpt }] : [];
    const ownDeps = own.deps ?? [];
    const own0 = ownHits(p);
    const loose: Prefix = {
      prefix: own.prefix ?? '',
      sure: false,
      deps: ownDeps,
      ev: ownEv,
      mounted: false,
      whole: false,
      gates: own0,
    };
    if (depth > MAX_DEPTH || !spend(1)) return { list: [loose], cut: true };
    onPath.add(key);
    const list: Prefix[] = [];
    let cut = false;
    const ms = mountsOf.get(key) ?? [];
    if (ms.length === 0 && own.kind === 'app') {
      const lost = own.fw === 'hono' && lostAppMount;
      list.push({
        prefix: joinPrefix('', own.prefix ?? ''),
        sure: !own.open && !lost,
        deps: ownDeps,
        ev: ownEv,
        root: own,
        mounted: false,
        whole: !lost,
        gates: own0,
      });
    }
    for (const { scan, mount } of ms) {
      if (list.length >= MAX_PREFIXES) break;
      const parent = resolve(scan, mount.parent);
      let ups: Prefix[] = [{ prefix: '', sure: false, deps: [], ev: [], mounted: false, whole: false, gates: [] }];
      if (parent) {
        const r = prefixesOf(parent, depth + 1, onPath);
        cut ||= r.cut;
        ups = r.list;
      }
      const at: Evidence = { path: scan.rel, line: mount.line, excerpt: mount.excerpt };
      const mountHits = mount.auth ? [hitOf('auth', scan.rel, mount.auth)] : [];
      for (const up of ups) {
        const above = parent ? gateHits(parent, scan.rel, mount.line, up.prefix) : [];
        for (const mp of mount.prefixes ?? [undefined]) {
          if (list.length >= MAX_PREFIXES) break;
          const next: Prefix = {
            prefix: combine(mount.how, up.prefix, mp, own),
            sure: up.sure && !mount.open && !own.open,
            deps: [...up.deps, ...(mount.deps ?? []), ...ownDeps],
            ev: [at, ...ownEv, ...up.ev],
            mounted: true,
            whole: up.whole && parent !== undefined,
            gates: capHits([...own0, ...mountHits, ...above, ...up.gates]),
          };
          if (up.root) next.root = up.root;
          list.push(next);
        }
      }
    }
    onPath.delete(key);
    // Mounted only through a cycle, or by nothing: the path as found.
    if (list.length === 0) list.push(loose);
    if (!cut) memo.set(memoKey, list);
    return { list, cut };
  }

  const out = collector(ctx.openEndpoints);
  // The prefixes of each object that has routes, worked out once even when a cycle kept them unsaved.
  const tops = new Map<string, Prefix[]>();
  for (const s of scans) {
    const bindings = binds.get(s) ?? new Map<string, Binding>();
    for (const r of s.routes ?? []) {
      const place = resolve(s, r.on);
      let prefixes: Prefix[];
      if (place) {
        const key = keyOf(place);
        prefixes = tops.get(key) ?? prefixesOf(place, 0, new Set()).list;
        tops.set(key, prefixes);
        const reached = prefixes.some((p) => p.root !== undefined);
        if (place.obj.kind === 'plugin' && !reached && !rules.loose(r, s, place.obj, ctx)) continue;
      } else {
        if (!rules.loose(r, s, undefined, ctx)) continue;
        prefixes = [{ prefix: '', sure: false, deps: [], ev: [], mounted: false, whole: false, gates: [] }];
      }
      const handlerFile = fileOfRef(mods, s.rel, s.py, bindings, r.use);
      // D-19: what the route itself names before its handler.
      const own: Hit[] = [];
      if (r.auth) own.push(hitOf('auth', s.rel, r.auth));
      if (r.unknown) own.push(hitOf('unknown', s.rel, r.unknown));
      for (const p of prefixes) {
        const framework = p.root?.fw || place?.obj.fw || rules.guess(s, ctx);
        const router =
          place && (place.obj.kind !== 'app' || p.mounted) && place.obj.name !== '' ? place.obj.name : undefined;
        const confidence: Confidence = p.sure && !r.methodsOpen && !r.open ? 'certain' : 'unsure';
        const hits = [...own, ...(place ? gateHits(place, s.rel, r.line, p.prefix) : []), ...p.gates];
        for (const path of r.paths) {
          const full = rules.join(p.prefix, path);
          const auth = verdictOf(hits, full, p.whole && place !== undefined);
          for (const method of r.methods) {
            out.endpoint({
              rel: s.rel,
              line: r.line,
              excerpt: r.excerpt,
              method,
              path: full,
              handler: r.handler,
              ...(router ? { router } : {}),
              framework,
              params: pathParams(full, rules.params),
              ...(rules.deps ? { dependencies: dedupe([...p.deps, ...(r.deps ?? [])]) } : {}),
              confidence,
              handlerFile,
              more: p.ev,
              auth,
              ...(r.valid ? { valid: true } : {}),
            });
          }
        }
      }
    }
  }
  return { findings: out.findings(), rows: out.rows() };
}
