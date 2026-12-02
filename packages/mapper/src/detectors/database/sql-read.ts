// The tolerant SQL reader (docs/10 §6.3): what node-sql-parser does not read is read here from the
// tokens of one statement: the `CREATE TABLE <name> (` header and its comma-separated definitions,
// the actions of `ALTER TABLE`, indexes, row level security and policies. It understands less than
// a parser, so a table it shaped is `likely`. Every loop moves forward over a bounded token list.
import { clean, MAX_COLUMNS, tableName } from './model.ts';
import type { ColDef, Constraint, Op, PolicyDef, TableRef } from './schema.ts';
import type { Tok } from './sql-lex.ts';

export type Kind =
  | 'create-table'
  | 'alter-table'
  | 'create-index'
  | 'drop-table'
  | 'drop-index'
  | 'alter-index'
  | 'create-policy'
  | 'alter-policy'
  | 'drop-policy';

export const up = (t: Tok | undefined): string => (t?.kind === 'word' ? t.text.toUpperCase() : '');
const isPunct = (t: Tok | undefined, p: string): boolean => t?.kind === 'punct' && t.text === p;
const isName = (t: Tok | undefined): t is Tok => t?.kind === 'word' || t?.kind === 'quoted';

/** What a statement is, from its first tokens; undefined for what the map does not read (functions, triggers, `DO`, data). */
export function kindOf(toks: readonly Tok[]): Kind | undefined {
  const w = (k: number): string => up(toks[k]);
  let i = 1;
  switch (w(0)) {
    case 'CREATE':
      if (w(i) === 'OR' && w(i + 1) === 'REPLACE') i += 2;
      while (w(i) === 'GLOBAL' || w(i) === 'LOCAL' || w(i) === 'UNLOGGED') i++;
      if (w(i) === 'TEMP' || w(i) === 'TEMPORARY') return undefined;
      if (w(i) === 'TABLE') return 'create-table';
      if (w(i) === 'UNIQUE' || w(i) === 'FULLTEXT' || w(i) === 'SPATIAL') i++;
      if (w(i) === 'INDEX') return 'create-index';
      return w(i) === 'POLICY' ? 'create-policy' : undefined;
    case 'ALTER':
      return w(1) === 'TABLE'
        ? 'alter-table'
        : w(1) === 'INDEX'
          ? 'alter-index'
          : w(1) === 'POLICY'
            ? 'alter-policy'
            : undefined;
    case 'DROP':
      return w(1) === 'TABLE'
        ? 'drop-table'
        : w(1) === 'INDEX'
          ? 'drop-index'
          : w(1) === 'POLICY'
            ? 'drop-policy'
            : undefined;
  }
  return undefined;
}

// --- Pieces ---------------------------------------------------------------------------------

/** Whitespace runs as one space, at most 400 characters. */
export function squash(s: string): string {
  let out = '';
  let space = false;
  for (let i = 0; i < s.length && out.length < 400; i++) {
    if (s.charCodeAt(i) <= 32) {
      space = out.length > 0;
      continue;
    }
    if (space) out += ' ';
    space = false;
    out += s.charAt(i);
  }
  return out;
}

/** The source between two tokens, as one clipped line. */
const between = (src: string, from: Tok, to: Tok, max: number): string =>
  clean(squash(src.slice(from.end, Math.min(to.start, from.end + 2000))), max);

/** A qualified name at `i` (`a`, `a.b`, `"a"."b"`): its parts as written and the index after it. */
function qname(t: readonly Tok[], i: number, end: number): { parts: string[]; next: number } | undefined {
  const parts: string[] = [];
  let j = i;
  while (j < end && parts.length < 4) {
    const tok = t[j];
    if (!isName(tok)) break;
    parts.push(tok.text);
    j++;
    if (!isPunct(t[j], '.') || !isName(t[j + 1])) break;
    j++;
  }
  return parts.length > 0 ? { parts, next: j } : undefined;
}

function tableAt(t: readonly Tok[], i: number, end: number): { table: TableRef; next: number } | undefined {
  const n = qname(t, i, end);
  const table = n ? tableName(n.parts) : undefined;
  return n && table ? { table, next: n.next } : undefined;
}

