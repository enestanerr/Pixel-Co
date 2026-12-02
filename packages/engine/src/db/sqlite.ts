// The database lens's reader (decision 0043 §7, decision 0044): the project's SQLite files, opened so
// that nothing in the project changes and none of the project's own SQL runs. A file is opened only
// through its real path inside the root (never through a link, soft or hard), only if it starts as a
// SQLite file does, and only read-only and immutable: SQLite then takes no lock and leaves no `-wal`
// or `-shm` file beside it, and refuses every write. An authorizer lets the connection run only the
// lens's own statements: a count, a page of a table's columns and four functions; a view, a recursive
// query, any other function, ATTACH and every other pragma are refused. A view is the project's own
// query, so its rows are never read: it could run for ever. Table names come from the file's own
// schema and are quoted; a name the person sends is only ever matched against that list. Every text
// cell is cut in SQLite, goes through the secret filter, loses its control characters and is cut
// again; a column whose name reads like a secret, and the text in a table that reads like a store of
// secrets, is never read out at all.
import { promises as fs } from 'node:fs';
import { constants, DatabaseSync, type StatementSync } from 'node:sqlite';
import { pathToFileURL } from 'node:url';
import {
  DB_CELL_MAX,
  DB_FILES_MAX,
  DB_MAX_BYTES,
  DB_TABLES_MAX,
  type DbCell,
  type DbColumn,
  type DbFile,
  type DbRows,
  type DbTable,
  redact,
  withoutControls,
} from '@seyir/core';
import { cleanRel } from '../map/paths.ts';
import { deeperThan, headOf, hiddenOnTheWay, realFileUnder, walkProject } from '../map/project-files.ts';

/** The names SQLite files go by. */
export const SQLITE_FILE = /\.(sqlite3?|db3?|s3db|sl3)$/i;

/** How deep and how wide the search goes before it stops and says so. */
export const SEARCH_DEPTH = 6;
export const SEARCH_ENTRIES = 20_000;

/** The first 16 bytes of every SQLite 3 file. */
const MAGIC = Buffer.from('SQLite format 3\0', 'latin1');

/** Characters of a text cell read out of SQLite before the filter; the filter's work stays bounded. */
const FILTER_WINDOW = 16 * 1024;

/** A column whose name reads like a secret: its values are never read (decision 0044). */
export const SECRET_COLUMN =
  /(pass(word|wd|phrase)?|pwd|secret|token|api_?key|access_?key|private_?key|auth_?key|credential|salt|hash|otp|signing|session_?(key|id|data)|cookie|jwt|bearer)/i;

/**
 * A table whose name reads like a store of secrets (sessions, tokens, keys, cookies): its columns
 * hold their secret under plain names (`id`, `key`, `value`, `data`), so only its numbers are shown.
 */
export const SECRET_TABLE = /(session|token|api_?key|auth_?key|credential|secret|passw|cookie|oauth|keychain|vault)/i;

/**
 * A database file whose name reads like a store of secrets: a browser profile's cookies, keys,
 * certificates and saved sign-ins, a cloud tool's credentials. Never listed, never opened.
 */
export const SECRET_DB_FILE =
  /(secret|credential|token|cookie|passw|signons|formhistory|keychain|wallet|^key\d\.db$|^cert\d\.db$|^logins?\.)/i;

export type DbRefusal =
  | { refused: 'outside-project'; reason: 'path' | 'link' }
  | { refused: 'file-hidden'; reason: 'sensitive' | 'large' | 'view' }
  | { refused: 'not-found'; reason: 'path' | 'database' | 'table' };

/** A name shown as it is: no control or direction characters in it, and nothing the filter hides. */
const plainName = (name: string): boolean => withoutControls(name) === name && redact(name).hits.length === 0;

/** A database file that may be listed and opened, by its path from the root. */
const listable = (rel: string): boolean => plainName(rel) && !SECRET_DB_FILE.test(rel.slice(rel.lastIndexOf('/') + 1));

