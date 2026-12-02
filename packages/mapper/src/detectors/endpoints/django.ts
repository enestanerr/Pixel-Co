// D-03 Django (docs/10 §6.2): the `urlpatterns` of each URLconf (`path()`, `re_path()`, the old
// `url()`), `include('app.urls')` and its other forms followed to the included file, and Django REST
// framework routers (`router.register(r'users', UserViewSet)` served through `router.urls`). The
// walk starts at `ROOT_URLCONF`; a URLconf nothing includes keeps the paths it has and is unsure. An
// include of code outside the project (`admin.site.urls`) is one endpoint for the whole subtree.
import type { Evidence } from '@seyir/core';
import type { Node } from 'web-tree-sitter';
import { endpointIssues, traceFinding } from '../../security/endpoints.ts';
import type { Detector, Finding, ParsedFile, ScanContext } from '../detector.ts';
import { decoratorIsAuth, hitOf, type Mark, middlewareKind, type Verdict } from './auth.ts';
import { bindingMap, fileOfRef, joinModule } from './graph.ts';
import { modulesOf } from './modules.ts';
import { argsOf, decoratorName, dotted, pyImport, pyString, pyStrings } from './python.ts';
import {
  type Binding,
  clean,
  collector,
  type EndpointRow,
  excerpts,
  hasStack,
  MAX_EVIDENCE,
  MAX_NAME,
  MAX_PATH,
  MAX_RECORDS,
  pathParams,
  type Ref,
  scanFinding,
  scansOf,
  sourceFiles,
} from './shape.ts';

interface ViewEntry {
  t: 'view';
  /** The route as written; a regular expression without its `^` and `$`. */
  route: string;
  handler: string;
  use?: Ref;
  line: number;
  excerpt: string;
  /** D-19: the view is wrapped where it is routed (`login_required(views.home)`). */
  auth?: Mark;
}

/** D-19: a view a URLconf may name, with what it says about the caller. */
interface ViewDecl {
  name: string;
  /** A decorator, a mixin or `permission_classes` that checks the caller. */
  auth?: Mark;
  /** `permission_classes = [AllowAny]`: open on purpose. */
  open?: true;
  /** A Django REST framework view, which the project's default permissions apply to. */
  drf?: true;
  /** It names its own permissions. */
  own?: true;
}

/** D-19: what the settings say for every view. */
interface DjangoSettings {
  /** `LoginRequiredMiddleware` in `MIDDLEWARE`. */
  login?: Mark;
  /** A middleware whose name says nothing. */
  unknown?: Mark;
  /** `REST_FRAMEWORK['DEFAULT_PERMISSION_CLASSES']` that is not only `AllowAny`. */
  drf?: Mark;
}

interface IncludeEntry {
  t: 'include';
  route: string;
  /** `include('blog.urls')`. */
  module?: string;
  /** `include(router.urls)`, `include(api_urls)`, `admin.site.urls`. */
  ref?: string[];
  /** `include([path(…), …])`. */
  inline?: Entry[];
  /** The prefix the entries get is not all known (`i18n_patterns`). */
  open?: true;
  /** Another list joined in (`urlpatterns += router.urls`), not a route of its own. */
  splice?: true;
  line: number;
  excerpt: string;
}

type Entry = ViewEntry | IncludeEntry;

interface DjangoScan {
  rel: string;
  lists: Array<{ name: string; entries: Entry[] }>;
  routers: Array<{ name: string; slash: boolean }>;
  regs: Array<{ on: string[]; prefix: string; handler: string; use?: Ref; line: number; excerpt: string }>;
  imports: Binding[];
  /** `ROOT_URLCONF = 'mysite.urls'`. */
  roots: string[];
  views?: ViewDecl[];
  settings?: DjangoSettings;
}

const ROUTE_FNS = new Set(['path', 're_path', 'url']);

/** Mixins of `django.contrib.auth` that turn the caller away. */
const AUTH_MIXINS = ['LoginRequiredMixin', 'PermissionRequiredMixin', 'UserPassesTestMixin', 'AccessMixin'];
/** Decorators that check the caller without saying so in their name. */
const AUTH_DECORATORS = new Set(['user_passes_test', 'permission_classes']);
/** Middleware packages known to check nobody. */
const SAFE_PACKAGES = ['django.', 'corsheaders.', 'whitenoise.', 'debug_toolbar.', 'django_prometheus.'];