/** The last part of a name (an index or a constraint), as the database folds it. */
function simpleName(t: readonly Tok[], i: number, end: number): { name: string; next: number } | undefined {
  const n = qname(t, i, end);
  const last = n?.parts[n.parts.length - 1];
  if (!n || last === undefined) return undefined;
  const name = clean(last);
  return name === '' ? undefined : { name, next: n.next };
}

/** The index of the `)` closing the `(` at `open` (or `end`). */
function closeOf(t: readonly Tok[], open: number, end: number): number {
  let depth = 0;
  for (let j = open; j < end; j++) {
    const tok = t[j];
    if (tok?.kind !== 'punct') continue;
    if (tok.text === '(') depth++;
    else if (tok.text === ')') {
      depth--;
      if (depth <= 0) return j;
    }
  }
  return end;
}

/** Past a parenthesized group at `j`, or `j` when none starts there. */
const skipGroup = (t: readonly Tok[], j: number, end: number): number =>
  isPunct(t[j], '(') ? Math.min(closeOf(t, j, end) + 1, end) : j;

/** The comma-separated parts of the list opening at `open`, and the index of its `)`. */
function listParts(t: readonly Tok[], open: number, end: number): { parts: Array<[number, number]>; close: number } {
  const parts: Array<[number, number]> = [];
  let depth = 0;
  let from = open + 1;
  for (let j = open; j < end; j++) {
    const tok = t[j];
    if (tok?.kind !== 'punct') continue;
    if (tok.text === '(') depth++;
    else if (tok.text === ')') {
      depth--;
      if (depth === 0) {
        if (j > from) parts.push([from, j]);
        return { parts, close: j };
      }
    } else if (tok.text === ',' && depth === 1) {
      if (j > from) parts.push([from, j]);
      from = j + 1;
    }
  }
  if (end > from) parts.push([from, end]);
  return { parts, close: end };
}

/** Parts split at the commas outside parentheses (the actions of an `ALTER TABLE`). */
function topParts(t: readonly Tok[], from: number, end: number): Array<[number, number]> {
  const parts: Array<[number, number]> = [];
  let depth = 0;
  let s = from;
  for (let j = from; j < end; j++) {
    const tok = t[j];
    if (tok?.kind !== 'punct') continue;
    if (tok.text === '(') depth++;
    else if (tok.text === ')') depth = Math.max(0, depth - 1);
    else if (tok.text === ',' && depth === 0) {
      if (j > s) parts.push([s, j]);
      s = j + 1;
    }
  }
  if (end > s) parts.push([s, end]);
  return parts;
}

/** Names in a parenthesized list: `(a, "b" DESC)`; undefined when a part is not a plain name. */
function nameList(t: readonly Tok[], open: number, end: number): { names: string[]; next: number } | undefined {
  if (!isPunct(t[open], '(')) return undefined;
  const { parts, close } = listParts(t, open, end);
  const names: string[] = [];
  for (const [s] of parts) {
    const tok = t[s];
    if (!isName(tok)) return undefined;
    names.push(clean(tok.text));
  }
  return { names, next: Math.min(close + 1, end) };
}

/** An index's elements: a column's name, or an expression's text. */
function indexElements(t: readonly Tok[], open: number, end: number, src: string): string[] {
  const { parts } = listParts(t, open, end);
  const out: string[] = [];
  for (const [s, e] of parts) {
    const first = t[s];
    const second = t[s + 1];
    if (!first) continue;
    // `name(10)` is a prefix of a column (MySQL), `lower(email)` an expression.
    if (isName(first) && (!isPunct(second, '(') || t[s + 2]?.kind === 'number')) out.push(clean(first.text));
    else {
      const last = t[e - 1] ?? first;
      out.push(clean(squash(src.slice(first.start, Math.min(last.end, first.start + 2000))), 64));
    }
  }
  return out.filter((x) => x !== '');
}

/** A type as SQL writes it, in lower case outside quotes: `varchar(20)`, `timestamp with time zone`, `text[]`. */
export function typeText(t: readonly Tok[], from: number, to: number): string {
  let out = '';
  let gap = false;
  for (let j = from; j < to && out.length < 128; j++) {
    const tok = t[j];
    if (!tok) break;
    if (tok.kind === 'punct') {
      out += tok.text;
      gap = tok.text === ')' || tok.text === ']';
      continue;
    }
    const piece =
      tok.kind === 'word'
        ? tok.text.toLowerCase()
        : tok.kind === 'quoted'
          ? `"${tok.text}"`
          : tok.kind === 'string'
            ? `'${tok.text}'`
            : tok.text;
    out += (gap ? ' ' : '') + piece;
    gap = true;
  }
  return clean(out, 64);
}

