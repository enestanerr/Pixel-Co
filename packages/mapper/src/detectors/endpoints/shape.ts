// What the endpoint detectors share (docs/10 §6.2): the endpoint and page nodes, the `handles`
// edge, the plain data a detector keeps for one file until `finalize` joins the files, and the
// path rules of each framework. Every text taken from the scanned code is cleaned one way: control
// characters dropped, secrets hidden, clipped. Paths are joined and read by position, without a
// regular expression that could backtrack on a hostile file.
import {
  type Confidence,
  type Evidence,
  fileRole,
  type MapEdge,
  type MapNode,
  redactClip,
  withoutControls,
} from '@seyir/core';
import type { Finding, ScanContext } from '../detector.ts';
import { expectedOpen, type Mark, type MarkKind, type Verdict } from './auth.ts';

/** Whether the project uses one of these frameworks (stack names of `scan/stacks.ts`). */
export const hasStack = (ctx: ScanContext, ...names: string[]): boolean =>
  ctx.stacks.some((s) => s.kind === 'framework' && names.includes(s.name));

/** A type stub declares names and runs nothing. */
const isStub = (rel: string): boolean =>
  rel.endsWith('.pyi') || rel.endsWith('.d.ts') || rel.endsWith('.d.mts') || rel.endsWith('.d.cts');

/** The project's code files in these languages; a test's own routes are not the project's API. */
export const sourceFiles = (ctx: ScanContext, langs: readonly string[]): string[] =>
  ctx.files.filter((f) => langs.includes(f.lang) && !isStub(f.rel) && fileRole(f.rel) !== 'test').map((f) => f.rel);

/** Whether the file imports a web framework other than these. */
export const importsOther = (scan: { fw: readonly string[] }, mine: readonly string[]): boolean =>
  scan.fw.some((m) => !mine.includes(m));

/** A line is looked at up to this many characters: a hostile file may hold a megabyte on one line. */
export const MAX_LINE = 4096;
export const MAX_EXCERPT = 160;
export const MAX_PATH = 256;
export const MAX_NAME = 120;
/** Records of one kind kept for one file; a hostile file cannot grow the stored facts without bound. */
export const MAX_RECORDS = 2000;
/** Items read from one list literal (`methods=[...]`, an array of paths). */
export const MAX_LIST = 32;
/** Evidence lines on one endpoint: its own line, then the lines its prefix comes from. */
export const MAX_EVIDENCE = 6;
/** Endpoints one detector writes at most. */
export const MAX_ENDPOINTS = 20_000;

/** Code text as the map may keep it: controls dropped, secrets hidden, clipped (TH-11, İ-07). */
export function clean(text: string, max: number): string {
  const head = text.length > MAX_LINE ? text.slice(0, MAX_LINE) : text;
  return redactClip(withoutControls(head).trim(), max);
}

/** The excerpt of each line of `text`, split once on first use. */
export function excerpts(text: string): (line: number) => string {
  let lines: string[] | undefined;
  return (line) => {
    lines ??= text.split('\n');
    const raw = lines[line - 1] ?? '';
    return clean(raw.endsWith('\r') ? raw.slice(0, -1) : raw, MAX_EXCERPT);
  };
}

// --- Data kept per file until `finalize` ---------------------------------------------------------

/** A value as the code names it: a dotted name, an object of the same file, or a module loaded inline. */
export type Ref = { name: string[] } | { obj: string } | { spec: string; member?: string };

/** `app` answers at the root unless mounted; a `router` needs a mount; a `plugin` is a function's first parameter. */
export type ObjKind = 'app' | 'router' | 'plugin';

export interface ObjDecl {
  /** Unique in its file: the variable name, `fn:<name>`, `fn:default` or `fn@<offset>`. */
  id: string;
  kind: ObjKind;
  /** The framework that made it; `''` for a plugin, which takes its parent's. */
  fw: string;
  /** The variable or function name; `''` for an anonymous function. */
  name: string;
  /** Its own prefix (`APIRouter(prefix=…)`, `Blueprint(url_prefix=…)`, Hono `basePath`). */
  prefix?: string;
  /** Its own prefix is not a literal. */
  open?: true;
  /** FastAPI dependencies of the router or app. */
  deps?: string[];
  /** A plugin parameter whose type names the framework (`app: FastifyInstance`). */
  typed?: true;
  /** Names of functions that build and return it (`const users = (db) => { …; return router; }`). */
  aliases?: string[];
  /** A check of the caller every route of it and below gets (`APIRouter(dependencies=[Depends(auth)])`, D-19). */
  auth?: Mark;
  line: number;
  excerpt: string;
}