/** `[IsAuthenticated]`, `(AllowAny,)`: whether every class is `AllowAny`; undefined when not a list of names. */
function permissionList(n: Node | null | undefined): { open: boolean } | undefined {
  if (!n || (n.type !== 'list' && n.type !== 'tuple')) return undefined;
  const names = n.namedChildren.map((c) => dotted(c)?.at(-1)).filter((x): x is string => x !== undefined);
  if (names.length === 0) return { open: true };
  return { open: names.every((x) => x === 'AllowAny') };
}

/** A base class list's names, last part only: `(LoginRequiredMixin, generic.ListView)`. */
function basesOf(cls: Node): string[] {
  const out: string[] = [];
  for (const b of cls.childForFieldName('superclasses')?.namedChildren ?? []) {
    const last = dotted(b)?.at(-1);
    if (last !== undefined && out.length < 16) out.push(last);
  }
  return out;
}

const isView = (name: string): boolean => name.includes('View') || name.endsWith('Mixin');
const isDrf = (name: string): boolean => name.endsWith('APIView') || name.includes('ViewSet');

/** `request`, `req`: a function view's first parameter. */
function takesRequest(def: Node): boolean {
  const first = (def.childForFieldName('parameters')?.namedChildren ?? []).find((p) => p && p.type !== 'comment');
  const id =
    first?.type === 'identifier'
      ? first
      : first?.type === 'typed_parameter'
        ? first.namedChildren[0]
        : first?.childForFieldName('name');
  const name = id?.text;
  return name === 'request' || name === 'req' || name === '_request';
}
const ROUTERS = new Set(['DefaultRouter', 'SimpleRouter']);
/** An expression of a URLconf read this deep: `include([…])` in `include([…])`, `a + b + c`. */
const MAX_INLINE = 32;
/** Includes followed from the root URLconf. */
const MAX_DEPTH = 12;
/** Entries walked in one `finalize`. */
const MAX_STEPS = 50_000;

/** A `re_path` pattern as a path: its anchors dropped. */
function unanchor(r: string): string {
  let s = r;
  if (s.startsWith('^')) s = s.slice(1);
  if (s.endsWith('$')) s = s.slice(0, -1);
  return s;
}

/** Django routes have no leading slash; the URL does. */
const display = (raw: string): string => clean(raw.startsWith('/') ? raw : `/${raw}`, MAX_PATH);

/** `View.as_view()` names `View`. */
function asViewClass(n: Node | null | undefined): string[] | undefined {
  if (n?.type !== 'call') return undefined;
  const fn = n.childForFieldName('function');
  if (fn?.type !== 'attribute' || fn.childForFieldName('attribute')?.text !== 'as_view') return undefined;
  return dotted(fn.childForFieldName('object'));
}

