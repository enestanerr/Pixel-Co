// D-06 NestJS (docs/10 §6.2): each `@Controller('cats')` class and its `@Get()`, `@Post(':id')`
// and other method decorators, joined with the app's `setGlobalPrefix('api')` and, with URI
// versioning on (`enableVersioning({ type: VersioningType.URI })`), the `v1` of `@Version` or the
// controller's `version`. The global prefix and the versioning of a project folder apply to the
// controllers in it. `RouterModule` prefixes go by module, which this scan does not follow: its
// project's endpoints are unsure.
import type { Evidence } from '@seyir/core';
import type { Node } from 'web-tree-sitter';
import { endpointIssues, traceFinding } from '../../security/endpoints.ts';
import type { Detector, Finding, ParsedFile, ScanContext } from '../detector.ts';
import { hitOf, type Mark, middlewareKind, type Verdict } from './auth.ts';
import { argList, jsDotted, jsString } from './script.ts';
import {
  clean,
  collector,
  type EndpointRow,
  excerpts,
  hasStack,
  MAX_LINE,
  MAX_LIST,
  MAX_NAME,
  MAX_RECORDS,
  nestJoin,
  pathParams,
  scanFinding,
  scansOf,
  sourceFiles,
} from './shape.ts';

const METHODS: Readonly<Record<string, string>> = {
  Get: 'GET',
  Post: 'POST',
  Put: 'PUT',
  Delete: 'DELETE',
  Patch: 'PATCH',
  Options: 'OPTIONS',
  Head: 'HEAD',
  All: 'ANY',
  Sse: 'GET',
};

/** D-19: what guards a controller or one of its methods. */
interface Guarded {
  /** `@UseGuards(JwtAuthGuard)`. */
  auth?: Mark;
  /** `@Public()`, `@SkipAuth()`: a global guard is told to let it through. */
  pass?: Mark;
}

interface NestRoute extends Guarded {
  method: string;
  paths: string[];
  handler: string;
  versions?: string[];
  line: number;
  excerpt: string;
  /** G-16: the method takes no `@Body()`. */
  valid?: true;
}

interface Controller extends Guarded {
  name: string;
  paths: string[];
  /** The controller's path or version is not a literal. */
  open?: true;
  versions?: string[];
  line: number;
  excerpt: string;
  routes: NestRoute[];
}

interface NestScan {
  rel: string;
  controllers: Controller[];
  /** `setGlobalPrefix(…)`: undefined value when it is not a literal or has exclusions. */
  prefixes: Array<{ value?: string; line: number; excerpt: string }>;
  versioning?: { uri: boolean; prefix: string; defaults?: string[] };
  routerModule?: true;
  /** D-19: guards and middleware for the whole app (`useGlobalGuards`, `APP_GUARD`, `consumer.apply`). */
  global?: { auth?: Mark; unknown?: Mark };
}

const CLASSES = new Set(['class_declaration', 'class', 'abstract_class_declaration']);

/** Decorators that tell a global guard to let a route through. */
const PUBLIC = new Set(['Public', 'IsPublic', 'SkipAuth', 'AllowAnonymous', 'NoAuth', 'Anonymous']);

/** A guard's name; a rate limit (`ThrottlerGuard`) checks nobody. */
const guardName = (n: Node | null | undefined): string => {
  const target = n?.type === 'call_expression' ? n.childForFieldName('function') : n;
  const inner = target?.type === 'new_expression' ? target.childForFieldName('constructor') : target;
  return jsDotted(inner)?.join('.') ?? '';
};
const isGuard = (name: string): boolean => !name.toLowerCase().includes('throttl');

/** Literal strings of one argument: a string or an array of strings; undefined when it is something else. */
function literals(n: Node | null | undefined): string[] | undefined {
  if (!n) return undefined;
  if (n.type === 'array') {
    const out: string[] = [];
    for (const c of n.namedChildren) {
      const v = jsString(c);
      if (v === undefined) return undefined;
      if (out.length < MAX_LIST) out.push(v);
    }
    return out;
  }
  const v = jsString(n);
  return v === undefined ? undefined : [v];
}

function propOf(obj: Node, key: string): Node | undefined {
  for (const c of obj.namedChildren) {
    if (c?.type === 'shorthand_property_identifier' && c.text === key) return c;
    if (c?.type !== 'pair') continue;
    const k = c.childForFieldName('key');
    if ((k?.type === 'property_identifier' ? k.text : jsString(k)) === key)
      return c.childForFieldName('value') ?? undefined;
  }
  return undefined;
}

