// D-21 Table reads and writes (docs/10 §6.2): what the functions of one Python, JavaScript or
// TypeScript file do with tables, kept per file for build.ts, which joins them to the endpoints
// (`dataEdges`). For each function: where it is, the tables it reads and writes (a SQL string, an
// ORM call, a Supabase or PostgREST request), each with its line, and the names it calls. Only the
// file itself is read, so facts kept from an earlier scan stay right whatever else changed. Every
// walk is iterative and bounded; names and excerpts are cleaned the way every text of the map is.
import type { Node } from 'web-tree-sitter';
import { IMPORT_TYPES, importsIn } from '../app/common.ts';
import type { Detector, Finding, ParsedFile, ScanContext } from '../detector.ts';
import { ENDPOINT_DETECTORS } from '../endpoints/index.ts';
import { sourceFiles } from '../endpoints/shape.ts';
import { clean, excerptOf, lineReader, splitDotted, tableName } from './model.ts';
import { supabase } from './sql.ts';
import { looksLikeSql, MAX_SQL, sqlTables } from './sql-uses.ts';

/** How a use names its table: as the database knows it, by a model class or table variable, by a Prisma client accessor. */
export type UseBy = 'table' | 'model' | 'client';

/** Methods a use or a call is limited to: a `request.method == 'POST'` branch and its `else`. */
export interface MethodLimit {
  /** Only on these methods. */
  only?: string[];
  /** Not on these methods. */
  not?: string[];
}

export interface TableUse extends MethodLimit {
  kind: 'reads' | 'writes';
  by: UseBy;
  /** A table key (lower case, `public.` dropped), a model or variable name, or a client accessor. */
  name: string;
  /** Offset in the file: which functions hold it. */
  pos: number;
  line: number;
  excerpt: string;
}

/** A call by name: `get_product(…)`, `Depends(get_user)`, `crud.get_user(…)` (`on` the name before the dot). */
export interface NameCall extends MethodLimit {
  name: string;
  on?: string;
  pos: number;
}

/** A function or a class, by its offsets in the file. */
export interface UseScope {
  /** `''` for an anonymous function. */
  name: string;
  class?: true;
  line: number;
  /** The line of the call this function is an argument of: `router.get('/', async (req, res) => …)`. */
  at?: number;
  from: number;
  to: number;
}

/** A name the file imports: `from x import a as b` → `{ local: 'b', name: 'a' }`; `name` is `''` for a module. */
export interface UseImport {
  local: string;
  name: string;
  line: number;
}

export interface FileUses {
  rel: string;
  /** In order of their offsets. */
  scopes: UseScope[];
  uses: TableUse[];
  calls: NameCall[];
  imports: UseImport[];
}

const MAX_SCOPES = 2000;
const MAX_USES = 2000;
const MAX_CALLS = 4000;
const MAX_IMPORTS = 500;
const MAX_CHANGES = 2000;
/** Links of one call chain read at once (`a.b().c().d()`). */
const MAX_CHAIN = 64;
/** Nodes one file's walk visits at most. */
const MAX_NODES = 2_000_000;
const NAME = 120;
/** Characters of a path or method string read for a PostgREST request. */
const MAX_URL = 2048;

