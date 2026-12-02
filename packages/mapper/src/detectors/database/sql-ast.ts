// node-sql-parser, tried first on each statement that shapes a table (docs/10 §6.3). Its PostgreSQL,
// MySQL and SQLite builds are tried in that order and the first that reads the statement wins. A
// failed parse can cost time exponential in the nesting depth, so only short, balanced, shallow
// statements are offered, and a file stops offering after many failures; the tolerant reader
// (sql-read.ts) takes what the parser does not. An AST this file does not fully understand is
// treated like a failed parse, so the reader's result stands.
import { createRequire } from 'node:module';
import { clean, tableName } from './model.ts';
import type { ColDef, Constraint, Op, TableRef } from './schema.ts';
import type { Statement } from './sql-lex.ts';
import { type Kind, up } from './sql-read.ts';

const require = createRequire(import.meta.url);

type Json = Record<string, unknown>;
type Astify = (sql: string) => unknown;

const BUILDS = [
  ['postgresql', 'PostgresQL'],
  ['mysql', 'MySQL'],
  ['sqlite', 'Sqlite'],
] as const;

let loaded: Astify[] | undefined;

function parsers(): Astify[] {
  if (loaded) return loaded;
  const out: Astify[] = [];
  for (const [file, database] of BUILDS) {
    try {
      const mod = require(`node-sql-parser/build/${file}.js`) as {
        Parser?: new () => { astify(sql: string, opt: { database: string }): unknown };
      };
      if (!mod.Parser) continue;
      const p = new mod.Parser();
      out.push((sql) => p.astify(sql, { database }));
    } catch {
      // A build that does not load leaves its statements to the reader.
    }
  }
  loaded = out;
  return out;
}

/** The statements offered to the parser: those that create, change or drop a table or an index. */
const PARSED: ReadonlySet<Kind> = new Set<Kind>([
  'create-table',
  'alter-table',
  'create-index',
  'drop-table',
  'drop-index',
]);

/** Longest statement offered, in characters; a failed parse of one costs about 40 ms. */
const MAX_LENGTH = 8_000;
/** Deepest parenthesis nesting offered: past it a failed parse doubles in time with each level. */
const MAX_DEPTH = 5;
/** Per file: statements offered, characters offered, characters of failed parses, failures in a row. */
const MAX_TRIES = 400;
const MAX_CHARS = 200_000;
const MAX_FAILED_CHARS = 40_000;
const MAX_FAILURES_IN_A_ROW = 10;

export interface ParseBudget {
  tries: number;
  chars: number;
  failedChars: number;
  failuresInARow: number;
}

export const newBudget = (): ParseBudget => ({ tries: 0, chars: 0, failedChars: 0, failuresInARow: 0 });

/** Whether `s` may be offered to the parser. */
export function offerable(s: Statement, kind: Kind, budget: ParseBudget): boolean {
  const length = s.end - s.start;
  if (!PARSED.has(kind) || !s.balanced || s.truncated || s.maxDepth > MAX_DEPTH || length > MAX_LENGTH) return false;
  if (
    budget.tries >= MAX_TRIES ||
    budget.chars + length > MAX_CHARS ||
    budget.failedChars + length > MAX_FAILED_CHARS ||
    budget.failuresInARow >= MAX_FAILURES_IN_A_ROW
  )
    return false;
  // Row level security is a PostgreSQL statement none of the builds reads.
  return !(kind === 'alter-table' && s.toks.some((t) => up(t) === 'SECURITY'));
}

/** The statement's ops as a parser reads them; undefined when none reads it or its tree is not understood. */
export function parseStatement(sql: string, kind: Kind, budget: ParseBudget): Op[] | undefined {
  budget.tries++;
  budget.chars += sql.length;
  for (const astify of parsers()) {
    let ast: unknown;
    try {
      ast = astify(sql);
    } catch {
      continue;
    }
    const ops = opsOf(ast, kind);
    if (ops) {
      budget.failuresInARow = 0;
      return ops;
    }
  }
  budget.failuresInARow++;
  budget.failedChars += sql.length;
  return undefined;
}

// --- The tree -------------------------------------------------------------------------------

const obj = (v: unknown): Json | undefined =>
  v !== null && typeof v === 'object' && !Array.isArray(v) ? (v as Json) : undefined;
const arr = (v: unknown): unknown[] => (Array.isArray(v) ? v : []);
const str = (v: unknown): string | undefined => (typeof v === 'string' ? v : undefined);
const present = (v: unknown): boolean => v !== null && v !== undefined;
const named = (name: string | undefined): { name?: string } => (name ? { name } : {});

function tableOf(v: unknown): TableRef | undefined {
  const o = obj(v);
  const table = str(o?.table);
  if (!o || table === undefined) return undefined;
  const schema = str(o.schema) ?? str(o.db);
  return tableName(schema ? [schema, table] : [table]);
}