// --- Columns and constraints ----------------------------------------------------------------

/** Words that end a column's type: its constraints and options. */
const AFTER_TYPE = new Set([
  'NOT',
  'NULL',
  'PRIMARY',
  'KEY',
  'REFERENCES',
  'UNIQUE',
  'DEFAULT',
  'CHECK',
  'CONSTRAINT',
  'GENERATED',
  'AS',
  'COLLATE',
  'AUTO_INCREMENT',
  'AUTOINCREMENT',
  'IDENTITY',
  'ON',
  'COMMENT',
  'CHARSET',
  'DEFERRABLE',
  'INITIALLY',
  'VISIBLE',
  'INVISIBLE',
  'STORAGE',
  'COMPRESSION',
  'FIRST',
  'AFTER',
]);

/** Past a default's expression: one operand with its casts, calls and qualifiers. */
function skipExpr(t: readonly Tok[], j: number, end: number): number {
  let k = isPunct(t[j], '(') ? skipGroup(t, j, end) : j + 1;
  for (let n = 0; k < end && n < 64; n++) {
    if (isPunct(t[k], '::')) {
      k++;
      while (k < end && isName(t[k]) && !AFTER_TYPE.has(up(t[k]))) k++;
      k = skipGroup(t, k, end);
      while (isPunct(t[k], '[') && isPunct(t[k + 1], ']')) k += 2;
    } else if (isPunct(t[k], '(')) k = skipGroup(t, k, end);
    else if (isPunct(t[k], '.') && isName(t[k + 1])) k += 2;
    else break;
  }
  return k;
}

/** `REFERENCES t [(c, …)]` and its actions, read at the word after `REFERENCES`. */
function references(
  t: readonly Tok[],
  j: number,
  end: number,
): { table: string; columns: string[]; next: number } | undefined {
  const at = tableAt(t, j, end);
  if (!at) return undefined;
  let k = at.next;
  let columns: string[] = [];
  const list = nameList(t, k, end);
  if (list) {
    columns = list.names;
    k = list.next;
  }
  for (let n = 0; k < end && n < 16; n++) {
    const u = up(t[k]);
    if (u === 'ON' && (up(t[k + 1]) === 'DELETE' || up(t[k + 1]) === 'UPDATE')) {
      k += 2;
      const a = up(t[k]);
      k += a === 'SET' || a === 'NO' ? 2 : 1;
      k = skipGroup(t, k, end);
    } else if (u === 'MATCH') k += 2;
    else if (u === 'DEFERRABLE') k++;
    else if (u === 'NOT' && up(t[k + 1]) === 'DEFERRABLE') k += 2;
    else if (u === 'INITIALLY') k += 2;
    else break;
  }
  return { table: at.table.key, columns, next: k };
}

/** A column definition: `name type [constraints]`. */
export function columnDef(t: readonly Tok[], s: number, e: number): ColDef | undefined {
  const head = t[s];
  if (!isName(head)) return undefined;
  const name = clean(head.text);
  if (name === '') return undefined;
  let j = s + 1;
  let depth = 0;
  while (j < e) {
    const tok = t[j];
    if (tok?.kind === 'punct') {
      if (tok.text === '(') depth++;
      else if (tok.text === ')') depth--;
    } else if (depth <= 0 && tok?.kind === 'word') {
      const u = tok.text.toUpperCase();
      if (AFTER_TYPE.has(u) || (u === 'CHARACTER' && up(t[j + 1]) === 'SET')) break;
    }
    j++;
  }
  const col: ColDef = { name, type: typeText(t, s + 1, j), nullable: true, primaryKey: false, unique: false };
  while (j < e) {
    const u = up(t[j]);
    if (u === 'NOT' && up(t[j + 1]) === 'NULL') {
      col.nullable = false;
      j += 2;
    } else if (u === 'NULL') {
      col.nullable = true;
      j++;
    } else if (u === 'PRIMARY' && up(t[j + 1]) === 'KEY') {
      col.primaryKey = true;
      j += 2;
    } else if (u === 'KEY') {
      col.primaryKey = true;
      j++;
    } else if (u === 'UNIQUE') {
      col.unique = true;
      j += up(t[j + 1]) === 'KEY' ? 2 : 1;
    } else if (u === 'REFERENCES') {
      const r = references(t, j + 1, e);
      if (r) {
        const column = r.columns[0];
        col.references = column === undefined ? { table: r.table } : { table: r.table, column };
        j = r.next;
      } else j++;
    } else if (u === 'DEFAULT') j = skipExpr(t, j + 1, e);
    else if (u === 'CHECK' || u === 'AS') j = Math.max(skipGroup(t, j + 1, e), j + 1);
    else if (u === 'GENERATED') {
      // GENERATED {ALWAYS | BY DEFAULT} AS IDENTITY [(…)] is never null; GENERATED ALWAYS AS (…) is computed.
      let k = j + 1;
      while (k < e && k < j + 4 && up(t[k]) !== 'AS') k++;
      if (up(t[k + 1]) === 'IDENTITY') {
        col.nullable = false;
        k += 2;
      } else k++;
      j = Math.max(skipGroup(t, k, e), k);
    } else if (u === 'ON' && up(t[j + 1]) === 'UPDATE') j = skipExpr(t, j + 2, e);
    else if (u === 'COLLATE' || u === 'COMMENT' || u === 'CHARSET' || u === 'CONSTRAINT') j += 2;
    else if (u === 'CHARACTER') j += 3;
    else j++;
  }
  return col;
}