const PRISMA_READS = new Set([
  'findMany',
  'findUnique',
  'findUniqueOrThrow',
  'findFirst',
  'findFirstOrThrow',
  'count',
  'aggregate',
  'groupBy',
]);
const PRISMA_WRITES = new Set([
  'create',
  'createMany',
  'createManyAndReturn',
  'update',
  'updateMany',
  'updateManyAndReturn',
  'upsert',
  'delete',
  'deleteMany',
]);
const SUPABASE_FROM = new Set(['from', 'from_', 'table']);
const SUPABASE_OPS: Readonly<Record<string, TableUse['kind']>> = {
  select: 'reads',
  insert: 'writes',
  update: 'writes',
  upsert: 'writes',
  delete: 'writes',
};
const DRIZZLE_SELECT = new Set(['select', 'selectDistinct', 'selectDistinctOn']);
const DRIZZLE_JOINS = new Set(['innerJoin', 'leftJoin', 'rightJoin', 'fullJoin', 'crossJoin']);
const DRIZZLE_WRITES = new Set(['insert', 'update', 'delete']);
const DJANGO_WRITES = new Set([
  'create',
  'update',
  'delete',
  'get_or_create',
  'update_or_create',
  'bulk_create',
  'bulk_update',
]);
const DJANGO_MANAGERS = new Set(['objects', '_default_manager', '_base_manager']);
/** `session.query(M)…` and `M.query…` ending in a write. */
const QUERY_WRITES = new Set(['update', 'delete']);
/** A session call that loads one row by key: `db.get(User, id)`, `db.get_or_404(User, id)`. */
const SESSION_GETS = new Set(['get', 'get_or_404', 'get_one']);
/** Session calls after which a new or changed object is in the database. */
const PERSIST = new Set([
  'commit',
  'flush',
  'add',
  'add_all',
  'merge',
  'save',
  'bulk_save_objects',
  'bulk_insert_mappings',
  'bulk_update_mappings',
]);
/** A model's own methods: Peewee, Tortoise, SQLAlchemy Core tables (`users.insert()`). */
const MODEL_READS_PY = new Set(['select', 'get', 'get_or_none', 'get_by_id', 'filter', 'all', 'first', 'count']);
const MODEL_WRITES_PY = new Set([
  'create',
  'insert',
  'insert_many',
  'update',
  'delete',
  'delete_by_id',
  'replace',
  'bulk_create',
  'get_or_create',
  'update_or_create',
]);
const CORE_TABLE = new Set(['select', 'insert', 'update', 'delete']);
/** A model's own methods in JavaScript: Sequelize, Mongoose, TypeORM's active records. */
const MODEL_READS_JS = new Set([
  'findAll',
  'findOne',
  'findByPk',
  'findAndCountAll',
  'find',
  'findById',
  'findBy',
  'findOneBy',
  'count',
  'aggregate',
  'exists',
]);
const MODEL_WRITES_JS = new Set([
  'create',
  'bulkCreate',
  'update',
  'destroy',
  'upsert',
  'insertMany',
  'updateOne',
  'updateMany',
  'deleteOne',
  'deleteMany',
  'findOrCreate',
  'findByIdAndUpdate',
  'findOneAndUpdate',
  'findByIdAndDelete',
  'findOneAndDelete',
  'insert',
  'delete',
  'remove',
]);
const HTTP_METHODS = new Set(['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'HEAD', 'OPTIONS']);

const JS_FUNCTIONS = new Set([
  'function_declaration',
  'generator_function_declaration',
  'function_expression',
  'function',
  'generator_function',
  'arrow_function',
  'method_definition',
]);
const JS_CLASSES = new Set(['class_declaration', 'class', 'abstract_class_declaration']);
const IMPORT_NODES: Readonly<Record<'python' | 'script', ReadonlySet<string>>> = {
  python: new Set(IMPORT_TYPES.python),
  script: new Set(IMPORT_TYPES.script),
};

const isUpper = (s: string | undefined): boolean => {
  const c = s?.charCodeAt(0) ?? 0;
  return c >= 65 && c <= 90;
};
const lineOf = (n: Node): number => n.startPosition.row + 1;

// --- Method limits -----------------------------------------------------------------------------

const NONE: MethodLimit = {};

function both(a: MethodLimit, b: MethodLimit): MethodLimit {
  let only = a.only;
  if (b.only) only = only ? only.filter((m) => b.only?.includes(m)) : b.only;
  const not = a.not || b.not ? [...new Set([...(a.not ?? []), ...(b.not ?? [])])].sort() : undefined;
  const out: MethodLimit = {};
  if (only) out.only = only;
  if (not) out.not = not;
  return out;
}

const negate = (t: MethodLimit): MethodLimit => (t.only ? { not: t.only } : t.not ? { only: t.not } : NONE);

/** A test of the request's method; `exact` when its negation is known too. */
interface Test {
  limit: MethodLimit;
  exact: boolean;
}

/** The methods a string or a tuple, list or set of strings names, upper case; undefined when one is not a method. */
function pyMethods(n: Node | null): string[] | undefined {
  if (!n) return undefined;
  const list =
    n.type === 'string' ? [n] : n.type === 'tuple' || n.type === 'list' || n.type === 'set' ? n.namedChildren : [];
  const out: string[] = [];
  for (const c of list) {
    if (c?.type !== 'string' || c.endIndex - c.startIndex > 16 || out.length >= 8) return undefined;
    const v = pyText(c).toUpperCase();
    if (!HTTP_METHODS.has(v)) return undefined;
    if (!out.includes(v)) out.push(v);
  }
  return out.length > 0 ? out.sort() : undefined;
}

const isMethodAttr = (n: Node | null): boolean =>
  n?.type === 'attribute' && n.childForFieldName('attribute')?.text === 'method';

/** `request.method == 'POST'`, `!=`, `in (…)`, `not in (…)`, `not …`, `… and …`. */
function pyTest(n: Node | null, depth = 0): Test | undefined {
  if (!n || depth > 8) return undefined;
  if (n.type === 'parenthesized_expression') return pyTest(n.namedChildren[0] ?? null, depth + 1);
  if (n.type === 'not_operator') {
    const t = pyTest(n.childForFieldName('argument'), depth + 1);
    return t?.exact ? { limit: negate(t.limit), exact: true } : undefined;
  }
  if (n.type === 'boolean_operator') {
    if (n.childForFieldName('operator')?.type !== 'and') return undefined;
    const a = pyTest(n.childForFieldName('left'), depth + 1);
    const b = pyTest(n.childForFieldName('right'), depth + 1);
    return a || b ? { limit: both(a?.limit ?? NONE, b?.limit ?? NONE), exact: false } : undefined;
  }
  if (n.type !== 'comparison_operator') return undefined;
  const sides = n.namedChildren;
  const op = n.childrenForFieldName('operators');
  if (sides.length !== 2 || op.length !== 1) return undefined;
  const [l, r] = sides;
  const values = isMethodAttr(l ?? null)
    ? pyMethods(r ?? null)
    : isMethodAttr(r ?? null)
      ? pyMethods(l ?? null)
      : undefined;
  if (!values) return undefined;
  const kind = op[0]?.type;
  if (kind === '==' || kind === 'in') return { limit: { only: values }, exact: true };
  if (kind === '!=' || kind === 'not in') return { limit: { not: values }, exact: true };
  return undefined;
}

/** Whether a block always leaves the function: its last statement returns or raises. */
function pyExits(block: Node | null): boolean {
  const kids = block?.namedChildren ?? [];
  const last = kids[kids.length - 1];
  return last?.type === 'return_statement' || last?.type === 'raise_statement';
}

// --- Text of string literals ---------------------------------------------------------------------

/** Stands for a value built at run time (`${x}`, `{x}`): never part of a name. */
const HOLE = '\u0001';

/** A Python string's text, escapes as spaces and interpolations as holes; at most MAX_SQL characters. */
function pyText(n: Node): string {
  let out = '';
  for (const c of n.namedChildren) {
    if (!c || out.length >= MAX_SQL) break;
    if (c.type === 'string_content') {
      const t = c.text;
      for (let i = 0; i < t.length && out.length < MAX_SQL; i++) {
        if (t.charCodeAt(i) === 92) {
          out += '  ';
          i++;
        } else out += t.charAt(i);
      }
    } else if (c.type === 'interpolation') out += ` ${HOLE} `;
  }
  return out;
}

/** A JavaScript string's or template's text, escapes as spaces and substitutions as holes. */
function jsText(n: Node): string {
  let out = '';
  for (const c of n.namedChildren) {
    if (!c || out.length >= MAX_SQL) break;
    if (c.type === 'string_fragment') out += c.text.slice(0, MAX_SQL - out.length);
    else if (c.type === 'escape_sequence') out += ' ';
    else if (c.type === 'template_substitution') out += ` ${HOLE} `;
  }
  return out;
}

/** The `a.b.c` parts of an identifier, `this` or a member chain; undefined for anything else. */
function partsOf(n: Node | null, python: boolean): string[] | undefined {
  const parts: string[] = [];
  let cur = n;
  for (let i = 0; cur && i < 16; i++) {
    if (cur.type === 'identifier' || cur.type === 'this') {
      parts.push(cur.text);
      return parts.reverse();
    }
    if (cur.type !== (python ? 'attribute' : 'member_expression')) return undefined;
    const p = cur.childForFieldName(python ? 'attribute' : 'property');
    if (!p) return undefined;
    parts.push(p.text);
    cur = cur.childForFieldName('object');
  }
  return undefined;
}

/** A call's arguments, comments and keyword arguments left out. */
function positional(call: Node): Node[] {
  const out: Node[] = [];
  for (const a of call.childForFieldName('arguments')?.namedChildren ?? []) {
    if (!a || a.type === 'comment' || a.type === 'keyword_argument') continue;
    out.push(a);
    if (out.length >= 32) break;
  }
  return out;
}

/** The model an argument names: `User`, `User.email` → `User`; `func.count()` → none. */
function modelArg(n: Node | undefined, python: boolean): string | undefined {
  const parts = n ? partsOf(n, python) : undefined;
  return parts?.[0] !== undefined && parts[0] !== 'this' ? parts[0] : undefined;
}

// --- One file ------------------------------------------------------------------------------------

interface Frame {
  n: Node;
  limit: MethodLimit;
  /** The scope the node is in; -1 for the module. */
  fn: number;
  /** The outermost function the node is in (a method, a top-level function); -1 for none. */
  unit: number;
}

interface RawUse {
  kind: TableUse['kind'];
  by: UseBy;
  name: string;
  pos: number;
  line: number;
  limit: MethodLimit;
  fn: number;
  unit: number;
  /** A model built (`Order(…)`): a write when its function saves. */
  made?: true;
}

interface RawCall {
  name: string;
  on?: string;
  pos: number;
  limit: MethodLimit;
  fn: number;
}

/** `v = <value>`: the value's offsets, for the model of `v`. */
interface Assign {
  unit: number;
  name: string;
  from: number;
  to: number;
  pos: number;
}

/** `v.field = …` (`set`, a write once saved) or `v.save()`, `session.delete(v)` (`write`). */
interface Change {
  unit: number;
  name: string;
  how: 'set' | 'write';
  pos: number;
  line: number;
  limit: MethodLimit;
  fn: number;
}

class Reader {
  readonly python: boolean;
  readonly scopes: UseScope[] = [];
  readonly uses: RawUse[] = [];
  readonly made: RawUse[] = [];
  readonly calls: RawCall[] = [];
  readonly assigns: Assign[] = [];
  readonly changes: Change[] = [];
  readonly saved = new Set<number>();
  readonly importNodes: Node[] = [];
  /** Inner calls of a chain already read with it. */
  private readonly chained = new Set<number>();
  /** Names a JavaScript function gets from where it stands, and the line of the call it is handed to. */
  private readonly nameOf = new Map<number, string>();
  private readonly atOf = new Map<number, number>();

  constructor(python: boolean) {
    this.python = python;
  }

  walk(root: Node): void {
    const stack: Frame[] = [{ n: root, limit: NONE, fn: -1, unit: -1 }];
    let visited = 0;
    while (stack.length > 0 && visited++ < MAX_NODES) {
      const f = stack.pop();
      if (f) this.visit(f, stack);
    }
  }

  private push(
    stack: Frame[],
    kids: readonly (Node | null)[],
    f: Frame,
    limit = f.limit,
    fn = f.fn,
    unit = f.unit,
  ): void {
    for (let i = kids.length - 1; i >= 0; i--) {
      const k = kids[i];
      if (k) stack.push({ n: k, limit, fn, unit });
    }
  }

  private visit(f: Frame, stack: Frame[]): void {
    const { n } = f;
    const t = n.type;
    if (this.python ? IMPORT_NODES.python.has(t) : IMPORT_NODES.script.has(t)) {
      if (this.importNodes.length < MAX_IMPORTS * 4) this.importNodes.push(n);
    }
    const done = this.python ? this.visitPython(f, stack) : this.visitScript(f, stack);
    if (!done) this.push(stack, n.namedChildren, f);
  }

  /** One Python node; true when its children are on the stack already or say nothing. */
  private visitPython(f: Frame, stack: Frame[]): boolean {
    const { n } = f;
    const t = n.type;
    if (t === 'function_definition' || t === 'lambda' || t === 'class_definition') {
      this.enter(f, stack, t === 'class_definition');
      return true;
    }
    if (t === 'call') this.pyCall(f);
    else if (t === 'string') {
      this.sql(f, pyText(n));
      return true;
    } else if (t === 'concatenated_string') {
      let text = '';
      for (const c of n.namedChildren) {
        if (!c || text.length >= MAX_SQL) break;
        text += `${pyText(c)} `;
      }
      this.sql(f, text.slice(0, MAX_SQL));
      return true;
    } else if (t === 'expression_statement') {
      // A docstring or a bare string says nothing.
      const kids = n.namedChildren;
      return kids.length === 1 && (kids[0]?.type === 'string' || kids[0]?.type === 'concatenated_string');
    } else if (t === 'assignment' || t === 'augmented_assignment') this.pyAssign(f);
    else if (t === 'if_statement') {
      this.pyIf(f, stack);
      return true;
    } else if (t === 'block') {
      this.pyBlock(f, stack);
      return true;
    }
    return false;
  }

  /** One JavaScript or TypeScript node; true when its children are on the stack already or say nothing. */
  private visitScript(f: Frame, stack: Frame[]): boolean {
    const { n } = f;
    const t = n.type;
    if (JS_FUNCTIONS.has(t) || JS_CLASSES.has(t)) {
      this.enter(f, stack, JS_CLASSES.has(t));
      return true;
    }
    if (t === 'call_expression') this.jsCall(f);
    else if (t === 'string' || t === 'template_string') {
      this.sql(f, jsText(n));
      // A template's substitutions are code.
      return t === 'string';
    } else if (t === 'expression_statement') {
      const kids = n.namedChildren;
      return kids.length === 1 && kids[0]?.type === 'string';
    } else this.jsNames(n);
    return false;
  }

  /** A function or a class: a scope of its own. */
  private enter(f: Frame, stack: Frame[], isClass: boolean): void {
    const { n } = f;
    let name = n.childForFieldName('name')?.text ?? this.nameOf.get(n.id) ?? '';
    if (name.length > NAME) name = '';
    const scope: UseScope = { name: clean(name, NAME), line: lineOf(n), from: n.startIndex, to: n.endIndex };
    if (isClass) scope.class = true;
    const at = this.atOf.get(n.id);
    if (at !== undefined) scope.at = at;
    const index = this.scopes.length;
    if (index >= MAX_SCOPES) {
      this.push(stack, n.namedChildren, f);
      return;
    }
    this.scopes.push(scope);
    const unit = isClass ? f.unit : f.unit < 0 || this.scopes[f.unit]?.class ? index : f.unit;
    this.push(stack, n.namedChildren, f, f.limit, index, unit);
  }

  /** Names a JavaScript function takes from where it stands: `const GET = …`, `{ GET: … }`, `exports.x = …`. */
  private jsNames(n: Node): void {
    const t = n.type;
    let value: Node | null = null;
    let name: string | undefined;
    if (t === 'variable_declarator' || t === 'public_field_definition' || t === 'field_definition') {
      value = n.childForFieldName('value');
      const id = n.childForFieldName(t === 'variable_declarator' ? 'name' : 'property') ?? n.childForFieldName('name');
      name = id?.type === 'identifier' || id?.type === 'property_identifier' ? id.text : undefined;
    } else if (t === 'pair') {
      value = n.childForFieldName('value');
      const key = n.childForFieldName('key');
      name = key?.type === 'property_identifier' || key?.type === 'identifier' ? key.text : undefined;
    } else if (t === 'assignment_expression') {
      value = n.childForFieldName('right');
      const parts = partsOf(n.childForFieldName('left'), false);
      if (parts && parts.length === 2 && parts[0] === 'module' && parts[1] === 'exports') name = 'default';
      else name = parts?.[parts.length - 1];
    } else if (t === 'export_statement' && n.children.some((c) => c?.type === 'default')) {
      value = n.childForFieldName('value') ?? n.childForFieldName('declaration');
      name = 'default';
    }
    if (value && name !== undefined && JS_FUNCTIONS.has(value.type) && !this.nameOf.has(value.id))
      this.nameOf.set(value.id, name);
  }

  private use(f: Frame, kind: TableUse['kind'], by: UseBy, name: string | undefined, at: Node): void {
    if (name === undefined || name === '' || name.length > NAME || this.uses.length >= MAX_USES * 2) return;
    this.uses.push({ kind, by, name, pos: at.startIndex, line: lineOf(at), limit: f.limit, fn: f.fn, unit: f.unit });
  }

  private call(f: Frame, name: string | undefined, on?: string): void {
    if (!name || name.length > NAME || (on !== undefined && on.length > NAME) || this.calls.length >= MAX_CALLS * 2)
      return;
    const c: RawCall = { name, pos: f.n.startIndex, limit: f.limit, fn: f.fn };
    if (on !== undefined) c.on = on;
    this.calls.push(c);
  }

  /** A string that reads as SQL: the tables it reads and writes. */
  private sql(f: Frame, text: string): void {
    if (!looksLikeSql(text)) return;
    for (const t of sqlTables(text)) this.use(f, t.kind, 'table', t.key, f.n);
  }

  /** The links of the call chain `call` ends, inner calls marked as read; `base` is what the first call is made on. */
  private chain(call: Node): { links: Array<{ m: string; call: Node; prop: Node }>; base: Node | null } {
    const links: Array<{ m: string; call: Node; prop: Node }> = [];
    const member = this.python ? 'attribute' : 'member_expression';
    const callType = this.python ? 'call' : 'call_expression';
    let cur: Node = call;
    let base: Node | null = null;
    while (links.length < MAX_CHAIN) {
      const fn = cur.childForFieldName('function');
      const prop = fn?.type === member ? fn.childForFieldName(this.python ? 'attribute' : 'property') : null;
      if (!fn || !prop) break;
      links.push({ m: prop.text, call: cur, prop });
      const obj = fn.childForFieldName('object');
      if (obj?.type === callType) {
        this.chained.add(obj.id);
        cur = obj;
        continue;
      }
      base = obj;
      break;
    }
    return { links: links.reverse(), base };
  }

  /** The patterns a whole chain makes: Supabase, Drizzle, Django managers, `session.query(M)`, a model's own methods. */
  private chainUses(f: Frame): void {
    const { n } = f;
    if (this.chained.has(n.id)) return;
    const { links, base } = this.chain(n);
    const first = links[0];
    if (!first) return;
    const py = this.python;
    const path = base ? partsOf(base, py) : undefined;
    const kindOf = (writes: ReadonlySet<string>, from = 0): TableUse['kind'] =>
      links.slice(from).some((l) => writes.has(l.m)) ? 'writes' : 'reads';
    // Supabase: `.from('todos').select()`, `.table('todos').insert(…)`.
    for (let i = 0; i < links.length; i++) {
      const l = links[i];
      if (!l || !SUPABASE_FROM.has(l.m)) continue;
      const arg = positional(l.call)[0];
      if (arg?.type !== 'string') continue;
      const op = links.slice(i + 1).find((x) => SUPABASE_OPS[x.m] !== undefined);
      const name = tableName(splitDotted(py ? pyText(arg) : jsText(arg)));
      if (op && name && !name.key.includes(HOLE)) this.use(f, SUPABASE_OPS[op.m] ?? 'reads', 'table', name.key, l.prop);
    }
    if (py) {
      const last = path?.[path.length - 1] ?? '';
      const owner = path?.[path.length - 2];
      if (path && path.length >= 2 && DJANGO_MANAGERS.has(last) && isUpper(owner)) {
        this.use(f, kindOf(DJANGO_WRITES), 'model', owner, first.prop);
      } else if (path && path.length >= 2 && last === 'query' && isUpper(owner)) {
        this.use(f, kindOf(QUERY_WRITES), 'model', owner, first.prop);
      } else if (path?.length === 1 && path[0] !== 'self') {
        const m = first.m;
        const bare = positional(first.call).length === 0;
        const kind = MODEL_WRITES_PY.has(m) ? 'writes' : MODEL_READS_PY.has(m) ? 'reads' : undefined;
        if (kind && (isUpper(path[0]) || (bare && CORE_TABLE.has(m)))) this.use(f, kind, 'model', path[0], first.prop);
      }
      // `session.query(User).filter(…).delete()`.
      for (let i = 0; i < links.length; i++) {
        const l = links[i];
        if (l?.m !== 'query') continue;
        const kind = kindOf(QUERY_WRITES, i + 1);
        for (const a of positional(l.call)) {
          const model = modelArg(a, true);
          if (isUpper(model)) this.use(f, kind, 'model', model, l.prop);
        }
      }
      return;
    }
    // Drizzle: `db.select().from(users).leftJoin(posts, …)`, `db.insert(users).values(…)`.
    if (links.some((l) => DRIZZLE_SELECT.has(l.m))) {
      for (const l of links) {
        if (l.m !== 'from' && !DRIZZLE_JOINS.has(l.m)) continue;
        const parts = partsOf(positional(l.call)[0] ?? null, false);
        this.use(f, 'reads', 'model', parts?.[parts.length - 1], l.prop);
      }
    }
    if (path && DRIZZLE_WRITES.has(first.m)) {
      const parts = partsOf(positional(first.call)[0] ?? null, false);
      if (parts && parts[0] !== 'this') this.use(f, 'writes', 'model', parts[parts.length - 1], first.prop);
    }
    // Sequelize, Mongoose: `User.findAll()`, `User.create(…)`.
    if (path?.length === 1 && isUpper(path[0])) {
      const kind = MODEL_WRITES_JS.has(first.m) ? 'writes' : MODEL_READS_JS.has(first.m) ? 'reads' : undefined;
      if (kind) this.use(f, kind, 'model', path[0], first.prop);
    }
  }

  private pyCall(f: Frame): void {
    const { n } = f;
    this.chainUses(f);
    const fn = n.childForFieldName('function');
    const args = positional(n);
    const line = lineOf(n);
    for (const a of args) if (a.type === 'lambda' && !this.atOf.has(a.id)) this.atOf.set(a.id, line);
    if (fn?.type === 'identifier') {
      const name = fn.text;
      if (name === 'select') {
        for (const a of args) this.use(f, 'reads', 'model', modelArg(a, true), fn);
      } else if (name === 'insert' || name === 'update' || name === 'delete') {
        this.use(f, 'writes', 'model', modelArg(args[0], true), fn);
      } else if (name === 'get_object_or_404' || name === 'get_list_or_404') {
        this.use(f, 'reads', 'model', modelArg(args[0], true), fn);
      } else if (name === 'Depends' || name === 'Security') {
        const parts = partsOf(args[0] ?? null, true);
        if (parts?.length === 1) this.call(f, parts[0]);
        else if (parts?.length === 2) this.call(f, parts[1], parts[0]);
      } else if (isUpper(name) && name.length <= NAME && this.made.length < MAX_USES * 2) {
        const { limit, fn: scope, unit } = f;
        this.made.push({
          kind: 'writes',
          by: 'model',
          name,
          pos: n.startIndex,
          line,
          limit,
          fn: scope,
          unit,
          made: true,
        });
      }
      this.call(f, name);
      return;
    }
    if (fn?.type !== 'attribute') return;
    const m = fn.childForFieldName('attribute')?.text ?? '';
    const obj = fn.childForFieldName('object');
    if (PERSIST.has(m) && f.unit >= 0) this.saved.add(f.unit);
    const firstModel = modelArg(args[0], true);
    if (m === 'select' && args.length > 0) {
      for (const a of args) {
        const model = modelArg(a, true);
        if (isUpper(model)) this.use(f, 'reads', 'model', model, fn);
      }
    } else if ((m === 'insert' || m === 'update' || m === 'delete') && isUpper(firstModel)) {
      this.use(f, 'writes', 'model', firstModel, fn);
    } else if (SESSION_GETS.has(m) && args[0]?.type === 'identifier' && isUpper(firstModel)) {
      this.use(f, 'reads', 'model', firstModel, fn);
    }
    // `post.save()`, `post.delete()`, `session.delete(post)`: a write of the model `post` was loaded from.
    if ((m === 'save' || m === 'delete') && obj?.type === 'identifier' && obj.text !== 'self')
      this.change(f, obj.text, 'write');
    if ((m === 'delete' || m === 'merge') && args[0]?.type === 'identifier' && !isUpper(args[0].text))
      this.change(f, args[0].text, 'write');
    if (obj?.type === 'identifier') this.call(f, m, obj.text);
  }

  private change(f: Frame, name: string, how: Change['how']): void {
    if (this.changes.length >= MAX_CHANGES || name.length > NAME) return;
    this.changes.push({ unit: f.unit, name, how, pos: f.n.startIndex, line: lineOf(f.n), limit: f.limit, fn: f.fn });
  }

  private pyAssign(f: Frame): void {
    const { n } = f;
    const left = n.childForFieldName('left');
    const right = n.childForFieldName('right');
    if (left?.type === 'identifier' && right && n.type === 'assignment') {
      if (this.assigns.length < MAX_CHANGES * 2)
        this.assigns.push({
          unit: f.unit,
          name: left.text,
          from: right.startIndex,
          to: right.endIndex,
          pos: n.startIndex,
        });
    } else if (left?.type === 'attribute') {
      const obj = left.childForFieldName('object');
      if (obj?.type === 'identifier' && obj.text !== 'self') this.change(f, obj.text, 'set');
    }
  }

  /** `if request.method == 'POST': …`: the branch belongs to POST, `else` to the other methods. */
  private pyIf(f: Frame, stack: Frame[]): void {
    const { n } = f;
    const out: Frame[] = [];
    const cond = n.childForFieldName('condition');
    const test = pyTest(cond);
    if (cond) out.push({ ...f, n: cond });
    const cons = n.childForFieldName('consequence');
    if (cons) out.push({ ...f, n: cons, limit: test ? both(f.limit, test.limit) : f.limit });
    let rest = test?.exact ? both(f.limit, negate(test.limit)) : f.limit;
    for (const alt of n.childrenForFieldName('alternative')) {
      if (alt.type === 'elif_clause') {
        const c = alt.childForFieldName('condition');
        const t = pyTest(c);
        if (c) out.push({ ...f, n: c, limit: rest });
        const body = alt.childForFieldName('consequence');
        if (body) out.push({ ...f, n: body, limit: t ? both(rest, t.limit) : rest });
        if (t?.exact) rest = both(rest, negate(t.limit));
      } else out.push({ ...f, n: alt.childForFieldName('body') ?? alt, limit: rest });
    }
    for (let i = out.length - 1; i >= 0; i--) {
      const x = out[i];
      if (x) stack.push(x);
    }
  }

  /** A block's statements; after `if request.method == 'GET': return …` the rest is the other methods'. */
  private pyBlock(f: Frame, stack: Frame[]): void {
    const out: Frame[] = [];
    let limit = f.limit;
    for (const s of f.n.namedChildren) {
      if (!s) continue;
      out.push({ ...f, n: s, limit });
      if (s.type !== 'if_statement' || s.childrenForFieldName('alternative').length > 0) continue;
      const test = pyTest(s.childForFieldName('condition'));
      if (test?.exact && pyExits(s.childForFieldName('consequence'))) limit = both(limit, negate(test.limit));
    }
    for (let i = out.length - 1; i >= 0; i--) {
      const x = out[i];
      if (x) stack.push(x);
    }
  }

  private jsCall(f: Frame): void {
    const { n } = f;
    this.chainUses(f);
    const fn = n.childForFieldName('function');
    const args = positional(n);
    const line = lineOf(n);
    for (const a of args) if (JS_FUNCTIONS.has(a.type) && !this.atOf.has(a.id)) this.atOf.set(a.id, line);
    if (fn?.type === 'identifier') {
      if (fn.text === 'fetch') this.rest(f, args);
      this.call(f, fn.text);
      return;
    }
    if (fn?.type !== 'member_expression') return;
    const m = fn.childForFieldName('property')?.text ?? '';
    const obj = fn.childForFieldName('object');
    // Prisma: `db.note.findMany(…)`, `this.prisma.user.create(…)`; Drizzle's `db.query.users.findMany()`.
    const path = partsOf(obj, false);
    if (path && path.length >= 2 && (PRISMA_READS.has(m) || PRISMA_WRITES.has(m)))
      this.use(f, PRISMA_WRITES.has(m) ? 'writes' : 'reads', 'client', path[path.length - 1], fn);
    if (obj?.type === 'identifier' || obj?.type === 'this') this.call(f, m, obj.text);
  }

  /** A PostgREST request: `fetch(`${url}/rest/v1/todos?select=…`)` reads; with `method: 'POST'` it writes. */
  private rest(f: Frame, args: readonly Node[]): void {
    const url = args[0];
    if (!url || (url.type !== 'string' && url.type !== 'template_string') || url.endIndex - url.startIndex > MAX_URL)
      return;
    const text = jsText(url);
    const at = text.indexOf('/rest/v1/');
    if (at < 0) return;
    let end = at + 9;
    while (end < text.length && end - at < 9 + NAME) {
      const c = text.charCodeAt(end);
      if ((c >= 48 && c <= 57) || (c >= 65 && c <= 90) || (c >= 97 && c <= 122) || c === 95) end++;
      else break;
    }
    if (end === at + 9) return;
    let method = 'GET';
    const opts = args[1];
    if (opts?.type === 'object') {
      for (const p of opts.namedChildren) {
        // `{ method }`, `{ ...init }`: a method this file does not say.
        if (p?.type === 'spread_element' || (p?.type === 'shorthand_property_identifier' && p.text === 'method'))
          return;
        if (p?.type !== 'pair') continue;
        const key = p.childForFieldName('key');
        const k = key?.type === 'string' ? jsText(key) : key?.text;
        if (k !== 'method') continue;
        const v = p.childForFieldName('value');
        if (v?.type !== 'string' || v.endIndex - v.startIndex > 16) return;
        method = jsText(v).toUpperCase();
      }
    } else if (opts) return;
    const kind = method === 'GET' || method === 'HEAD' ? 'reads' : HTTP_METHODS.has(method) ? 'writes' : undefined;
    const name = tableName([text.slice(at + 9, end)]);
    if (kind && name) this.use(f, kind, 'table', name.key, url);
  }

  /** What the file keeps: uses resolved, deduplicated and capped; calls that may lead to a function; scopes that hold either. */
  finish(rel: string, text: string): FileUses | undefined {
    const byPos = (a: { pos: number }, b: { pos: number }) => a.pos - b.pos;
    const uses = [...this.uses].sort(byPos);
    const made = [...this.made].sort(byPos);
    // A model built in a function that saves is written: `db.add(Order(…)); db.commit()`.
    const resolved: RawUse[] = [...uses];
    for (const m of made) if (m.unit >= 0 && this.saved.has(m.unit)) resolved.push(m);
    // A loaded or built object changed and saved: `product.stock -= 1; db.commit()`, `post.save()`.
    if (this.changes.length > 0) {
      // The walk meets nodes in the order of the text, so each list is in the order of `pos`.
      const assigns = new Map<string, Assign[]>();
      for (const a of this.assigns) {
        const key = `${a.unit}\u0000${a.name}`;
        const list = assigns.get(key) ?? [];
        list.push(a);
        assigns.set(key, list);
      }
      const modelish = [...uses.filter((u) => u.by === 'model'), ...made].sort(byPos);
      let added = 0;
      for (const c of this.changes) {
        if (added >= MAX_USES) break;
        if (c.how === 'set' && !(c.unit >= 0 && this.saved.has(c.unit))) continue;
        const list = assigns.get(`${c.unit}\u0000${c.name}`) ?? [];
        const last = list[lowerBound(list, c.pos) - 1];
        if (!last) continue;
        for (let i = lowerBound(modelish, last.from); i < modelish.length && added < MAX_USES; i++) {
          const u = modelish[i];
          if (!u || u.pos >= last.to) break;
          resolved.push({ ...u, kind: 'writes', pos: c.pos, line: c.line, limit: c.limit, fn: c.fn, unit: c.unit });
          added++;
        }
      }
    }
    resolved.sort(byPos);
    const line = lineReader(text);
    const keptUses: TableUse[] = [];
    const seenUse = new Set<string>();
    for (const u of resolved) {
      if (keptUses.length >= MAX_USES) break;
      const name = clean(u.name, NAME);
      if (name === '') continue;
      const key = [u.kind, u.by, name, u.fn, u.limit.only?.join(',') ?? '', u.limit.not?.join(',') ?? ''].join(
        '\u0000',
      );
      if (seenUse.has(key)) continue;
      seenUse.add(key);
      const out: TableUse = {
        kind: u.kind,
        by: u.by,
        name,
        pos: u.pos,
        line: u.line,
        excerpt: excerptOf(line(u.line)),
      };
      if (u.limit.only) out.only = u.limit.only;
      if (u.limit.not) out.not = u.limit.not;
      keptUses.push(out);
    }
    // Imports, then the calls that may reach a function: one of this file, an imported name, a method of `self`.
    const imports: UseImport[] = [];
    for (const site of importsIn(this.importNodes, this.python)) {
      if (site.typeOnly) continue;
      for (const l of site.locals) {
        if (imports.length >= MAX_IMPORTS) break;
        if (l.local.length <= NAME && l.member.length <= NAME)
          imports.push({ local: clean(l.local, NAME), name: clean(l.member, NAME), line: site.line });
      }
    }
    const own = new Set(this.scopes.map((s) => s.name).filter((s) => s !== ''));
    const bound = new Set(imports.map((i) => i.local));
    const keptCalls: NameCall[] = [];
    const seenCall = new Set<string>();
    for (const c of [...this.calls].sort(byPos)) {
      if (keptCalls.length >= MAX_CALLS) break;
      const reach =
        c.on === undefined
          ? own.has(c.name) || bound.has(c.name)
          : c.on === 'self' || c.on === 'this'
            ? own.has(c.name)
            : bound.has(c.on);
      if (!reach) continue;
      const key = [c.on ?? '', c.name, c.fn, c.limit.only?.join(',') ?? '', c.limit.not?.join(',') ?? ''].join(
        '\u0000',
      );
      if (seenCall.has(key)) continue;
      seenCall.add(key);
      const out: NameCall = { name: clean(c.name, NAME), pos: c.pos };
      if (c.on !== undefined) out.on = clean(c.on, NAME);
      if (c.limit.only) out.only = c.limit.only;
      if (c.limit.not) out.not = c.limit.not;
      keptCalls.push(out);
    }
    if (keptUses.length === 0 && keptCalls.length === 0) return undefined;
    // Only the scopes that hold a use or a call can matter.
    const marks = [...keptUses.map((u) => u.pos), ...keptCalls.map((c) => c.pos)].sort((a, b) => a - b);
    const scopes = this.scopes
      .filter((s) => {
        const i = lowerBound(marks, s.from);
        const at = marks[i];
        return at !== undefined && at < s.to;
      })
      .sort((a, b) => a.from - b.from || b.to - a.to);
    return { rel, scopes, uses: keptUses, calls: keptCalls, imports };
  }
}

/** The first index of a sorted list whose value (or `pos`) is at least `at`. */
export function lowerBound(list: ReadonlyArray<number | { pos: number }>, at: number): number {
  let lo = 0;
  let hi = list.length;
  while (lo < hi) {
    const mid = (lo + hi) >>> 1;
    const v = list[mid];
    const p = typeof v === 'number' ? v : (v?.pos ?? Number.POSITIVE_INFINITY);
    if (p < at) lo = mid + 1;
    else hi = mid;
  }
  return lo;
}

/** What one file's functions do with tables; undefined when nothing in it can lead to a table. */
export function readUses(file: ParsedFile): FileUses | undefined {
  if (!file.root) return undefined;
  const r = new Reader(file.lang === 'python');
  r.walk(file.root);
  return r.finish(file.rel, file.text);
}

const LANGS = ['python', 'javascript', 'typescript'];

const tries = (d: Detector, ctx: ScanContext): boolean => {
  try {
    return d.applies(ctx);
  } catch {
    return false;
  }
};

export const dataUses: Detector = {
  id: 'D-21',
  title: 'Table reads and writes',
  // Only an endpoint can read or write: where no endpoint detector runs there is nothing to join.
  applies: (ctx) => ENDPOINT_DETECTORS.some((d) => tries(d, ctx)) || tries(supabase, ctx),
  files: (ctx) => sourceFiles(ctx, LANGS),
  detect(file): Finding[] {
    const uses = readUses(file);
    return uses ? [{ type: 'uses', uses }] : [];
  },
};