/** A column's name in a column reference, a quoted string, or a plain string. */
function colName(v: unknown): string | undefined {
  if (typeof v === 'string') return clean(v) || undefined;
  const o = obj(v);
  if (!o) return undefined;
  if (o.type === 'double_quote_string' || o.type === 'backticks_quote_string' || o.type === 'default') {
    const s = str(o.value);
    return s === undefined ? undefined : clean(s) || undefined;
  }
  const c = o.column;
  if (typeof c === 'string') return clean(c) || undefined;
  const s = str(obj(obj(c)?.expr)?.value);
  return s === undefined ? undefined : clean(s) || undefined;
}

/** Names of a list of references; undefined when one is not a plain column (an expression). */
function names(v: unknown): string[] | undefined {
  const out: string[] = [];
  for (const x of arr(v)) {
    const n = colName(x);
    if (n === undefined) return undefined;
    out.push(n);
  }
  return out;
}

/** Lower case outside double quotes: `"Role"` stays as written. */
function lowerOutsideQuotes(s: string): string {
  let out = '';
  let quoted = false;
  for (let i = 0; i < s.length && i < 256; i++) {
    const ch = s.charAt(i);
    if (ch === '"') quoted = !quoted;
    out += quoted ? ch : ch.toLowerCase();
  }
  return out;
}

/** A data type written the way the reader writes it (sql-read.ts `typeText`). */
function typeOf(def: Json | undefined): string {
  const dt = str(def?.dataType);
  if (!def || dt === undefined) return '';
  let out = lowerOutsideQuotes(dt);
  const len = def.length;
  if (typeof len === 'number' || typeof len === 'string') {
    const scale = def.scale;
    const both = typeof scale === 'number' || typeof scale === 'string' ? `${len},${scale}` : `${len}`;
    out += def.parentheses ? `(${both})` : both;
  }
  const list = obj(def.expr);
  if (list && Array.isArray(list.value)) {
    const values = list.value.map((x) => {
      const v = obj(x)?.value;
      return typeof v === 'string' ? `'${v}'` : typeof v === 'number' ? String(v) : '';
    });
    out += `(${values.join(',')})`;
  }
  const suffix = arr(def.suffix).filter((x): x is string => typeof x === 'string');
  if (suffix.length > 0) out += ` ${suffix.join(' ').toLowerCase()}`;
  return clean(out, 64);
}

function columnOf(o: Json): ColDef | undefined {
  const name = colName(o.column);
  if (name === undefined) return undefined;
  const def = obj(o.definition);
  const unique = str(o.unique)?.toLowerCase().startsWith('unique') === true;
  const col: ColDef = {
    name,
    type: typeOf(def),
    // An identity column is never null.
    nullable: obj(o.nullable)?.type !== 'not null' && !present(o.generated_by_default),
    primaryKey: present(o.primary_key) || present(o.primary),
    unique,
  };
  const ref = obj(o.reference_definition) ?? obj(def?.reference_definition);
  if (ref) {
    const target = tableOf(arr(ref.table)[0]);
    const cols = names(ref.definition);
    if (!target || !cols) return undefined;
    const column = cols[0];
    col.references = column === undefined ? { table: target.key } : { table: target.key, column };
  }
  return col;
}

/** A table constraint; `null` for one that does not shape the map (a check), undefined when not understood. */
function constraintOf(o: Json): Constraint | null | undefined {
  if (o.resource === 'index') {
    const cols = names(o.definition);
    return cols ? { kind: 'index', ...named(str(o.index)), columns: cols } : undefined;
  }
  const type = (str(o.constraint_type) ?? '').toLowerCase();
  const name = str(o.constraint) ?? str(o.index);
  if (type === 'check') return null;
  const cols = names(o.definition);
  if (!cols) return undefined;
  if (type === 'primary key') return { kind: 'pk', ...named(name), columns: cols };
  if (type.startsWith('unique')) return { kind: 'unique', ...named(name), columns: cols };
  if (type === 'foreign key') {
    const ref = obj(o.reference_definition);
    const target = tableOf(arr(ref?.table)[0]);
    const refColumns = names(ref?.definition);
    if (!target || !refColumns) return undefined;
    return { kind: 'fk', ...named(name), columns: cols, table: target.key, refColumns };
  }
  return undefined;
}

function createOps(a: Json): Op[] | undefined {
  // `CREATE TABLE … AS SELECT`: the columns are the query's; the reader keeps the table without them.
  if (present(a.temporary) || present(a.as) || present(a.query_expr)) return undefined;
  const table = tableOf(arr(a.table)[0]);
  if (!table) return undefined;
  const columns: ColDef[] = [];
  const constraints: Constraint[] = [];
  for (const x of arr(a.create_definitions)) {
    const d = obj(x);
    if (!d) return undefined;
    if (d.resource === 'column') {
      const c = columnOf(d);
      if (!c) return undefined;
      if (!columns.some((y) => y.name.toLowerCase() === c.name.toLowerCase())) columns.push(c);
      continue;
    }
    const c = constraintOf(d);
    if (c === undefined) return undefined;
    if (c) constraints.push(c);
  }
  return [{ k: 'create', table, columns, constraints, ifNotExists: present(a.if_not_exists) }];
}