const named = (name: string | undefined): { name?: string } => (name === undefined ? {} : { name });

/**
 * A table constraint or index of a definition list: `[CONSTRAINT n] PRIMARY KEY (…)`, `UNIQUE`,
 * `FOREIGN KEY … REFERENCES`, MySQL `KEY`/`INDEX`; `'skip'` for a check or a `LIKE`; undefined
 * when the part is a column.
 */
export function tableConstraint(t: readonly Tok[], s: number, e: number): Constraint | 'skip' | undefined {
  let j = s;
  let name: string | undefined;
  if (up(t[j]) === 'CONSTRAINT') {
    const n = t[j + 1];
    if (isName(n)) name = clean(n.text) || undefined;
    j += 2;
  }
  const u = up(t[j]);
  if (u === 'PRIMARY' && up(t[j + 1]) === 'KEY') {
    j += 2;
    if (up(t[j]) === 'USING') j += 2;
    const list = nameList(t, j, e);
    return list ? { kind: 'pk', ...named(name), columns: list.names } : 'skip';
  }
  if (u === 'FOREIGN' && up(t[j + 1]) === 'KEY') {
    j += 2;
    if (isName(t[j]) && isPunct(t[j + 1], '(')) j++;
    const list = nameList(t, j, e);
    if (!list || up(t[list.next]) !== 'REFERENCES') return 'skip';
    const r = references(t, list.next + 1, e);
    return r ? { kind: 'fk', ...named(name), columns: list.names, table: r.table, refColumns: r.columns } : 'skip';
  }
  if (u === 'CHECK' || u === 'EXCLUDE' || u === 'LIKE' || u === 'PERIOD') return 'skip';
  const unique = u === 'UNIQUE';
  const index = u === 'KEY' || u === 'INDEX' || u === 'FULLTEXT' || u === 'SPATIAL';
  if (!unique && !index) return name === undefined ? undefined : 'skip';
  let k = j + 1;
  if (up(t[k]) === 'KEY' || up(t[k]) === 'INDEX') k++;
  if (up(t[k]) === 'NULLS') k += up(t[k + 1]) === 'NOT' ? 3 : 2;
  let ixName = name;
  if (isName(t[k]) && isPunct(t[k + 1], '(')) {
    ixName = clean(t[k]?.text ?? '') || ixName;
    k++;
  }
  if (up(t[k]) === 'USING') k += 2;
  const list = nameList(t, k, e);
  // `key text`, `index int`: a column whose name is such a word (UNIQUE is reserved).
  if (!list) return unique ? 'skip' : undefined;
  return unique
    ? { kind: 'unique', ...named(ixName), columns: list.names }
    : { kind: 'index', ...named(ixName), columns: list.names };
}

// --- Statements -----------------------------------------------------------------------------

