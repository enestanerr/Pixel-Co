// D-05 Next.js (docs/10 §6.2): route handlers (`app/**/route.ts` and the methods it exports),
// API routes (`pages/api/**`, any method) and pages (`app/**/page.tsx`, `pages/**`), each at the
// route its path gives: route groups `(x)` and parallel slots `@x` dropped, private folders `_x` and
// intercepting routes `(.)x` skipped, dynamic segments `[id]` kept as written. `src/app` and
// `src/pages` count only when the project has no `app` or `pages` of its own, as Next.js reads
// them, and a literal `basePath` in `next.config.*` goes before every route.
//
// The pages of the other file-system routers come from their paths alone, written the same way
// (decision 0024): Nuxt `pages/**/*.vue` (`app/pages` when there is no `pages`), SvelteKit
// `src/routes/**/+page.svelte`, Astro `src/pages/**/*.astro|.md|.mdx`. Each is read only in the
// folder of a package the map found that framework in, under the base path its config gives
// (`app.baseURL`, `kit.paths.base`, `base`); a base that is not a literal makes its pages unsure.
import { fileRole } from '@seyir/core';
import type { Node } from 'web-tree-sitter';
import { baseOf } from '../../scan/manifests.ts';
import { endpointIssues, traceFinding } from '../../security/endpoints.ts';
import type { Detector, Finding, ParsedFile, ScanContext } from '../detector.ts';
import { type Hit, hitOf, type Mark, verdictOf } from './auth.ts';
import { jsString, propOf } from './script.ts';
import {
  clean,
  collector,
  type EndpointRow,
  excerpts,
  MAX_EXCERPT,
  MAX_LINE,
  MAX_NAME,
  MAX_PATH,
  pathParams,
  scanFinding,
  scansOf,
  sourceFiles,
  trimEndSlashes,
} from './shape.ts';

