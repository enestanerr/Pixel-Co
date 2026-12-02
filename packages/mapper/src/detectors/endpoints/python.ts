// Python files for the router-style detectors (D-01 FastAPI, D-02 Flask): the names each import
// binds, the framework's objects (`FastAPI()`, `APIRouter(prefix=…)`, `Flask()`, `Blueprint(…)`),
// route decorators and calls, mounts (`include_router`, `mount`, `register_blueprint`) and
// functions called with an app (`init_app(app)`). One walk over the tree; which function's first
// parameter a name is gets tracked on the way, so `def init_app(app): @app.route(…)` is a plugin.
import type { Node } from 'web-tree-sitter';
import { stringValue } from '../../grammar/parsers.ts';
import type { ParsedFile } from '../detector.ts';
import { decoratorIsAuth, dependencyIsAuth, type Mark, middlewareKind } from './auth.ts';
import {
  type Binding,
  clean,
  excerpts,
  type GateDecl,
  MAX_LINE,
  MAX_LIST,
  MAX_NAME,
  MAX_PATH,
  MAX_RECORDS,
  type MountDecl,
  type MountHow,
  type ObjDecl,
  type ObjKind,
  type Ref,
  type RouteDecl,
  type RouterScan,
} from './shape.ts';

export interface PyFramework {
  fw: 'fastapi' | 'flask';
  /** The import root that means the framework. */
  module: string;
  ctors: Readonly<Record<string, ObjKind>>;
  /** The keyword of a constructor's own prefix. */
  prefixKw: string;
  /** Decorator → HTTP method; `null` reads `methods=` (GET when it is absent). */
  methods: Readonly<Record<string, string | null>>;
  /** `add_api_route` or `add_url_rule`. */
  routeCall: 'add_api_route' | 'add_url_rule';
  mounts: Readonly<Record<string, MountHow>>;
  /** Read `Depends(…)` and `Security(…)` (FastAPI). */
  depends: boolean;
}

/** Nodes looked at when one parameter or one list is searched for dependencies. */
const MAX_DEP_NODES = 400;

/** Flask's hooks that run before a request reaches a view (D-19). */
const HOOKS = new Set(['before_request', 'before_app_request']);

/** Web frameworks whose import tells whose route a decorator is. */
const PY_WEB = new Set([
  'aiohttp',
  'bottle',
  'django',
  'falcon',
  'fastapi',
  'flask',
  'litestar',
  'ninja',
  'quart',
  'sanic',
  'starlette',
  'tornado',
]);

/** `a.b.c` as its parts; undefined for anything else, a part too long, or too many parts. */
export function dotted(n: Node | null | undefined): string[] | undefined {
  const parts: string[] = [];
  let cur = n;
  while (cur?.type === 'attribute') {
    const a = cur.childForFieldName('attribute');
    if (a?.type !== 'identifier' || parts.length >= 16 || a.text.length > MAX_NAME) return undefined;
    parts.push(a.text);
    cur = cur.childForFieldName('object');
  }
  if (cur?.type !== 'identifier' || cur.text.length > MAX_NAME) return undefined;
  parts.push(cur.text);
  return parts.reverse();
}

export interface PyArgs {
  pos: Node[];
  kw: Map<string, Node>;
}

/** A call's arguments; positions stop at the first `*args`, which shifts what follows. */
export function argsOf(call: Node): PyArgs {
  const pos: Node[] = [];
  const kw = new Map<string, Node>();
  let shifted = false;
  for (const a of call.childForFieldName('arguments')?.namedChildren ?? []) {
    if (!a || a.type === 'comment') continue;
    if (a.type === 'keyword_argument') {
      const k = a.childForFieldName('name')?.text;
      const v = a.childForFieldName('value');
      if (k && v && !kw.has(k)) kw.set(k, v);
    } else if (a.type === 'list_splat' || a.type === 'dictionary_splat') shifted = true;
    else if (!shifted) pos.push(a);
  }
  return { pos, kw };
}

/** A literal string, cleaned for the map; undefined for anything else or a string too long to be a path. */
export const pyString = (n: Node | null | undefined): string | undefined => {
  if (n?.type !== 'string' || n.endIndex - n.startIndex > MAX_LINE) return undefined;
  const v = stringValue(n);
  return v === undefined ? undefined : clean(v, MAX_PATH);
};