function alterOps(a: Json): Op[] | undefined {
  const table = tableOf(arr(a.table)[0]);
  if (!table) return undefined;
  const ops: Op[] = [];
  for (const x of arr(a.expr)) {
    const e = obj(x);
    if (!e) return undefined;
    const action = str(e.action)?.toLowerCase();
    const resource = str(e.resource)?.toLowerCase();
    if (action === 'add') {
      const d = obj(Array.isArray(e.create_definitions) ? e.create_definitions[0] : e.create_definitions);
      if (resource === 'column' && !d) {
        const c = columnOf(e);
        if (!c) return undefined;
        ops.push({ k: 'add-column', table, column: c });
      } else {
        const c = constraintOf(d ?? e);
        if (c === undefined) return undefined;
        if (c) ops.push({ k: 'constraint', table, c });
      }
    } else if (action === 'drop') {
      if (resource === 'column') {
        const column = colName(e.column);
        if (column === undefined) return undefined;
        ops.push({ k: 'drop-column', table, column });
      } else if (resource === 'constraint') {
        const name = str(e.constraint) ?? colName(e.constraint);
        if (name === undefined) return undefined;
        ops.push({ k: 'drop-constraint', table, name: clean(name) });
      } else if (resource === 'index') {
        const name = str(e.index) ?? colName(e.index);
        if (name === undefined) return undefined;
        ops.push({ k: 'drop-index', name: clean(name), table });
      } else if (resource === 'key' && str(e.keyword)?.toLowerCase() === 'primary key') {
        ops.push({ k: 'drop-primary-key', table });
      } else return undefined;
    } else if (action === 'rename') {
      if (resource === 'table') {
        const to = typeof e.table === 'string' ? tableName([e.table]) : tableOf(e.table);
        if (!to) return undefined;
        ops.push({ k: 'rename-table', table, to });
      } else if (resource === 'column') {
        const from = colName(e.old_column);
        const to = colName(e.column);
        if (from === undefined || to === undefined) return undefined;
        ops.push({ k: 'rename-column', table, from, to });
      } else return undefined;
    } else if (action === 'change' || action === 'modify') {
      const c = columnOf(e);
      const from = action === 'change' ? colName(e.old_column) : c?.name;
      if (!c || from === undefined) return undefined;
      ops.push({ k: 'replace-column', table, from, column: c });
    } else if (action === 'alter' && resource === 'column') {
      const column = colName(e.column);
      if (column === undefined) return undefined;
      const def = obj(e.definition);
      const nullable = obj(e.nullable);
      if (def) ops.push({ k: 'alter-column', table, column, type: typeOf(def) });
      else if (nullable) ops.push({ k: 'alter-column', table, column, nullable: str(nullable.action) === 'drop' });
      // A default changes nothing the map shows.
    } else if (action !== 'owner') return undefined;
  }
  return ops;
}

function indexOps(a: Json): Op[] | undefined {
  const table = tableOf(Array.isArray(a.table) ? a.table[0] : a.table);
  if (!table) return undefined;
  const ix = a.index;
  const name = typeof ix === 'string' ? ix : str(obj(ix)?.name);
  const columns = names(a.index_columns);
  if (!columns || columns.length === 0) return undefined;
  const unique = str(a.index_type)?.toLowerCase() === 'unique';
  return [{ k: 'index', table, index: { ...named(name === undefined ? undefined : clean(name)), columns, unique } }];
}

function dropOps(a: Json, kind: Kind): Op[] | undefined {
  const ops: Op[] = [];
  if (kind === 'drop-table') {
    for (const n of arr(a.name)) {
      const table = tableOf(n);
      if (!table) return undefined;
      ops.push({ k: 'drop-table', table });
    }
    return ops.length > 0 ? ops : undefined;
  }
  const list = Array.isArray(a.name) ? a.name : [a.name];
  const on = tableOf(Array.isArray(a.table) ? a.table[0] : a.table);
  for (const n of list) {
    const name = str(n) ?? colName(n) ?? str(obj(n)?.table);
    if (name === undefined) return undefined;
    ops.push(on ? { k: 'drop-index', name: clean(name), table: on } : { k: 'drop-index', name: clean(name) });
  }
  return ops.length > 0 ? ops : undefined;
}

function opsOf(ast: unknown, kind: Kind): Op[] | undefined {
  const list = Array.isArray(ast) ? ast : [ast];
  const a = obj(list[0]);
  if (!a || list.length !== 1) return undefined;
  const type = str(a.type);
  const keyword = str(a.keyword)?.toLowerCase();
  switch (kind) {
    case 'create-table':
      return type === 'create' && keyword === 'table' ? createOps(a) : undefined;
    case 'alter-table':
      return type === 'alter' ? alterOps(a) : undefined;
    case 'create-index':
      return type === 'create' && keyword === 'index' ? indexOps(a) : undefined;
    case 'drop-table':
    case 'drop-index':
      return type === 'drop' && keyword === (kind === 'drop-table' ? 'table' : 'index') ? dropOps(a, kind) : undefined;
    default:
      return undefined;
  }
}