async function startsAsSqlite(abs: string): Promise<boolean> {
  return (await headOf(abs, MAGIC.length)).equals(MAGIC);
}

/**
 * The SQLite files under `root`, in path order: by name and by their first bytes, outside the private
 * paths, the folders above and the files named like stores of secrets, never through a link. At most
 * `DB_FILES_MAX`; `truncated` when there were more or the search stopped at its bounds.
 */
export async function findSqliteFiles(
  root: string,
  excluded: readonly string[],
): Promise<{ files: DbFile[]; truncated?: true }> {
  const files: DbFile[] = [];
  const { stopped } = await walkProject(
    root,
    excluded,
    { depth: SEARCH_DEPTH, entries: SEARCH_ENTRIES },
    async (rel, abs) => {
      if (!SQLITE_FILE.test(rel) || !listable(rel) || !(await startsAsSqlite(abs))) return undefined;
      if (files.length >= DB_FILES_MAX) return 'stop';
      const st = await fs.stat(abs).catch(() => undefined);
      if (st) files.push({ path: rel, bytes: st.size });
      return undefined;
    },
  );
  files.sort((a, b) => (a.path < b.path ? -1 : a.path > b.path ? 1 : 0));
  return stopped ? { files, truncated: true } : { files };
}

/**
 * The real path of the SQLite file at `rel` under `root`, or why it is not opened: a path that is
 * not clean or leads out of the root, a link on the way or a second name of the same file, one the
 * search would not reach (a private or excluded part, a folder it does not enter, too deep), one named
 * like a store of secrets, a file too large, or one that is not a SQLite file.
 */
export async function guardSqlite(
  root: string,
  rel: string,
  excluded: readonly string[],
): Promise<{ real: string } | DbRefusal> {
  const clean = cleanRel(rel);
  if (clean === undefined) return { refused: 'outside-project', reason: 'path' };
  if (!SQLITE_FILE.test(clean)) return { refused: 'not-found', reason: 'database' };
  if (hiddenOnTheWay(clean, excluded) || !listable(clean)) return { refused: 'file-hidden', reason: 'sensitive' };
  if (deeperThan(clean, SEARCH_DEPTH)) return { refused: 'not-found', reason: 'path' };
  const file = await realFileUnder(root, clean, DB_MAX_BYTES);
  if ('refused' in file) return file;
  if (!(await startsAsSqlite(file.real))) return { refused: 'not-found', reason: 'database' };
  return { real: file.real };
}

/** The functions the lens's own statements call; every other one is refused. */
const FUNCTIONS = new Set(['count', 'typeof', 'length', 'substr']);
/** The pragmas the lens reads the schema with; every other one is refused. */
const PRAGMAS = new Set(['table_list', 'table_info']);

/**
 * What the connection may do: select, read, call the four functions and read the schema. A column
 * named like a secret reads as NULL wherever it is asked for. Everything else (a recursive query,
 * ATTACH, a write, another pragma or function) is refused.
 */
export function authorize(action: number, arg1: string | null, arg2: string | null): number {
  if (action === constants.SQLITE_SELECT) return constants.SQLITE_OK;
  if (action === constants.SQLITE_READ)
    return arg2 && SECRET_COLUMN.test(arg2) ? constants.SQLITE_IGNORE : constants.SQLITE_OK;
  if (action === constants.SQLITE_FUNCTION)
    return arg2 && FUNCTIONS.has(arg2.toLowerCase()) ? constants.SQLITE_OK : constants.SQLITE_DENY;
  if (action === constants.SQLITE_PRAGMA)
    return arg1 && PRAGMAS.has(arg1.toLowerCase()) ? constants.SQLITE_OK : constants.SQLITE_DENY;
  return constants.SQLITE_DENY;
}

/**
 * Opens a SQLite file read-only and immutable (`?immutable=1`): no lock, no journal, nothing written
 * beside it, every write refused. `query_only` refuses writes once more inside SQLite itself, and the
 * authorizer lets only the lens's own statements run. A Node without the authorizer (before 24.10)
 * does not open the file at all.
 */
