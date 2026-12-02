// D-09 · SQLAlchemy (docs/10 §6.3): declarative classes (`class User(Base)` with `__tablename__`,
// Flask-SQLAlchemy's `db.Model`), their `Column` and `mapped_column` attributes and `Mapped[…]`
// annotations, `ForeignKey`, `__table_args__`, and Core `Table('name', metadata, …)`. A
// `relationship()` is not a column. Columns of mixins and abstract bases are inherited by class
// name across files, and `ForeignKey(User.id)` is resolved the same way, in `finalize`.
import type { Node } from 'web-tree-sitter';
import type { Detector, Finding, ParsedFile } from '../detector.ts';
import {
  type ColumnRef,
  carrier,
  clean,
  direct,
  excerptOf,
  joinTables,
  lineReader,
  MAX_COLUMNS,
  MAX_INDEXES,
  naturalCompare,
  payloads,
  splitDotted,
  type TableColumn,
  type TableDraft,
  type TableIndex,
  tableName,
  tableNode,
} from './model.ts';
import {
  type Assign,
  argsOf,
  assignmentOf,
  bool,
  calleeOf,
  classesOf,
  dict,
  dotted,
  items,
  lastPart,
  mappedType,
  pyType,
  statements,
  str,
  strings,
} from './py.ts';

/** A foreign key as written: a table and column, a class attribute (`User.id`), or a Core column (`users.c.id`). */
interface FkRef {
  table?: string;
  column?: string;
  cls?: string;
  core?: string;
  attr?: string;
}

interface SaColumn {
  attr: string;
  name: string;
  type: string;
  nullable: boolean;
  primaryKey: boolean;
  unique: boolean;
  index: boolean;
  fk?: FkRef;
  /** An annotation alone (`x: Mapped[int]`): a column unless its type is a mapped class (a relationship). */
  bare?: string;
}

interface SaTable {
  kind: 'class' | 'core';
  /** The class name, or a Core table's variable. */
  name: string;
  bases: string[];
  line: number;
  excerpt: string;
  tablename?: string;
  schema?: string;
  abstract: boolean;
  /** Its base is Flask-SQLAlchemy's `db.Model`, which names the table after the class. */
  flask: boolean;
  columns: SaColumn[];
  indexes: TableIndex[];
  pk: string[];
  fks: Array<{ columns: string[]; table: string; refColumns: string[] }>;
}

interface SaFile {
  tables: SaTable[];
}

const ID = 'D-09';
const NOT_TYPES = new Set(['Sequence', 'Identity', 'Computed', 'FetchedValue', 'DefaultClause']);

const same = (a: string, b: string): boolean => a.toLowerCase() === b.toLowerCase();
const isFlaskBase = (b: string): boolean => b.endsWith('.Model') && b !== 'models.Model';

function foreignKey(call: Node): FkRef | undefined {
  const { positional, keywords } = argsOf(call);
  const target = positional[0] ?? keywords.get('column');
  const s = str(target, 256);
  if (s !== undefined) {
    const parts = splitDotted(s);
    const column = parts[parts.length - 1];
    const table = parts.length >= 2 ? tableName(parts.slice(0, -1)) : undefined;
    return table && column ? { table: table.key, column: clean(column) } : undefined;
  }
  const parts = (dotted(target) ?? '').split('.');
  if (parts.length === 2 && parts[0] && parts[1]) return { cls: parts[0], attr: parts[1] };
  if (parts.length === 3 && parts[1] === 'c' && parts[0] && parts[2]) return { core: parts[0], attr: parts[2] };
  return undefined;
}