/** The names one import statement binds; `star` is the module of `from x import *`. */
export function pyImport(n: Node): { bindings: Binding[]; star?: string } {
  const bindings: Binding[] = [];
  if (n.type === 'import_statement') {
    for (const c of n.childrenForFieldName('name')) {
      if (c.type === 'aliased_import') {
        const mod = c.childForFieldName('name')?.text;
        const alias = c.childForFieldName('alias')?.text;
        if (mod && alias && mod.length <= MAX_PATH) bindings.push({ local: alias, spec: mod, name: '' });
      } else if (c.type === 'dotted_name') {
        const head = c.text.split('.')[0]?.trim();
        if (head && head.length <= MAX_NAME) bindings.push({ local: head, spec: head, name: '' });
      }
    }
    return { bindings };
  }
  if (n.type !== 'import_from_statement') return { bindings };
  const mod = n.childForFieldName('module_name')?.text.replace(/\s/g, '');
  if (!mod || mod.length > MAX_PATH) return { bindings };
  for (const c of n.childrenForFieldName('name')) {
    const name = c.type === 'aliased_import' ? c.childForFieldName('name')?.text : c.text;
    const local = c.type === 'aliased_import' ? c.childForFieldName('alias')?.text : name;
    if (name && local && name.length <= MAX_NAME && local.length <= MAX_NAME) bindings.push({ local, spec: mod, name });
  }
  return n.namedChildren.some((c) => c?.type === 'wildcard_import') ? { bindings, star: mod } : { bindings };
}

/** The strings of a list, tuple or set literal (or one string); `open` when an item is not a literal. */
export function pyStrings(n: Node | null | undefined): { values: string[]; open: boolean } | undefined {
  if (!n) return undefined;
  if (n.type === 'string') {
    const v = pyString(n);
    return v === undefined ? { values: [], open: true } : { values: [v], open: false };
  }
  if (n.type !== 'list' && n.type !== 'tuple' && n.type !== 'set') return { values: [], open: true };
  const values: string[] = [];
  let open = false;
  for (const c of n.namedChildren) {
    if (!c || c.type === 'comment') continue;
    const v = pyString(c);
    if (v === undefined) open = true;
    else if (values.length < MAX_LIST) values.push(v);
  }
  return { values, open };
}

/**
 * `Depends(get_db)` and `Security(check)` under `n`: the names they call. `onAuth` gets each call
 * that checks the caller (D-19): every `Security(…)`, and a `Depends(…)` whose name says so.
 */
function dependsIn(n: Node | null | undefined, out: string[], fallback?: string, onAuth?: (call: Node) => void): void {
  if (!n) return;
  const stack: Node[] = [n];
  let seen = 0;
  while (stack.length > 0 && seen++ < MAX_DEP_NODES) {
    const c = stack.pop();
    if (!c) break;
    if (c.type === 'call') {
      const last = dotted(c.childForFieldName('function'))?.at(-1);
      if (last === 'Depends' || last === 'Security') {
        const args = argsOf(c);
        const target = args.pos[0] ?? args.kw.get('dependency');
        const name = target?.type === 'call' ? dotted(target.childForFieldName('function')) : dotted(target);
        const text = name ? clean(name.join('.'), MAX_NAME) : !target && fallback ? fallback : undefined;
        if (text !== undefined) out.push(text);
        if (onAuth && (last === 'Security' || (text !== undefined && dependencyIsAuth(text)))) onAuth(c);
        continue;
      }
    }
    const kids = c.namedChildren;
    for (let i = kids.length - 1; i >= 0; i--) {
      const k = kids[i];
      if (k) stack.push(k);
    }
  }
}

/** The dependencies a route function's parameters declare. */
function paramDeps(def: Node, out: string[], onAuth?: (call: Node) => void): void {
  for (const p of def.childForFieldName('parameters')?.namedChildren ?? []) {
    if (!p) continue;
    const type = p.childForFieldName('type');
    // `x: Cls = Depends()`: a class dependency named by the annotation.
    const named = dotted(type?.namedChildren[0] ?? null);
    dependsIn(p.childForFieldName('value'), out, named ? clean(named.join('.'), MAX_NAME) : undefined, onAuth);
    dependsIn(type, out, undefined, onAuth);
  }
}

