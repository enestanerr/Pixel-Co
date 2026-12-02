// JavaScript and TypeScript files for D-04 (Express, Hono, Fastify): the names each `import` and
// `require` binds and each export gives, the framework's objects (`express()`, `Router()`,
// `new Hono()`, `Fastify()`), route calls (`app.get('/x', h)`, `router.route('/x').get(h)`, Hono
// `app.on('GET', …)`, Fastify `route({ method, url, handler })`), mounts (`use`, Hono `route` and
// `basePath`, Fastify `register`) and functions handed an app (`require('./routes')(app)`). One walk;
// which function's first parameter a name is gets tracked on the way, so
// `module.exports = (app) => { app.get(…) }` is a plugin.
import type { Node } from 'web-tree-sitter';
import { stringValue } from '../../grammar/parsers.ts';
import type { ParsedFile } from '../detector.ts';
import { inlineKind, type Mark, middlewareKind } from './auth.ts';
import { bindingMap } from './graph.ts';
import {
  type Binding,
  clean,
  type ExportDecl,
  excerpts,
  type GateDecl,
  type GateItem,
  joinUrl,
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

const METHODS: Readonly<Record<string, string>> = {
  get: 'GET',
  post: 'POST',
  put: 'PUT',
  delete: 'DELETE',
  patch: 'PATCH',
  options: 'OPTIONS',
  head: 'HEAD',
  all: 'ANY',
};

/** Calls that return the object they are called on (or, for `route('/x')`, its route). */
const CHAIN = new Set([...Object.keys(METHODS), 'on', 'route', 'use', 'register', 'basePath']);

/** HTTP clients: `axios.get('/x', cb)` sends a request, it does not answer one. */
const CLIENTS = new Set([
  'axios',
  'got',
  'ky',
  'superagent',
  'supertest',
  'node-fetch',
  'undici',
  'ofetch',
  'request',
  'needle',
  'http',
  'https',
  'node:http',
  'node:https',
  'redaxios',
  'wretch',
]);

const FUNCTIONS = new Set([
  'function_expression',
  'function',
  'arrow_function',
  'function_declaration',
  'generator_function',
  'generator_function_declaration',
]);

/** Words of a parameter's type that say it is the framework's instance. */
const TYPED = ['Fastify', 'Express', 'Router', 'Hono', 'Application'];

/** Other web frameworks: a file importing one of them is not Express's, Hono's or Fastify's. */
const WEB_OTHER = new Set(['restify', 'polka', 'h3', 'elysia', '@hapi/hapi', 'itty-router', 'micro', 'sails']);

/** The web framework a module belongs to, by its name. */
export function webOf(spec: string): string | undefined {
  const top = spec.startsWith('@') ? spec.split('/', 2).join('/') : (spec.split('/')[0] ?? '');
  if (top === 'express' || spec.startsWith('express-')) return 'express';
  if (top === 'hono' || top.startsWith('@hono/')) return 'hono';
  if (top === 'fastify' || top.startsWith('@fastify/') || spec.startsWith('fastify-')) return 'fastify';
  if (top === 'koa' || top === '@koa/router' || top === 'koa-router') return 'koa';
  if (top.startsWith('@nestjs/')) return 'nestjs';
  if (top === 'next') return 'next';
  return WEB_OTHER.has(top) ? top : undefined;
}

/** A string or template literal without substitutions, cleaned; undefined for anything else. */
export function jsString(n: Node | null | undefined): string | undefined {
  if (!n || (n.type !== 'string' && n.type !== 'template_string') || n.endIndex - n.startIndex > MAX_LINE)
    return undefined;
  const v = stringValue(n);
  return v === undefined ? undefined : clean(v, MAX_PATH);
}

/** `a.b.c` as its parts; undefined for anything else, a part too long, or too many parts. */
export function jsDotted(n: Node | null | undefined): string[] | undefined {
  const parts: string[] = [];
  let cur = n;
  while (cur?.type === 'member_expression') {
    const p = cur.childForFieldName('property');
    if (p?.type !== 'property_identifier' || parts.length >= 16 || p.text.length > MAX_NAME) return undefined;
    parts.push(p.text);
    cur = cur.childForFieldName('object');
  }
  if (cur?.type !== 'identifier' || cur.text.length > MAX_NAME) return undefined;
  parts.push(cur.text);
  return parts.reverse();
}

/** A call's arguments, comments left out. */
export function argList(call: Node | null | undefined): Node[] {
  const out: Node[] = [];
  for (const a of call?.childForFieldName('arguments')?.namedChildren ?? []) if (a && a.type !== 'comment') out.push(a);
  return out;
}

/** The module of `require('x')`, `import('x')` or `await import('x')`. */
export function loadSpec(n: Node | null | undefined): string | undefined {
  const c = n?.type === 'await_expression' ? n.namedChildren[0] : n;
  if (c?.type !== 'call_expression') return undefined;
  const fn = c.childForFieldName('function');
  if (!(fn?.type === 'import' || (fn?.type === 'identifier' && fn.text === 'require'))) return undefined;
  return jsString(argList(c)[0]);
}

const isDefaultExport = (n: Node | null | undefined): boolean =>
  n?.type === 'export_statement' && n.children.some((c) => c?.type === 'default');

const sameNode = (a: Node | null | undefined, b: Node): boolean =>
  !!a && a.startIndex === b.startIndex && a.endIndex === b.endIndex && a.type === b.type;

/** The export a CommonJS assignment makes: `module.exports` is the default, `exports.x` is `x`. */
function exportTarget(left: Node | null | undefined): string | undefined {
  const parts = jsDotted(left);
  if (!parts) return undefined;
  const [a, b, c] = parts;
  if (parts.length === 2 && a === 'module' && b === 'exports') return 'default';
  if (parts.length === 2 && a === 'exports') return b;
  if (parts.length === 3 && a === 'module' && b === 'exports') return c;
  return undefined;
}

interface FnInfo {
  /** `fn:<name>`, `fn:default` or `fn@<offset>`. */
  id: string;
  name: string;
  /** Wrapped in `fastify-plugin`, which drops the prefix `register` gives. */
  wrapped: boolean;
}

/**
 * The nodes above a node, nearest first. Tree-sitter finds a node's parent by walking down from the
 * root, so the walk hands them down instead: asking per node would cost the depth each time.
 */
type Up = readonly [parent?: Node, grand?: Node, great?: Node];

/** A function's id in its file: by the name the module knows it by, else by where it is. */
export function fnInfo(fn: Node, up: Up): FnInfo {
  const own = fn.childForFieldName('name')?.text ?? '';
  const [parent, call, holder] = up;
  const named = (name: string, wrapped = false): FnInfo => ({
    id: `fn:${name}`,
    name: name === 'default' ? own : name,
    wrapped,
  });
  if (isDefaultExport(parent)) return named(own === '' ? 'default' : own);
  if ((fn.type === 'function_declaration' || fn.type === 'generator_function_declaration') && own !== '')
    return named(own);
  if (parent?.type === 'variable_declarator' && sameNode(parent.childForFieldName('value'), fn)) {
    const v = parent.childForFieldName('name');
    if (v?.type === 'identifier') return named(v.text);
  }
  if (parent?.type === 'assignment_expression' && sameNode(parent.childForFieldName('right'), fn)) {
    const left = parent.childForFieldName('left');
    const target = exportTarget(left);
    if (target !== undefined) return named(target);
    if (left?.type === 'identifier') return named(left.text);
  }
  // `export default fp(async function (fastify) {…})`, `module.exports = fp(…)`.
  let wrapped = false;
  if (parent?.type === 'arguments' && call?.type === 'call_expression' && sameNode(argList(call)[0], fn)) {
    const callee = jsDotted(call.childForFieldName('function'))?.at(-1) ?? '';
    wrapped = callee === 'fp' || callee === 'fastifyPlugin';
    if (isDefaultExport(holder)) return named('default', wrapped);
    if (holder?.type === 'assignment_expression') {
      const target = exportTarget(holder.childForFieldName('left'));
      if (target !== undefined) return named(target, wrapped);
    }
    if (holder?.type === 'variable_declarator') {
      const v = holder.childForFieldName('name');
      if (v?.type === 'identifier') return named(v.text, wrapped);
    }
  }
  return { id: `fn@${fn.startIndex}`, name: own, wrapped };
}

/** The ancestors of an argument of `call`, for `fnInfo`. */
const argUp = (call: Node, holder?: Node): Up => [call.childForFieldName('arguments') ?? undefined, call, holder];

/** A function's parameters: the name each binds (if any) and whether its type names the framework. */
function paramsOf(fn: Node): Array<{ name: string; typed: boolean } | undefined> {
  const single = fn.childForFieldName('parameter');
  if (single) return [single.type === 'identifier' ? { name: single.text, typed: false } : undefined];
  const out: Array<{ name: string; typed: boolean } | undefined> = [];
  for (const p of fn.childForFieldName('parameters')?.namedChildren ?? []) {
    if (!p || p.type === 'comment') continue;
    let id: Node | null = p;
    let typed = false;
    if (p.type === 'required_parameter' || p.type === 'optional_parameter') {
      id = p.childForFieldName('pattern');
      const t = p.childForFieldName('type')?.text ?? '';
      typed = t.length <= MAX_NAME && TYPED.some((w) => t.includes(w));
    }
    if (id?.type === 'assignment_pattern') id = id.childForFieldName('left');
    out.push(id?.type === 'identifier' ? { name: id.text, typed } : undefined);
  }
  return out;
}

/** A property of an object literal: `{ prefix: '/v1' }`, `{ prefix }`. */
export function propOf(obj: Node, key: string): Node | undefined {
  for (const c of obj.namedChildren) {
    if (c?.type === 'shorthand_property_identifier' && c.text === key) return c;
    if (c?.type !== 'pair') continue;
    const k = c.childForFieldName('key');
    const name = k?.type === 'property_identifier' ? k.text : jsString(k);
    if (name === key) return c.childForFieldName('value') ?? undefined;
  }
  return undefined;
}

/** Literal paths: one string, or the strings of an array. */
function pathsOf(n: Node | null | undefined): string[] | undefined {
  if (!n) return undefined;
  if (n.type === 'array') {
    const out: string[] = [];
    for (const c of n.namedChildren) {
      const v = jsString(c);
      if (v !== undefined && out.length < MAX_LIST) out.push(v);
    }
    return out.length > 0 ? out : undefined;
  }
  const v = jsString(n);
  return v === undefined ? undefined : [v];
}

const arityOf = (fn: Node): number =>
  fn.childForFieldName('parameter')
    ? 1
    : (fn.childForFieldName('parameters')?.namedChildren.filter((p) => p?.type !== 'comment').length ?? 0);

interface Handler {
  handler: string;
  use?: Ref;
  inline?: true;
  arity?: number;
}

/** The function that answers: a name, a method of a module, a function in place, or one a wrapper takes. */
function handlerOf(n: Node | null | undefined, depth = 0): Handler | undefined {
  if (!n || depth > 4) return undefined;
  if (FUNCTIONS.has(n.type)) return { handler: '', inline: true, arity: arityOf(n) };
  if (n.type === 'identifier' || n.type === 'member_expression') {
    const parts = jsDotted(n);
    if (parts) return { handler: clean(parts.join('.'), MAX_NAME), use: { name: parts } };
    return { handler: clean(n.text, MAX_NAME) };
  }
  if (n.type === 'array') return handlerOf(n.namedChildren.at(-1), depth + 1);
  if (n.type === 'object') {
    const h = propOf(n, 'handler');
    return h ? handlerOf(h, depth + 1) : undefined;
  }
  if (n.type === 'call_expression') {
    const fn = n.childForFieldName('function');
    // `ctrl.list.bind(ctrl)`: the function before `.bind`.
    if (fn?.type === 'member_expression' && fn.childForFieldName('property')?.text === 'bind')
      return handlerOf(fn.childForFieldName('object'), depth + 1);
    // `asyncHandler(list)`: the function the wrapper takes.
    const inner = handlerOf(argList(n)[0], depth + 1);
    if (inner) return inner;
    const callee = jsDotted(fn);
    return { handler: callee ? clean(callee.join('.'), MAX_NAME) : '' };
  }
  return undefined;
}

/** A route path the frameworks accept: it starts with `/`, or it is `*`. */
const routable = (p: string): boolean => p.startsWith('/') || p === '*';

/** Fastify's route options and hooks that run before the handler (D-19). */
const PRE_HOOKS = new Set(['onRequest', 'preParsing', 'preValidation', 'preHandler']);

/**
 * What one argument before a handler is (D-19): each middleware it holds, by name, with what that
 * name says; an inline function by what its first lines read. Arrays and wrappers are looked into.
 */
function middlewareOf(n: Node | null | undefined, out: GateItem[], depth = 0): void {
  if (!n || depth > 4 || out.length >= MAX_LIST) return;
  if (FUNCTIONS.has(n.type)) {
    out.push({ name: '', kind: inlineKind(n.text) });
    return;
  }
  if (n.type === 'array') {
    for (const c of n.namedChildren) middlewareOf(c, out, depth + 1);
    return;
  }
  if (n.type === 'object') {
    for (const key of PRE_HOOKS) middlewareOf(propOf(n, key), out, depth + 1);
    return;
  }
  const target = n.type === 'call_expression' ? n.childForFieldName('function') : n;
  const parts = jsDotted(target);
  const name = parts ? clean(parts.join('.'), MAX_NAME) : '';
  out.push({ name, kind: middlewareKind(name) });
}

/** The first check of the caller and the first unknown middleware among `items`, at `n`'s line. */
function marksOf(items: readonly GateItem[], m: Mark): { auth?: Mark; unknown?: Mark } {
  const out: { auth?: Mark; unknown?: Mark } = {};
  if (items.some((i) => i.kind === 'auth')) out.auth = m;
  if (items.some((i) => i.kind === 'unknown')) out.unknown = m;
  return out;
}

interface Param {
  fnId: string;
  first: boolean;
  name: string;
  line: number;
  typed: boolean;
  wrapped: boolean;
}

/** What a call chain stands on: an object by name, or a constructor written in place. */
type Recv = Ref | { ctor: Node };

interface Chain {
  recv?: Recv;
  /** `router.route('/x')` before the method. */
  routePath?: string[];
  /** `basePath(…)` calls on the way, joined. */
  prefix: string;
  open: boolean;
}

/** Everything D-04 needs of one JavaScript or TypeScript file, or undefined when there is nothing. */
export function readScript(file: ParsedFile): RouterScan | undefined {
  const root = file.root;
  if (!root) return undefined;
  const at = excerpts(file.text);
  const row = (n: Node): number => n.startPosition.row + 1;
  const imports: Binding[] = [];
  const exports: ExportDecl[] = [];
  // Each `export * from` module once: a file of repeated lines must not multiply the walk in `finalize`.
  const stars = new Set<string>();
  const fw = new Set<string>();
  const decls: Array<{ name: string; chain: Chain; line: number; exportAs?: string }> = [];
  const routes: Array<{ recv: Recv; route: Omit<RouteDecl, 'on'> }> = [];
  const mounts: Array<{ recv: Recv; mount: Omit<MountDecl, 'parent'> }> = [];
  const gates: Array<{ recv: Recv; gate: Omit<GateDecl, 'on'> }> = [];
  const calls: Array<{ callee: Ref; arg: Ref; line: number }> = [];
  const plugins = new Map<string, Param>();
  const params = new Map<string, Param[]>();
  const fns: string[] = [];
  const returns: Array<{ fnId: string; name: string }> = [];

  const noteFw = (spec: string) => {
    const web = webOf(spec);
    if (web) fw.add(web);
  };
  const addImport = (b: Binding) => {
    if (b.local.length > MAX_NAME || b.spec.length > MAX_PATH) return;
    if (imports.length < MAX_RECORDS) imports.push(b);
    noteFw(b.spec);
  };
  const addExport = (e: ExportDecl) => {
    if (exports.length < MAX_RECORDS) exports.push(e);
  };

  /** What a name stands for; a function's first parameter that gets routes or mounts makes it a plugin. */
  const refOf = (n: Node | null | undefined, create: boolean): Ref | undefined => {
    if (!n) return undefined;
    if (n.type === 'identifier') {
      const p = params.get(n.text)?.at(-1);
      if (!p) return n.text.length <= MAX_NAME ? { name: [n.text] } : undefined;
      if (!p.first) return undefined;
      if (create && !plugins.has(p.fnId)) plugins.set(p.fnId, p);
      return { obj: p.fnId };
    }
    const parts = jsDotted(n);
    if (!parts || (params.get(parts[0] ?? '')?.length ?? 0) > 0) return undefined;
    return { name: parts };
  };

  const chainOf = (n: Node | null | undefined, create: boolean): Chain => {
    let cur = n;
    let routePath: string[] | undefined;
    const bases: string[] = [];
    let open = false;
    const done = (recv: Recv | undefined): Chain => {
      const prefix = bases.reverse().reduce((acc, b) => joinUrl(acc, b), '');
      const c: Chain = { prefix: bases.length > 0 ? prefix : '', open };
      if (recv) c.recv = recv;
      if (routePath) c.routePath = routePath;
      return c;
    };
    for (let i = 0; i < 64 && cur; i++) {
      if (
        cur.type === 'parenthesized_expression' ||
        cur.type === 'await_expression' ||
        cur.type === 'non_null_expression' ||
        cur.type === 'as_expression' ||
        cur.type === 'satisfies_expression'
      ) {
        cur = cur.namedChildren[0];
        continue;
      }
      if (cur.type === 'new_expression') return done({ ctor: cur });
      if (cur.type !== 'call_expression') return done(refOf(cur, create));
      const fn = cur.childForFieldName('function');
      const prop = fn?.type === 'member_expression' ? fn.childForFieldName('property')?.text : undefined;
      // Not a step of the chain: a constructor written in place (`express()`, `Fastify()`), or another call.
      if (prop === undefined || !CHAIN.has(prop)) return done({ ctor: cur });
      const args = argList(cur);
      if (prop === 'route' && args.length === 1 && routePath === undefined) routePath = pathsOf(args[0]);
      if (prop === 'basePath') {
        const p = jsString(args[0]);
        if (p === undefined) open = true;
        else bases.push(p);
      }
      cur = fn?.childForFieldName('object');
    }
    return done(undefined);
  };

  /** What a mount takes: a name, a module loaded in place, a plugin written in place, a factory's result. */
  const childOf = (n: Node, up: Up, depth = 0): Ref | undefined => {
    const spec = loadSpec(n);
    if (spec !== undefined) return { spec };
    if (n.type === 'member_expression') {
      const s = loadSpec(n.childForFieldName('object'));
      const prop = n.childForFieldName('property')?.text;
      if (s !== undefined && prop) return { spec: s, member: prop };
    }
    if (FUNCTIONS.has(n.type)) return { obj: fnInfo(n, up).id };
    if (n.type === 'call_expression') {
      const fn = n.childForFieldName('function');
      const callee = jsDotted(fn)?.at(-1);
      const inner = argList(n)[0];
      if ((callee === 'fp' || callee === 'fastifyPlugin') && inner && depth < 4)
        return childOf(inner, argUp(n, up[0]), depth + 1);
      return refOf(fn, false);
    }
    return refOf(n, false);
  };

  const line = (n: Node): { line: number; excerpt: string } => {
    const l = row(n);
    return { line: l, excerpt: at(l) };
  };

  const routeCall = (call: Node, prop: string, objNode: Node | null, args: Node[]) => {
    if (routes.length >= MAX_RECORDS) return;
    const c = chainOf(objNode, true);
    if (!c.recv) return;
    let methods: string[] | undefined;
    let methodsOpen = false;
    let paths: string[] | undefined;
    let handlerArg: Node | undefined;
    // What runs before the handler: the arguments between the path and it, Fastify's route hooks (D-19).
    let before: Node[] = [];
    let valid = false;
    if (prop === 'on') {
      // Hono: `on(method | methods, path, ...handlers)`.
      if (args.length < 3) return;
      const m = pathsOf(args[0]);
      methods = m ? [...new Set(m.map((x) => x.toUpperCase()))] : ['ANY'];
      methodsOpen = !m;
      paths = pathsOf(args[1]);
      handlerArg = args.at(-1);
      before = args.slice(2, -1);
    } else if (prop === 'route') {
      // Fastify: `route({ method, url, handler })`.
      const opts = args[0];
      if (args.length !== 1 || opts?.type !== 'object') return;
      const m = propOf(opts, 'method');
      const list = pathsOf(m);
      methods = list ? [...new Set(list.map((x) => x.toUpperCase()))] : ['ANY'];
      methodsOpen = !list;
      paths = pathsOf(propOf(opts, 'url') ?? propOf(opts, 'path'));
      handlerArg = opts;
      before = [opts];
      valid = propOf(opts, 'schema') !== undefined;
    } else {
      methods = [METHODS[prop] ?? 'ANY'];
      if (c.routePath) paths = c.routePath;
      else if (args.length >= 2) paths = pathsOf(args[0]);
      handlerArg = args.at(-1);
      if (args.length < (c.routePath ? 1 : 2)) return;
      before = args.slice(c.routePath ? 0 : 1, -1);
      valid = before.some((b) => b.type === 'object' && propOf(b, 'schema') !== undefined);
    }
    const kept = (paths ?? []).filter(routable);
    const h = handlerOf(handlerArg);
    if (kept.length === 0 || !h) return;
    const at0 = line(call);
    const route: Omit<RouteDecl, 'on'> = {
      methods,
      paths: c.prefix === '' ? kept : kept.map((p) => joinUrl(c.prefix, p)),
      handler: h.handler,
      ...at0,
    };
    if (h.use) route.use = h.use;
    if (h.inline) route.inline = true;
    if (h.arity !== undefined) route.arity = h.arity;
    if (methodsOpen) route.methodsOpen = true;
    if (c.open) route.open = true;
    const items: GateItem[] = [];
    for (const b of before.slice(0, MAX_LIST)) middlewareOf(b, items);
    const marks = marksOf(items, at0);
    if (marks.auth) route.auth = marks.auth;
    if (marks.unknown) route.unknown = marks.unknown;
    if (valid) route.valid = true;
    routes.push({ recv: c.recv, route });
  };

  /** `use(…)` and Fastify's `addHook(…)`: middleware that runs before what the object answers (D-19). */
  const gateCall = (call: Node, up: Up, objNode: Node | null, items: Node[], pathNode?: Node, always = false) => {
    if (gates.length >= MAX_RECORDS) return;
    const c = chainOf(objNode, false);
    if (!c.recv) return;
    const argsUp = argUp(call, up[0]);
    const list: GateItem[] = [];
    for (const n of items.slice(0, MAX_LIST)) {
      const own: GateItem[] = [];
      middlewareOf(n, own);
      const child = FUNCTIONS.has(n.type) ? undefined : childOf(n, argsUp);
      for (const item of own) list.push(child && own.length === 1 ? { ...item, child } : item);
    }
    if (list.length === 0) return;
    const gate: Omit<GateDecl, 'on'> = { items: list, ...line(call) };
    if (always) gate.always = true;
    if (pathNode) {
      const p = jsString(pathNode);
      if (p === undefined) gate.open = true;
      else gate.path = c.prefix === '' ? p : joinUrl(c.prefix, p);
    } else if (c.prefix !== '') gate.path = c.prefix;
    if (c.open) gate.open = true;
    gates.push({ recv: c.recv, gate });
  };

  const mountCall = (call: Node, up: Up, how: MountHow, objNode: Node | null, children: Node[], prefixNode?: Node) => {
    if (mounts.length >= MAX_RECORDS) return;
    const c = chainOf(objNode, true);
    if (!c.recv) return;
    const argsUp = argUp(call, up[0]);
    const child = children
      .slice(0, MAX_LIST)
      .map((n) => childOf(n, argsUp))
      .filter((r): r is Ref => r !== undefined);
    if (child.length === 0) return;
    const mount: Omit<MountDecl, 'parent'> = { child, how, ...line(call) };
    let open = c.open;
    if (prefixNode) {
      const p = pathsOf(prefixNode);
      if (p) mount.prefixes = c.prefix === '' ? p : p.map((x) => joinUrl(c.prefix, x));
      else open = true;
    } else if (c.prefix !== '') mount.prefixes = [c.prefix];
    if (open) mount.open = true;
    mounts.push({ recv: c.recv, mount });
  };

  const onCall = (call: Node, up: Up) => {
    const fn = call.childForFieldName('function');
    const spec = loadSpec(call);
    if (spec !== undefined) noteFw(spec);
    const args = argList(call);
    if (fn?.type === 'member_expression') {
      const prop = fn.childForFieldName('property')?.text ?? '';
      const obj = fn.childForFieldName('object');
      if (Object.hasOwn(METHODS, prop) || prop === 'on') {
        routeCall(call, prop, obj, args);
        return;
      }
      if (prop === 'route') {
        // Hono `route('/users', users)`; Fastify `route({ … })`; Express `route('/x')` starts a chain.
        if (args.length === 2 && args[1]) mountCall(call, up, 'route', obj, [args[1]], args[0]);
        else if (args.length === 1 && args[0]?.type === 'object') routeCall(call, prop, obj, args);
        return;
      }
      if (prop === 'use') {
        const first = args[0];
        if (!first) return;
        const lit = pathsOf(first);
        const computed = first.type === 'template_string' || first.type === 'binary_expression';
        // `use('/api', auth, router)`: every argument after the path may be a router.
        if (lit || computed) {
          mountCall(call, up, 'use', obj, args.slice(1), first);
          gateCall(call, up, obj, args.slice(1), first);
        } else {
          mountCall(call, up, 'use', obj, args);
          gateCall(call, up, obj, args);
        }
        return;
      }
      if (prop === 'addHook') {
        // Fastify: `addHook('onRequest', fn)` runs for every route of the instance, wherever it is written.
        const hook = jsString(args[0]);
        if (hook !== undefined && PRE_HOOKS.has(hook) && args[1]) gateCall(call, up, obj, [args[1]], undefined, true);
        return;
      }
      if (prop === 'register') {
        const first = args[0];
        if (!first) return;
        const opts = args[1];
        // `register(plugin, { prefix: '/v1' })`; options that are not written in place hide the prefix.
        const prefix = opts?.type === 'object' ? propOf(opts, 'prefix') : opts;
        mountCall(call, up, 'plugin', obj, [first], prefix);
        return;
      }
      if (prop === 'basePath') return;
    }
    // `routes(app)`, `require('./routes')(app)`: a function given an app may declare its routes on it.
    const first = args[0];
    if (first?.type !== 'identifier' || calls.length >= MAX_RECORDS) return;
    const arg = refOf(first, false);
    const load = loadSpec(fn);
    const callee: Ref | undefined = load !== undefined ? { spec: load } : refOf(fn, false);
    if (arg && callee) calls.push({ callee, arg, line: row(call) });
  };

  const onDeclarator = (n: Node) => {
    const name = n.childForFieldName('name');
    const value = n.childForFieldName('value');
    if (!value) return;
    if (name?.type === 'object_pattern') {
      const spec = loadSpec(value);
      if (spec === undefined) return;
      for (const c of name.namedChildren) {
        if (c?.type === 'shorthand_property_identifier_pattern') addImport({ local: c.text, spec, name: c.text });
        else if (c?.type === 'pair_pattern') {
          const k = c.childForFieldName('key');
          const v = c.childForFieldName('value');
          if (k && v?.type === 'identifier') addImport({ local: v.text, spec, name: k.text });
        }
      }
      return;
    }
    if (name?.type !== 'identifier') return;
    const spec = loadSpec(value);
    if (spec !== undefined) return addImport({ local: name.text, spec, name: '*' });
    if (value.type === 'member_expression') {
      const s = loadSpec(value.childForFieldName('object'));
      const prop = value.childForFieldName('property')?.text;
      if (s !== undefined && prop) addImport({ local: name.text, spec: s, name: prop });
      return;
    }
    if ((value.type === 'call_expression' || value.type === 'new_expression') && decls.length < MAX_RECORDS)
      decls.push({ name: name.text, chain: chainOf(value, false), line: row(n) });
  };

  const onAssignment = (n: Node, up: Up) => {
    const left = n.childForFieldName('left');
    const right = n.childForFieldName('right');
    if (!left || !right) return;
    const target = exportTarget(left);
    if (target === undefined) {
      const made = right.type === 'call_expression' || right.type === 'new_expression';
      if (left.type === 'identifier' && made && decls.length < MAX_RECORDS)
        decls.push({ name: left.text, chain: chainOf(right, false), line: row(n) });
      return;
    }
    const spec = loadSpec(right);
    if (right.type === 'identifier') addExport({ name: target, local: right.text });
    else if (FUNCTIONS.has(right.type)) addExport({ name: target, obj: fnInfo(right, [n, up[0], up[1]]).id });
    else if (spec !== undefined) addExport({ name: target, spec, imported: 'default' });
    else onExportedValue(target, right, n);
  };

  /** `module.exports = …` or `export default …` with an object, a wrapper or a constructor. */
  const onExportedValue = (target: string, right: Node, holder: Node) => {
    if (right.type === 'object' && target === 'default') {
      for (const c of right.namedChildren) {
        if (c?.type === 'shorthand_property_identifier') addExport({ name: c.text, local: c.text });
        else if (c?.type === 'pair') {
          const k = c.childForFieldName('key');
          const v = c.childForFieldName('value');
          const key = k?.type === 'property_identifier' ? k.text : jsString(k);
          if (!key || !v) continue;
          const s = loadSpec(v);
          if (v.type === 'identifier') addExport({ name: key, local: v.text });
          else if (s !== undefined) addExport({ name: key, spec: s, imported: 'default' });
        }
      }
      return;
    }
    if (right.type !== 'call_expression' && right.type !== 'new_expression') return;
    // `fp(routes)`, `fp(async (fastify) => …)`: the function the wrapper takes.
    const inner = right.type === 'call_expression' ? argList(right)[0] : undefined;
    if (inner?.type === 'identifier') addExport({ name: target, local: inner.text });
    else if (inner && FUNCTIONS.has(inner.type))
      addExport({ name: target, obj: fnInfo(inner, argUp(right, holder)).id });
    // `export default new Hono()`: an object without a name.
    if (decls.length < MAX_RECORDS)
      decls.push({ name: '', chain: chainOf(right, false), line: row(holder), exportAs: target });
  };

  const onExport = (n: Node, up: Up) => {
    const source = jsString(n.childForFieldName('source'));
    if (source !== undefined) noteFw(source);
    const value = n.childForFieldName('value');
    const decl = n.childForFieldName('declaration');
    if (isDefaultExport(n)) {
      const own: Up = [n, up[0], up[1]];
      if (value?.type === 'identifier') addExport({ name: 'default', local: value.text });
      else if (value && FUNCTIONS.has(value.type)) addExport({ name: 'default', obj: fnInfo(value, own).id });
      else if (decl && FUNCTIONS.has(decl.type)) addExport({ name: 'default', obj: fnInfo(decl, own).id });
      else if (value) onExportedValue('default', value, n);
      return;
    }
    if (decl) {
      if (decl.type === 'lexical_declaration' || decl.type === 'variable_declaration') {
        for (const d of decl.namedChildren) {
          const nm = d?.type === 'variable_declarator' ? d.childForFieldName('name') : undefined;
          if (nm?.type === 'identifier') addExport({ name: nm.text, local: nm.text });
        }
      } else {
        const nm = decl.childForFieldName('name')?.text;
        if (nm) addExport({ name: nm, local: nm });
      }
      return;
    }
    const clause = n.namedChildren.find((c) => c?.type === 'export_clause');
    if (clause) {
      for (const s of clause.namedChildren) {
        if (s?.type !== 'export_specifier') continue;
        const nm = s.childForFieldName('name')?.text;
        const alias = s.childForFieldName('alias')?.text ?? nm;
        if (!nm || !alias) continue;
        addExport(source !== undefined ? { name: alias, spec: source, imported: nm } : { name: alias, local: nm });
      }
      return;
    }
    if (source === undefined) return;
    const ns = n.namedChildren.find((c) => c?.type === 'namespace_export');
    const nsName = ns?.namedChildren[0]?.text;
    if (nsName) addExport({ name: nsName, spec: source, imported: '*' });
    else if (stars.size < MAX_RECORDS) stars.add(source);
  };

  const onImport = (n: Node) => {
    const req = n.namedChildren.find((c) => c?.type === 'import_require_clause');
    if (req) {
      const id = req.namedChildren.find((c) => c?.type === 'identifier');
      const s = jsString(req.childForFieldName('source'));
      if (id && s !== undefined) addImport({ local: id.text, spec: s, name: '*' });
      return;
    }
    const spec = jsString(n.childForFieldName('source'));
    if (spec === undefined) return;
    noteFw(spec);
    const clause = n.namedChildren.find((c) => c?.type === 'import_clause');
    for (const c of clause?.namedChildren ?? []) {
      if (c?.type === 'identifier') addImport({ local: c.text, spec, name: 'default' });
      else if (c?.type === 'namespace_import') {
        const id = c.namedChildren.find((x) => x?.type === 'identifier');
        if (id) addImport({ local: id.text, spec, name: '*' });
      } else if (c?.type === 'named_imports') {
        for (const s of c.namedChildren) {
          if (s?.type !== 'import_specifier') continue;
          const nm = s.childForFieldName('name')?.text;
          const alias = s.childForFieldName('alias')?.text ?? nm;
          if (nm && alias) addImport({ local: alias, spec, name: nm });
        }
      }
    }
  };

  // One walk; a function's parameters are in scope for what it holds.
  type Frame = { n: Node; up: Up } | { leave: string[] };
  const stack: Frame[] = [{ n: root, up: [] }];
  while (stack.length > 0) {
    const top = stack.pop();
    if (!top) break;
    if ('leave' in top) {
      for (const name of top.leave) params.get(name)?.pop();
      fns.pop();
      continue;
    }
    const { n, up } = top;
    switch (n.type) {
      case 'import_statement':
        onImport(n);
        break;
      case 'export_statement':
        onExport(n, up);
        break;
      case 'variable_declarator':
        onDeclarator(n);
        break;
      case 'assignment_expression':
        onAssignment(n, up);
        break;
      case 'call_expression':
        onCall(n, up);
        break;
      case 'return_statement': {
        const v = n.namedChildren[0];
        const fnId = fns.at(-1);
        if (v?.type === 'identifier' && fnId !== undefined && returns.length < MAX_RECORDS)
          returns.push({ fnId, name: v.text });
        break;
      }
      default:
        break;
    }
    if (FUNCTIONS.has(n.type)) {
      const info = fnInfo(n, up);
      const names: string[] = [];
      paramsOf(n).forEach((p, index) => {
        if (!p) return;
        const list = params.get(p.name) ?? [];
        const first = index === 0;
        list.push({ fnId: info.id, first, name: info.name, line: row(n), typed: p.typed, wrapped: info.wrapped });
        params.set(p.name, list);
        names.push(p.name);
      });
      fns.push(info.id);
      stack.push({ leave: names });
    }
    const kids = n.namedChildren;
    const below: Up = [n, up[0], up[1]];
    for (let i = kids.length - 1; i >= 0; i--) {
      const k = kids[i];
      if (k) stack.push({ n: k, up: below });
    }
  }

  // The framework's objects, now that every import is known.
  const bindings = bindingMap(imports);
  const objects: ObjDecl[] = [];
  const taken = new Set<string>();
  const ctorIds = new Map<number, string>();
  const unique = (base: string, at0: number): string => {
    const id = taken.has(base) ? `${base}#${at0}` : base;
    taken.add(id);
    return id;
  };

  /** The kind of object a constructor call makes, if it is one of the three frameworks'. */
  const ctorOf = (n: Node): { kind: ObjKind; fw: string } | undefined => {
    const isNew = n.type === 'new_expression';
    const target = isNew ? n.childForFieldName('constructor') : n.childForFieldName('function');
    if (!target) return undefined;
    let spec = loadSpec(target);
    let member: string[] = [];
    if (spec === undefined && target.type === 'member_expression') {
      spec = loadSpec(target.childForFieldName('object'));
      const p = target.childForFieldName('property')?.text;
      if (spec !== undefined && p) member = [p];
    }
    if (spec === undefined) {
      const parts = jsDotted(target);
      const b = parts ? bindings.get(parts[0] ?? '') : undefined;
      if (!parts || !b) return undefined;
      spec = b.spec;
      member = b.name === 'default' || b.name === '*' ? parts.slice(1) : [b.name, ...parts.slice(1)];
    }
    const what = member.join('.');
    const web = webOf(spec);
    if (spec === 'express' && what === '') return { kind: 'app', fw: 'express' };
    if (spec === 'express' && what === 'Router') return { kind: 'router', fw: 'express' };
    if (web === 'hono' && isNew && (what === 'Hono' || what === 'OpenAPIHono')) return { kind: 'app', fw: 'hono' };
    if (spec === 'fastify' && !isNew && (what === '' || what === 'fastify' || what === 'default'))
      return { kind: 'app', fw: 'fastify' };
    return undefined;
  };

  for (const d of decls) {
    const { recv, prefix, open } = d.chain;
    if (!recv || objects.length >= MAX_RECORDS) continue;
    const l = d.line;
    if ('ctor' in recv) {
      const kind = ctorOf(recv.ctor);
      if (!kind || ctorIds.has(recv.ctor.startIndex)) continue;
      const id = unique(d.name === '' ? `new@${recv.ctor.startIndex}` : d.name, l);
      ctorIds.set(recv.ctor.startIndex, id);
      const o: ObjDecl = { id, kind: kind.kind, fw: kind.fw, name: clean(d.name, MAX_NAME), line: l, excerpt: at(l) };
      if (prefix !== '') o.prefix = prefix;
      if (open) o.open = true;
      objects.push(o);
      if (d.exportAs !== undefined) addExport({ name: d.exportAs, obj: id });
    } else if ((prefix !== '' || open) && d.name !== '') {
      // `const api = app.basePath('/api')`: a new object that answers under the prefix.
      const id = unique(d.name, l);
      objects.push({ id, kind: 'router', fw: '', name: clean(d.name, MAX_NAME), line: l, excerpt: at(l) });
      const mount: Omit<MountDecl, 'parent'> = { child: [{ obj: id }], how: 'base', line: l, excerpt: at(l) };
      if (prefix !== '') mount.prefixes = [prefix];
      if (open) mount.open = true;
      if (mounts.length < MAX_RECORDS) mounts.push({ recv, mount });
    }
  }

  /** A receiver as a reference; a constructor in place is an object of its own. */
  const recvRef = (recv: Recv): Ref | undefined => {
    if (!('ctor' in recv)) return recv;
    const known = ctorIds.get(recv.ctor.startIndex);
    if (known) return { obj: known };
    const kind = ctorOf(recv.ctor);
    if (!kind || objects.length >= MAX_RECORDS) return undefined;
    const l = row(recv.ctor);
    const id = unique(`new@${recv.ctor.startIndex}`, l);
    ctorIds.set(recv.ctor.startIndex, id);
    objects.push({ id, kind: kind.kind, fw: kind.fw, name: '', line: l, excerpt: at(l) });
    return { obj: id };
  };
  const isClient = (ref: Ref): boolean => 'name' in ref && CLIENTS.has(bindings.get(ref.name[0] ?? '')?.spec ?? '');

  const outRoutes: RouteDecl[] = [];
  for (const r of routes) {
    const on = recvRef(r.recv);
    if (on && !isClient(on)) outRoutes.push({ on, ...r.route });
  }
  const outMounts: MountDecl[] = [];
  for (const m of mounts) {
    const parent = recvRef(m.recv);
    if (parent) outMounts.push({ ...m.mount, parent });
  }
  const outGates: GateDecl[] = [];
  for (const g of gates) {
    const on = recvRef(g.recv);
    if (on && !isClient(on)) outGates.push({ on, ...g.gate });
  }

  for (const [id, p] of plugins) {
    if (objects.length >= MAX_RECORDS) break;
    const o: ObjDecl = { id, kind: 'plugin', fw: '', name: clean(p.name, MAX_NAME), line: p.line, excerpt: at(p.line) };
    if (p.typed) o.typed = true;
    // `fastify-plugin` shares the parent's scope: a `register` prefix does not apply as written.
    if (p.wrapped) o.open = true;
    objects.push(o);
  }

  // Factories: `const users = (db) => { const router = Router(); …; return router; }`.
  const named = new Map<string, ObjDecl>();
  for (const o of objects) if (o.kind !== 'plugin' && o.name !== '' && !named.has(o.name)) named.set(o.name, o);
  for (const r of returns) {
    const o = named.get(r.name);
    if (!o) continue;
    const alias = r.fnId.startsWith('fn:') && r.fnId !== 'fn:default' ? r.fnId.slice(3) : undefined;
    if (alias !== undefined && alias !== o.name) {
      o.aliases ??= [];
      if (!o.aliases.includes(alias) && o.aliases.length < MAX_LIST) o.aliases.push(alias);
    }
    for (const e of exports.slice()) if (e.obj === r.fnId) addExport({ name: e.name, obj: o.id });
  }

  const ids = new Set(objects.map((o) => o.id));
  const names = new Set(objects.flatMap((o) => [o.name, ...(o.aliases ?? [])]).filter((x) => x !== ''));
  for (const c of calls) {
    const target = 'obj' in c.arg ? c.arg.obj : 'name' in c.arg && c.arg.name.length === 1 ? c.arg.name[0] : undefined;
    if (target === undefined || !(ids.has(target) || names.has(target)) || outMounts.length >= MAX_RECORDS) continue;
    outMounts.push({ parent: c.arg, child: [c.callee], how: 'call', line: c.line, excerpt: at(c.line) });
  }

  // Exports another file can follow: of an object, of an imported name, or of another module.
  const kept = exports.filter(
    (e) =>
      e.spec !== undefined ||
      (e.obj !== undefined && ids.has(e.obj)) ||
      (e.local !== undefined && (names.has(e.local) || bindings.has(e.local))),
  );
  if (objects.length === 0 && outRoutes.length === 0 && outMounts.length === 0 && kept.length === 0 && stars.size === 0)
    return undefined;
  const scan: RouterScan = {
    rel: file.rel,
    py: false,
    objects,
    routes: outRoutes,
    mounts: outMounts,
    imports,
    exports: kept,
    stars: [...stars],
    fw: [...fw].sort(),
  };
  if (outGates.length > 0) scan.gates = outGates;
  return scan;
}