/** `Column(…)` / `mapped_column(…)` / `x: Mapped[T]` as a column; undefined for anything else. */
function columnOf(a: Assign): SaColumn | undefined {
  const mapped = mappedType(a.type);
  const v = a.value;
  if (!v) {
    // `x: Mapped[int]` is a column of that type (SQLAlchemy 2.0); `Mapped["Post"]` or `Mapped[list[…]]` is not.
    if (!mapped || !/^[A-Za-z_][\w.]{0,64}$/.test(mapped.inner)) return undefined;
    const inner = lastPart(mapped.inner);
    return {
      attr: a.name,
      name: a.name,
      type: clean(inner, 64),
      nullable: mapped.optional,
      primaryKey: false,
      unique: false,
      index: false,
      bare: inner,
    };
  }
  const callee = lastPart(calleeOf(v));
  if (callee !== 'Column' && callee !== 'mapped_column') return undefined;
  const { positional, keywords } = argsOf(v);
  let name = str(keywords.get('name')) ?? a.name;
  let rest = positional;
  const first = str(positional[0]);
  if (first !== undefined) {
    name = first;
    rest = positional.slice(1);
  }
  if (name === '') return undefined;
  let type = pyType(keywords.get('type_'));
  let fk: FkRef | undefined;
  for (const p of rest) {
    const c = lastPart(calleeOf(p));
    if (c === 'ForeignKey') fk ??= foreignKey(p);
    else if (type === '' && !NOT_TYPES.has(c)) type = pyType(p);
  }
  if (type === '' && mapped && /^[A-Za-z_][\w.]{0,64}$/.test(mapped.inner)) type = clean(lastPart(mapped.inner), 64);
  const primaryKey = bool(keywords.get('primary_key')) === true;
  const explicit = bool(keywords.get('nullable'));
  const col: SaColumn = {
    attr: a.name,
    name,
    type,
    nullable: primaryKey ? false : (explicit ?? (mapped ? mapped.optional : true)),
    primaryKey,
    unique: bool(keywords.get('unique')) === true,
    index: bool(keywords.get('index')) === true,
  };
  if (fk) col.fk = fk;
  return col;
}

/** Names in a constraint's arguments: column names as strings, or attributes by their last part. */
function nameArgs(nodes: readonly Node[]): string[] {
  const out: string[] = [];
  for (const n of nodes) {
    const s = str(n) ?? clean(lastPart(dotted(n)));
    if (s !== '') out.push(s);
  }
  return out;
}

/** `Index`, `UniqueConstraint`, `PrimaryKeyConstraint`, `ForeignKeyConstraint` of a table. */
function constraintCall(x: Node, t: SaTable): void {
  const kind = lastPart(calleeOf(x));
  const full = t.indexes.length + t.fks.length >= MAX_INDEXES;
  if (kind === '' || (full && kind !== 'PrimaryKeyConstraint')) return;
  const { positional, keywords } = argsOf(x);
  if (kind === 'Index') {
    const name = str(positional[0]);
    const columns = nameArgs(positional.slice(1));
    const ix: TableIndex = { columns, unique: bool(keywords.get('unique')) === true };
    if (name) ix.name = name;
    t.indexes.push(ix);
  } else if (kind === 'UniqueConstraint') {
    const ix: TableIndex = { columns: nameArgs(positional), unique: true };
    const name = str(keywords.get('name'));
    if (name) ix.name = name;
    t.indexes.push(ix);
  } else if (kind === 'PrimaryKeyConstraint') t.pk = nameArgs(positional);
  else if (kind === 'ForeignKeyConstraint') {
    const local = strings(positional[0]);
    const remote = strings(positional[1]);
    const target = remote?.[0] ? splitDotted(remote[0]) : [];
    const table = target.length >= 2 ? tableName(target.slice(0, -1)) : undefined;
    if (!local || !remote || !table) return;
    t.fks.push({ columns: local, table: table.key, refColumns: remote.map((r) => clean(lastPart(r))) });
  }
}

function tableArgs(v: Node | undefined, t: SaTable): void {
  if (!v) return;
  for (const x of v.type === 'dictionary' ? [v] : items(v)) {
    if (x.type === 'dictionary') {
      const schema = str(dict(x).get('schema'));
      if (schema) t.schema = schema;
    } else constraintCall(x, t);
  }
}

function blank(kind: SaTable['kind'], name: string, bases: string[], line: number, excerpt: string): SaTable {
  return { kind, name, bases, line, excerpt, abstract: false, flask: false, columns: [], indexes: [], pk: [], fks: [] };
}

/** Adds a column once by name (`names` holds the lower-case names so far), at most `MAX_COLUMNS`. */
function addColumn(t: SaTable, col: SaColumn | undefined, names: Set<string>): void {
  if (!col || t.columns.length >= MAX_COLUMNS || names.has(col.name.toLowerCase())) return;
  names.add(col.name.toLowerCase());
  t.columns.push(col);
}