/** Types that hand a FastAPI route the raw request or an unchecked mapping. */
const RAW_TYPES = new Set(['Request', 'dict', 'Dict', 'Any', 'object', 'Mapping', 'MutableMapping']);

/**
 * FastAPI checks what a route takes from its parameters' types (a pydantic model, `item_id: int`). A
 * route that takes the raw `Request`, a `dict`, `Any` or `**kwargs` reads what it gets unchecked (G-16).
 */
function typedParams(def: Node): boolean {
  for (const p of def.childForFieldName('parameters')?.namedChildren ?? []) {
    if (!p || p.type === 'comment') continue;
    if (p.type === 'dictionary_splat_pattern') return false;
    if (p.type !== 'typed_parameter' && p.type !== 'typed_default_parameter') continue;
    const t = p.childForFieldName('type')?.text ?? '';
    const head = t.length > MAX_NAME ? '' : (t.split('[', 1)[0] ?? '').trim();
    if (RAW_TYPES.has(head.slice(head.lastIndexOf('.') + 1))) return false;
  }
  return true;
}

/** A decorator's name: `login_required`, `auth.login_required`, `jwt_required` of `@jwt_required()`. */
export function decoratorName(dec: Node): string | undefined {
  const first = dec.namedChildren[0];
  const target = first?.type === 'call' ? first.childForFieldName('function') : first;
  const parts = dotted(target);
  return parts ? parts.join('.') : undefined;
}

interface Param {
  fnId: string;
  first: boolean;
  /** The function's own line. */
  line: number;
}

interface Plugin {
  name: string;
  line: number;
}

const PARAM_TYPES = new Set(['identifier', 'typed_parameter', 'default_parameter', 'typed_default_parameter']);

/** A parameter's name, for the kinds that bind one. */
function paramName(p: Node): string | undefined {
  if (p.type === 'identifier') return p.text;
  if (p.type === 'typed_parameter') return p.namedChildren.find((c) => c?.type === 'identifier')?.text;
  return p.childForFieldName('name')?.text;
}