export interface RouteDecl {
  /** The object the route is declared on. */
  on: Ref;
  /** Upper case; `ANY` for a route that answers every method. */
  methods: string[];
  /** The methods were not literals: written as `ANY`, unsure. */
  methodsOpen?: true;
  /** As written; several for an array of paths. */
  paths: string[];
  /** A piece of the path before it is not a literal (`app.basePath(base).get(…)`): unsure. */
  open?: true;
  handler: string;
  /** Where the handler comes from, to find its file. */
  use?: Ref;
  /** The handler is a function written in place. */
  inline?: true;
  /** How many parameters that function takes: `(req, res) =>` is a route handler's shape. */
  arity?: number;
  deps?: string[];
  /** A check of the caller on the route itself: a dependency, a decorator, a middleware before the handler (D-19). */
  auth?: Mark;
  /** A middleware before the handler whose name says nothing (D-19): the route is unsure. */
  unknown?: Mark;
  /** The route declares what its input must look like (a typed FastAPI parameter, a Fastify `schema`; G-16). */
  valid?: true;
  line: number;
  excerpt: string;
}

/** One argument of `use(…)`, `add_middleware(…)` or a hook: a middleware, or a router when it resolves to one. */
export interface GateItem {
  name: string;
  kind: MarkKind;
  /** The value, to tell a mounted router from a middleware in `finalize`. */
  child?: Ref;
}

/** Middleware registered on an object: it runs before the routes and the mounts that come after it. */
export interface GateDecl {
  on: Ref;
  /** The path it is registered under, as written (`/api`, `/api/*`); absent for every path. */
  path?: string;
  /** The path is not a literal. */
  open?: true;
  /** It runs before every route of the object whatever the order (Starlette middleware, Flask hooks). */
  always?: true;
  items: GateItem[];
  line: number;
  excerpt: string;
}

/**
 * How a child gets its prefix: FastAPI `include_router` (`include`) and `mount`, Flask
 * `register_blueprint` (`blueprint`), Express `use`, Hono `route` and `basePath` (`base`), Fastify
 * `register` (`plugin`), a function called with the object (`call`).
 */
export type MountHow = 'include' | 'mount' | 'blueprint' | 'use' | 'route' | 'base' | 'plugin' | 'call';

export interface MountDecl {
  parent: Ref;
  /** Candidates: the ones that turn out to be routers are mounted (Express `use` takes middleware too). */
  child: Ref[];
  how: MountHow;
  /** Literal prefixes; absent when the call gives none. */
  prefixes?: string[];
  /** A prefix that is not a literal. */
  open?: true;
  deps?: string[];
  /** A check of the caller the mounted child gets (`include_router(…, dependencies=[Depends(auth)])`). */
  auth?: Mark;
  line: number;
  excerpt: string;
}

/** A name bound by an import: `from x import a as b` → `{ local: 'b', spec: 'x', name: 'a' }`. */
export interface Binding {
  local: string;
  /** The module as written. */
  spec: string;
  /** The imported name; `default`; `*` for a namespace or `require`; `''` for a Python module. */
  name: string;
}

/** A JavaScript export: of a local name, of an object, or of another module's name. */
export interface ExportDecl {
  name: string;
  local?: string;
  obj?: string;
  spec?: string;
  imported?: string;
}

/** What a router-style detector keeps of one file: objects, routes, mounts and the names it imports. */
export interface RouterScan {
  rel: string;
  py: boolean;
  objects: ObjDecl[];
  routes: RouteDecl[];
  mounts: MountDecl[];
  imports: Binding[];
  exports: ExportDecl[];
  /** `export * from '…'`. */
  stars: string[];
  /** The framework packages the file imports. */
  fw: string[];
  /** Middleware and hooks on the file's objects (D-19). */
  gates?: GateDecl[];
}

const SCAN = 'endpoint-scan:';

/** A finding that carries one file's data to `finalize`; `finalize` never returns it. */
export function scanFinding(rel: string, scan: object): Finding {
  const node: MapNode = {
    id: `${SCAN}${rel}`,
    kind: 'endpoint',
    layer: 'api',
    title: '',
    path: rel,
    facts: { scan },
    evidence: [{ path: rel, line: 1, excerpt: '' }],
    confidence: 'unsure',
  };
  return { type: 'node', node };
}