export function openReadOnly(real: string): DatabaseSync {
  const url = pathToFileURL(real);
  url.searchParams.set('immutable', '1');
  const db = new DatabaseSync(url, { readOnly: true, timeout: 1000, allowExtension: false });
  try {
    if (typeof db.setAuthorizer !== 'function') throw new Error('no authorizer');
    db.exec('PRAGMA query_only = ON');
    db.setAuthorizer(authorize);
    return db;
  } catch (e) {
    db.close();
    throw e;
  }
}

/** A name as SQLite reads it in a statement: in double quotes, its own quotes doubled. */
export const quoteName = (name: string): string => `"${name.replaceAll('"', '""')}"`;

const text = (v: unknown): string => (typeof v === 'string' ? v : '');

/** A declared type whose values SQLite keeps as numbers (integer or real affinity). */
export function numericType(type: string): boolean {
  const t = type.toUpperCase();
  if (t.includes('INT')) return true;
  if (/CHAR|CLOB|TEXT|BLOB/.test(t) || t === '') return false;
  return /REAL|FLOA|DOUB/.test(t);
}

/** A name as the page shows it: filtered for secrets and without control characters. */
const shown = (name: string): string => withoutControls(redact(name).text);

/**
 * A table's columns as SQLite lists them, generated columns aside (they are worked out, never read).
 * A column is hidden when its name reads like a secret or the filter touches it, and, in a table that
 * reads like a store of secrets, when it does not hold numbers.
 */
function columnsOf(db: DatabaseSync, name: string): { shownAs: DbColumn[]; names: string[] } {
  const secretTable = SECRET_TABLE.test(name);
  const rows = db.prepare(`PRAGMA table_info(${quoteName(name)})`).all();
  const names = rows.map((r) => text(r.name));
  const shownAs = rows.map((r, i) => {
    const col = names[i] ?? '';
    const type = text(r.type);
    return {
      name: shown(col),
      type: shown(type),
      pk: Number(r.pk) > 0,
      notNull: Number(r.notnull) === 1,
      hidden: SECRET_COLUMN.test(col) || !plainName(col) || (secretTable && !numericType(type)),
    };
  });
  return { shownAs, names };
}

interface Listed {
  name: string;
  kind: 'table' | 'view';
}

/**
 * The file's tables and views by name, from the schema SQLite parsed (a virtual table and its shadow
 * tables, SQLite's own tables and a name that would not show as it is are left out).
 */
function listOf(db: DatabaseSync): Listed[] {
  const out: Listed[] = [];
  for (const r of db.prepare('PRAGMA main.table_list').all()) {
    const name = text(r.name);
    const kind = r.type === 'table' ? 'table' : r.type === 'view' ? 'view' : undefined;
    if (!kind || name === '' || name.toLowerCase().startsWith('sqlite_') || !plainName(name)) continue;
    out.push({ name, kind });
  }
  return out.sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));
}

function countOf(db: DatabaseSync, name: string): number | undefined {
  try {
    const n = db.prepare(`SELECT count(*) AS n FROM ${quoteName(name)}`).get()?.n;
    return typeof n === 'number' || typeof n === 'bigint' ? Number(n) : undefined;
  } catch {
    return undefined;
  }
}

/** A file's tables and views with their columns; tables with their row counts (a view is not run). */
export function sqliteTables(
  real: string,
): { tables: DbTable[]; truncated?: true } | { refused: 'not-found'; reason: 'database' } {
  let db: DatabaseSync | undefined;
  try {
    db = openReadOnly(real);
    const all = listOf(db);
    const tables = all.slice(0, DB_TABLES_MAX).map((t): DbTable => {
      const { shownAs } = columnsOf(db as DatabaseSync, t.name);
      const rows = t.kind === 'table' ? countOf(db as DatabaseSync, t.name) : undefined;
      return { name: t.name, kind: t.kind, columns: shownAs, ...(rows === undefined ? {} : { rows }) };
    });
    return all.length > DB_TABLES_MAX ? { tables, truncated: true } : { tables };
  } catch {
    return { refused: 'not-found', reason: 'database' };
  } finally {
    db?.close();
  }
}

