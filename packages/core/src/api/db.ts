// The database lens (decision 0043 §7, B7 brought forward; decision 0044): the project's SQLite files,
// read without changing them; their tables with their columns and row counts; and their rows a page
// at a time. Every cell comes as a typed value the page prints as plain text: a text filtered for
// secrets and cut short, a number as written, a blob as its size, and a column that may hold a secret
// hidden whole. A view's rows are never read: a view is the project's own query. Nothing here writes,
// and no address of a database server is taken.
import { z } from 'zod';
import { CommonQuery } from './schemas.ts';

const count = z.number().int().nonnegative();

/** Bytes of a database file the lens opens at most. */
export const DB_MAX_BYTES = 512 * 1024 * 1024;
/** Rows a page holds at most. */
export const DB_PAGE_MAX = 100;
/** Characters of a text cell sent at most; a longer one is cut and says so. */
export const DB_CELL_MAX = 400;
/** Tables and views listed at most. */
export const DB_TABLES_MAX = 200;
/** Database files the search lists at most. */
export const DB_FILES_MAX = 50;

export const DbFile = z.object({ path: z.string(), bytes: count });
export type DbFile = z.infer<typeof DbFile>;

/** `GET /projects/:id/db`: the SQLite files under the project's root, in path order. */
export const DbFiles = z.object({
  projectId: z.string(),
  files: z.array(DbFile),
  /** More were there than the list holds, or the search stopped early. */
  truncated: z.literal(true).optional(),
});
export type DbFiles = z.infer<typeof DbFiles>;

export const DbTablesQuery = CommonQuery.extend({ path: z.string().min(1).max(1024) });
export type DbTablesQuery = z.infer<typeof DbTablesQuery>;

export const DbColumn = z.object({
  name: z.string(),
  /** The declared type, as the schema writes it; empty when none is declared. */
  type: z.string(),
  pk: z.boolean(),
  notNull: z.boolean(),
  /**
   * It may hold a secret: its name reads like one (a password, a token, a key), or its table reads like
   * a store of secrets and it does not hold numbers. Its values are never sent.
   */
  hidden: z.boolean(),
});
export type DbColumn = z.infer<typeof DbColumn>;

export const DbTable = z.object({
  name: z.string(),
  kind: z.enum(['table', 'view']),
  /** Absent for a view, and for a table that could not be counted. */
  rows: count.optional(),
  columns: z.array(DbColumn),
});
export type DbTable = z.infer<typeof DbTable>;

/** `GET /projects/:id/db/sqlite/tables?path=`: a file's tables and views, by name. */
export const DbTables = z.object({
  path: z.string(),
  tables: z.array(DbTable),
  truncated: z.literal(true).optional(),
});
export type DbTables = z.infer<typeof DbTables>;

export const DbRowsQuery = DbTablesQuery.extend({
  table: z.string().min(1).max(256),
  offset: z.coerce.number().int().min(0).max(1_000_000_000).default(0),
  limit: z.coerce.number().int().min(1).max(DB_PAGE_MAX).default(50),
});
export type DbRowsQuery = z.infer<typeof DbRowsQuery>;

export const DbCell = z.discriminatedUnion('k', [
  z.object({ k: z.literal('null') }),
  z.object({
    k: z.literal('text'),
    v: z.string(),
    /** Longer than `DB_CELL_MAX`: only its start is here. */
    cut: z.literal(true).optional(),
    /** The secret filter replaced something in it. */
    redacted: z.literal(true).optional(),
  }),
  z.object({ k: z.literal('num'), v: z.string() }),
  z.object({ k: z.literal('blob'), bytes: count }),
  /** In a column that may hold a secret, or a text or blob in a table that reads like a store of them. */
  z.object({ k: z.literal('hidden') }),
]);
export type DbCell = z.infer<typeof DbCell>;

/** `GET /projects/:id/db/sqlite/rows?path=&table=&offset=&limit=`: one page of a table's rows. */
export const DbRows = z.object({
  path: z.string(),
  table: z.string(),
  columns: z.array(DbColumn),
  rows: z.array(z.array(DbCell)),
  offset: count,
  total: count,
});
export type DbRows = z.infer<typeof DbRows>;