/** The data `scanFinding` carried, in the order the files came. */
export function scansOf<T>(all: readonly Finding[]): T[] {
  const out: T[] = [];
  for (const f of all) {
    if (f.type !== 'node' || !f.node.id.startsWith(SCAN)) continue;
    const scan = f.node.facts.scan;
    if (scan && typeof scan === 'object') out.push(scan as T);
  }
  return out;
}

// --- Nodes and edges -----------------------------------------------------------------------------

export interface EndpointInput {
  rel: string;
  line: number;
  excerpt: string;
  method: string;
  path: string;
  handler: string;
  router?: string;
  framework: string;
  params: string[];
  dependencies?: string[];
  confidence: Confidence;
  /** The file whose code answers: the `handles` edge goes there. */
  handlerFile: string;
  /** Lines the prefix comes from, after the route's own line. */
  more?: readonly Evidence[];
  /** D-19: whether something on the way checks the caller; `unsure` when not given. */
  auth?: Verdict;
  /** The route declares the shape of its input (G-16). */
  valid?: boolean;
  /**
   * The path without a base the whole site sits under (Next.js `basePath`): the words of an endpoint
   * expected to answer anyone are looked for here, so a base of `/docs` does not open every endpoint.
   */
  route?: string;
}

export interface PageInput {
  rel: string;
  line: number;
  excerpt: string;
  route: string;
  framework: string;
  confidence: Confidence;
}

const RANK: Record<Confidence, number> = { certain: 2, likely: 1, unsure: 0 };

/** An endpoint as the security checks read it in `finalize` (G-04, G-15…G-17). */
export interface EndpointRow {
  node: MapNode;
  handlerFile: string;
  valid: boolean;
}

/**
 * Collects nodes and edges once each; of two nodes with one id the surer stays, else the first.
 * Each endpoint gets its D-19 facts: `auth`, `authEvidence` when it is `yes`, and `expectedOpen` when
 * its path is one that answers anyone (`openEndpoints` adds to the built-in list).
 */
export function collector(openEndpoints?: readonly string[]): {
  endpoint(e: EndpointInput): void;
  page(p: PageInput): void;
  findings(): Finding[];
  rows(): EndpointRow[];
} {
  const nodes = new Map<string, MapNode>();
  const edges = new Map<string, MapEdge>();
  const meta = new Map<string, { handlerFile: string; valid: boolean }>();
  let count = 0;
  const put = (n: MapNode): boolean => {
    const had = nodes.get(n.id);
    if (had && RANK[had.confidence] >= RANK[n.confidence]) return false;
    if (!had && count >= MAX_ENDPOINTS) return false;
    if (!had) count++;
    nodes.set(n.id, n);
    return true;
  };
  return {
    endpoint(e) {
      const id = `endpoint:${e.rel}#${e.method} ${e.path}`;
      const own: Evidence = { path: e.rel, line: e.line, excerpt: e.excerpt };
      const evidence = [own];
      for (const m of e.more ?? []) {
        if (evidence.length >= MAX_EVIDENCE) break;
        if (!evidence.some((x) => x.path === m.path && x.line === m.line)) evidence.push(m);
      }
      const facts: Record<string, unknown> = { method: e.method, path: e.path, handler: e.handler };
      if (e.router) facts.router = e.router;
      facts.framework = e.framework;
      facts.params = e.params;
      if (e.dependencies) facts.dependencies = e.dependencies;
      facts.auth = e.auth?.auth ?? 'unsure';
      if (e.auth?.auth === 'yes' && e.auth.evidence) facts.authEvidence = e.auth.evidence;
      if (expectedOpen(e.method, e.path, openEndpoints, e.route)) facts.expectedOpen = true;
      const node: MapNode = {
        id,
        kind: 'endpoint',
        layer: 'api',
        title: `${e.method} ${e.path}`,
        path: e.rel,
        line: e.line,
        facts,
        evidence,
        confidence: e.confidence,
      };
      if (put(node)) {
        edges.set(id, { from: id, to: `file:${e.handlerFile}`, kind: 'handles', evidence: own });
        meta.set(id, { handlerFile: e.handlerFile, valid: e.valid === true });
      }
    },
    page(p) {
      put({
        id: `page:${p.rel}#${p.route}`,
        kind: 'page',
        layer: 'frontend',
        title: p.route,
        path: p.rel,
        line: p.line,
        facts: { route: p.route, framework: p.framework },
        evidence: [{ path: p.rel, line: p.line, excerpt: p.excerpt }],
        confidence: p.confidence,
      });
    },
    findings() {
      const out: Finding[] = [];
      for (const n of nodes.values()) out.push({ type: 'node', node: n });
      for (const e of edges.values()) out.push({ type: 'edge', edge: e });
      return out;
    },
    rows() {
      const out: EndpointRow[] = [];
      for (const n of nodes.values()) {
        const m = meta.get(n.id);
        if (n.kind === 'endpoint' && m) out.push({ node: n, handlerFile: m.handlerFile, valid: m.valid });
      }
      return out;
    },
  };
}

