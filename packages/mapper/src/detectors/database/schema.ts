// Migrations applied in order to reach the final schema (docs/10 §6.3): each statement or Alembic
// call is one step; `CREATE` makes a table, `ALTER` changes it, `DROP` removes it. A table the
// steps change but never create is kept with `confidence: 'unsure'`; one whose shape came from the
// tolerant reader is `likely`. PostgreSQL names unnamed constraints `<table>_pkey`,
// `<table>_<columns>_fkey` and `<table>_<columns>_key`; a later `DROP CONSTRAINT` finds them so.
import type { Confidence } from '@seyir/core';
import {
  type ColumnRef,
  MAX_COLUMNS,
  MAX_EVIDENCE,
  MAX_INDEXES,
  MAX_POLICIES,
  type Place,
  type RlsState,
  type TableColumn,
  type TableDraft,
  type TableIndex,
  type TablePolicy,
} from './model.ts';

/** A table as a step names it: the id form and the written form. */
export interface TableRef {
  key: string;
  title: string;
}

export interface ColDef {
  name: string;
  type: string;
  nullable: boolean;
  primaryKey: boolean;
  unique: boolean;
  references?: ColumnRef;
}

export type Constraint =
  | { kind: 'pk'; name?: string; columns: string[] }
  | { kind: 'fk'; name?: string; columns: string[]; table: string; refColumns: string[] }
  | { kind: 'unique'; name?: string; columns: string[] }
  | { kind: 'index'; name?: string; columns: string[] };

export interface PolicyDef {
  name: string;
  command: string;
  roles: string[];
  using?: string;
  check?: string;
  restrictive?: true;
}

export type Op =
  | { k: 'create'; table: TableRef; columns: ColDef[]; constraints: Constraint[]; ifNotExists: boolean }
  | { k: 'add-column'; table: TableRef; column: ColDef }
  | { k: 'drop-column'; table: TableRef; column: string }
  | { k: 'rename-column'; table: TableRef; from: string; to: string }
  | { k: 'alter-column'; table: TableRef; column: string; type?: string; nullable?: boolean }
  | { k: 'replace-column'; table: TableRef; from: string; column: ColDef }
  | { k: 'constraint'; table: TableRef; c: Constraint }
  | { k: 'drop-constraint'; table: TableRef; name: string }
  | { k: 'drop-primary-key'; table: TableRef }
  | { k: 'rename-table'; table: TableRef; to: TableRef }
  | { k: 'drop-table'; table: TableRef }
  | { k: 'index'; table: TableRef; index: TableIndex }
  | { k: 'drop-index'; name: string; table?: TableRef }
  | { k: 'rename-index'; name: string; to: string; table?: TableRef }
  | { k: 'rls'; table: TableRef; enabled: boolean }
  | { k: 'policy'; table: TableRef; policy: PolicyDef }
  | { k: 'drop-policy'; table: TableRef; name: string }
  | {
      k: 'alter-policy';
      table: TableRef;
      name: string;
      rename?: string;
      roles?: string[];
      using?: string;
      check?: string;
    };

/** Who read a step: node-sql-parser, the tolerant reader, or the syntax tree of code (Alembic). */
export type ReadBy = 'parser' | 'reader' | 'code';

export interface Step {
  op: Op;
  at: Place;
  by: ReadBy;
}

/** Steps that shape the columns: read by the tolerant reader, they make the table `likely`. */
const SHAPING = new Set<Op['k']>([
  'create',
  'add-column',
  'drop-column',
  'rename-column',
  'alter-column',
  'replace-column',
  'constraint',
  'drop-constraint',
  'drop-primary-key',
  'rename-table',
]);

const SERIAL = new Set(['serial', 'bigserial', 'smallserial', 'serial2', 'serial4', 'serial8']);

const MAX_CONSTRAINTS = 4000;
/**
 * Columns and indexes visited, across tables, by the steps that reach into other tables (a drop or
 * rename fixing references, an index dropped without its table). Past it those reaches are skipped:
 * only a hostile file gets near it.
 */
const CROSS_BUDGET = 5_000_000;

interface Con {
  kind: 'pk' | 'fk' | 'unique';
  columns: string[];
}

interface State {
  key: string;
  title: string;
  cols: TableColumn[];
  indexes: TableIndex[];
  cons: Map<string, Con>;
  rls?: boolean;
  policies: TablePolicy[];
  created: boolean;
  loose: boolean;
  definedIn: Place[];
  mentions: Place[];
}

const lower = (s: string): string => s.toLowerCase();
const same = (a: string, b: string): boolean => lower(a) === lower(b);
const base = (s: State): string => s.title.slice(s.title.lastIndexOf('.') + 1);

