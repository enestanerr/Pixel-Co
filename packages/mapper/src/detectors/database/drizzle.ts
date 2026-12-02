// D-12 · Drizzle (docs/10 §6.3): `pgTable('users', {…})`, `mysqlTable`, `sqliteTable` and a
// `pgSchema('x').table(…)`, with columns written as builder chains (`serial('id').primaryKey()`,
// `integer('org_id').references(() => orgs.id)`) in an object or a `(t) => ({…})` callback, and the
// indexes and keys of the third argument. A column's name is its builder's first string, else its
// key. `references(() => orgs.id)` names a table by its variable, resolved in `finalize`: the same
// file first, then the one table of that name in the project.
import type { Node } from 'web-tree-sitter';
import { named, stringValue } from '../../grammar/parsers.ts';
import type { Detector, Finding, ParsedFile } from '../detector.ts';
import {
  carrier,
  clean,
  direct,
  excerptOf,
  joinTables,
  lineReader,
  MAX_COLUMNS,
  naturalCompare,
  payloads,
  type TableColumn,
  type TableIndex,
  tableName,
  tableNode,
} from './model.ts';

const ID = 'D-12';
const TABLES: Readonly<Record<string, string>> = {
  pgTable: 'postgresql',
  mysqlTable: 'mysql',
  sqliteTable: 'sqlite',
  singlestoreTable: 'singlestore',
};
const SCHEMAS: Readonly<Record<string, string>> = { pgSchema: 'postgresql', mysqlSchema: 'mysql' };
const NOT_NULL = new Set(['serial', 'bigserial', 'smallserial']);

interface DzColumn {
  key: string;
  name: string;
  type: string;
  notNull: boolean;
  pk: boolean;
  unique: boolean;
  /** `references(() => orgs.id)`: the table's variable and the column's key. */
  ref?: { variable: string; key: string };
}

interface DzTable {
  variable?: string;
  name: string;
  schema?: string;
  provider: string;
  line: number;
  excerpt: string;
  columns: DzColumn[];
  indexes: Array<{ name?: string; keys: string[]; unique: boolean }>;
  pk: string[];
  fks: Array<{ keys: string[]; variable: string; refKeys: string[] }>;
}

interface DzFile {
  tables: DzTable[];
}

const argList = (call: Node): Node[] =>
  (call.childForFieldName('arguments')?.namedChildren ?? []).filter(
    (c): c is Node => c !== null && c.type !== 'comment',
  );

const text = (n: Node | null | undefined): string | undefined =>
  n && n.endIndex - n.startIndex <= 512 ? stringValue(n) : undefined;

/** `t.email`, `users.id`: the object and the property. */
function member(n: Node | null | undefined): { object: string; property: string } | undefined {
  if (n?.type !== 'member_expression') return undefined;
  const object = n.childForFieldName('object');
  const property = n.childForFieldName('property')?.text;
  return object?.type === 'identifier' && property ? { object: object.text, property } : undefined;
}

/** The value an arrow function returns without a block: `() => users.id`, `(t) => ({…})`. */
function arrowValue(n: Node | null | undefined): Node | undefined {
  if (n?.type !== 'arrow_function') return undefined;
  let body = n.childForFieldName('body');
  for (let i = 0; body?.type === 'parenthesized_expression' && i < 8; i++) body = body.namedChildren[0] ?? null;
  return body && body.type !== 'statement_block' ? body : undefined;
}

/** A builder chain, outermost call first: the builder, its arguments, and the methods called on it. */
function chain(n: Node): { builder: string; args: Node[]; methods: Array<{ name: string; args: Node[] }> } | undefined {
  const methods: Array<{ name: string; args: Node[] }> = [];
  let cur: Node | null = n;
  for (let i = 0; cur && i < 64; i++) {
    if (cur.type !== 'call_expression') return undefined;
    const fn: Node | null = cur.childForFieldName('function');
    if (fn?.type === 'identifier') return { builder: fn.text, args: argList(cur), methods };
    if (fn?.type !== 'member_expression') return undefined;
    const object: Node | null = fn.childForFieldName('object');
    const property = fn.childForFieldName('property')?.text ?? '';
    // `t.integer()` in a callback: the builder is the member.
    if (object?.type !== 'call_expression') return { builder: property, args: argList(cur), methods };
    methods.unshift({ name: property, args: argList(cur) });
    cur = object;
  }
  return undefined;
}