/** The less sure of two. */
export const weaker = (a: Confidence, b: Confidence): Confidence => (RANK[a] <= RANK[b] ? a : b);

// --- Paths ---------------------------------------------------------------------------------------

const SLASH = 47;

export function trimEndSlashes(s: string): string {
  let end = s.length;
  while (end > 0 && s.charCodeAt(end - 1) === SLASH) end--;
  return s.slice(0, end);
}

export function trimStartSlashes(s: string): string {
  let at = 0;
  while (at < s.length && s.charCodeAt(at) === SLASH) at++;
  return s.slice(at);
}

/** Express, Hono and Fastify: `/api` + `/` is `/api`, `/api/` + `/users` is `/api/users`. */
export function joinUrl(prefix: string, path: string): string {
  const head = trimEndSlashes(prefix);
  if (path === '' || path === '/') return head === '' ? '/' : head;
  return `${head}/${trimStartSlashes(path)}`;
}

/** Flask: `'/'.join((prefix.rstrip('/'), rule.lstrip('/')))`, and no prefix leaves the rule as it is. */
export function flaskJoin(prefix: string, rule: string): string {
  if (prefix === '') return rule;
  if (rule === '') return prefix;
  return `${trimEndSlashes(prefix)}/${trimStartSlashes(rule)}`;
}

/** NestJS: the global prefix, the controller's path and the method's path, each without its slashes. */
export function nestJoin(parts: readonly string[]): string {
  const kept = parts.map((p) => trimStartSlashes(trimEndSlashes(p))).filter((p) => p !== '');
  return `/${kept.join('/')}`;
}

export type ParamStyle = 'brace' | 'angle' | 'colon' | 'bracket' | 'django';

const isNameChar = (c: number): boolean =>
  (c >= 48 && c <= 57) || (c >= 65 && c <= 90) || (c >= 97 && c <= 122) || c === 95;

/** The text between `open` and `close` from `from`, or undefined when `close` does not come. */
function between(s: string, from: number, close: string): { inner: string; end: number } | undefined {
  const end = s.indexOf(close, from);
  return end < 0 ? undefined : { inner: s.slice(from, end), end };
}

/**
 * Path parameters in the framework's own syntax: FastAPI `{id}` and `{p:path}`, Flask and Django
 * `<int:id>`, Django `(?P<id>…)` too, Express, Hono, Fastify and NestJS `:id` (and Express 5
 * `*name`), Next.js `[id]`, `[...slug]`, `[[...slug]]`.
 */
export function pathParams(path: string, style: ParamStyle): string[] {
  const out: string[] = [];
  const add = (name: string) => {
    const n = name.trim();
    if (n !== '' && n.length <= MAX_NAME && !out.includes(n) && out.length < MAX_LIST) out.push(n);
  };
  let i = 0;
  while (i < path.length && out.length < MAX_LIST) {
    const c = path[i];
    if (style === 'brace' && c === '{') {
      const b = between(path, i + 1, '}');
      if (!b) break;
      add(b.inner.split(':')[0] ?? '');
      i = b.end + 1;
    } else if ((style === 'angle' || style === 'django') && c === '<') {
      const b = between(path, i + 1, '>');
      if (!b) break;
      const colon = b.inner.lastIndexOf(':');
      add(colon < 0 ? b.inner : b.inner.slice(colon + 1));
      i = b.end + 1;
    } else if (style === 'django' && c === '(' && path.startsWith('?P<', i + 1)) {
      const b = between(path, i + 4, '>');
      if (!b) break;
      add(b.inner);
      i = b.end + 1;
    } else if (style === 'colon' && (c === ':' || (c === '*' && isNameChar(path.charCodeAt(i + 1))))) {
      let j = i + 1;
      while (j < path.length && isNameChar(path.charCodeAt(j))) j++;
      if (j > i + 1) add(path.slice(i + 1, j));
      i = j;
    } else if (style === 'bracket' && c === '[') {
      const double = path[i + 1] === '[';
      const b = between(path, i + (double ? 2 : 1), ']');
      if (!b) break;
      add(b.inner.startsWith('...') ? b.inner.slice(3) : b.inner);
      i = b.end + (double ? 2 : 1);
    } else i++;
  }
  return out;
}