function fresh(t: TableRef): State {
  return {
    key: t.key,
    title: t.title,
    cols: [],
    indexes: [],
    cons: new Map(),
    policies: [],
    created: false,
    loose: false,
    definedIn: [],
    mentions: [],
  };
}

const findCol = (s: State, name: string): TableColumn | undefined => s.cols.find((c) => same(c.name, name));

function addIndex(s: State, ix: TableIndex): void {
  if (ix.columns.length === 0) return;
  const copy: TableIndex = { ...ix, columns: [...ix.columns] };
  const named =
    ix.name === undefined ? -1 : s.indexes.findIndex((o) => o.name !== undefined && same(o.name, ix.name ?? ''));
  if (named >= 0) s.indexes[named] = copy;
  else if (s.indexes.length < MAX_INDEXES) s.indexes.push(copy);
}

/** A constraint by name; past the limit new names are not kept. */
function setCon(s: State, name: string, con: Con): void {
  if (s.cons.size < MAX_CONSTRAINTS || s.cons.has(name)) s.cons.set(name, con);
}

function setColumn(s: State, def: ColDef, at?: number): void {
  const col: TableColumn = {
    name: def.name,
    type: def.type,
    nullable: def.primaryKey || SERIAL.has(def.type) ? false : def.nullable,
    primaryKey: def.primaryKey,
  };
  if (def.references) col.references = { ...def.references };
  const i = at ?? s.cols.findIndex((c) => same(c.name, def.name));
  if (i >= 0 && i < s.cols.length) s.cols[i] = col;
  else if (s.cols.length < MAX_COLUMNS) s.cols.push(col);
  else return;
  if (def.primaryKey) setCon(s, lower(`${base(s)}_pkey`), { kind: 'pk', columns: [def.name] });
  if (def.references) setCon(s, lower(`${base(s)}_${def.name}_fkey`), { kind: 'fk', columns: [def.name] });
  if (def.unique) {
    addIndex(s, { columns: [def.name], unique: true });
    setCon(s, lower(`${base(s)}_${def.name}_key`), { kind: 'unique', columns: [def.name] });
  }
}

function addConstraint(s: State, c: Constraint): void {
  const cols = c.columns;
  if (c.kind === 'pk') {
    for (const name of cols) {
      const col = findCol(s, name);
      if (col) {
        col.primaryKey = true;
        col.nullable = false;
      }
    }
    setCon(s, lower(c.name ?? `${base(s)}_pkey`), { kind: 'pk', columns: cols });
  } else if (c.kind === 'fk') {
    cols.forEach((name, i) => {
      const col = findCol(s, name);
      if (!col) return;
      const column = c.refColumns[i];
      col.references = column === undefined ? { table: c.table } : { table: c.table, column };
    });
    setCon(s, lower(c.name ?? `${base(s)}_${cols.join('_')}_fkey`), { kind: 'fk', columns: cols });
  } else if (c.kind === 'unique') {
    addIndex(s, c.name === undefined ? { columns: cols, unique: true } : { name: c.name, columns: cols, unique: true });
    setCon(s, lower(c.name ?? `${base(s)}_${cols.join('_')}_key`), { kind: 'unique', columns: cols });
  } else
    addIndex(
      s,
      c.name === undefined ? { columns: cols, unique: false } : { name: c.name, columns: cols, unique: false },
    );
}