/** A decorator's name and arguments: `@Get(':id')` → `Get`, [':id']. */
function decoratorOf(d: Node): { name: string; args: Node[] } | undefined {
  const call = d.namedChildren[0];
  if (call?.type !== 'call_expression') return undefined;
  const fn = call.childForFieldName('function');
  if (fn?.type !== 'identifier') return undefined;
  return { name: fn.text, args: argList(call) };
}

function readNest(file: ParsedFile): NestScan | undefined {
  const root = file.root;
  const text = file.text;
  if (!root) return undefined;
  const words = [
    '@Controller',
    'setGlobalPrefix',
    'enableVersioning',
    'RouterModule',
    'useGlobalGuards',
    'APP_GUARD',
    'forRoutes',
    'NestFactory',
  ];
  if (!words.some((w) => text.includes(w))) return undefined;
  const at = excerpts(text);
  const row = (n: Node): number => n.startPosition.row + 1;
  const markAt = (n: Node): Mark => {
    const l = row(n);
    return { line: l, excerpt: at(l) };
  };
  const controllers: Controller[] = [];
  const prefixes: NestScan['prefixes'] = [];
  let versioning: NestScan['versioning'];
  let routerModule = false;
  const outer = new Map<number, Node[]>();
  const global: NonNullable<NestScan['global']> = {};
  const main = text.includes('NestFactory');

  /** `@UseGuards(…)` and `@Public()` among a class's or a method's decorators (D-19). */
  const guardsOf = (decs: readonly Node[]): Guarded => {
    const g: Guarded = {};
    for (const node of decs) {
      const d = decoratorOf(node);
      if (!d) continue;
      if (d.name === 'UseGuards' && d.args.some((a) => isGuard(guardName(a)))) g.auth ??= markAt(node);
      else if (PUBLIC.has(d.name)) g.pass ??= markAt(node);
    }
    return g;
  };

  /** Middleware for the whole app: a check of the caller, or one whose name says nothing. */
  const noteGlobal = (kinds: readonly string[], n: Node, everywhere: boolean) => {
    if (kinds.includes('auth') && everywhere) global.auth ??= markAt(n);
    else if (kinds.includes('auth') || kinds.includes('unknown')) global.unknown ??= markAt(n);
  };

  const onClass = (n: Node) => {
    const decorators = [...(outer.get(n.startIndex) ?? []), ...n.childrenForFieldName('decorator')];
    const ctl = decorators.map(decoratorOf).find((d) => d?.name === 'Controller');
    if (!ctl || controllers.length >= MAX_RECORDS) return;
    const line = row(decorators.find((d) => decoratorOf(d)?.name === 'Controller') ?? n);
    const c: Controller = {
      name: clean(n.childForFieldName('name')?.text ?? '', MAX_NAME),
      paths: [''],
      line,
      excerpt: at(line),
      routes: [],
      ...guardsOf(decorators),
    };
    const arg = ctl.args[0];
    if (arg?.type === 'object') {
      const p = propOf(arg, 'path');
      const v = propOf(arg, 'version');
      const paths = p ? literals(p) : [''];
      const versions = v ? literals(v) : undefined;
      if (!paths || (v && !versions)) c.open = true;
      if (paths) c.paths = paths;
      if (versions) c.versions = versions;
    } else if (arg) {
      const paths = literals(arg);
      if (paths) c.paths = paths;
      else c.open = true;
    }
    // TypeScript puts a method's decorators before it in the class body; JavaScript inside it.
    let pending: Node[] = [];
    for (const m of n.childForFieldName('body')?.namedChildren ?? []) {
      if (!m) continue;
      if (m.type === 'decorator') {
        pending.push(m);
        continue;
      }
      if (m.type === 'method_definition' && c.routes.length < MAX_RECORDS) {
        const decs = [...pending, ...m.childrenForFieldName('decorator')];
        const handler = clean(m.childForFieldName('name')?.text ?? '', MAX_NAME);
        const version = decs.map(decoratorOf).find((d) => d?.name === 'Version');
        const versions = version ? literals(version.args[0]) : undefined;
        const guarded = guardsOf(decs);
        // G-16: a method that takes no `@Body()` has nothing to check.
        const params = m.childForFieldName('parameters');
        const noBody = !!params && params.endIndex - params.startIndex <= MAX_LINE && !params.text.includes('@Body(');
        for (const node of decs) {
          const d = decoratorOf(node);
          const method = d && Object.hasOwn(METHODS, d.name) ? METHODS[d.name] : undefined;
          if (!d || method === undefined) continue;
          // A path that is not a literal is not written: it is not known.
          const paths = d.args.length === 0 ? [''] : literals(d.args[0]);
          if (!paths) continue;
          const l = row(node);
          const r: NestRoute = { method, paths, handler, line: l, excerpt: at(l), ...guarded };
          if (versions) r.versions = versions;
          if (noBody) r.valid = true;
          c.routes.push(r);
        }
      }
      pending = [];
    }
    controllers.push(c);
  };

  const onCall = (n: Node) => {
    const fn = n.childForFieldName('function');
    if (fn?.type !== 'member_expression') return;
    const prop = fn.childForFieldName('property')?.text;
    const args = argList(n);
    const line = row(n);
    if (prop === 'setGlobalPrefix' && prefixes.length < 8) {
      const v = jsString(args[0]);
      // `exclude` keeps some routes out of the prefix; which ones is not followed here.
      prefixes.push(
        v === undefined || args.length > 1 ? { line, excerpt: at(line) } : { value: v, line, excerpt: at(line) },
      );
    } else if (prop === 'enableVersioning') {
      const opts = args[0];
      const type = opts?.type === 'object' ? propOf(opts, 'type')?.text : undefined;
      const prefix = opts?.type === 'object' ? propOf(opts, 'prefix') : undefined;
      const defaults = opts?.type === 'object' ? literals(propOf(opts, 'defaultVersion')) : undefined;
      versioning = {
        uri: type?.endsWith('URI') === true,
        prefix: prefix?.type === 'false' ? '' : (jsString(prefix) ?? 'v'),
      };
      if (defaults) versioning.defaults = defaults;
    } else if (prop === 'register' || prop === 'forRoutes') {
      const obj = fn.childForFieldName('object');
      if (obj?.text === 'RouterModule') routerModule = true;
      // `consumer.apply(AuthMiddleware).forRoutes('*')`.
      const applied = obj?.type === 'call_expression' ? obj : undefined;
      const applyFn = applied?.childForFieldName('function');
      if (prop === 'forRoutes' && applyFn?.type === 'member_expression') {
        if (applyFn.childForFieldName('property')?.text !== 'apply') return;
        const kinds = argList(applied).map((a) => middlewareKind(guardName(a)));
        const everywhere =
          args.length > 0 && args.every((a) => ['*', '(.*)', '/*', '{*splat}'].includes(jsString(a) ?? ''));
        noteGlobal(kinds, n, everywhere);
      }
    } else if (prop === 'useGlobalGuards') {
      if (args.some((a) => isGuard(guardName(a)))) global.auth ??= markAt(n);
    } else if (prop === 'use' && main) {
      // `app.use(…)` in the file that makes the app: Express middleware for every route.
      noteGlobal(
        args.map((a) => middlewareKind(guardName(a))),
        n,
        true,
      );
    }
  };

  /** `{ provide: APP_GUARD, useClass: JwtAuthGuard }`: a guard for every route. */
  const onObject = (n: Node) => {
    if (propOf(n, 'provide')?.text !== 'APP_GUARD') return;
    const cls = propOf(n, 'useClass') ?? propOf(n, 'useExisting');
    const name = jsDotted(cls)?.join('.') ?? '';
    if (name === '' || isGuard(name)) global.auth ??= markAt(n);
  };

  const stack: Node[] = [root];
  while (stack.length > 0) {
    const n = stack.pop();
    if (!n) break;
    if (n.type === 'export_statement') {
      const decl = n.childForFieldName('declaration');
      const decs = n.childrenForFieldName('decorator');
      if (decl && decs.length > 0) outer.set(decl.startIndex, decs);
    } else if (CLASSES.has(n.type)) onClass(n);
    else if (n.type === 'call_expression') onCall(n);
    else if (n.type === 'object') onObject(n);
    const kids = n.namedChildren;
    for (let i = kids.length - 1; i >= 0; i--) {
      const k = kids[i];
      if (k) stack.push(k);
    }
  }

  const guardedApp = global.auth !== undefined || global.unknown !== undefined;
  if (controllers.length === 0 && prefixes.length === 0 && !versioning && !routerModule && !guardedApp)
    return undefined;
  const scan: NestScan = { rel: file.rel, controllers, prefixes };
  if (versioning) scan.versioning = versioning;
  if (routerModule) scan.routerModule = true;
  if (guardedApp) scan.global = global;
  return scan;
}