function readFile(root: Node, text: string): SaTable[] {
  const lineOf = lineReader(text);
  const out: SaTable[] = [];
  for (const c of classesOf(root)) {
    const t = blank('class', c.name, c.bases, c.line, excerptOf(lineOf(c.line)));
    t.flask = c.bases.some(isFlaskBase);
    const names = new Set<string>();
    for (const s of statements(c.body)) {
      const a = assignmentOf(s);
      if (!a) continue;
      if (a.name === '__tablename__') {
        const v = str(a.value);
        if (v) t.tablename = v;
      } else if (a.name === '__abstract__') t.abstract = bool(a.value) === true;
      else if (a.name === '__table_args__') tableArgs(a.value, t);
      else if (!a.name.startsWith('__')) addColumn(t, columnOf(a), names);
    }
    if (t.tablename !== undefined || t.flask || t.abstract || t.columns.length > 0) out.push(t);
  }
  // Core: `users = Table('users', metadata, Column('id', Integer, primary_key=True), …)`; Flask's
  // `db.Table('users', db.Column(…))` has no metadata argument.
  for (const s of statements(root)) {
    const a = assignmentOf(s);
    if (!a?.value || lastPart(calleeOf(a.value)) !== 'Table') continue;
    const { positional, keywords } = argsOf(a.value);
    const name = str(positional[0]);
    if (!name) continue;
    const t = blank('core', a.name, [], a.line, excerptOf(lineOf(a.line)));
    t.tablename = name;
    const schema = str(keywords.get('schema'));
    if (schema) t.schema = schema;
    const names = new Set<string>();
    for (const p of positional.slice(1)) {
      if (lastPart(calleeOf(p)) === 'Column') {
        const col = columnOf({ name: '', value: p, line: a.line });
        if (col && col.name !== '') addColumn(t, col, names);
      } else constraintCall(p, t);
    }
    out.push(t);
  }
  return out;
}

const mentions = (text: string): boolean =>
  text.includes('sqlalchemy') || text.includes('__tablename__') || text.includes('db.Model');

interface Placed {
  t: SaTable;
  rel: string;
}