/** The tables the steps leave, by id name. */
export function applySteps(steps: readonly Step[]): Map<string, State> {
  // A dropped table keeps its key with no state: deleting keys from a large map, again and again, is slow.
  const tables = new Map<string, State | undefined>();
  const touch = (t: TableRef, at: Place): State => {
    let s = tables.get(t.key);
    if (!s) {
      s = fresh(t);
      tables.set(t.key, s);
    }
    if (!s.created && s.mentions.length < MAX_EVIDENCE) s.mentions.push(at);
    return s;
  };
  let budget = CROSS_BUDGET;
  /** Every column of every table, while the budget lasts. */
  const everyColumn = (fn: (c: TableColumn) => void): void => {
    for (const t of tables.values()) {
      if (budget <= 0) return;
      budget -= (t?.cols.length ?? 0) + 1;
      for (const c of t?.cols ?? []) fn(c);
    }
  };
  /** `fn` on an index's table, else on each table with indexes while the budget lasts, until it returns true. */
  const onIndexTable = (t: TableRef | undefined, fn: (s: State) => boolean): void => {
    if (t) {
      const s = tables.get(t.key);
      if (s) fn(s);
      return;
    }
    for (const s of tables.values()) {
      if (budget <= 0) return;
      budget -= (s?.indexes.length ?? 0) + 1;
      if (s && s.indexes.length > 0 && fn(s)) return;
    }
  };
  for (const { op, at, by } of steps) {
    const loose = by === 'reader' && SHAPING.has(op.k);
    switch (op.k) {
      case 'create': {
        const had = tables.get(op.table.key);
        if (had?.created) {
          had.definedIn.push(at);
          if (op.ifNotExists) break;
          // A second definition of a table: what it adds is kept (a schema file beside the migrations).
          for (const c of op.columns) if (!findCol(had, c.name)) setColumn(had, c);
          for (const c of op.constraints) addConstraint(had, c);
          if (loose) had.loose = true;
          break;
        }
        const s = fresh(op.table);
        s.created = true;
        s.loose = loose;
        s.definedIn.push(at);
        for (const c of op.columns) setColumn(s, c);
        for (const c of op.constraints) addConstraint(s, c);
        if (had) {
          // Changes met before the table's creation (an earlier file) still apply on top of it.
          for (const c of had.cols) if (!findCol(s, c.name) && s.cols.length < MAX_COLUMNS) s.cols.push(c);
          for (const ix of had.indexes) addIndex(s, ix);
          for (const [k, v] of had.cons) if (!s.cons.has(k)) s.cons.set(k, v);
          s.policies.push(...had.policies);
          if (had.rls !== undefined) s.rls = had.rls;
          if (had.loose) s.loose = true;
        }
        tables.set(op.table.key, s);
        break;
      }
      case 'add-column': {
        const s = touch(op.table, at);
        setColumn(s, op.column);
        if (loose) s.loose = true;
        break;
      }
      case 'replace-column': {
        const s = tables.get(op.table.key);
        if (!s) break;
        const i = s.cols.findIndex((c) => same(c.name, op.from));
        setColumn(s, op.column, i >= 0 ? i : s.cols.length);
        if (loose) s.loose = true;
        break;
      }
      case 'drop-column': {
        const s = tables.get(op.table.key);
        if (!s) break;
        s.cols = s.cols.filter((c) => !same(c.name, op.column));
        s.indexes = s.indexes.filter((ix) => !ix.columns.some((c) => same(c, op.column)));
        for (const [k, v] of [...s.cons]) if (v.columns.some((c) => same(c, op.column))) s.cons.delete(k);
        if (loose) s.loose = true;
        break;
      }
      case 'rename-column': {
        const s = tables.get(op.table.key);
        const col = s ? findCol(s, op.from) : undefined;
        if (!s || !col) break;
        col.name = op.to;
        const rename = (c: string): string => (same(c, op.from) ? op.to : c);
        s.indexes = s.indexes.map((ix) => ({ ...ix, columns: ix.columns.map(rename) }));
        for (const v of s.cons.values()) v.columns = v.columns.map(rename);
        everyColumn((c) => {
          const ref = c.references;
          if (ref?.table === s.key && ref.column !== undefined && same(ref.column, op.from))
            c.references = { table: s.key, column: op.to };
        });
        if (loose) s.loose = true;
        break;
      }
      case 'alter-column': {
        const s = tables.get(op.table.key);
        const col = s ? findCol(s, op.column) : undefined;
        if (!s || !col) break;
        if (op.type !== undefined && op.type !== '') col.type = op.type;
        if (op.nullable !== undefined) col.nullable = op.nullable;
        if (loose) s.loose = true;
        break;
      }
      case 'constraint': {
        const s = touch(op.table, at);
        addConstraint(s, op.c);
        if (loose) s.loose = true;
        break;
      }
      case 'drop-constraint': {
        const s = tables.get(op.table.key);
        if (!s) break;
        const k = lower(op.name);
        const con = s.cons.get(k);
        if (con?.kind === 'pk') {
          for (const c of con.columns) {
            const col = findCol(s, c);
            if (col) col.primaryKey = false;
          }
        } else if (con?.kind === 'fk') {
          for (const c of con.columns) {
            const col = findCol(s, c);
            if (col) col.references = undefined;
          }
        } else if (con?.kind === 'unique') {
          const sig = con.columns.map(lower).join(',');
          s.indexes = s.indexes.filter(
            (ix) =>
              !(ix.name !== undefined && lower(ix.name) === k) &&
              !(ix.unique && ix.name === undefined && ix.columns.map(lower).join(',') === sig),
          );
        } else s.indexes = s.indexes.filter((ix) => !(ix.name !== undefined && lower(ix.name) === k));
        s.cons.delete(k);
        if (loose) s.loose = true;
        break;
      }
      case 'drop-primary-key': {
        const s = tables.get(op.table.key);
        if (!s) break;
        for (const c of s.cols) c.primaryKey = false;
        if (loose) s.loose = true;
        break;
      }
      case 'rename-table': {
        const s = tables.get(op.table.key);
        if (!s) break;
        tables.set(op.table.key, undefined);
        const old = s.key;
        s.key = op.to.key;
        s.title = op.to.title;
        tables.set(s.key, s);
        everyColumn((c) => {
          if (c.references?.table === old) c.references = { ...c.references, table: s.key };
        });
        if (loose) s.loose = true;
        break;
      }
      case 'drop-table': {
        if (!tables.get(op.table.key)) break;
        tables.set(op.table.key, undefined);
        // `undefined`, not `delete`: deleting keys from many objects slows every later visit.
        everyColumn((c) => {
          if (c.references?.table === op.table.key) c.references = undefined;
        });
        break;
      }
      case 'index':
        addIndex(touch(op.table, at), op.index);
        break;
      case 'drop-index': {
        const k = lower(op.name);
        const named = (ix: TableIndex): boolean => ix.name !== undefined && lower(ix.name) === k;
        onIndexTable(op.table, (s) => {
          if (!s.indexes.some(named)) return false;
          s.indexes = s.indexes.filter((ix) => !named(ix));
          s.cons.delete(k);
          return true;
        });
        break;
      }
      case 'rename-index': {
        const k = lower(op.name);
        onIndexTable(op.table, (s) => {
          const ix = s.indexes.find((i) => i.name !== undefined && lower(i.name) === k);
          if (!ix) return false;
          ix.name = op.to;
          const con = s.cons.get(k);
          if (con) {
            s.cons.delete(k);
            s.cons.set(lower(op.to), con);
          }
          return true;
        });
        break;
      }
      case 'rls':
        touch(op.table, at).rls = op.enabled;
        break;
      case 'policy': {
        const s = touch(op.table, at);
        const p: TablePolicy = { ...op.policy, path: at.path, line: at.line };
        const i = s.policies.findIndex((q) => q.name === p.name);
        if (i >= 0) s.policies[i] = p;
        else if (s.policies.length < MAX_POLICIES) s.policies.push(p);
        break;
      }
      case 'drop-policy': {
        const s = tables.get(op.table.key);
        if (s) s.policies = s.policies.filter((q) => q.name !== op.name);
        break;
      }
      case 'alter-policy': {
        const s = tables.get(op.table.key);
        const p = s?.policies.find((q) => q.name === op.name);
        if (!p) break;
        if (op.rename !== undefined) p.name = op.rename;
        if (op.roles !== undefined) p.roles = op.roles;
        if (op.using !== undefined) p.using = op.using;
        if (op.check !== undefined) p.check = op.check;
        break;
      }
    }
  }
  const left = new Map<string, State>();
  for (const [k, s] of tables) if (s) left.set(k, s);
  return left;
}