function readDjango(file: ParsedFile): DjangoScan | undefined {
  const root = file.root;
  const text = file.text;
  if (!root) return undefined;
  const words = ['urlpatterns', 'ROOT_URLCONF', 'Router(', '.register('];
  // D-19: views and the settings that say who may call them.
  const viewWords = ['request', 'View', 'permission_classes', 'MIDDLEWARE', 'REST_FRAMEWORK'];
  const routing = words.some((w) => text.includes(w));
  if (!routing && !viewWords.some((w) => text.includes(w))) return undefined;
  const at = excerpts(text);
  const row = (n: Node): number => n.startPosition.row + 1;
  const markAt = (n: Node): Mark => {
    const l = row(n);
    return { line: l, excerpt: at(l) };
  };
  const lists = new Map<string, Entry[]>();
  const routers: DjangoScan['routers'] = [];
  const regs: DjangoScan['regs'] = [];
  const imports: Binding[] = [];
  const roots: string[] = [];
  const views: ViewDecl[] = [];
  const settings: DjangoSettings = {};
  let kept = 0;

  /** A view's decorators: a check of the caller, DRF's `api_view`, `permission_classes([…])`. */
  const decorate = (v: ViewDecl, decs: readonly Node[]) => {
    for (const d of decs) {
      const name = decoratorName(d);
      if (name === undefined) continue;
      const last = name.slice(name.lastIndexOf('.') + 1);
      if (last === 'api_view') v.drf = true;
      const call = d.namedChildren[0];
      if (last === 'permission_classes' && call?.type === 'call') {
        const list = permissionList(argsOf(call).pos[0]);
        v.own = true;
        if (list?.open) v.open = true;
        else v.auth ??= markAt(d);
        continue;
      }
      // `@method_decorator(login_required, name='dispatch')` on a class.
      if (last === 'method_decorator' && call?.type === 'call') {
        const inner = dotted(argsOf(call).pos[0])?.join('.');
        if (inner !== undefined && (decoratorIsAuth(inner) || AUTH_DECORATORS.has(inner))) v.auth ??= markAt(d);
        continue;
      }
      if (decoratorIsAuth(name) || AUTH_DECORATORS.has(last)) v.auth ??= markAt(d);
    }
  };

  /** A function or class at module level that a URLconf may name as a view. */
  const onDefinition = (def: Node, decs: readonly Node[]) => {
    const name = def.childForFieldName('name')?.text;
    if (name === undefined || name.length > MAX_NAME || views.length >= MAX_RECORDS) return;
    const v: ViewDecl = { name };
    if (def.type === 'function_definition') {
      if (!takesRequest(def) && decs.length === 0) return;
    } else {
      const bases = basesOf(def);
      let looked = bases.some(isView);
      if (bases.some(isDrf)) v.drf = true;
      const mixin = bases.find((b) => AUTH_MIXINS.includes(b));
      if (mixin) v.auth = markAt(def);
      // `permission_classes = [IsAuthenticated]` in the class body.
      for (const st of def.childForFieldName('body')?.namedChildren ?? []) {
        const a = st?.type === 'expression_statement' ? st.namedChildren[0] : undefined;
        if (a?.type !== 'assignment' || a.childForFieldName('left')?.text !== 'permission_classes') continue;
        looked = true;
        v.own = true;
        const list = permissionList(a.childForFieldName('right'));
        if (list?.open) v.open = true;
        else v.auth ??= markAt(a);
      }
      if (!looked && decs.length === 0) return;
    }
    decorate(v, decs);
    views.push(v);
  };

  /** `MIDDLEWARE = [...]` and `REST_FRAMEWORK = {...}` of a settings module. */
  const onSetting = (name: string, right: Node, n: Node) => {
    if (name === 'MIDDLEWARE') {
      for (const m of pyStrings(right)?.values ?? []) {
        const last = m.slice(m.lastIndexOf('.') + 1);
        if (last === 'LoginRequiredMiddleware') settings.login ??= markAt(n);
        else if (!SAFE_PACKAGES.some((p) => m.startsWith(p)) && middlewareKind(last) !== 'safe') {
          if (middlewareKind(last) === 'auth') settings.login ??= markAt(n);
          else settings.unknown ??= markAt(n);
        }
      }
      return;
    }
    if (right.type !== 'dictionary') return;
    for (const pair of right.namedChildren) {
      if (pair?.type !== 'pair' || pyString(pair.childForFieldName('key')) !== 'DEFAULT_PERMISSION_CLASSES') continue;
      const value = pair.childForFieldName('value');
      const strings = pyStrings(value)?.values ?? [];
      const open = strings.length > 0 ? strings.every((s) => s.endsWith('AllowAny')) : permissionList(value)?.open;
      if (open === false || (open === undefined && value)) settings.drf ??= markAt(pair);
    }
  };

  const view = (route: string, parts: string[] | undefined, line: number): ViewEntry => {
    const e: ViewEntry = {
      t: 'view',
      route,
      handler: parts ? clean(parts.join('.'), MAX_NAME) : '',
      line,
      excerpt: at(line),
    };
    if (parts) e.use = { name: parts };
    return e;
  };

  const include = (call: Node, route: string, line: number, depth: number): IncludeEntry | undefined => {
    const args = argsOf(call);
    let arg: Node | undefined = args.pos[0] ?? args.kw.get('arg');
    // `include(('blog.urls', 'blog'))`: the module and its app name.
    const first = arg?.type === 'tuple' ? (arg.namedChildren[0] ?? undefined) : undefined;
    if (first && first.type !== 'call') arg = first;
    if (!arg) return undefined;
    const base = { t: 'include' as const, route, line, excerpt: at(line) };
    const mod = pyString(arg);
    if (mod !== undefined) return { ...base, module: mod };
    const parts = dotted(arg);
    if (parts) return { ...base, ref: parts };
    if (arg.type === 'list' || arg.type === 'tuple') return { ...base, inline: entriesOf(arg, depth + 1) };
    return undefined;
  };

  /** One `path(…)`, `re_path(…)` or `url(…)`. */
  const entryOf = (call: Node, depth: number): Entry | undefined => {
    const fn = dotted(call.childForFieldName('function'))?.at(-1);
    if (fn === undefined || !ROUTE_FNS.has(fn) || kept >= MAX_RECORDS) return undefined;
    const args = argsOf(call);
    const raw = pyString(args.pos[0] ?? args.kw.get('route') ?? args.kw.get('regex'));
    const target = args.pos[1] ?? args.kw.get('view');
    // A route that is not a literal is not written: its path is not known.
    if (raw === undefined || !target) return undefined;
    kept++;
    const route = fn === 'path' ? raw : unanchor(raw);
    const line = row(call);
    if (target.type === 'call') {
      const callee = dotted(target.childForFieldName('function'));
      if (callee?.at(-1) === 'include') return include(target, route, line, depth);
      const cls = asViewClass(target);
      if (cls) return view(route, cls, line);
      // A wrapper: `login_required(views.home)`, `csrf_exempt(Home.as_view())`.
      const inner = argsOf(target).pos[0];
      const v = view(route, asViewClass(inner) ?? dotted(inner) ?? callee, line);
      const wrapper = callee?.join('.');
      if (wrapper !== undefined && decoratorIsAuth(wrapper)) v.auth = { line, excerpt: at(line) };
      return v;
    }
    const parts = dotted(target);
    // `admin.site.urls`, `router.urls`: a whole URLconf, as `include` takes it.
    if (parts?.at(-1) === 'urls') return { t: 'include', route, ref: parts, line, excerpt: at(line) };
    return view(route, parts, line);
  };

  const splice = (n: Node | null | undefined): Entry[] => {
    const parts = dotted(n);
    if (!n || !parts) return [];
    const line = row(n);
    return [{ t: 'include', route: '', ref: parts, splice: true, line, excerpt: at(line) }];
  };

  /** The entries an expression adds to a list. */
  function entriesOf(expr: Node | null | undefined, depth: number): Entry[] {
    if (!expr || depth > MAX_INLINE) return [];
    switch (expr.type) {
      case 'list':
      case 'tuple': {
        const out: Entry[] = [];
        for (const c of expr.namedChildren) {
          if (c?.type === 'call') {
            const e = entryOf(c, depth);
            if (e) out.push(e);
          } else if (c?.type === 'list_splat') out.push(...splice(c.namedChildren[0]));
        }
        return out;
      }
      case 'binary_operator':
        return [
          ...entriesOf(expr.childForFieldName('left'), depth + 1),
          ...entriesOf(expr.childForFieldName('right'), depth + 1),
        ];
      case 'parenthesized_expression':
        return entriesOf(expr.namedChildren[0], depth + 1);
      case 'identifier':
      case 'attribute':
        return splice(expr);
      case 'call': {
        const fn = dotted(expr.childForFieldName('function'))?.at(-1);
        if (fn === 'format_suffix_patterns') return entriesOf(argsOf(expr).pos[0], depth + 1);
        if (fn === 'i18n_patterns') {
          // Each entry gets a language prefix this scan does not know.
          const inline = argsOf(expr).pos.flatMap((p) => (p.type === 'call' ? [entryOf(p, depth + 1)] : []));
          const line = row(expr);
          return [
            {
              t: 'include',
              route: '',
              inline: inline.filter((e): e is Entry => e !== undefined),
              open: true,
              line,
              excerpt: at(line),
            },
          ];
        }
        const e = fn !== undefined && ROUTE_FNS.has(fn) ? entryOf(expr, depth) : undefined;
        return e ? [e] : [];
      }
      default:
        return [];
    }
  }

  const add = (name: string, entries: Entry[]) => {
    // `urlpatterns = urlpatterns + […]`: the list itself is already there.
    const own = entries.filter((e) => !(e.t === 'include' && e.splice && e.ref?.length === 1 && e.ref[0] === name));
    if (own.length === 0) return;
    const list = lists.get(name) ?? [];
    list.push(...own);
    lists.set(name, list);
  };

  // The module's own statements; a function's or a class's body is not the URLconf.
  const stack: Node[] = [root];
  while (stack.length > 0) {
    const n = stack.pop();
    if (!n) break;
    if (n.type === 'function_definition' || n.type === 'class_definition') {
      onDefinition(n, []);
      continue;
    }
    if (n.type === 'decorated_definition') {
      const def = n.childForFieldName('definition');
      if (def)
        onDefinition(
          def,
          n.namedChildren.filter((c): c is Node => c?.type === 'decorator'),
        );
      continue;
    }
    if (n.type === 'import_statement' || n.type === 'import_from_statement') {
      for (const b of pyImport(n).bindings) if (imports.length < MAX_RECORDS) imports.push(b);
      continue;
    }
    if (n.type === 'assignment' || n.type === 'augmented_assignment') {
      const left = n.childForFieldName('left');
      const right = n.childForFieldName('right');
      if (left?.type !== 'identifier' || !right) continue;
      const name = left.text;
      if (name === 'ROOT_URLCONF') {
        const m = pyString(right);
        if (m !== undefined && roots.length < 8) roots.push(m);
        continue;
      }
      if (name === 'MIDDLEWARE' || name === 'REST_FRAMEWORK') {
        onSetting(name, right, n);
        continue;
      }
      const ctor = right.type === 'call' ? dotted(right.childForFieldName('function'))?.at(-1) : undefined;
      if (ctor !== undefined && ROUTERS.has(ctor) && n.type === 'assignment') {
        const slash = argsOf(right).kw.get('trailing_slash');
        if (routers.length < MAX_RECORDS) routers.push({ name, slash: slash?.type !== 'false' });
        continue;
      }
      if (name.length <= MAX_NAME) add(name, entriesOf(right, 0));
      continue;
    }
    if (n.type === 'call') {
      const fn = n.childForFieldName('function');
      const attr = fn?.type === 'attribute' ? fn.childForFieldName('attribute')?.text : undefined;
      const obj = fn?.type === 'attribute' ? dotted(fn.childForFieldName('object')) : undefined;
      const args = argsOf(n);
      if (attr === 'register' && obj && regs.length < MAX_RECORDS) {
        const prefix = pyString(args.pos[0] ?? args.kw.get('prefix'));
        const viewset = dotted(args.pos[1] ?? args.kw.get('viewset'));
        if (prefix !== undefined) {
          const line = row(n);
          const reg: DjangoScan['regs'][number] = {
            on: obj,
            prefix: unanchor(prefix),
            handler: viewset ? clean(viewset.join('.'), MAX_NAME) : '',
            line,
            excerpt: at(line),
          };
          if (viewset) reg.use = { name: viewset };
          regs.push(reg);
        }
        continue;
      }
      if ((attr === 'append' || attr === 'extend') && obj?.length === 1 && obj[0] !== undefined) {
        const arg = args.pos[0];
        add(obj[0], attr === 'append' ? entriesOf(arg?.type === 'call' ? arg : null, 0) : entriesOf(arg, 0));
        continue;
      }
    }
    const kids = n.namedChildren;
    for (let i = kids.length - 1; i >= 0; i--) {
      const k = kids[i];
      if (k) stack.push(k);
    }
  }

  const said = settings.login !== undefined || settings.unknown !== undefined || settings.drf !== undefined;
  if (lists.size === 0 && routers.length === 0 && regs.length === 0 && roots.length === 0) {
    // A views module: only what D-19 needs of it.
    if (views.length === 0 && !said) return undefined;
    const scan: DjangoScan = { rel: file.rel, lists: [], routers: [], regs: [], imports: [], roots: [] };
    if (views.length > 0) scan.views = views;
    if (said) scan.settings = settings;
    return scan;
  }
  const scan: DjangoScan = {
    rel: file.rel,
    lists: [...lists].map(([name, entries]) => ({ name, entries })),
    routers,
    regs,
    imports,
    roots,
  };
  if (views.length > 0) scan.views = views;
  if (said) scan.settings = settings;
  return scan;
}