function finalize(all: Finding[]): Finding[] {
  const files = payloads<SaFile>(all, ID).sort((a, b) => naturalCompare(a.rel, b.rel));
  const placed: Placed[] = files.flatMap((f) =>
    (Array.isArray(f.data.tables) ? f.data.tables : []).map((t) => ({ t, rel: f.rel })),
  );
  const classes = new Map<string, Placed>();
  for (const p of placed) if (p.t.kind === 'class' && !classes.has(p.t.name)) classes.set(p.t.name, p);

  /** Adds `more` to `cols`, a name only once, at most `MAX_COLUMNS`. */
  const extend = (cols: SaColumn[], more: readonly SaColumn[]): void => {
    const names = new Set(cols.map((c) => c.name.toLowerCase()));
    for (const c of more) {
      const k = c.name.toLowerCase();
      if (names.has(k) || cols.length >= MAX_COLUMNS) continue;
      names.add(k);
      cols.push(c);
    }
  };

  /** Own columns, then those of the mixins and abstract bases, nearest first. */
  const columnsOf = (t: SaTable): SaColumn[] => {
    const out = [...t.columns];
    const seen = new Set([t.name]);
    const queue = t.bases.slice(0, 64);
    for (let i = 0; i < queue.length && i < 64; i++) {
      const b = classes.get(lastPart(queue[i]));
      if (!b || seen.has(b.t.name)) continue;
      seen.add(b.t.name);
      if (b.t.tablename !== undefined && !b.t.abstract) continue;
      extend(out, b.t.columns);
      for (const x of b.t.bases.slice(0, 64)) queue.push(x);
    }
    return out;
  };

  // Which classes have a table: a written `__tablename__`, or Flask's name for a model with a key.
  const tabled = new Set<string>();
  for (const p of placed)
    if (p.t.kind === 'class' && p.t.tablename !== undefined && !p.t.abstract) tabled.add(p.t.name);
  const tableBase = (t: SaTable): string | undefined => t.bases.map(lastPart).find((b) => tabled.has(b));
  const derived = new Map<Placed, string>();
  for (const p of placed) {
    const t = p.t;
    if (t.kind !== 'class' || t.tablename !== undefined || !t.flask || t.abstract || tableBase(t)) continue;
    if (columnsOf(t).some((c) => c.primaryKey) || t.pk.length > 0) {
      derived.set(p, snake(t.name));
      tabled.add(t.name);
    }
  }
  const ownTable = (p: Placed): boolean => p.t.tablename !== undefined && !p.t.abstract;

  // Single-table inheritance: a subclass without a table of its own adds its columns to its parent's.
  const inherited = new Map<string, Placed[]>();
  for (const q of placed) {
    if (q.t.kind !== 'class' || ownTable(q) || derived.has(q) || q.t.abstract) continue;
    const parent = tableBase(q.t);
    if (parent === undefined) continue;
    const list = inherited.get(parent) ?? [];
    list.push(q);
    inherited.set(parent, list);
  }

  const drafts: Array<{ p: Placed; d: TableDraft; cols: SaColumn[] }> = [];
  const byClass = new Map<string, { key: string; cols: SaColumn[] }>();
  const byCore = new Map<string, string>();
  for (const p of placed) {
    const t = p.t;
    const written = t.kind === 'core' || ownTable(p) ? t.tablename : derived.get(p);
    const name = written ? tableName(t.schema ? [t.schema, written] : [written]) : undefined;
    if (!name) continue;
    const cols = columnsOf(t);
    if (t.kind === 'class') for (const q of inherited.get(t.name) ?? []) extend(cols, q.t.columns);
    if (t.kind === 'class' && !byClass.has(t.name)) byClass.set(t.name, { key: name.key, cols });
    else if (t.kind === 'core' && !byCore.has(t.name)) byCore.set(t.name, name.key);
    drafts.push({
      p,
      cols,
      d: {
        key: name.key,
        title: name.title,
        columns: [],
        indexes: [],
        rls: 'unknown',
        policies: [],
        definedIn: [{ path: p.rel, line: t.line, source: 'sqlalchemy', excerpt: t.excerpt }],
        models: [t.name],
        confidence: derived.has(p) ? 'likely' : 'certain',
      },
    });
  }

  const resolve = (fk: FkRef | undefined): ColumnRef | undefined => {
    if (!fk) return undefined;
    if (fk.table !== undefined)
      return fk.column === undefined ? { table: fk.table } : { table: fk.table, column: fk.column };
    const attr = fk.attr ?? '';
    if (fk.cls !== undefined) {
      const target = byClass.get(fk.cls);
      const column = target?.cols.find((c) => c.attr === attr)?.name ?? attr;
      return target ? { table: target.key, column } : undefined;
    }
    const core = fk.core === undefined ? undefined : byCore.get(fk.core);
    return core ? { table: core, column: attr } : undefined;
  };

  const out: Finding[] = [];
  for (const { p, d, cols } of drafts) {
    const t = p.t;
    const pk = new Set(t.pk.map((c) => c.toLowerCase()));
    const indexes: TableIndex[] = [];
    for (const c of cols) {
      if (c.bare !== undefined && classes.has(c.bare)) continue;
      const primaryKey = c.primaryKey || pk.has(c.name.toLowerCase());
      const col: TableColumn = { name: c.name, type: c.type, nullable: primaryKey ? false : c.nullable, primaryKey };
      const ref = resolve(c.fk);
      if (ref) col.references = ref;
      d.columns.push(col);
      if (c.unique || c.index) indexes.push({ columns: [c.name], unique: c.unique });
    }
    for (const fk of t.fks)
      fk.columns.forEach((name, i) => {
        const col = d.columns.find((c) => same(c.name, name));
        const column = fk.refColumns[i];
        if (col && !col.references)
          col.references = column === undefined ? { table: fk.table } : { table: fk.table, column };
      });
    d.indexes = [...indexes, ...t.indexes];
    const node = tableNode(d);
    if (node) out.push({ type: 'node', node });
  }
  return [...direct(all), ...joinTables(out)];
}

/** Flask-SQLAlchemy's table name for a class: `UserProfile` → `user_profile`, `HTTPRequest` → `http_request`. */
export function snake(name: string): string {
  let out = '';
  for (let i = 0; i < name.length && i < 128; i++) {
    const ch = name.charAt(i);
    const upper = ch >= 'A' && ch <= 'Z';
    const prev = name.charAt(i - 1);
    const next = name.charAt(i + 1);
    const afterLower = i > 0 && ((prev >= 'a' && prev <= 'z') || (prev >= '0' && prev <= '9'));
    if (upper && (afterLower || (i > 0 && next >= 'a' && next <= 'z'))) out += '_';
    out += ch.toLowerCase();
  }
  let s = 0;
  while (out.charAt(s) === '_') s++;
  return out.slice(s);
}

export const sqlalchemy: Detector = {
  id: ID,
  title: 'SQLAlchemy',
  applies: (ctx) => ctx.files.some((f) => f.lang === 'python'),
  files: (ctx) => ctx.files.filter((f) => f.lang === 'python').map((f) => f.rel),
  detect(file: ParsedFile): Finding[] {
    if (!file.root || !mentions(file.text)) return [];
    const tables = readFile(file.root, file.text);
    return tables.length > 0 ? [carrier(ID, file.rel, { tables })] : [];
  },
  finalize,
};
