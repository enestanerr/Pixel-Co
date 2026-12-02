// The tables a SQL statement written in code reads and writes (docs/10 §6.2): `SELECT … FROM t`
// and `JOIN t` read; `INSERT INTO t`, `UPDATE t` and `DELETE FROM t` write. Read from the tokens of
// sql-lex.ts in one forward pass, so a string of any shape costs what its length does. Common table
// expressions (`WITH x AS (…)`), subqueries and set-returning functions (`FROM unnest(…)`) are not
// tables; a name built in at run time (`${table}`, `{table}`) is not read.
import { tableName } from './model.ts';
import { splitStatements, type Tok } from './sql-lex.ts';
import { up } from './sql-read.ts';

export interface SqlTable {
  /** Lower case, `public.` dropped: the key of the table node's id. */
  key: string;
  kind: 'reads' | 'writes';
}

/** Characters of one string read as SQL. */
export const MAX_SQL = 8192;
/** Tables one string names at most. */
const MAX_TABLES = 64;

/** The words a statement in code starts with. */
const VERBS = new Set(['SELECT', 'WITH', 'INSERT', 'UPDATE', 'DELETE', 'REPLACE', 'MERGE', 'TRUNCATE', 'UPSERT']);

/** Words that end a table list or follow a table's name: never a table, never an alias. */
const STOP = new Set([
  'WHERE',
  'JOIN',
  'INNER',
  'LEFT',
  'RIGHT',
  'FULL',
  'CROSS',
  'NATURAL',
  'OUTER',
  'ON',
  'USING',
  'GROUP',
  'ORDER',
  'HAVING',
  'LIMIT',
  'OFFSET',
  'FETCH',
  'FOR',
  'WINDOW',
  'UNION',
  'EXCEPT',
  'INTERSECT',
  'RETURNING',
  'SET',
  'VALUES',
  'SELECT',
  'DEFAULT',
  'AS',
  'WHEN',
  'THEN',
  'ELSE',
  'END',
  'AND',
  'OR',
  'NOT',
  'IN',
  'IS',
  'LATERAL',
  'ONLY',
  'TABLESAMPLE',
  'WITH',
  'PARTITION',
  'USE',
  'FORCE',
  'IGNORE',
  'INTO',
  'OVERRIDING',
  'DO',
  'QUERY',
]);

/** Calls whose parentheses hold a `FROM` that is not a table: `EXTRACT(year FROM d)`. */
const FROM_INSIDE = new Set(['EXTRACT', 'SUBSTRING', 'TRIM', 'POSITION', 'OVERLAY']);

/** Whether `text` reads as a SQL statement: its first word is a statement verb followed by a space. */
export function looksLikeSql(text: string): boolean {
  let i = 0;
  const n = Math.min(text.length, 256);
  while (i < n) {
    const c = text.charCodeAt(i);
    if (c === 32 || c === 9 || c === 10 || c === 13 || c === 40) i++;
    else break;
  }
  let j = i;
  while (j < n && j - i < 9) {
    const c = text.charCodeAt(j) | 0x20;
    if (c < 97 || c > 122) break;
    j++;
  }
  if (j === i || j >= text.length) return false;
  const next = text.charCodeAt(j);
  if (next !== 32 && next !== 9 && next !== 10 && next !== 13 && next !== 40 && next !== 42) return false;
  return VERBS.has(text.slice(i, j).toUpperCase());
}

const isName = (t: Tok | undefined): t is Tok =>
  t !== undefined && (t.kind === 'quoted' || (t.kind === 'word' && !t.text.startsWith('$')));
const isPunct = (t: Tok | undefined, p: string): boolean => t?.kind === 'punct' && t.text === p;

/** The tables `sql` reads and writes, in the order they come; a table both read and written is listed for each. */
export function sqlTables(sql: string): SqlTable[] {
  const text = sql.length > MAX_SQL ? sql.slice(0, MAX_SQL) : sql;
  const out: SqlTable[] = [];
  const seen = new Set<string>();
  const add = (parts: string[], kind: SqlTable['kind'], ctes: ReadonlySet<string>) => {
    if (parts.length === 1 && ctes.has((parts[0] ?? '').toLowerCase())) return;
    const name = tableName(parts);
    if (!name || out.length >= MAX_TABLES) return;
    const key = `${kind}\u0000${name.key}`;
    if (seen.has(key)) return;
    seen.add(key);
    out.push({ key: name.key, kind });
  };
  for (const s of splitStatements(text, { backslashEscapes: true, keep: () => true })) {
    readStatement(s.toks, add);
    if (out.length >= MAX_TABLES) break;
  }
  return out;
}

type Add = (parts: string[], kind: SqlTable['kind'], ctes: ReadonlySet<string>) => void;

/** Skips a parenthesized group starting at `i` (a `(`): the index after its `)`. */
function skipGroup(t: readonly Tok[], i: number): number {
  let depth = 0;
  let k = i;
  for (; k < t.length; k++) {
    if (isPunct(t[k], '(')) depth++;
    else if (isPunct(t[k], ')')) {
      depth--;
      if (depth <= 0) return k + 1;
    }
  }
  return k;
}