/**
 * One cell as the page may show it: a number as written, a blob as its size, a hidden column's value
 * not at all, and a text filtered for secrets first, stripped of control characters, and only then
 * cut to `DB_CELL_MAX`.
 */
export function cellOf(value: unknown, hidden: boolean): DbCell {
  if (value === null || value === undefined) return { k: 'null' };
  if (hidden) return { k: 'hidden' };
  if (typeof value === 'number' || typeof value === 'bigint') return { k: 'num', v: String(value) };
  if (value instanceof Uint8Array) return { k: 'blob', bytes: value.byteLength };
  const raw = String(value);
  const filtered = redact(raw.length > FILTER_WINDOW ? raw.slice(0, FILTER_WINDOW) : raw);
  const clean = withoutControls(filtered.text);
  const cut = raw.length > FILTER_WINDOW || clean.length > DB_CELL_MAX;
  return {
    k: 'text',
    v: clean.length > DB_CELL_MAX ? clean.slice(0, DB_CELL_MAX) : clean,
    ...(cut ? { cut: true as const } : {}),
    ...(filtered.hits.length > 0 ? { redacted: true as const } : {}),
  };
}

/**
 * One page of the rows of `table`, which must be one of the file's own tables (a view's rows are not
 * read). The columns are named one by one (a hidden one is not read); SQLite gives each one's type,
 * a blob's length instead of its bytes, and a text's first characters only.
 */
export function sqliteRows(
  real: string,
  file: string,
  table: string,
  offset: number,
  limit: number,
): DbRows | DbRefusal {
  let db: DatabaseSync | undefined;
  try {
    db = openReadOnly(real);
    const found = listOf(db).find((t) => t.name === table);
    if (!found) return { refused: 'not-found', reason: 'table' };
    if (found.kind === 'view') return { refused: 'file-hidden', reason: 'view' };
    const secretTable = SECRET_TABLE.test(found.name);
    const { shownAs, names } = columnsOf(db, found.name);
    const picks = shownAs.map((c, i) => {
      if (c.hidden) return `NULL AS t${i}, NULL AS c${i}`;
      const q = quoteName(names[i] ?? '');
      return `typeof(${q}) AS t${i}, CASE typeof(${q}) WHEN 'blob' THEN length(${q}) WHEN 'text' THEN substr(${q}, 1, ${FILTER_WINDOW + 1}) ELSE ${q} END AS c${i}`;
    });
    const select =
      picks.length === 0 ? undefined : `SELECT ${picks.join(', ')} FROM ${quoteName(found.name)} LIMIT ? OFFSET ?`;
    let rows: DbCell[][] = [];
    if (select) {
      const stmt: StatementSync = db.prepare(select);
      stmt.setReadBigInts(true);
      rows = stmt.all(limit, offset).map((r) =>
        shownAs.map((c, i): DbCell => {
          const type = (r as Record<string, unknown>)[`t${i}`];
          const value = (r as Record<string, unknown>)[`c${i}`];
          if (c.hidden) return { k: 'hidden' };
          if (value === null || value === undefined) return { k: 'null' };
          // In a store of secrets a text or a blob may be the secret, whatever its column says.
          if (secretTable && (type === 'text' || type === 'blob')) return { k: 'hidden' };
          if (type === 'blob') return { k: 'blob', bytes: Number(value) };
          return cellOf(value, false);
        }),
      );
    }
    const total = countOf(db, found.name) ?? offset + rows.length;
    return { path: file, table: found.name, columns: shownAs, rows, offset, total };
  } catch {
    return { refused: 'not-found', reason: 'database' };
  } finally {
    db?.close();
  }
}