function createTable(t: readonly Tok[]): Op[] {
  const end = t.length;
  let j = 1;
  while (j < end && up(t[j]) !== 'TABLE' && j < 6) j++;
  j++;
  let ifNotExists = false;
  if (up(t[j]) === 'IF' && up(t[j + 1]) === 'NOT' && up(t[j + 2]) === 'EXISTS') {
    ifNotExists = true;
    j += 3;
  }
  const at = tableAt(t, j, end);
  if (!at) return [];
  const columns: ColDef[] = [];
  const constraints: Constraint[] = [];
  const seen = new Set<string>();
  // `AS SELECT`, `PARTITION OF`, `OF type`: the table exists, its columns are not written here.
  if (isPunct(t[at.next], '(')) {
    for (const [s, e] of listParts(t, at.next, end).parts) {
      if (columns.length >= MAX_COLUMNS) break;
      const c = tableConstraint(t, s, e);
      if (c === 'skip') continue;
      if (c) {
        if (constraints.length < MAX_COLUMNS) constraints.push(c);
        continue;
      }
      const col = columnDef(t, s, e);
      if (!col || seen.has(col.name.toLowerCase())) continue;
      seen.add(col.name.toLowerCase());
      columns.push(col);
    }
  }
  return [{ k: 'create', table: at.table, columns, constraints, ifNotExists }];
}

/** `IF EXISTS` / `IF NOT EXISTS` at `j`: the index after it. */
function skipIf(t: readonly Tok[], j: number): number {
  if (up(t[j]) !== 'IF') return j;
  if (up(t[j + 1]) === 'EXISTS') return j + 2;
  return up(t[j + 1]) === 'NOT' && up(t[j + 2]) === 'EXISTS' ? j + 3 : j;
}

function alterAction(table: TableRef, t: readonly Tok[], s: number, e: number): Op[] {
  const u0 = up(t[s]);
  let j = s + 1;
  const u = up(t[j]);
  switch (u0) {
    case 'ADD': {
      if (u === 'COLUMN') j++;
      else {
        const c = tableConstraint(t, j, e);
        if (c === 'skip') return [];
        if (c) return [{ k: 'constraint', table, c }];
      }
      const col = columnDef(t, skipIf(t, j), e);
      return col ? [{ k: 'add-column', table, column: col }] : [];
    }
    case 'DROP': {
      if (u === 'CONSTRAINT' || (u === 'FOREIGN' && up(t[j + 1]) === 'KEY')) {
        const n = simpleName(t, skipIf(t, j + (u === 'FOREIGN' ? 2 : 1)), e);
        return n ? [{ k: 'drop-constraint', table, name: n.name }] : [];
      }
      if (u === 'PRIMARY' && up(t[j + 1]) === 'KEY') return [{ k: 'drop-primary-key', table }];
      if (u === 'INDEX' || u === 'KEY') {
        const n = simpleName(t, skipIf(t, j + 1), e);
        return n ? [{ k: 'drop-index', name: n.name, table }] : [];
      }
      if (u === 'CHECK' || u === 'DEFAULT') return [];
      if (u === 'COLUMN') j++;
      const n = simpleName(t, skipIf(t, j), e);
      return n ? [{ k: 'drop-column', table, column: n.name }] : [];
    }
    case 'RENAME': {
      if (u === 'TO' || u === 'AS') {
        const to = tableAt(t, j + 1, e);
        return to ? [{ k: 'rename-table', table, to: to.table }] : [];
      }
      if (u === 'INDEX' || u === 'KEY') {
        const from = simpleName(t, j + 1, e);
        const to = from && up(t[from.next]) === 'TO' ? simpleName(t, from.next + 1, e) : undefined;
        return from && to ? [{ k: 'rename-index', name: from.name, to: to.name, table }] : [];
      }
      if (u === 'CONSTRAINT') return [];
      if (u === 'COLUMN') j++;
      const from = simpleName(t, j, e);
      const to = from && up(t[from.next]) === 'TO' ? simpleName(t, from.next + 1, e) : undefined;
      return from && to ? [{ k: 'rename-column', table, from: from.name, to: to.name }] : [];
    }
    case 'ALTER': {
      if (u === 'COLUMN') j++;
      const n = simpleName(t, j, e);
      if (!n) return [];
      let k = n.next;
      const v = up(t[k]);
      if (v === 'TYPE' || (v === 'SET' && up(t[k + 1]) === 'DATA' && up(t[k + 2]) === 'TYPE')) {
        k += v === 'TYPE' ? 1 : 3;
        let stop = k;
        while (stop < e && up(t[stop]) !== 'USING' && up(t[stop]) !== 'COLLATE') stop++;
        return [{ k: 'alter-column', table, column: n.name, type: typeText(t, k, stop) }];
      }
      if (v === 'SET' && up(t[k + 1]) === 'NOT' && up(t[k + 2]) === 'NULL')
        return [{ k: 'alter-column', table, column: n.name, nullable: false }];
      if (v === 'DROP' && up(t[k + 1]) === 'NOT' && up(t[k + 2]) === 'NULL')
        return [{ k: 'alter-column', table, column: n.name, nullable: true }];
      return [];
    }
    case 'MODIFY':
    case 'CHANGE': {
      if (u === 'COLUMN') j++;
      if (u0 === 'MODIFY') {
        const col = columnDef(t, j, e);
        return col ? [{ k: 'replace-column', table, from: col.name, column: col }] : [];
      }
      const from = simpleName(t, j, e);
      const col = from ? columnDef(t, from.next, e) : undefined;
      return from && col ? [{ k: 'replace-column', table, from: from.name, column: col }] : [];
    }
    case 'ENABLE':
    case 'DISABLE':
      return u === 'ROW' && up(t[j + 1]) === 'LEVEL' && up(t[j + 2]) === 'SECURITY'
        ? [{ k: 'rls', table, enabled: u0 === 'ENABLE' }]
        : [];
  }
  return [];
}