interface Chain {
  prefix: string;
  sure: boolean;
  ev: Evidence[];
}

export function joinDjango(all: readonly Finding[], ctx: ScanContext): { findings: Finding[]; rows: EndpointRow[] } {
  const scans = scansOf<DjangoScan>(all).filter((s) => typeof s.rel === 'string');
  const mods = modulesOf(ctx);
  const byRel = new Map(scans.map((s) => [s.rel, s]));
  const binds = new Map(scans.map((s) => [s, bindingMap(s.imports ?? [])]));
  const scanAt = (rel: string | undefined) => (rel === undefined ? undefined : byRel.get(rel));
  const hasList = (g: DjangoScan, name: string) => (g.lists ?? []).some((l) => l.name === name);
  const routerOf = (g: DjangoScan, name: string) => (g.routers ?? []).find((r) => r.name === name);
  const keyOf = (g: DjangoScan, name: string) => `${g.rel}\u0000${name}`;
  const out = collector(ctx.openEndpoints);
  let steps = 0;

  // D-19: the views each file declares, and what the settings say for every view.
  const viewsBy = new Map<string, Map<string, ViewDecl>>();
  let login: Evidence | undefined;
  let unknownMw = false;
  let drfDefault = false;
  for (const s of scans) {
    if (s.views && s.views.length > 0) {
      const m = new Map<string, ViewDecl>();
      for (const v of s.views) if (typeof v.name === 'string' && !m.has(v.name)) m.set(v.name, v);
      viewsBy.set(s.rel, m);
    }
    const st = s.settings;
    if (st?.login && !login) login = hitOf('auth', s.rel, st.login).ev;
    if (st?.unknown) unknownMw = true;
    if (st?.drf) drfDefault = true;
  }
  /** The answer for one routed view: its wrapper, its own checks, then the settings (decision 0025). */
  const verdict = (rel: string, e: { auth?: Mark; use?: Ref }, handlerFile: string, whole: boolean): Verdict => {
    if (e.auth) return { auth: 'yes', evidence: hitOf('auth', rel, e.auth).ev };
    const name = e.use && 'name' in e.use ? e.use.name.at(-1) : undefined;
    const v = name === undefined ? undefined : viewsBy.get(handlerFile)?.get(name);
    if (v?.auth) return { auth: 'yes', evidence: hitOf('auth', handlerFile, v.auth).ev };
    if (login) return { auth: 'yes', evidence: login };
    if (unknownMw || !v || (v.drf && !v.own && drfDefault)) return { auth: 'unsure' };
    return { auth: whole ? 'no' : 'unsure' };
  };

  /** The file a dotted name leads to and what is left of the name there. */
  const locate = (s: DjangoScan, parts: readonly string[]): { g: DjangoScan; rest: string[] } | undefined => {
    const [head, ...more] = parts;
    if (head === undefined) return undefined;
    if (hasList(s, head) || routerOf(s, head)) return { g: s, rest: [...parts] };
    const b = binds.get(s)?.get(head);
    if (!b) return undefined;
    let module = b.spec;
    let rest = more;
    if (b.name !== '') {
      const sub = joinModule(b.spec, b.name);
      if (mods.py(s.rel, sub)) module = sub;
      else rest = [b.name, ...more];
    }
    while (rest.length > 0) {
      const next = joinModule(module, rest[0] ?? '');
      if (!mods.py(s.rel, next)) break;
      module = next;
      rest = rest.slice(1);
    }
    const g = scanAt(mods.py(s.rel, module));
    return g ? { g, rest } : undefined;
  };

  type Target = { g: DjangoScan; list: string } | { g: DjangoScan; router: string };

  /** What an include names: a URLconf's `urlpatterns`, another list, or a router's `urls`. */
  const targetOf = (s: DjangoScan, e: IncludeEntry): Target | undefined => {
    const hit =
      e.module !== undefined
        ? { g: scanAt(mods.py(s.rel, e.module)), rest: [] as string[] }
        : e.ref
          ? locate(s, e.ref)
          : undefined;
    const g = hit?.g;
    if (!hit || !g) return undefined;
    const [a, b] = hit.rest;
    if (hit.rest.length === 0) return hasList(g, 'urlpatterns') ? { g, list: 'urlpatterns' } : undefined;
    if (hit.rest.length === 1 && a !== undefined && hasList(g, a)) return { g, list: a };
    if (hit.rest.length === 2 && a !== undefined && b === 'urls' && routerOf(g, a)) return { g, router: a };
    return undefined;
  };

  // Registrations by the router they are on.
  type Reg = { scan: DjangoScan; reg: DjangoScan['regs'][number] };
  const regsOf = new Map<string, { g: DjangoScan; name: string; regs: Reg[] }>();
  const lost: Reg[] = [];
  for (const s of scans) {
    for (const reg of s.regs ?? []) {
      const hit = locate(s, reg.on);
      const name = hit?.rest.length === 1 ? hit.rest[0] : undefined;
      if (!hit || name === undefined || !routerOf(hit.g, name)) {
        lost.push({ scan: s, reg });
        continue;
      }
      const key = keyOf(hit.g, name);
      const group = regsOf.get(key) ?? { g: hit.g, name, regs: [] };
      group.regs.push({ scan: s, reg });
      regsOf.set(key, group);
    }
  }

  const emitReg = ({ scan, reg }: Reg, router: string, slash: boolean, chain: Chain) => {
    const tail = reg.prefix === '' ? '' : `${reg.prefix}${slash ? '/' : ''}`;
    const path = display(chain.prefix + tail);
    const handlerFile = fileOfRef(mods, scan.rel, true, binds.get(scan) ?? new Map(), reg.use);
    out.endpoint({
      rel: scan.rel,
      line: reg.line,
      excerpt: reg.excerpt,
      method: 'ANY',
      path,
      handler: reg.handler,
      router: clean(router, MAX_NAME),
      framework: 'django',
      params: pathParams(path, 'django'),
      confidence: chain.sure ? 'certain' : 'unsure',
      handlerFile,
      more: chain.ev,
      auth: verdict(scan.rel, reg, handlerFile, chain.sure),
    });
  };

  const reached = new Set<string>();
  const emitRouter = (g: DjangoScan, name: string, chain: Chain) => {
    const key = keyOf(g, name);
    reached.add(key);
    const slash = routerOf(g, name)?.slash ?? true;
    for (const r of regsOf.get(key)?.regs ?? []) if (++steps <= MAX_STEPS) emitReg(r, name, slash, chain);
  };

  const visited = new Set<string>();
  const walkList = (g: DjangoScan, name: string, chain: Chain, depth: number, onPath: Set<string>) => {
    const key = keyOf(g, name);
    if (onPath.has(key) || depth > MAX_DEPTH) return;
    visited.add(key);
    onPath.add(key);
    for (const l of g.lists ?? []) if (l.name === name) walkEntries(g, l.entries ?? [], chain, depth, onPath);
    onPath.delete(key);
  };

  function walkEntries(g: DjangoScan, entries: readonly Entry[], chain: Chain, depth: number, onPath: Set<string>) {
    for (const e of entries) {
      if (++steps > MAX_STEPS) return;
      const full = chain.prefix + (e.route ?? '');
      const own: Evidence = { path: g.rel, line: e.line, excerpt: e.excerpt };
      if (e.t === 'view') {
        const path = display(full);
        const handlerFile = fileOfRef(mods, g.rel, true, binds.get(g) ?? new Map(), e.use);
        out.endpoint({
          rel: g.rel,
          line: e.line,
          excerpt: e.excerpt,
          method: 'ANY',
          path,
          handler: e.handler,
          framework: 'django',
          params: pathParams(path, 'django'),
          confidence: chain.sure ? 'certain' : 'unsure',
          handlerFile,
          more: chain.ev,
          auth: verdict(g.rel, e, handlerFile, chain.sure),
        });
        continue;
      }
      const next: Chain = { prefix: full, sure: chain.sure && !e.open, ev: [own, ...chain.ev].slice(0, MAX_EVIDENCE) };
      if (e.inline) {
        if (depth < MAX_DEPTH) walkEntries(g, e.inline, next, depth + 1, onPath);
        continue;
      }
      const t = targetOf(g, e);
      if (t && 'list' in t) walkList(t.g, t.list, next, depth + 1, onPath);
      else if (t) emitRouter(t.g, t.router, next);
      else if (!e.splice && full !== '') {
        // Code this scan does not have (`admin.site.urls`, a package's URLconf): one endpoint for all of it.
        const path = display(full);
        out.endpoint({
          rel: g.rel,
          line: e.line,
          excerpt: e.excerpt,
          method: 'ANY',
          path,
          handler: clean(e.module ?? e.ref?.join('.') ?? '', MAX_NAME),
          framework: 'django',
          params: pathParams(path, 'django'),
          confidence: chain.sure ? 'likely' : 'unsure',
          handlerFile: g.rel,
          more: chain.ev,
          auth: login ? { auth: 'yes', evidence: login } : { auth: 'unsure' },
        });
      }
    }
  }

  // From the root URLconf of every settings module.
  const roots: DjangoScan[] = [];
  for (const s of scans) {
    for (const r of s.roots ?? []) {
      const g = scanAt(mods.py(s.rel, r));
      if (g && !roots.includes(g)) roots.push(g);
    }
  }
  for (const g of roots) walkList(g, 'urlpatterns', { prefix: '', sure: true, ev: [] }, 0, new Set());

  // A URLconf no root reaches: first the ones nothing includes, then any left (a cycle), as found.
  const included = new Set<string>();
  const mark = (s: DjangoScan, entries: readonly Entry[], depth: number) => {
    for (const e of entries) {
      if (e.t !== 'include') continue;
      if (e.inline) {
        if (depth < MAX_INLINE) mark(s, e.inline, depth + 1);
        continue;
      }
      const t = targetOf(s, e);
      if (t && 'list' in t) included.add(keyOf(t.g, t.list));
    }
  };
  for (const s of scans) for (const l of s.lists ?? []) mark(s, l.entries ?? [], 0);
  const loose = (): Chain => ({ prefix: '', sure: false, ev: [] });
  for (const s of scans) {
    const key = keyOf(s, 'urlpatterns');
    if (hasList(s, 'urlpatterns') && !visited.has(key) && !included.has(key))
      walkList(s, 'urlpatterns', loose(), 0, new Set());
  }
  for (const s of scans) {
    if (hasList(s, 'urlpatterns') && !visited.has(keyOf(s, 'urlpatterns')))
      walkList(s, 'urlpatterns', loose(), 0, new Set());
  }

  // Registrations whose router no URLconf serves, or whose router is not found.
  for (const [key, group] of regsOf) if (!reached.has(key)) emitRouter(group.g, group.name, loose());
  for (const r of lost) if (++steps <= MAX_STEPS) emitReg(r, r.reg.on.join('.'), true, loose());
  return { findings: out.findings(), rows: out.rows() };
}

export const djangoDetector: Detector = {
  id: 'D-03',
  title: 'Django',
  applies: (ctx) => hasStack(ctx, 'django'),
  files: (ctx) => sourceFiles(ctx, ['python']),
  detect(file) {
    const scan = readDjango(file);
    return [...(scan ? [scanFinding(file.rel, scan)] : []), ...traceFinding(file)];
  },
  finalize(all, ctx) {
    const joined = joinDjango(all, ctx);
    return [...joined.findings, ...endpointIssues(all, joined.rows, 'django')];
  },
};