/**
 * The tables as drafts. `pg`: the steps are PostgreSQL's (a Supabase project, or row level security
 * is used), so a created table whose security was never enabled has it off.
 */
export function schemaDrafts(steps: readonly Step[], opts: { pg: boolean }): TableDraft[] {
  const tables = applySteps(steps);
  const out: TableDraft[] = [];
  for (const s of [...tables.values()].sort((a, b) => (a.key < b.key ? -1 : a.key > b.key ? 1 : 0))) {
    const columns = s.cols.map((c): TableColumn => {
      const col: TableColumn = { name: c.name, type: c.type, nullable: c.nullable, primaryKey: c.primaryKey };
      const ref = c.references;
      if (ref) {
        // `REFERENCES t` without a column means t's primary key.
        let column = ref.column;
        if (column === undefined) {
          const keys = tables.get(ref.table)?.cols.filter((x) => x.primaryKey) ?? [];
          if (keys.length === 1) column = keys[0]?.name;
        }
        col.references = column === undefined ? { table: ref.table } : { table: ref.table, column };
      }
      return col;
    });
    const rls: RlsState =
      s.rls === true ? 'enabled' : s.rls === false ? 'disabled' : s.created && opts.pg ? 'disabled' : 'unknown';
    const confidence: Confidence = !s.created ? 'unsure' : s.loose ? 'likely' : 'certain';
    out.push({
      key: s.key,
      title: s.title,
      columns,
      indexes: s.indexes,
      rls,
      policies: s.policies,
      definedIn: s.definedIn,
      mentions: s.mentions,
      models: [],
      confidence,
    });
  }
  return out;
}