function alterTable(t: readonly Tok[]): Op[] {
  let j = skipIf(t, 2);
  if (up(t[j]) === 'ONLY') j++;
  const at = tableAt(t, j, t.length);
  if (!at) return [];
  j = at.next;
  if (isPunct(t[j], '*')) j++;
  return topParts(t, j, t.length).flatMap(([s, e]) => alterAction(at.table, t, s, e));
}

function createIndex(t: readonly Tok[], src: string): Op[] {
  const end = t.length;
  let j = 1;
  const unique = up(t[j]) === 'UNIQUE';
  if (unique || up(t[j]) === 'FULLTEXT' || up(t[j]) === 'SPATIAL') j++;
  j++;
  if (up(t[j]) === 'CONCURRENTLY') j++;
  j = skipIf(t, j);
  let name: string | undefined;
  if (up(t[j]) !== 'ON') {
    const n = simpleName(t, j, end);
    if (!n) return [];
    name = n.name;
    j = n.next;
  }
  if (up(t[j]) !== 'ON') return [];
  j++;
  if (up(t[j]) === 'ONLY') j++;
  const at = tableAt(t, j, end);
  if (!at) return [];
  j = at.next;
  if (up(t[j]) === 'USING') j += 2;
  if (!isPunct(t[j], '(')) return [];
  const columns = indexElements(t, j, end, src);
  return [{ k: 'index', table: at.table, index: { ...named(name), columns, unique } }];
}

function dropTable(t: readonly Tok[]): Op[] {
  const ops: Op[] = [];
  let j = skipIf(t, 2);
  for (let n = 0; j < t.length && n < 256; n++) {
    const at = tableAt(t, j, t.length);
    if (!at) break;
    ops.push({ k: 'drop-table', table: at.table });
    j = at.next;
    if (!isPunct(t[j], ',')) break;
    j++;
  }
  return ops;
}

function dropIndex(t: readonly Tok[]): Op[] {
  let j = 2;
  if (up(t[j]) === 'CONCURRENTLY') j++;
  j = skipIf(t, j);
  const names: string[] = [];
  for (let n = 0; j < t.length && n < 256; n++) {
    const name = simpleName(t, j, t.length);
    if (!name) break;
    names.push(name.name);
    j = name.next;
    if (!isPunct(t[j], ',')) break;
    j++;
  }
  const on = up(t[j]) === 'ON' ? tableAt(t, j + 1, t.length) : undefined;
  return names.map((name): Op => (on ? { k: 'drop-index', name, table: on.table } : { k: 'drop-index', name }));
}

function alterIndex(t: readonly Tok[]): Op[] {
  const from = simpleName(t, skipIf(t, 2), t.length);
  if (!from || up(t[from.next]) !== 'RENAME' || up(t[from.next + 1]) !== 'TO') return [];
  const to = simpleName(t, from.next + 2, t.length);
  return to ? [{ k: 'rename-index', name: from.name, to: to.name }] : [];
}