/** Everything a router-style detector needs of one Python file, or undefined when there is nothing. */
export function readPython(file: ParsedFile, spec: PyFramework): RouterScan | undefined {
  const root = file.root;
  if (!root) return undefined;
  const at = excerpts(file.text);
  const imports: Binding[] = [];
  const fw = new Set<string>();
  const routes: RouteDecl[] = [];
  const mounts: MountDecl[] = [];
  const assigns: Array<{ name: string; value: Node; line: number }> = [];
  const calls: Array<{ callee: string[]; arg: Ref; line: number }> = [];
  const plugins = new Map<string, Plugin>();
  const params = new Map<string, Param[]>();
  const gates: GateDecl[] = [];
  const row = (n: Node): number => n.startPosition.row + 1;
  const markOf = (n: Node): Mark => {
    const line = row(n);
    return { line, excerpt: at(line) };
  };
  /** A collector of the first check of the caller met. */
  const firstMark = (): { take: (n: Node) => void; get: () => Mark | undefined } => {
    let m: Mark | undefined;
    return {
      take: (n) => {
        m ??= markOf(n);
      },
      get: () => m,
    };
  };
  /** Middleware or a hook on an object: Starlette runs it before every route, Flask's hooks too. */
  const addGate = (on: Ref | undefined, name: string, n: Node) => {
    if (!on || gates.length >= MAX_RECORDS) return;
    const l = row(n);
    gates.push({ on, always: true, items: [{ name, kind: middlewareKind(name) }], line: l, excerpt: at(l) });
  };

  /** What a name stands for; a function's first parameter that gets routes or mounts makes it a plugin. */
  const refOf = (n: Node | null | undefined, create = true): Ref | undefined => {
    const parts = dotted(n);
    const head = parts?.[0];
    if (!parts || head === undefined || head === 'self' || head === 'cls') return undefined;
    const param = params.get(head)?.at(-1);
    if (!param) return { name: parts };
    if (!param.first || parts.length > 1) return undefined;
    if (create && !plugins.has(param.fnId)) plugins.set(param.fnId, { name: param.fnId.slice(3), line: param.line });
    return { obj: param.fnId };
  };

  const addImport = (b: Binding) => {
    if (imports.length < MAX_RECORDS * 2) imports.push(b);
    const top = b.spec.split('.')[0] ?? '';
    if (top !== '') fw.add(top);
  };

  const methodsOf = (decl: string | null, kw: Node | undefined): { methods: string[]; open: boolean } => {
    if (decl !== null) return { methods: [decl], open: false };
    if (!kw) return { methods: ['GET'], open: false };
    const list = pyStrings(kw);
    if (!list || list.open || list.values.length === 0) return { methods: ['ANY'], open: true };
    return { methods: [...new Set(list.values.map((m) => m.toUpperCase()))], open: false };
  };

  const decorated = (n: Node) => {
    const def = n.childForFieldName('definition');
    if (def?.type !== 'function_definition') return;
    const handler = clean(def.childForFieldName('name')?.text ?? '', MAX_NAME);
    // A check of the caller among the other decorators: `@login_required`, `@jwt_required()` (D-19).
    let viewAuth: Mark | undefined;
    for (const dec of n.namedChildren) {
      if (dec?.type !== 'decorator') continue;
      const first = dec.namedChildren[0];
      const target = first?.type === 'call' ? first.childForFieldName('function') : first;
      const attr = target?.type === 'attribute' ? (target.childForFieldName('attribute')?.text ?? '') : '';
      if (HOOKS.has(attr) || (attr === 'middleware' && first?.type === 'call')) {
        addGate(refOf(target?.childForFieldName('object')), handler, dec);
        continue;
      }
      if (first?.type === 'call' && Object.hasOwn(spec.methods, attr)) continue;
      const name = decoratorName(dec);
      if (name !== undefined && decoratorIsAuth(name)) viewAuth ??= markOf(dec);
    }
    for (const dec of n.namedChildren) {
      if (dec?.type !== 'decorator' || routes.length >= MAX_RECORDS) continue;
      const call = dec.namedChildren[0];
      if (call?.type !== 'call') continue;
      const fn = call.childForFieldName('function');
      if (fn?.type !== 'attribute') continue;
      const method = fn.childForFieldName('attribute')?.text ?? '';
      if (!Object.hasOwn(spec.methods, method)) continue;
      const on = refOf(fn.childForFieldName('object'));
      if (!on) continue;
      const args = argsOf(call);
      const path = pyString(args.pos[0] ?? args.kw.get('path') ?? args.kw.get('rule'));
      if (path === undefined) continue;
      const m = methodsOf(spec.methods[method] ?? null, args.kw.get('methods'));
      const line = row(dec);
      const route: RouteDecl = { on, methods: m.methods, paths: [path], handler, line, excerpt: at(line) };
      if (m.open) route.methodsOpen = true;
      const auth = firstMark();
      if (spec.depends) {
        const deps: string[] = [];
        dependsIn(args.kw.get('dependencies'), deps, undefined, auth.take);
        paramDeps(def, deps, auth.take);
        route.deps = deps;
        if (typedParams(def)) route.valid = true;
      }
      const mark = auth.get() ?? viewAuth;
      if (mark) route.auth = mark;
      routes.push(route);
    }
  };

  const routeCall = (call: Node, on: Ref) => {
    const args = argsOf(call);
    const path = pyString(args.pos[0] ?? args.kw.get(spec.routeCall === 'add_api_route' ? 'path' : 'rule'));
    if (path === undefined) return;
    const target =
      spec.routeCall === 'add_api_route'
        ? (args.pos[1] ?? args.kw.get('endpoint'))
        : (args.pos[2] ?? args.kw.get('view_func'));
    if (!target) return;
    // `MyView.as_view('name')`: the class answers the methods it defines.
    const asView =
      target.type === 'call' && target.childForFieldName('function')?.childForFieldName('attribute')?.text === 'as_view'
        ? dotted(target.childForFieldName('function')?.childForFieldName('object'))
        : undefined;
    // `view_func=login_required(index)`: the view in a check of the caller (D-19).
    const wrapper = target.type === 'call' && !asView ? dotted(target.childForFieldName('function')) : undefined;
    const wrapped = wrapper && decoratorIsAuth(wrapper.join('.')) ? dotted(argsOf(target).pos[0]) : undefined;
    const parts = asView ?? wrapped ?? dotted(target);
    const kw = args.kw.get('methods');
    const m = asView && !kw ? { methods: ['ANY'], open: false } : methodsOf(null, kw);
    const line = row(call);
    const route: RouteDecl = {
      on,
      methods: m.methods,
      paths: [path],
      handler: parts ? clean(parts.join('.'), MAX_NAME) : '',
      line,
      excerpt: at(line),
    };
    if (parts) route.use = { name: parts };
    if (m.open) route.methodsOpen = true;
    const auth = firstMark();
    if (wrapped) auth.take(target);
    if (spec.depends) {
      const deps: string[] = [];
      dependsIn(args.kw.get('dependencies'), deps, undefined, auth.take);
      route.deps = deps;
    }
    const mark = auth.get();
    if (mark) route.auth = mark;
    routes.push(route);
  };

  const mountCall = (call: Node, parent: Ref, how: MountHow) => {
    const args = argsOf(call);
    let childNode: Node | undefined;
    let prefixNode: Node | undefined;
    if (how === 'mount') {
      prefixNode = args.pos[0] ?? args.kw.get('path');
      childNode = args.pos[1] ?? args.kw.get('app');
    } else if (how === 'include') {
      childNode = args.pos[0] ?? args.kw.get('router');
      prefixNode = args.kw.get('prefix');
    } else {
      childNode = args.pos[0] ?? args.kw.get('blueprint');
      prefixNode = args.kw.get('url_prefix');
    }
    const child = refOf(childNode);
    if (!child) return;
    const line = row(call);
    const mount: MountDecl = { parent, child: [child], how, line, excerpt: at(line) };
    if (prefixNode) {
      const p = pyString(prefixNode);
      if (p === undefined) mount.open = true;
      else mount.prefixes = [p];
    }
    if (spec.depends && how === 'include') {
      const deps: string[] = [];
      const auth = firstMark();
      dependsIn(args.kw.get('dependencies'), deps, undefined, auth.take);
      if (deps.length > 0) mount.deps = deps;
      const mark = auth.get();
      if (mark) mount.auth = mark;
    }
    mounts.push(mount);
  };

  const onCall = (call: Node) => {
    const fn = call.childForFieldName('function');
    if (fn?.type === 'attribute') {
      const method = fn.childForFieldName('attribute')?.text ?? '';
      // `app.add_middleware(AuthMiddleware)`, `app.before_request(check)` (D-19).
      if (method === 'add_middleware' || HOOKS.has(method)) {
        const arg = argsOf(call).pos[0];
        const name = dotted(arg)?.join('.') ?? '';
        addGate(refOf(fn.childForFieldName('object')), clean(name, MAX_NAME), call);
        return;
      }
      const how = Object.hasOwn(spec.mounts, method) ? spec.mounts[method] : undefined;
      if (method === spec.routeCall || how) {
        const on = refOf(fn.childForFieldName('object'));
        if (on && method === spec.routeCall && routes.length < MAX_RECORDS) routeCall(call, on);
        else if (on && how && mounts.length < MAX_RECORDS) mountCall(call, on, how);
        return;
      }
    }
    // `init_app(app)`: a function given an app may declare its routes on it.
    const callee = dotted(fn);
    const first = argsOf(call).pos[0];
    if (!callee || first?.type !== 'identifier' || calls.length >= MAX_RECORDS) return;
    // Passing a parameter on does not make a plugin; the call counts only if it is one already.
    const arg = refOf(first, false);
    if (arg) calls.push({ callee, arg, line: row(call) });
  };

  // One walk; a function's parameters are in scope for what it holds. A decorator's own call was
  // read with its function (`decorated`), so the walk marks it instead of asking for parents.
  type Frame = { n: Node; dec?: true } | { leave: string[] };
  const stack: Frame[] = [{ n: root }];
  while (stack.length > 0) {
    const top = stack.pop();
    if (!top) break;
    if ('leave' in top) {
      for (const name of top.leave) params.get(name)?.pop();
      continue;
    }
    const n = top.n;
    if (top.dec && n.type === 'call') {
      const kids = n.namedChildren;
      for (let i = kids.length - 1; i >= 0; i--) {
        const k = kids[i];
        if (k) stack.push({ n: k });
      }
      continue;
    }
    switch (n.type) {
      case 'import_statement':
      case 'import_from_statement': {
        const r = pyImport(n);
        for (const b of r.bindings) addImport(b);
        if (r.star !== undefined) fw.add(r.star.split('.')[0] ?? '');
        break;
      }
      case 'decorated_definition':
        decorated(n);
        break;
      case 'assignment': {
        const left = n.childForFieldName('left');
        const right = n.childForFieldName('right');
        if (left?.type === 'identifier' && right?.type === 'call' && assigns.length < MAX_RECORDS)
          assigns.push({ name: left.text, value: right, line: row(n) });
        break;
      }
      case 'call':
        onCall(n);
        break;
      default:
        break;
    }
    if (n.type === 'function_definition') {
      const fnName = n.childForFieldName('name')?.text ?? '';
      const names: string[] = [];
      let index = 0;
      for (const p of n.childForFieldName('parameters')?.namedChildren ?? []) {
        if (!p) continue;
        const name = PARAM_TYPES.has(p.type) ? paramName(p) : undefined;
        if (name) {
          const list = params.get(name) ?? [];
          list.push({ fnId: `fn:${fnName}`, first: index === 0 && fnName !== '', line: row(n) });
          params.set(name, list);
          names.push(name);
        }
        index++;
      }
      stack.push({ leave: names });
    }
    const kids = n.namedChildren;
    const dec = n.type === 'decorator';
    for (let i = kids.length - 1; i >= 0; i--) {
      const k = kids[i];
      if (k) stack.push(dec ? { n: k, dec: true } : { n: k });
    }
  }

  // The framework's objects, now that every import is known.
  const bindings = new Map(imports.map((b) => [b.local, b]));
  const objects: ObjDecl[] = [];
  const taken = new Set<string>();
  for (const a of assigns) {
    const parts = dotted(a.value.childForFieldName('function'));
    const last = parts?.at(-1);
    const kind = last !== undefined && Object.hasOwn(spec.ctors, last) ? spec.ctors[last] : undefined;
    if (!parts || !kind) continue;
    const head = parts[0] ?? '';
    const b = bindings.get(head);
    const from = b?.spec.split('.')[0] ?? '';
    if (b && from !== spec.module && !b.spec.startsWith('.')) continue;
    if (!b && parts.length > 1 && head !== spec.module) continue;
    const args = argsOf(a.value);
    const id = taken.has(a.name) ? `${a.name}#${a.line}` : a.name;
    taken.add(id);
    const obj: ObjDecl = { id, kind, fw: spec.fw, name: clean(a.name, MAX_NAME), line: a.line, excerpt: at(a.line) };
    const prefixNode = args.kw.get(spec.prefixKw);
    if (prefixNode) {
      const p = pyString(prefixNode);
      if (p === undefined) obj.open = true;
      else obj.prefix = p;
    }
    if (spec.depends) {
      const deps: string[] = [];
      const auth = firstMark();
      dependsIn(args.kw.get('dependencies'), deps, undefined, auth.take);
      if (deps.length > 0) obj.deps = deps;
      const mark = auth.get();
      if (mark) obj.auth = mark;
    }
    objects.push(obj);
  }
  for (const [id, p] of plugins) {
    objects.push({ id, kind: 'plugin', fw: '', name: clean(p.name, MAX_NAME), line: p.line, excerpt: at(p.line) });
  }
  const locals = new Set(objects.map((o) => o.id));
  for (const c of calls) {
    const target = 'obj' in c.arg ? c.arg.obj : 'name' in c.arg && c.arg.name.length === 1 ? c.arg.name[0] : undefined;
    if (target === undefined || !locals.has(target) || mounts.length >= MAX_RECORDS) continue;
    mounts.push({ parent: c.arg, child: [{ name: c.callee }], how: 'call', line: c.line, excerpt: at(c.line) });
  }

  const init = file.rel === '__init__.py' || file.rel.endsWith('/__init__.py');
  if (
    objects.length === 0 &&
    routes.length === 0 &&
    mounts.length === 0 &&
    gates.length === 0 &&
    !(init && imports.length > 0)
  )
    return undefined;
  const scan: RouterScan = {
    rel: file.rel,
    py: true,
    objects,
    routes,
    mounts,
    imports,
    exports: [],
    stars: [],
    fw: [...fw].filter((m) => PY_WEB.has(m)).sort(),
  };
  if (gates.length > 0) scan.gates = gates;
  return scan;
}