/** D-19 for one Nest route: its own guard, its controller's, then the app's (decision 0025). */
function nestVerdict(rel: string, c: Controller, r: NestRoute, app: { auth?: Evidence; unknown: boolean }): Verdict {
  const own = r.auth ?? c.auth;
  if (own) return { auth: 'yes', evidence: hitOf('auth', rel, own).ev };
  if (r.pass ?? c.pass) return { auth: 'unsure' };
  if (app.auth) return { auth: 'yes', evidence: app.auth };
  return { auth: app.unknown ? 'unsure' : 'no' };
}

export function joinNest(all: readonly Finding[], ctx: ScanContext): { findings: Finding[]; rows: EndpointRow[] } {
  const scans = scansOf<NestScan>(all).filter((s) => typeof s.rel === 'string');
  const dirs = [...ctx.projectDirs].sort((a, b) => b.length - a.length);
  /** The project folder a file belongs to: the nearest one with a manifest. */
  const projectOf = (rel: string): string => dirs.find((d) => d === '' || rel.startsWith(`${d}/`)) ?? '';
  const apps = new Map<
    string,
    {
      prefixes: NestScan['prefixes'];
      ev: Evidence[];
      versioning?: NestScan['versioning'];
      routerModule: boolean;
      guard: { auth?: Evidence; unknown: boolean };
    }
  >();
  const appOf = (dir: string) => {
    let a = apps.get(dir);
    if (!a) {
      a = { prefixes: [], ev: [], routerModule: false, guard: { unknown: false } };
      apps.set(dir, a);
    }
    return a;
  };
  for (const s of scans) {
    const a = appOf(projectOf(s.rel));
    for (const p of s.prefixes ?? []) {
      a.prefixes.push(p);
      a.ev.push({ path: s.rel, line: p.line, excerpt: p.excerpt });
    }
    if (s.versioning && !a.versioning) a.versioning = s.versioning;
    if (s.routerModule) a.routerModule = true;
    if (s.global?.auth && !a.guard.auth) a.guard.auth = hitOf('auth', s.rel, s.global.auth).ev;
    if (s.global?.unknown) a.guard.unknown = true;
  }

  const out = collector(ctx.openEndpoints);
  for (const s of scans) {
    const a = appOf(projectOf(s.rel));
    const literal = [...new Set(a.prefixes.map((p) => p.value))];
    // One literal prefix, or none, is known; several or one that is not a literal are not.
    const known = literal.length <= 1 && literal[0] !== undefined ? literal[0] : literal.length === 0 ? '' : undefined;
    const global = known ?? a.prefixes.find((p) => p.value !== undefined)?.value ?? '';
    const sureApp = known !== undefined && !a.routerModule;
    for (const c of s.controllers ?? []) {
      const own: Evidence = { path: s.rel, line: c.line, excerpt: c.excerpt };
      for (const r of c.routes ?? []) {
        const versions = a.versioning?.uri ? (r.versions ?? c.versions ?? a.versioning.defaults ?? []) : [];
        const tags = versions.length === 0 ? [''] : versions.map((v) => `${a.versioning?.prefix ?? 'v'}${v}`);
        for (const tag of tags) {
          for (const cp of c.paths) {
            for (const rp of r.paths) {
              const path = nestJoin([global, tag, cp, rp]);
              out.endpoint({
                rel: s.rel,
                line: r.line,
                excerpt: r.excerpt,
                method: r.method,
                path,
                handler: r.handler,
                ...(c.name ? { router: c.name } : {}),
                framework: 'nestjs',
                params: pathParams(path, 'colon'),
                confidence: sureApp && !c.open ? 'certain' : 'unsure',
                handlerFile: s.rel,
                more: [own, ...a.ev],
                auth: nestVerdict(s.rel, c, r, a.guard),
                ...(r.valid ? { valid: true } : {}),
              });
            }
          }
        }
      }
    }
  }
  return { findings: out.findings(), rows: out.rows() };
}

export const nestDetector: Detector = {
  id: 'D-06',
  title: 'NestJS',
  applies: (ctx) => hasStack(ctx, 'nestjs'),
  files: (ctx) => sourceFiles(ctx, ['javascript', 'typescript']),
  detect(file) {
    const scan = readNest(file);
    return [...(scan ? [scanFinding(file.rel, scan)] : []), ...traceFinding(file)];
  },
  finalize(all, ctx) {
    const joined = joinNest(all, ctx);
    return [...joined.findings, ...endpointIssues(all, joined.rows, 'nestjs')];
  },
};