function columnOf(key: string, value: Node): DzColumn | undefined {
  const c = chain(value);
  if (!c || c.builder === '') return undefined;
  const name = text(c.args[0]) ?? key;
  const col: DzColumn = {
    key,
    name: clean(name),
    type: clean(c.builder, 64),
    notNull: NOT_NULL.has(c.builder),
    pk: false,
    unique: false,
  };
  for (const m of c.methods) {
    if (m.name === 'notNull' || m.name === 'generatedAlwaysAsIdentity' || m.name === 'generatedByDefaultAsIdentity')
      col.notNull = true;
    else if (m.name === 'primaryKey') col.pk = true;
    else if (m.name === 'unique') col.unique = true;
    else if (m.name === 'array') col.type = clean(`${c.builder}[]`, 64);
    else if (m.name === 'references') {
      const target = member(arrowValue(m.args[0]));
      if (target) col.ref = { variable: target.object, key: target.property };
    }
  }
  return col.name === '' ? undefined : col;
}

/** Columns one index or key may name. */
const MAX_KEYS = 64;

/** The keys named by `t.a` arguments (or a `columns: [t.a]` option). */
function keysOf(nodes: readonly Node[]): string[] {
  const out: string[] = [];
  for (const n of nodes) {
    if (out.length >= MAX_KEYS) break;
    const m = member(n);
    if (m) out.push(m.property);
  }
  return out;
}

function optionList(n: Node | undefined, name: string): Node[] {
  if (n?.type !== 'object') return [];
  for (const p of n.namedChildren) {
    if (p?.type !== 'pair' || p.childForFieldName('key')?.text !== name) continue;
    const v = p.childForFieldName('value');
    return v?.type === 'array' ? v.namedChildren.filter((c): c is Node => c !== null).slice(0, MAX_KEYS) : [];
  }
  return [];
}

/** The third argument's indexes and keys: `index('ix').on(t.a)`, `uniqueIndex`, `unique()`, `primaryKey`, `foreignKey`. */
function extras(n: Node | undefined, t: DzTable): void {
  const value = arrowValue(n) ?? n;
  if (!value) return;
  const list =
    value.type === 'object'
      ? value.namedChildren.filter((p): p is Node => p?.type === 'pair').map((p) => p.childForFieldName('value'))
      : value.type === 'array'
        ? value.namedChildren
        : [];
  for (const item of list.slice(0, 256)) {
    if (!item) continue;
    const c = chain(item);
    if (!c) continue;
    const on = c.methods.find((m) => m.name === 'on');
    const name = text(c.args[0]);
    if (c.builder === 'index' || c.builder === 'uniqueIndex' || c.builder === 'unique') {
      const keys = keysOf(on?.args ?? []);
      if (keys.length > 0)
        t.indexes.push({ ...(name ? { name: clean(name) } : {}), keys, unique: c.builder !== 'index' });
    } else if (c.builder === 'primaryKey') {
      const keys = c.args[0]?.type === 'object' ? keysOf(optionList(c.args[0], 'columns')) : keysOf(c.args);
      if (keys.length > 0) t.pk = keys;
    } else if (c.builder === 'foreignKey') {
      const keys = keysOf(optionList(c.args[0], 'columns'));
      const foreign = optionList(c.args[0], 'foreignColumns').map(member);
      const variable = foreign[0]?.object;
      if (keys.length > 0 && variable) t.fks.push({ keys, variable, refKeys: foreign.map((f) => f?.property ?? '') });
    }
  }
}

function readFile(root: Node, src: string): DzTable[] {
  const lineOf = lineReader(src);
  const schemas = new Map<string, string>();
  const out: DzTable[] = [];
  let seen = 0;
  for (const n of named(root)) {
    if (n.type !== 'call_expression') continue;
    if (++seen > 50_000) break;
    const fn = n.childForFieldName('function');
    const args = argList(n);
    // `const auth = pgSchema('auth')`
    if (fn?.type === 'identifier' && SCHEMAS[fn.text]) {
      const decl = n.parent;
      const schema = text(args[0]);
      if (decl?.type === 'variable_declarator' && schema)
        schemas.set(decl.childForFieldName('name')?.text ?? '', schema);
      continue;
    }
    let provider: string | undefined;
    let schema: string | undefined;
    if (fn?.type === 'identifier') provider = TABLES[fn.text];
    else {
      const m = member(fn);
      if (m?.property === 'table' && schemas.has(m.object)) {
        provider = 'postgresql';
        schema = schemas.get(m.object);
      }
    }
    const name = provider ? text(args[0]) : undefined;
    const body = arrowValue(args[1]) ?? args[1];
    if (!provider || !name || body?.type !== 'object') continue;
    const line = n.startPosition.row + 1;
    const decl = n.parent?.type === 'variable_declarator' ? n.parent : undefined;
    const t: DzTable = {
      name: clean(name),
      provider,
      line,
      excerpt: excerptOf(lineOf(line)),
      columns: [],
      indexes: [],
      pk: [],
      fks: [],
    };
    const variable = decl?.childForFieldName('name');
    if (variable?.type === 'identifier') t.variable = variable.text;
    if (schema) t.schema = schema;
    const names = new Set<string>();
    for (const p of body.namedChildren) {
      if (t.columns.length >= MAX_COLUMNS) break;
      if (p?.type !== 'pair') continue;
      const k = p.childForFieldName('key');
      const key = k?.type === 'property_identifier' ? k.text : text(k);
      const v = p.childForFieldName('value');
      const col = key && v ? columnOf(key, v) : undefined;
      if (!col || names.has(col.name)) continue;
      names.add(col.name);
      t.columns.push(col);
    }
    extras(args[2], t);
    out.push(t);
  }
  return out;
}