const HTTP = new Set(['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'HEAD', 'OPTIONS']);
/** Next.js's default `pageExtensions`. */
const PAGE_EXT = new Set(['tsx', 'ts', 'jsx', 'js']);
const CONFIGS = ['next.config.js', 'next.config.mjs', 'next.config.cjs', 'next.config.ts', 'next.config.mts'];
/** Nodes of a config file looked at for `basePath`. */
const MAX_CONFIG_NODES = 50_000;

interface Export {
  handler: string;
  line: number;
  excerpt: string;
}

interface NextScan {
  rel: string;
  /** Exported HTTP methods of a route handler. */
  methods: Array<Export & { method: string }>;
  def?: Export;
  basePath?: string;
  /** `basePath` is set, but not to a literal. */
  basePathOpen?: true;
  /** A page file of another router: its first line with text, for the evidence. */
  head?: { line: number; excerpt: string };
  /** D-19: a route file that reads the session (`getServerSession(…)`, `auth()`), at its first such line. */
  session?: Mark;
  /** D-19: `middleware.ts` (`proxy.ts`): what it is, and the paths its `config.matcher` gives. */
  mw?: Mark & { auth: boolean; matchers?: string[]; open?: true };
}

/** Calls that read who is calling, in a route handler (D-19). */
const SESSION_CALLS = [
  'getServerSession(',
  'getServerAuthSession(',
  'auth(',
  'currentUser(',
  'cookies(',
  'getToken(',
  'getAuth(',
  'getSession(',
  'getUser(',
  'getIronSession(',
  'validateRequest(',
  'verifySession(',
  'withAuth(',
  'withApiAuthRequired(',
  'requireAuth(',
  'requireUser(',
  'requireSession(',
  'verifyToken(',
  'jwtVerify(',
];

/** Words of a middleware file that reads who is calling. */
const MW_AUTH = ['auth', 'session', 'jwt', 'clerk', 'token', 'getuser', 'authorization', 'login', 'signin'];

/** Lines of a file looked at for a session read, and characters of a middleware file. */
const MAX_SCAN_LINES = 20_000;
const MAX_MW_TEXT = 256 * 1024;

/** The first line holding one of `words`, each line cut to its first `MAX_LINE` characters. */
function firstLine(t: string, words: readonly string[]): Mark | undefined {
  let start = 0;
  for (let n = 1; n <= MAX_SCAN_LINES && start <= t.length; n++) {
    const nl = t.indexOf('\n', start);
    const end = nl < 0 ? t.length : nl;
    const line = t.slice(start, Math.min(end, start + MAX_LINE));
    if (words.some((w) => line.includes(w))) return { line: n, excerpt: clean(line, MAX_EXCERPT) };
    if (nl < 0) break;
    start = nl + 1;
  }
  return undefined;
}

/** `middleware.ts`: its first export, whether it reads the caller, and `config.matcher` (Next.js). */
function readMiddleware(file: ParsedFile, root: Node): NextScan {
  const text = excerpts(file.text);
  const low = (file.text.length > MAX_MW_TEXT ? file.text.slice(0, MAX_MW_TEXT) : file.text).toLowerCase();
  let line = 1;
  let matchers: string[] | undefined;
  let open = false;
  let first = true;
  for (const n of root.namedChildren) {
    if (n?.type !== 'export_statement') continue;
    if (first) line = n.startPosition.row + 1;
    first = false;
    const decl = n.childForFieldName('declaration');
    if (decl?.type !== 'lexical_declaration' && decl?.type !== 'variable_declaration') continue;
    for (const d of decl.namedChildren) {
      if (d?.type !== 'variable_declarator' || d.childForFieldName('name')?.text !== 'config') continue;
      const obj = d.childForFieldName('value');
      const m = obj?.type === 'object' ? propOf(obj, 'matcher') : undefined;
      if (!m) continue;
      const list: string[] = [];
      for (const item of m.type === 'array' ? m.namedChildren : [m]) {
        if (!item) continue;
        const src = item.type === 'object' ? propOf(item, 'source') : item;
        const v = jsString(src);
        if (v === undefined) open = true;
        else if (list.length < 32) list.push(v);
      }
      matchers = list;
    }
  }
  const mw: NonNullable<NextScan['mw']> = {
    line,
    excerpt: text(line),
    auth: MW_AUTH.some((w) => low.includes(w)),
  };
  if (matchers) mw.matchers = matchers;
  if (open) mw.open = true;
  return { rel: file.rel, methods: [], mw };
}

/**
 * Whether a matcher of `middleware.ts` covers a route: a path as written, a path before `:x*`/`:x+`,
 * or the usual `/((?!api|_next/static).*)` (every path but those); `maybe` when it cannot be compared.
 */
function matcherCovers(pattern: string, route: string): boolean | 'maybe' {
  const neg = '/((?!';
  if (pattern.startsWith(neg) && pattern.endsWith(').*)')) {
    const inner = pattern.slice(neg.length, -').*)'.length);
    if (inner.includes('(') || inner.includes(')')) return 'maybe';
    const tail = route.startsWith('/') ? route.slice(1) : route;
    return !inner.split('|').some((alt) => alt !== '' && tail.startsWith(alt));
  }
  const colon = pattern.indexOf('/:');
  if (colon >= 0) {
    const rest = pattern.slice(colon + 2);
    const mod = rest.at(-1);
    const name = rest.slice(0, -1);
    const plain = name.length > 0 && [...name].every((c) => /[A-Za-z0-9_]/.test(c));
    if (!plain || (mod !== '*' && mod !== '+')) return 'maybe';
    const head = pattern.slice(0, colon);
    if (head.includes('(') || head.includes('*') || head.includes(':')) return 'maybe';
    return head === '' || route === head || route.startsWith(`${head}/`);
  }
  if (pattern.includes('(') || pattern.includes('*') || pattern.includes(':')) return 'maybe';
  const p = pattern.length > 1 ? trimEndSlashes(pattern) : pattern;
  return route === p;
}

// --- The other file-system routers -----------------------------------------------------------

type FsName = 'nuxt' | 'sveltekit' | 'astro';

interface FsRouter {
  /** The folder of pages in the app's folder; with a second one, the second is read when the first holds no file. */
  dirs: readonly string[];
  /** The route of a file from its parts below the folder; undefined when the file is no page. */
  route(parts: readonly string[]): string | undefined;
}

const isGroup = (s: string): boolean => s.length > 2 && s.startsWith('(') && s.endsWith(')');

/** Nuxt: the file's name without `.vue`, `index` its folder, groups `(x)` dropped; a part starting with `-` is ignored. */
function nuxtRoute(parts: readonly string[]): string | undefined {
  const name = parts.at(-1) ?? '';
  if (!name.endsWith('.vue') || name.length === '.vue'.length || parts.some((p) => p.startsWith('-'))) return undefined;
  const segs = [...parts.slice(0, -1).filter((s) => !isGroup(s)), name.slice(0, -'.vue'.length)];
  if (segs.at(-1) === 'index') segs.pop();
  return `/${segs.join('/')}`;
}

/** SvelteKit: a folder with `+page.svelte` (or `+page@….svelte`) is a page; groups `(x)` dropped. */
function svelteKitRoute(parts: readonly string[]): string | undefined {
  const name = parts.at(-1) ?? '';
  if (name !== '+page.svelte' && !(name.startsWith('+page@') && name.endsWith('.svelte'))) return undefined;
  return `/${parts
    .slice(0, -1)
    .filter((s) => !isGroup(s))
    .join('/')}`;
}

const ASTRO_EXT = ['.astro', '.md', '.mdx'];

/** Astro: the file's name without its ending, `index` its folder; a part starting with `_` is no page. */
function astroRoute(parts: readonly string[]): string | undefined {
  const name = parts.at(-1) ?? '';
  const ext = ASTRO_EXT.find((e) => name.endsWith(e) && name.length > e.length);
  if (!ext || parts.some((p) => p.startsWith('_'))) return undefined;
  const segs = [...parts.slice(0, -1), name.slice(0, -ext.length)];
  if (segs.at(-1) === 'index') segs.pop();
  return `/${segs.join('/')}`;
}

const FS_ROUTERS: Readonly<Record<FsName, FsRouter>> = {
  nuxt: { dirs: ['pages', 'app/pages'], route: nuxtRoute },
  sveltekit: { dirs: ['src/routes'], route: svelteKitRoute },
  astro: { dirs: ['src/pages'], route: astroRoute },
};
const FS_NAMES = Object.keys(FS_ROUTERS) as FsName[];

/** Each router's config files and the key path of its base path. */
const FS_CONFIGS: ReadonlyMap<string, { fw: FsName; keys: readonly string[] }> = new Map([
  ...['ts', 'js', 'mjs', 'mts', 'cjs'].map((e) => [
    `nuxt.config.${e}`,
    { fw: 'nuxt' as const, keys: ['app', 'baseURL'] },
  ]),
  ...['js', 'mjs', 'ts', 'cjs'].map((e) => [
    `svelte.config.${e}`,
    { fw: 'sveltekit' as const, keys: ['kit', 'paths', 'base'] },
  ]),
  ...['mjs', 'js', 'ts', 'mts', 'cjs'].map((e) => [`astro.config.${e}`, { fw: 'astro' as const, keys: ['base'] }]),
] as Array<[string, { fw: FsName; keys: readonly string[] }]>);

/** The endings of the page files these routers read; none of them is parsed. */
const FS_EXTS = ['.vue', '.svelte', '.astro', '.md', '.mdx'];

/** The folders of the packages the map found a framework in. */
const stackRoots = (ctx: ScanContext, name: string): string[] =>
  ctx.stacks.filter((s) => s.kind === 'framework' && s.name === name).map((s) => s.path);

const keyOf = (n: Node | null | undefined): string | undefined =>
  n?.type === 'property_identifier' ? n.text : jsString(n);

const DEFINE = new Set(['defineConfig', 'defineNuxtConfig']);

/** The config object itself: exported, assigned, kept in a variable or given to `defineConfig(…)`. */
function isConfigObject(obj: Node): boolean {
  let p = obj.parent;
  while (
    p &&
    (p.type === 'satisfies_expression' || p.type === 'as_expression' || p.type === 'parenthesized_expression')
  )
    p = p.parent;
  if (p?.type === 'export_statement' || p?.type === 'variable_declarator' || p?.type === 'assignment_expression')
    return true;
  if (p?.type !== 'arguments') return false;
  const fn = p.parent?.childForFieldName('function');
  return fn?.type === 'identifier' && DEFINE.has(fn.text);
}

/**
 * The pair or shorthand property at this key path of nested objects: `kit.paths.base` is `base` in
 * the object of `paths` in the object of `kit` in the config object.
 */
function atKeyPath(n: Node, keys: readonly string[]): boolean {
  let cur: Node = n;
  for (let i = keys.length - 1; i >= 0; i--) {
    const own = cur.type === 'shorthand_property_identifier' ? cur.text : keyOf(cur.childForFieldName('key'));
    if (own !== keys[i]) return false;
    const obj = cur.parent;
    if (obj?.type !== 'object') return false;
    if (i === 0) return isConfigObject(obj);
    const up = obj.parent;
    if (up?.type !== 'pair') return false;
    cur = up;
  }
  return false;
}

/** The base path a Nuxt, SvelteKit or Astro config sets; open when it is not a literal. */
function readBase(file: ParsedFile, root: Node, keys: readonly string[]): NextScan | undefined {
  const last = keys.at(-1);
  const stack: Node[] = [root];
  let seen = 0;
  while (stack.length > 0 && seen++ < MAX_CONFIG_NODES) {
    const n = stack.pop();
    if (!n) break;
    if (n.type === 'shorthand_property_identifier' && n.text === last && atKeyPath(n, keys))
      return { rel: file.rel, methods: [], basePathOpen: true };
    if (n.type === 'pair' && keyOf(n.childForFieldName('key')) === last && atKeyPath(n, keys)) {
      const v = jsString(n.childForFieldName('value'));
      return v === undefined
        ? { rel: file.rel, methods: [], basePathOpen: true }
        : { rel: file.rel, methods: [], basePath: v };
    }
    const kids = n.namedChildren;
    for (let i = kids.length - 1; i >= 0; i--) {
      const c = kids[i];
      if (c) stack.push(c);
    }
  }
  return undefined;
}

const MAX_HEAD_LINES = 50;

/** A page file of another router: its first line with text in the first lines, read by position. */
function headOf(file: ParsedFile): NextScan | undefined {
  if (!FS_EXTS.some((e) => file.rel.endsWith(e))) return undefined;
  const t = file.text;
  let start = 0;
  for (let n = 1; n <= MAX_HEAD_LINES; n++) {
    const nl = t.indexOf('\n', start);
    const end = nl < 0 ? t.length : nl;
    const excerpt = clean(t.slice(start, Math.min(end, start + MAX_LINE)), MAX_EXCERPT);
    if (excerpt !== '') return { rel: file.rel, methods: [], head: { line: n, excerpt } };
    if (nl < 0) break;
    start = nl + 1;
  }
  return { rel: file.rel, methods: [], head: { line: 1, excerpt: '' } };
}

const at = (dir: string, name: string): string => (dir === '' ? name : `${dir}/${name}`);
const LEADS = ['app/', 'src/app/', 'pages/', 'src/pages/'];

/** The folders of one Next.js app (the folder of its `package.json`) that hold routes. */
const routeDirs = (root: string): string[] => LEADS.map((l) => at(root, l.slice(0, -1)));

const nextRoots = (ctx: ScanContext): string[] =>
  ctx.stacks.filter((s) => s.kind === 'framework' && s.name === 'next').map((s) => s.path);

const isDefault = (n: Node): boolean => n.children.some((c) => c?.type === 'default');

function readConfig(file: ParsedFile, root: Node): NextScan | undefined {
  const stack: Node[] = [root];
  let seen = 0;
  while (stack.length > 0 && seen++ < MAX_CONFIG_NODES) {
    const n = stack.pop();
    if (!n) break;
    if (n.type === 'pair') {
      const k = n.childForFieldName('key');
      const key = k?.type === 'property_identifier' ? k.text : jsString(k);
      if (key === 'basePath') {
        const v = jsString(n.childForFieldName('value'));
        return v === undefined
          ? { rel: file.rel, methods: [], basePathOpen: true }
          : { rel: file.rel, methods: [], basePath: v };
      }
    }
    const kids = n.namedChildren;
    for (let i = kids.length - 1; i >= 0; i--) {
      const c = kids[i];
      if (c) stack.push(c);
    }
  }
  return undefined;
}

function readNext(file: ParsedFile): NextScan | undefined {
  const root = file.root;
  if (!root) return undefined;
  const base = baseOf(file.rel);
  if (CONFIGS.includes(base)) return readConfig(file, root);
  const fsConfig = FS_CONFIGS.get(base);
  if (fsConfig) return readBase(file, root, fsConfig.keys);
  const stem = base.slice(0, base.lastIndexOf('.'));
  const pagesTree = file.rel.startsWith('pages/') || file.rel.includes('/pages/');
  const appTree = file.rel.startsWith('app/') || file.rel.includes('/app/');
  if ((stem === 'middleware' || stem === 'proxy') && !pagesTree && !appTree) return readMiddleware(file, root);
  if (!pagesTree && stem !== 'route' && stem !== 'page') return undefined;
  const text = excerpts(file.text);
  const methods: NextScan['methods'] = [];
  let def: Export | undefined;
  const add = (method: string, handler: string, line: number) => {
    if (HTTP.has(method) && !methods.some((m) => m.method === method))
      methods.push({ method, handler: clean(handler, MAX_NAME), line, excerpt: text(line) });
  };
  for (const n of root.namedChildren) {
    if (n?.type !== 'export_statement') continue;
    const line = n.startPosition.row + 1;
    const decl = n.childForFieldName('declaration');
    if (isDefault(n)) {
      const v = n.childForFieldName('value') ?? decl;
      const name = v?.type === 'identifier' ? v.text : (v?.childForFieldName('name')?.text ?? '');
      def ??= { handler: clean(name === '' ? 'default' : name, MAX_NAME), line, excerpt: text(line) };
      continue;
    }
    if (decl?.type === 'function_declaration' || decl?.type === 'generator_function_declaration') {
      const name = decl.childForFieldName('name')?.text ?? '';
      add(name, name, line);
    } else if (decl?.type === 'lexical_declaration' || decl?.type === 'variable_declaration') {
      for (const d of decl.namedChildren) {
        const nm = d?.type === 'variable_declarator' ? d.childForFieldName('name') : undefined;
        if (nm?.type === 'identifier') add(nm.text, nm.text, line);
        // `export const { GET, POST } = handlers`.
        for (const p of nm?.type === 'object_pattern' ? nm.namedChildren : []) {
          if (p?.type === 'shorthand_property_identifier_pattern') add(p.text, p.text, line);
          else if (p?.type === 'pair_pattern') {
            const v = p.childForFieldName('value');
            if (v?.type === 'identifier') add(v.text, p.childForFieldName('key')?.text ?? v.text, line);
          }
        }
      }
    }
    // `export { handler as GET, handler as POST }`, `export { default } from './page'`.
    const clause = n.namedChildren.find((c) => c?.type === 'export_clause');
    for (const s of clause?.namedChildren ?? []) {
      if (s?.type !== 'export_specifier') continue;
      const name = s.childForFieldName('name')?.text ?? '';
      const alias = s.childForFieldName('alias')?.text ?? name;
      if (alias === 'default') def ??= { handler: clean(name, MAX_NAME), line, excerpt: text(line) };
      else add(alias, name, line);
    }
  }
  if (methods.length === 0 && !def) return undefined;
  const scan: NextScan = { rel: file.rel, methods };
  if (def) scan.def = def;
  // D-19: a route handler or an API route that reads who is calling.
  if (stem === 'route' || (pagesTree && file.rel.includes('/api/'))) {
    const session = firstLine(file.text, SESSION_CALLS);
    if (session) scan.session = session;
  }
  return scan;
}

/** An app-router route from the folders: groups and slots dropped; undefined for a private or intercepting folder. */
function appRoute(segs: readonly string[]): string | undefined {
  const kept: string[] = [];
  for (const s of segs) {
    if (s.startsWith('_') || s.startsWith('(.')) return undefined;
    if ((s.startsWith('(') && s.endsWith(')')) || s.startsWith('@')) continue;
    kept.push(s);
  }
  return `/${kept.join('/')}`;
}

/** A pages-router route: `index` is its folder; `_app`, `_document` and the like are not routes. */
function pagesRoute(segs: readonly string[]): string | undefined {
  if (segs.some((s) => s.startsWith('_'))) return undefined;
  const kept = segs.at(-1) === 'index' ? segs.slice(0, -1) : segs;
  return `/${kept.join('/')}`;
}

/** The middleware files of a Next.js app, where Next.js looks for them. */
const middlewareFiles = (root: string): string[] =>
  ['', 'src/'].flatMap((d) => MIDDLEWARE_NAMES.map((n) => at(root, `${d}${n}`)));
const MIDDLEWARE_NAMES = ['middleware.ts', 'middleware.js', 'proxy.ts', 'proxy.js'];

/** D-19 for one Next.js endpoint: a session read in its file, else `middleware.ts` when its matcher covers it. */
function nextVerdict(rel: string, scan: NextScan | undefined, mw: NextScan | undefined, route: string) {
  const hits: Hit[] = [];
  if (scan?.session) hits.push(hitOf('auth', rel, scan.session));
  const m = mw?.mw;
  if (mw && m) {
    const kind = m.auth ? 'auth' : 'unknown';
    let covers: boolean | 'maybe' = m.matchers === undefined || m.matchers.length === 0;
    for (const p of m.matchers ?? []) {
      const c = matcherCovers(p, route);
      if (c === true) {
        covers = true;
        break;
      }
      if (c === 'maybe') covers = 'maybe';
    }
    if (m.open && covers !== true) covers = 'maybe';
    if (covers === true) hits.push(hitOf(kind, mw.rel, m));
    else if (covers === 'maybe') hits.push(hitOf('maybe', mw.rel, m));
  }
  return verdictOf(hits, route, true);
}

export function joinNext(all: readonly Finding[], ctx: ScanContext): { findings: Finding[]; rows: EndpointRow[] } {
  const scans = new Map(
    scansOf<NextScan>(all)
      .filter((s) => typeof s.rel === 'string')
      .map((s) => [s.rel, s]),
  );
  const rels = sourceFiles(ctx, ['javascript', 'typescript']);
  const out = collector(ctx.openEndpoints);
  const roots = [...new Set(nextRoots(ctx))].sort((a, b) => b.length - a.length);
  const apps = roots.map((r) => {
    const own = [at(r, 'app/'), at(r, 'pages/')];
    // Next.js reads `src/app` and `src/pages` only when the project has neither folder at its root.
    const top = rels.some((rel) => own.some((d) => rel.startsWith(d)));
    const [appDir, pagesDir] = top ? [at(r, 'app'), at(r, 'pages')] : [at(r, 'src/app'), at(r, 'src/pages')];
    const config = CONFIGS.map((c) => scans.get(at(r, c))).find((s) => s !== undefined);
    const mw = middlewareFiles(r)
      .map((f) => scans.get(f))
      .find((s) => s?.mw !== undefined);
    return { root: r, appDir, pagesDir, base: config?.basePath ?? '', open: config?.basePathOpen === true, mw };
  });

  for (const rel of rels) {
    const app = apps.find((a) => a.root === '' || rel.startsWith(`${a.root}/`));
    if (!app) continue;
    const name = baseOf(rel);
    const dot = name.lastIndexOf('.');
    const stem = name.slice(0, dot);
    if (!PAGE_EXT.has(name.slice(dot + 1))) continue;
    const full = (route: string) =>
      app.base === '' ? route : route === '/' ? app.base : `${trimEndSlashes(app.base)}${route}`;
    const scan = scans.get(rel);
    const sure = !app.open;
    let route: string | undefined;
    let kind: 'route' | 'page' | 'api' | undefined;
    if (rel.startsWith(`${app.appDir}/`)) {
      const segs = rel
        .slice(app.appDir.length + 1)
        .split('/')
        .slice(0, -1);
      if (stem === 'route' || stem === 'page') {
        route = appRoute(segs);
        kind = stem;
      }
    } else if (rel.startsWith(`${app.pagesDir}/`)) {
      const segs = rel.slice(app.pagesDir.length + 1).split('/');
      segs[segs.length - 1] = stem;
      route = pagesRoute(segs);
      kind = segs[0] === 'api' ? 'api' : 'page';
    }
    if (route === undefined || kind === undefined) continue;
    const path = full(route);
    if (kind === 'route') {
      const auth = nextVerdict(rel, scan, app.mw, route);
      for (const m of scan?.methods ?? []) {
        out.endpoint({
          rel,
          line: m.line,
          excerpt: m.excerpt,
          method: m.method,
          path,
          handler: m.handler,
          framework: 'next',
          params: pathParams(path, 'bracket'),
          confidence: sure ? 'certain' : 'unsure',
          handlerFile: rel,
          auth,
          route,
        });
      }
    } else if (kind === 'api') {
      // An API route answers every method its default export takes.
      out.endpoint({
        rel,
        line: scan?.def?.line ?? 1,
        excerpt: scan?.def?.excerpt ?? '',
        method: 'ANY',
        path,
        handler: scan?.def?.handler ?? '',
        framework: 'next',
        params: pathParams(path, 'bracket'),
        confidence: sure && scan?.def ? 'certain' : 'unsure',
        handlerFile: rel,
        auth: scan ? nextVerdict(rel, scan, app.mw, route) : { auth: 'unsure' },
        route,
      });
    } else {
      out.page({
        rel,
        line: scan?.def?.line ?? 1,
        excerpt: scan?.def?.excerpt ?? '',
        route: path,
        framework: 'next',
        confidence: sure && scan?.def ? 'certain' : 'unsure',
      });
    }
  }
  fsPages(ctx, scans, out);
  return { findings: out.findings(), rows: out.rows() };
}

/** A page file of another router: not a test, with one of its endings. */
const isFsPage = (rel: string): boolean => FS_EXTS.some((e) => rel.endsWith(e)) && fileRole(rel) !== 'test';

/** The pages of Nuxt, SvelteKit and Astro, from their paths, in the packages each framework is in. */
function fsPages(ctx: ScanContext, scans: ReadonlyMap<string, NextScan>, out: ReturnType<typeof collector>): void {
  for (const fw of FS_NAMES) {
    const router = FS_ROUTERS[fw];
    const roots = [...new Set(stackRoots(ctx, fw))].sort((a, b) => b.length - a.length);
    if (roots.length === 0) continue;
    const apps = roots.map((r) => {
      const [first = '', second] = router.dirs;
      const own = `${at(r, first)}/`;
      const dir = second !== undefined && !ctx.files.some((f) => f.rel.startsWith(own)) ? at(r, second) : at(r, first);
      const config = [...FS_CONFIGS]
        .filter(([, c]) => c.fw === fw)
        .map(([name]) => scans.get(at(r, name)))
        .find((s) => s !== undefined);
      return { root: r, dir, base: config?.basePath ?? '', open: config?.basePathOpen === true };
    });
    for (const f of ctx.files) {
      const app = apps.find((a) => a.root === '' || f.rel.startsWith(`${a.root}/`));
      if (!app || !f.rel.startsWith(`${app.dir}/`) || !isFsPage(f.rel)) continue;
      const route = router.route(f.rel.slice(app.dir.length + 1).split('/'));
      if (route === undefined) continue;
      const full = app.base === '' ? route : route === '/' ? app.base : `${trimEndSlashes(app.base)}${route}`;
      const scan = scans.get(f.rel);
      out.page({
        rel: f.rel,
        line: scan?.head?.line ?? 1,
        excerpt: scan?.head?.excerpt ?? '',
        route: clean(full, MAX_PATH),
        framework: fw,
        // A file this scan did not read (too big, binary, not opened) is not known to be a page.
        confidence: !app.open && scan?.head ? 'certain' : 'unsure',
      });
    }
  }
}

/** The package folders of the other routers and each one's framework. */
const fsApps = (ctx: ScanContext): Array<{ fw: FsName; root: string }> =>
  FS_NAMES.flatMap((fw) => [...new Set(stackRoots(ctx, fw))].map((root) => ({ fw, root })));

export const nextDetector: Detector = {
  id: 'D-05',
  title: 'Next.js; Nuxt, SvelteKit and Astro pages',
  applies: (ctx) => nextRoots(ctx).length > 0 || fsApps(ctx).length > 0,
  files: (ctx) => {
    const roots = nextRoots(ctx);
    const dirs = roots.flatMap((r) => routeDirs(r).map((d) => `${d}/`));
    const configs = new Set(roots.flatMap((r) => [...CONFIGS.map((c) => at(r, c)), ...middlewareFiles(r)]));
    const fsDirs: string[] = [];
    for (const { fw, root } of fsApps(ctx)) {
      for (const d of FS_ROUTERS[fw].dirs) fsDirs.push(`${at(root, d)}/`);
      for (const [name, c] of FS_CONFIGS) if (c.fw === fw) configs.add(at(root, name));
    }
    const code = sourceFiles(ctx, ['javascript', 'typescript']).filter(
      (rel) => configs.has(rel) || dirs.some((d) => rel.startsWith(d)),
    );
    const pages = ctx.files.filter((f) => isFsPage(f.rel) && fsDirs.some((d) => f.rel.startsWith(d))).map((f) => f.rel);
    return [...code, ...pages];
  },
  detect(file) {
    const scan = readNext(file) ?? headOf(file);
    return [...(scan ? [scanFinding(file.rel, scan)] : []), ...traceFinding(file)];
  },
  finalize(all, ctx) {
    const joined = joinNext(all, ctx);
    return [...joined.findings, ...endpointIssues(all, joined.rows, 'next')];
  },
};