/** A policy's name as PostgreSQL keeps it: folded to lower case unless quoted. */
function policyName(tok: Tok | undefined): string | undefined {
  if (!isName(tok)) return undefined;
  const name = clean(tok.kind === 'word' ? tok.text.toLowerCase() : tok.text);
  return name === '' ? undefined : name;
}

/** `TO a, b`, `USING (…)`, `WITH CHECK (…)` from `j` on. */
function policyParts(t: readonly Tok[], j: number, src: string, p: Partial<PolicyDef>): void {
  const end = t.length;
  while (j < end) {
    const u = up(t[j]);
    if (u === 'AS') {
      if (up(t[j + 1]) === 'RESTRICTIVE') p.restrictive = true;
      j += 2;
    } else if (u === 'FOR') {
      p.command = up(t[j + 1]) || 'ALL';
      j += 2;
    } else if (u === 'TO') {
      const roles: string[] = [];
      j++;
      while (j < end && roles.length < 32) {
        const r = t[j];
        if (!isName(r) || up(r) === 'USING' || up(r) === 'WITH') break;
        roles.push(clean(r.kind === 'word' ? r.text.toLowerCase() : r.text));
        j++;
        if (!isPunct(t[j], ',')) break;
        j++;
      }
      p.roles = roles.filter((r) => r !== '');
    } else if (u === 'USING' || (u === 'WITH' && up(t[j + 1]) === 'CHECK')) {
      const open = j + (u === 'USING' ? 1 : 2);
      const openTok = t[open];
      if (!openTok || !isPunct(openTok, '(')) {
        j = open;
        continue;
      }
      const close = closeOf(t, open, end);
      const closeTok = t[close] ?? t[end - 1] ?? openTok;
      const text = between(src, openTok, closeTok, 160);
      if (u === 'USING') p.using = text;
      else p.check = text;
      j = close + 1;
    } else j++;
  }
}

function createPolicy(t: readonly Tok[], src: string): Op[] {
  const name = policyName(t[2]);
  if (!name || up(t[3]) !== 'ON') return [];
  const at = tableAt(t, 4, t.length);
  if (!at) return [];
  const p: Partial<PolicyDef> = {};
  policyParts(t, at.next, src, p);
  const policy: PolicyDef = { name, command: p.command ?? 'ALL', roles: p.roles ?? [] };
  if (p.using !== undefined) policy.using = p.using;
  if (p.check !== undefined) policy.check = p.check;
  if (p.restrictive) policy.restrictive = true;
  return [{ k: 'policy', table: at.table, policy }];
}

function dropPolicy(t: readonly Tok[]): Op[] {
  const j = skipIf(t, 2);
  const name = policyName(t[j]);
  if (!name || up(t[j + 1]) !== 'ON') return [];
  const at = tableAt(t, j + 2, t.length);
  return at ? [{ k: 'drop-policy', table: at.table, name }] : [];
}

function alterPolicy(t: readonly Tok[], src: string): Op[] {
  const name = policyName(t[2]);
  if (!name || up(t[3]) !== 'ON') return [];
  const at = tableAt(t, 4, t.length);
  if (!at) return [];
  if (up(t[at.next]) === 'RENAME' && up(t[at.next + 1]) === 'TO') {
    const to = policyName(t[at.next + 2]);
    return to ? [{ k: 'alter-policy', table: at.table, name, rename: to }] : [];
  }
  const p: Partial<PolicyDef> = {};
  policyParts(t, at.next, src, p);
  const op: Extract<Op, { k: 'alter-policy' }> = { k: 'alter-policy', table: at.table, name };
  if (p.roles) op.roles = p.roles;
  if (p.using !== undefined) op.using = p.using;
  if (p.check !== undefined) op.check = p.check;
  return [op];
}

/** What one statement does, read from its tokens. `src` is the text the tokens' offsets point into. */
export function readStatement(kind: Kind, t: readonly Tok[], src: string): Op[] {
  switch (kind) {
    case 'create-table':
      return createTable(t);
    case 'alter-table':
      return alterTable(t);
    case 'create-index':
      return createIndex(t, src);
    case 'drop-table':
      return dropTable(t);
    case 'drop-index':
      return dropIndex(t);
    case 'alter-index':
      return alterIndex(t);
    case 'create-policy':
      return createPolicy(t, src);
    case 'alter-policy':
      return alterPolicy(t, src);
    case 'drop-policy':
      return dropPolicy(t);
  }
}