function finalize(all: Finding[]): Finding[] {
  const files = payloads<DzFile>(all, ID).sort((a, b) => naturalCompare(a.rel, b.rel));
  const placed = files.flatMap((f) =>
    (Array.isArray(f.data.tables) ? f.data.tables : []).map((t) => ({ t, rel: f.rel })),
  );
  // A table variable: the one of that name in the same file, else the only one in the project.
  const inFile = new Map<string, DzTable>();
  const anywhere = new Map<string, { t: DzTable; count: number }>();
  for (const p of placed) {
    if (p.t.variable === undefined) continue;
    const k = `${p.rel}\u0000${p.t.variable}`;
    if (!inFile.has(k)) inFile.set(k, p.t);
    const seen = anywhere.get(p.t.variable);
    if (seen) seen.count++;
    else anywhere.set(p.t.variable, { t: p.t, count: 1 });
  }
  const find = (variable: string, rel: string): DzTable | undefined => {
    const one = anywhere.get(variable);
    return inFile.get(`${rel}\u0000${variable}`) ?? (one?.count === 1 ? one.t : undefined);
  };
  const keyOf = (t: DzTable): string | undefined => tableName(t.schema ? [t.schema, t.name] : [t.name])?.key;
  const columnNames = new Map<DzTable, Map<string, string>>();
  /** A column's name by its key in the table object. */
  const columnName = (t: DzTable, key: string): string => {
    let names = columnNames.get(t);
    if (!names) {
      names = new Map();
      for (const c of t.columns) if (!names.has(c.key)) names.set(c.key, c.name);
      columnNames.set(t, names);
    }
    return names.get(key) ?? key;
  };

  const out: Finding[] = [];
  for (const { t, rel } of placed) {
    const name = tableName(t.schema ? [t.schema, t.name] : [t.name]);
    if (!name) continue;
    const pk = new Set(t.pk);
    const indexes: TableIndex[] = [];
    const columns: TableColumn[] = t.columns.map((c) => {
      const primaryKey = c.pk || pk.has(c.key);
      const col: TableColumn = { name: c.name, type: c.type, nullable: !(c.notNull || primaryKey), primaryKey };
      const target = c.ref ? find(c.ref.variable, rel) : undefined;
      const table = target ? keyOf(target) : undefined;
      if (c.ref && target && table) col.references = { table, column: columnName(target, c.ref.key) };
      if (c.unique) indexes.push({ columns: [c.name], unique: true });
      return col;
    });
    const byName = new Map<string, TableColumn>();
    for (const c of columns) if (!byName.has(c.name)) byName.set(c.name, c);
    for (const fk of t.fks) {
      const target = find(fk.variable, rel);
      const table = target ? keyOf(target) : undefined;
      if (!target || !table) continue;
      fk.keys.forEach((k, i) => {
        const col = byName.get(columnName(t, k));
        const ref = fk.refKeys[i];
        if (col && !col.references) col.references = ref ? { table, column: columnName(target, ref) } : { table };
      });
    }
    for (const ix of t.indexes) {
      const index: TableIndex = { columns: ix.keys.map((k) => columnName(t, k)), unique: ix.unique };
      if (ix.name) index.name = ix.name;
      indexes.push(index);
    }
    const node = tableNode({
      key: name.key,
      title: name.title,
      columns,
      indexes,
      rls: 'unknown',
      policies: [],
      definedIn: [{ path: rel, line: t.line, source: 'drizzle', excerpt: t.excerpt }],
      models: t.variable ? [t.variable] : [],
      provider: t.provider,
      confidence: 'certain',
    });
    if (node) out.push({ type: 'node', node });
  }
  return [...direct(all), ...joinTables(out)];
}

const isScript = (lang: string): boolean => lang === 'typescript' || lang === 'javascript';

export const drizzle: Detector = {
  id: ID,
  title: 'Drizzle',
  applies: (ctx) => ctx.files.some((f) => isScript(f.lang)),
  files: (ctx) => ctx.files.filter((f) => isScript(f.lang)).map((f) => f.rel),
  detect(file: ParsedFile): Finding[] {
    if (!file.root || !file.text.includes('drizzle-orm')) return [];
    const tables = readFile(file.root, file.text);
    return tables.length > 0 ? [carrier(ID, file.rel, { tables })] : [];
  },
  finalize,
};