/**
 * A table's name at `i`: its parts and the index after it, or undefined when `i` holds no name.
 * After `FROM` and `JOIN` a name followed by `(` is a function; after `INTO` the `(` opens the columns.
 */
function nameAt(t: readonly Tok[], i: number, columns = false): { parts: string[]; next: number } | undefined {
  let k = i;
  while (k < t.length && (up(t[k]) === 'ONLY' || up(t[k]) === 'LATERAL')) k++;
  const first = t[k];
  if (!isName(first) || (first.kind === 'word' && STOP.has(up(first)))) return undefined;
  const parts = [first.text];
  k++;
  while (parts.length < 4 && isPunct(t[k], '.') && isName(t[k + 1])) {
    parts.push(t[k + 1]?.text ?? '');
    k += 2;
  }
  // `FROM unnest(…)`, `FROM generate_series(…)`: a function, not a table.
  if (!columns && isPunct(t[k], '(')) return undefined;
  return { parts, next: k };
}

/** Past an alias after a table's name: `AS u`, `u`. */
function skipAlias(t: readonly Tok[], i: number): number {
  let k = i;
  if (up(t[k]) === 'AS') k++;
  const a = t[k];
  if (isName(a) && !(a.kind === 'word' && STOP.has(up(a)))) k++;
  return k;
}

function readStatement(t: readonly Tok[], add: Add): void {
  let i = 0;
  while (isPunct(t[i], '(')) i++;
  let verb = up(t[i]);
  if (!VERBS.has(verb)) return;
  // `WITH a AS (…), b (x) AS (…) <main statement>`: the names of the expressions, then the main verb.
  const ctes = new Set<string>();
  let main = i;
  if (verb === 'WITH') {
    let k = i + 1;
    if (up(t[k]) === 'RECURSIVE') k++;
    for (let guard = 0; guard < 256 && k < t.length; guard++) {
      const name = t[k];
      if (!isName(name)) break;
      ctes.add(name.text.toLowerCase());
      k++;
      if (isPunct(t[k], '(')) k = skipGroup(t, k);
      if (up(t[k]) !== 'AS') break;
      k++;
      if (up(t[k]) === 'NOT') k++;
      if (up(t[k]) === 'MATERIALIZED') k++;
      if (!isPunct(t[k], '(')) break;
      k = skipGroup(t, k);
      if (!isPunct(t[k], ',')) break;
      k++;
    }
    main = k;
    verb = up(t[k]);
  }
  // The statement's target: written.
  if (verb === 'INSERT' || verb === 'REPLACE' || verb === 'MERGE' || verb === 'UPSERT') {
    let k = main + 1;
    while (k < t.length && k < main + 6 && up(t[k]) !== 'INTO') k++;
    const target = up(t[k]) === 'INTO' ? nameAt(t, k + 1, true) : undefined;
    if (target) add(target.parts, 'writes', ctes);
  } else if (verb === 'UPDATE') {
    let k = main + 1;
    while (k < main + 4 && (up(t[k]) === 'LOW_PRIORITY' || up(t[k]) === 'IGNORE' || up(t[k]) === 'OR')) k++;
    if (up(t[k]) === 'ROLLBACK' || up(t[k]) === 'ABORT' || up(t[k]) === 'REPLACE' || up(t[k]) === 'FAIL') k++;
    const target = nameAt(t, k);
    if (target) add(target.parts, 'writes', ctes);
  } else if (verb === 'TRUNCATE') {
    let k = main + 1;
    if (up(t[k]) === 'TABLE') k++;
    const target = nameAt(t, k);
    if (target) add(target.parts, 'writes', ctes);
  }
  // Every other table it names: read; the first `FROM` of a `DELETE` is its target.
  const calls: string[] = [];
  let deleteTarget = verb === 'DELETE';
  let prev = '';
  for (let k = 0; k < t.length; k++) {
    const tok = t[k];
    if (!tok) break;
    if (tok.kind === 'punct') {
      if (tok.text === '(') calls.push(prev);
      else if (tok.text === ')') calls.pop();
      prev = '';
      continue;
    }
    const word = up(tok);
    if (word === 'FROM') {
      const inside = calls.length > 0 && FROM_INSIDE.has(calls[calls.length - 1] ?? '');
      if (prev === 'DISTINCT' || inside) {
        prev = word;
        continue;
      }
      const kind = deleteTarget && calls.length === 0 && k > main ? 'writes' : 'reads';
      if (kind === 'writes') deleteTarget = false;
      let at = k + 1;
      for (let guard = 0; guard < 64; guard++) {
        const ref = nameAt(t, at);
        if (!ref) break;
        add(ref.parts, kind, ctes);
        at = skipAlias(t, ref.next);
        if (!isPunct(t[at], ',') || kind === 'writes') break;
        at++;
      }
    } else if (word === 'JOIN' || (word === 'USING' && (verb === 'DELETE' || verb === 'MERGE'))) {
      const ref = nameAt(t, k + 1);
      if (ref) add(ref.parts, 'reads', ctes);
    }
    prev = word;
  }
}
