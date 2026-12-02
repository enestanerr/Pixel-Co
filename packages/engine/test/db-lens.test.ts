// group: GUV-YOL, GUV-SIR, ENT-API
// The database lens (decision 0043 §7, decision 0044) over real SQLite files in the system temp
// folder: which files the search finds, that reading one leaves its folder exactly as it was (no
// `-wal`, no `-shm`, the same bytes) and refuses every write, what the tables and rows answer, that a
// column that may hold a secret is never read out and a secret in a text is filtered, that none of
// the project's own SQL runs (a view, a generated column, a virtual table, a recursive query, another
// function, ATTACH), and which paths, links and table names the routes refuse. Expected values are
// worked out by hand from the files written.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { constants, DatabaseSync } from 'node:sqlite';
import { DbFiles, DbRows, DbTables, FixedClock, Problem, SeqSource } from '@seyir/core';
import { inThreadAnalyzer } from '@seyir/mapper';
import { afterAll, describe, expect, it } from 'vitest';
import {
  authorize,
  cellOf,
  findSqliteFiles,
  guardSqlite,
  numericType,
  openReadOnly,
  quoteName,
  SECRET_COLUMN,
  SECRET_DB_FILE,
  SECRET_TABLE,
  sqliteRows,
  sqliteTables,
} from '../src/db/sqlite.ts';
import { MapService } from '../src/map/service.ts';
import { Pipeline } from '../src/pipeline/pipeline.ts';
import { createApp } from '../src/server/app.ts';
import { SqliteStore } from '../src/store/index.ts';

// 2026-11-25T12:00:00Z
const T0 = 1_795_608_000_000;
const PORT = 47331;
const TOKEN = 'd'.repeat(43);
const P = 'p-notes';
const SECRET_TEXT = 'key sk-ant-api03-AbCdEfGhIjKlMnOp';

const made: string[] = [];
const links: string[] = [];
const open: Array<{ maps: MapService; store: SqliteStore }> = [];

afterAll(async () => {
  for (const o of open.splice(0)) {
    await o.maps.close();
    o.store.close();
  }
  for (const l of links.splice(0)) {
    try {
      fs.unlinkSync(l);
    } catch {
      fs.rmSync(l, { force: true });
    }
  }
  for (const root of made.splice(0)) fs.rmSync(root, { recursive: true, force: true });
});

function folder(): string {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'dblens-'));
  made.push(root);
  return root;
}

function put(root: string, rel: string, body: string | Uint8Array): void {
  const abs = path.join(root, ...rel.split('/'));
  fs.mkdirSync(path.dirname(abs), { recursive: true });
  fs.writeFileSync(abs, body);
}

/** A notes database in WAL mode, as a framework's development server leaves it. */
function notesDb(root: string, rel = 'prisma/dev.db'): string {
  const abs = path.join(root, ...rel.split('/'));
  fs.mkdirSync(path.dirname(abs), { recursive: true });
  const db = new DatabaseSync(abs);
  db.exec(`
    PRAGMA journal_mode = WAL;
    CREATE TABLE users (id INTEGER PRIMARY KEY, email TEXT NOT NULL, password_hash TEXT, note TEXT, avatar BLOB, big INTEGER);
    CREATE TABLE "we""ird" (x TEXT);
    CREATE VIEW emails AS SELECT email FROM users;
    INSERT INTO "we""ird" VALUES ('q');
  `);
  const add = db.prepare('INSERT INTO users (email, password_hash, note, avatar, big) VALUES (?, ?, ?, ?, ?)');
  add.run(
    'ada@example.com',
    '$2b$10$abcdefghijklmnopqrstuv',
    SECRET_TEXT,
    new Uint8Array([1, 2, 3]),
    9007199254740993n,
  );
  add.run('bo@example.com', null, 'x'.repeat(450), null, 7);
  db.close();
  // The checkpoint on close folds the log into the file; the folder holds the file alone.
  for (const suffix of ['-wal', '-shm']) fs.rmSync(`${abs}${suffix}`, { force: true });
  return abs;
}

const listing = (dir: string): string[] => fs.readdirSync(dir).sort();

describe('[GUV-YOL] the search for SQLite files', () => {
  it('finds the SQLite files by name and first bytes, in path order, outside installed packages and links', async () => {
    const root = folder();
    notesDb(root, 'prisma/dev.db');
    notesDb(root, 'data/app.sqlite');
    notesDb(root, 'node_modules/pkg/cache.db');
    put(root, 'notes.db', 'not a database\n');
    const outside = folder();
    notesDb(outside, 'outside.db');
    fs.symlinkSync(outside, path.join(root, 'linked'), process.platform === 'win32' ? 'junction' : 'dir');
    links.push(path.join(root, 'linked'));
    const found = await findSqliteFiles(root, []);
    expect(found.files.map((f) => f.path)).toEqual(['data/app.sqlite', 'prisma/dev.db']);
    expect(found.truncated).toBeUndefined();
    expect(found.files[1]?.bytes).toBe(fs.statSync(path.join(root, 'prisma', 'dev.db')).size);
  });

  it('leaves out the private paths it is given', async () => {
    const root = folder();
    notesDb(root, 'private/keep.db');
    notesDb(root, 'app.db');
    const found = await findSqliteFiles(root, ['private']);
    expect(found.files.map((f) => f.path)).toEqual(['app.db']);
  });
});

describe('[GUV-YOL] reading a SQLite file changes nothing', () => {
  it('leaves no -wal or -shm file and the same bytes after the tables and a page of rows are read', async () => {
    const root = folder();
    const abs = notesDb(root);
    const dir = path.dirname(abs);
    const before = { list: listing(dir), bytes: fs.readFileSync(abs) };
    const file = await guardSqlite(root, 'prisma/dev.db', []);
    if ('refused' in file) throw new Error(`refused: ${file.refused}`);
    sqliteTables(file.real);
    sqliteRows(file.real, 'prisma/dev.db', 'users', 0, 10);
    expect(listing(dir)).toEqual(before.list);
    expect(listing(dir)).toEqual(['dev.db']);
    expect(fs.readFileSync(abs).equals(before.bytes)).toBe(true);
  });

  it('refuses every write on the connection it opens', () => {
    const root = folder();
    const abs = notesDb(root);
    const db = openReadOnly(abs);
    try {
      expect(() => db.exec("INSERT INTO users (email) VALUES ('x@example.com')")).toThrow();
      expect(() => db.exec('DROP TABLE users')).toThrow();
      expect(() => db.exec("ATTACH DATABASE 'other.db' AS other")).toThrow();
    } finally {
      db.close();
    }
    expect(listing(path.dirname(abs))).toEqual(['dev.db']);
  });

  it('runs only its own statements: an existing file is not attached, no other function, no recursion, no other pragma', () => {
    const root = folder();
    const abs = notesDb(root);
    const other = notesDb(folder(), 'other.db');
    const db = openReadOnly(abs);
    try {
      expect(() => db.exec(`ATTACH DATABASE '${other.replaceAll("'", "''")}' AS other`)).toThrow();
      expect(() => db.prepare("SELECT upper('x') AS u").get()).toThrow();
      expect(() => db.prepare('SELECT zeroblob(10) AS z').get()).toThrow();
      expect(() =>
        db.prepare('WITH RECURSIVE c(x) AS (SELECT 1 UNION ALL SELECT x + 1 FROM c LIMIT 3) SELECT x FROM c').all(),
      ).toThrow();
      expect(() => db.exec('PRAGMA query_only = OFF')).toThrow();
      expect(() => db.exec('PRAGMA writable_schema = ON')).toThrow();
      // Its own: a count, and a column's type, length and first characters.
      expect(db.prepare('SELECT count(*) AS n FROM users').get()?.n).toBe(2);
      expect(
        db.prepare('SELECT typeof(email) AS t, length(email) AS l, substr(email, 1, 3) AS s FROM users LIMIT 1').get(),
      ).toEqual({ t: 'text', l: 15, s: 'ada' });
      // A column named like a secret reads as NULL however it is asked for.
      expect(db.prepare('SELECT password_hash AS p FROM users LIMIT 1').get()?.p).toBeNull();
    } finally {
      db.close();
    }
  });

  it('allows the select, a read, four functions and two pragmas, and refuses the rest', () => {
    const { SQLITE_OK: OK, SQLITE_DENY: DENY, SQLITE_IGNORE: IGNORE } = constants;
    expect(authorize(constants.SQLITE_SELECT, null, null)).toBe(OK);
    expect(authorize(constants.SQLITE_READ, 'users', 'email')).toBe(OK);
    expect(authorize(constants.SQLITE_READ, 'users', 'password_hash')).toBe(IGNORE);
    for (const fn of ['count', 'COUNT', 'typeof', 'length', 'substr'])
      expect(authorize(constants.SQLITE_FUNCTION, null, fn)).toBe(OK);
    for (const fn of ['upper', 'zeroblob', 'printf', 'load_extension', 'readfile'])
      expect(authorize(constants.SQLITE_FUNCTION, null, fn)).toBe(DENY);
    expect(authorize(constants.SQLITE_PRAGMA, 'table_list', null)).toBe(OK);
    expect(authorize(constants.SQLITE_PRAGMA, 'table_info', 'users')).toBe(OK);
    expect(authorize(constants.SQLITE_PRAGMA, 'query_only', 'OFF')).toBe(DENY);
    expect(authorize(constants.SQLITE_ATTACH, 'x.db', null)).toBe(DENY);
    expect(authorize(constants.SQLITE_RECURSIVE, null, null)).toBe(DENY);
    expect(authorize(constants.SQLITE_INSERT, 'users', null)).toBe(DENY);
  });
});

describe("[GUV-SIR] none of the project's own SQL runs", () => {
  /**
   * A view that would recurse for ever, a view that joins a table to itself five times (10^10 rows),
   * a generated column that would make a 100 MB blob, and a full-text table with its shadow tables.
   */
  function trapDb(root: string): void {
    const abs = path.join(root, 'trap.db');
    const db = new DatabaseSync(abs);
    db.exec(`
      CREATE TABLE t (x INTEGER);
      CREATE VIEW loop AS WITH RECURSIVE c(x) AS (SELECT 1 UNION ALL SELECT x + 1 FROM c) SELECT x FROM c WHERE x < 0;
      CREATE VIEW cross5 AS SELECT a.x FROM t a, t b, t c, t d, t e;
      CREATE TABLE g (id INTEGER PRIMARY KEY, name TEXT, big AS (zeroblob(100000000)) VIRTUAL);
      CREATE VIRTUAL TABLE ft USING fts5(body);
      INSERT INTO g (id, name) VALUES (1, 'ada');
      INSERT INTO ft (body) VALUES ('hello');
    `);
    // One transaction: a hundred separate commits each wait for the disk, seconds on a slow one.
    const add = db.prepare('INSERT INTO t VALUES (?)');
    db.exec('BEGIN');
    for (let i = 1; i <= 100; i++) add.run(i);
    db.exec('COMMIT');
    db.close();
  }

  it('lists the views without running them, leaves out the virtual table and the generated column', async () => {
    const root = folder();
    trapDb(root);
    const file = await guardSqlite(root, 'trap.db', []);
    if ('refused' in file) throw new Error('refused');
    const read = sqliteTables(file.real);
    if ('refused' in read) throw new Error('refused');
    expect(read.tables.map((t) => [t.name, t.kind, t.rows])).toEqual([
      ['cross5', 'view', undefined],
      ['g', 'table', 1],
      ['loop', 'view', undefined],
      ['t', 'table', 100],
    ]);
    expect(read.tables.find((t) => t.name === 'g')?.columns.map((c) => c.name)).toEqual(['id', 'name']);
    expect(read.tables.find((t) => t.name === 'loop')?.columns.map((c) => c.name)).toEqual(['x']);
  });

  it("refuses a view's rows and a virtual table's, and reads a table without its generated column", async () => {
    const root = folder();
    trapDb(root);
    const file = await guardSqlite(root, 'trap.db', []);
    if ('refused' in file) throw new Error('refused');
    expect(sqliteRows(file.real, 'trap.db', 'loop', 0, 10)).toEqual({ refused: 'file-hidden', reason: 'view' });
    expect(sqliteRows(file.real, 'trap.db', 'cross5', 0, 10)).toEqual({ refused: 'file-hidden', reason: 'view' });
    expect(sqliteRows(file.real, 'trap.db', 'ft', 0, 10)).toEqual({ refused: 'not-found', reason: 'table' });
    expect(sqliteRows(file.real, 'trap.db', 'ft_content', 0, 10)).toEqual({ refused: 'not-found', reason: 'table' });
    const g = sqliteRows(file.real, 'trap.db', 'g', 0, 10);
    expect('refused' in g ? g : g.rows).toEqual([
      [
        { k: 'num', v: '1' },
        { k: 'text', v: 'ada' },
      ],
    ]);
  });
});

describe('[GUV-SIR] what may hold a secret is not shown', () => {
  /** A session store and a token table, as Lucia and Django REST framework write them. */
  function storesDb(root: string): void {
    const db = new DatabaseSync(path.join(root, 'app.db'));
    db.exec(`
      CREATE TABLE user_sessions (id TEXT PRIMARY KEY, user_id INTEGER, expires_at INTEGER, data TEXT);
      CREATE TABLE authtoken_token (key VARCHAR(40) PRIMARY KEY, created DATETIME, user_id INTEGER);
      INSERT INTO user_sessions VALUES ('tok-abc123', 7, 1795608000, '{"csrf":"zz"}');
      INSERT INTO user_sessions VALUES ('tok-def456', 'text-in-a-number-column', 5, NULL);
      INSERT INTO authtoken_token VALUES ('9944b09199c62bcf9418ad846dd0e4bbdfc6ee4b', '2026-11-25', 3);
    `);
    db.close();
  }

  it('in a table that reads like a store of secrets, shows only the numbers', async () => {
    const root = folder();
    storesDb(root);
    const file = await guardSqlite(root, 'app.db', []);
    if ('refused' in file) throw new Error('refused');
    const read = sqliteTables(file.real);
    if ('refused' in read) throw new Error('refused');
    const hidden = (name: string) => read.tables.find((t) => t.name === name)?.columns.map((c) => [c.name, c.hidden]);
    expect(hidden('user_sessions')).toEqual([
      ['id', true],
      ['user_id', false],
      ['expires_at', false],
      ['data', true],
    ]);
    expect(hidden('authtoken_token')).toEqual([
      ['key', true],
      ['created', true],
      ['user_id', false],
    ]);
    const sessions = sqliteRows(file.real, 'app.db', 'user_sessions', 0, 10);
    expect('refused' in sessions ? sessions : sessions.rows).toEqual([
      [{ k: 'hidden' }, { k: 'num', v: '7' }, { k: 'num', v: '1795608000' }, { k: 'hidden' }],
      [{ k: 'hidden' }, { k: 'hidden' }, { k: 'num', v: '5' }, { k: 'hidden' }],
    ]);
    const tokens = sqliteRows(file.real, 'app.db', 'authtoken_token', 0, 10);
    expect(JSON.stringify(tokens)).not.toContain('9944b09');
    expect(JSON.stringify(sessions)).not.toContain('tok-');
  });

  it('names the tables that read like stores of secrets, and only those', () => {
    for (const name of ['sessions', 'user_sessions', 'authtoken_token', 'api_keys', 'moz_cookies', 'oauth_clients'])
      expect(SECRET_TABLE.test(name), name).toBe(true);
    for (const name of ['users', 'notes', 'orders', 'authors', 'posts', 'comments'])
      expect(SECRET_TABLE.test(name), name).toBe(false);
  });

  it('keeps as numbers the declared types SQLite keeps as numbers', () => {
    for (const type of ['INTEGER', 'BIGINT', 'int', 'REAL', 'DOUBLE PRECISION', 'FLOAT'])
      expect(numericType(type), type).toBe(true);
    for (const type of ['TEXT', 'VARCHAR(40)', 'CLOB', 'BLOB', '', 'DATETIME', 'NUMERIC', 'BOOLEAN'])
      expect(numericType(type), type).toBe(false);
  });

  it('never lists or opens a file named like a store of secrets', async () => {
    const root = folder();
    for (const rel of [
      'profile/cookies.sqlite',
      'profile/key4.db',
      'profile/cert9.db',
      'profile/formhistory.sqlite',
      'gcloud/credentials.db',
      'gcloud/access_tokens.db',
      'secrets.db',
      'logins.db',
      'app.db',
    ])
      notesDb(root, rel);
    const found = await findSqliteFiles(root, []);
    expect(found.files.map((f) => f.path)).toEqual(['app.db']);
    expect(await guardSqlite(root, 'profile/cookies.sqlite', [])).toEqual({
      refused: 'file-hidden',
      reason: 'sensitive',
    });
    expect(await guardSqlite(root, 'gcloud/credentials.db', [])).toEqual({
      refused: 'file-hidden',
      reason: 'sensitive',
    });
    for (const name of ['app.db', 'dev.db', 'shop.sqlite', 'db.sqlite3', 'cache.db'])
      expect(SECRET_DB_FILE.test(name), name).toBe(false);
  });

  it('leaves out a table whose name hides direction marks or a key, and cleans a column name and a text', async () => {
    const root = folder();
    const key = ['sk', 'ant', 'api03', 'AbCdEfGhIjKlMnOp'].join('-');
    const db = new DatabaseSync(path.join(root, 'names.db'));
    db.exec(`
      CREATE TABLE "ab‮cd" (x TEXT);
      CREATE TABLE "${key}" (x TEXT);
      CREATE TABLE notes (id INTEGER PRIMARY KEY, "ti‮tle" TEXT, body TEXT);
      INSERT INTO notes VALUES (1, 'hidden', 'safe‮ text\u0007');
    `);
    db.close();
    const file = await guardSqlite(root, 'names.db', []);
    if ('refused' in file) throw new Error('refused');
    const read = sqliteTables(file.real);
    if ('refused' in read) throw new Error('refused');
    expect(read.tables.map((t) => t.name)).toEqual(['notes']);
    expect(read.tables[0]?.columns.map((c) => [c.name, c.hidden])).toEqual([
      ['id', false],
      ['title', true],
      ['body', false],
    ]);
    expect(sqliteRows(file.real, 'names.db', 'ab‮cd', 0, 10)).toEqual({ refused: 'not-found', reason: 'table' });
    const notes = sqliteRows(file.real, 'names.db', 'notes', 0, 10);
    expect('refused' in notes ? notes : notes.rows).toEqual([
      [{ k: 'num', v: '1' }, { k: 'hidden' }, { k: 'text', v: 'safe text' }],
    ]);
  });

  it('refuses a hard link, a second name of a file that may sit outside the root', async () => {
    const root = folder();
    const outside = notesDb(folder(), 'other.db');
    fs.mkdirSync(path.join(root, 'data'), { recursive: true });
    fs.linkSync(outside, path.join(root, 'data', 'mirror.db'));
    expect(await guardSqlite(root, 'data/mirror.db', [])).toEqual({ refused: 'outside-project', reason: 'link' });
  });
});

describe('[GUV-SIR] tables and rows', () => {
  it("lists the tables and views by name, with their columns and the tables' row counts", async () => {
    const root = folder();
    notesDb(root);
    const file = await guardSqlite(root, 'prisma/dev.db', []);
    if ('refused' in file) throw new Error('refused');
    const read = sqliteTables(file.real);
    if ('refused' in read) throw new Error('refused');
    expect(read.tables.map((t) => [t.name, t.kind, t.rows])).toEqual([
      ['emails', 'view', undefined],
      ['users', 'table', 2],
      ['we"ird', 'table', 1],
    ]);
    const users = read.tables.find((t) => t.name === 'users');
    expect(users?.columns).toEqual([
      { name: 'id', type: 'INTEGER', pk: true, notNull: false, hidden: false },
      { name: 'email', type: 'TEXT', pk: false, notNull: true, hidden: false },
      { name: 'password_hash', type: 'TEXT', pk: false, notNull: false, hidden: true },
      { name: 'note', type: 'TEXT', pk: false, notNull: false, hidden: false },
      { name: 'avatar', type: 'BLOB', pk: false, notNull: false, hidden: false },
      { name: 'big', type: 'INTEGER', pk: false, notNull: false, hidden: false },
    ]);
  });

  it('sends a page of rows: the secret column hidden, a secret filtered, a long text cut, a blob as its size, a big number whole', async () => {
    const root = folder();
    notesDb(root);
    const file = await guardSqlite(root, 'prisma/dev.db', []);
    if ('refused' in file) throw new Error('refused');
    const page = sqliteRows(file.real, 'prisma/dev.db', 'users', 0, 10);
    if ('refused' in page) throw new Error('refused');
    expect(page.total).toBe(2);
    expect(page.rows[0]).toEqual([
      { k: 'num', v: '1' },
      { k: 'text', v: 'ada@example.com' },
      { k: 'hidden' },
      { k: 'text', v: 'key «gizli»', redacted: true },
      { k: 'blob', bytes: 3 },
      { k: 'num', v: '9007199254740993' },
    ]);
    expect(page.rows[1]?.[2]).toEqual({ k: 'hidden' });
    expect(page.rows[1]?.[3]).toEqual({ k: 'text', v: 'x'.repeat(400), cut: true });
    expect(page.rows[1]?.[4]).toEqual({ k: 'null' });
    expect(JSON.stringify(page)).not.toContain('$2b$10$');
    expect(JSON.stringify(page)).not.toContain('sk-ant-api03');
    // The second page starts after the first row.
    const second = sqliteRows(file.real, 'prisma/dev.db', 'users', 1, 1);
    if ('refused' in second) throw new Error('refused');
    expect(second.rows.map((r) => r[1])).toEqual([{ k: 'text', v: 'bo@example.com' }]);
  });

  it('reads a table whose name holds a quote, and refuses a name that is not one of the tables', async () => {
    const root = folder();
    notesDb(root);
    const file = await guardSqlite(root, 'prisma/dev.db', []);
    if ('refused' in file) throw new Error('refused');
    const odd = sqliteRows(file.real, 'prisma/dev.db', 'we"ird', 0, 10);
    expect('refused' in odd ? odd : odd.rows).toEqual([[{ k: 'text', v: 'q' }]]);
    expect(sqliteRows(file.real, 'prisma/dev.db', 'users; DROP TABLE users', 0, 10)).toEqual({
      refused: 'not-found',
      reason: 'table',
    });
    expect(sqliteRows(file.real, 'prisma/dev.db', 'sqlite_master', 0, 10)).toEqual({
      refused: 'not-found',
      reason: 'table',
    });
  });

  it('quotes a name with its own quotes doubled', () => {
    expect(quoteName('users')).toBe('"users"');
    expect(quoteName('a"b')).toBe('"a""b"');
  });

  it('hides the columns named like secrets, and only those', () => {
    for (const name of [
      'password',
      'password_hash',
      'pwd',
      'apiKey',
      'api_key',
      'auth_key',
      'access_token',
      'salt',
      'otp_secret',
      'private_key',
      'session_id',
      'session_data',
      'cookie_value',
      'jwt',
      'bearer',
    ])
      expect(SECRET_COLUMN.test(name), name).toBe(true);
    for (const name of ['email', 'title', 'created_at', 'user_id', 'body'])
      expect(SECRET_COLUMN.test(name), name).toBe(false);
  });

  it('makes each kind of value a cell', () => {
    expect(cellOf(null, false)).toEqual({ k: 'null' });
    expect(cellOf(null, true)).toEqual({ k: 'null' });
    expect(cellOf('hunter2', true)).toEqual({ k: 'hidden' });
    expect(cellOf(3.5, false)).toEqual({ k: 'num', v: '3.5' });
    expect(cellOf(12n, false)).toEqual({ k: 'num', v: '12' });
    expect(cellOf(new Uint8Array(5), false)).toEqual({ k: 'blob', bytes: 5 });
    expect(cellOf('plain', false)).toEqual({ k: 'text', v: 'plain' });
    expect(cellOf('a‮b\u0007c\td', false)).toEqual({ k: 'text', v: 'abc\td' });
  });

  it("refuses a view's rows: a view is the project's own query", async () => {
    const root = folder();
    notesDb(root);
    const file = await guardSqlite(root, 'prisma/dev.db', []);
    if ('refused' in file) throw new Error('refused');
    expect(sqliteRows(file.real, 'prisma/dev.db', 'emails', 0, 10)).toEqual({ refused: 'file-hidden', reason: 'view' });
  });
});

describe('[ENT-API] database lens routes', () => {
  async function rig(opts: { scan?: boolean } = {}) {
    const root = folder();
    notesDb(root);
    put(root, 'notes.db', 'not a database\n');
    put(root, 'package.json', '{ "name": "notes" }\n');
    // Databases where the search does not go: installed packages, a private folder on the way.
    notesDb(root, 'node_modules/kit/cache.db');
    notesDb(root, '.env/data.db');
    const outside = folder();
    notesDb(outside, 'outside.db');
    fs.symlinkSync(outside, path.join(root, 'linked'), process.platform === 'win32' ? 'junction' : 'dir');
    links.push(path.join(root, 'linked'));
    const clock = new FixedClock(T0);
    const store = SqliteStore.open(':memory:', { clock });
    store.upsertProject({ id: P, root, name: 'notes', firstSeen: T0, lastSeen: T0 });
    const maps = new MapService({ store, clock, analyzer: inThreadAnalyzer() });
    open.push({ maps, store });
    const pipeline = new Pipeline({ store, clock, ids: new SeqSource('E'), schedule: () => {} });
    const app = createApp({ token: TOKEN, port: () => PORT, pipeline, map: { store, maps } });
    if (opts.scan !== false) {
      maps.scan(P);
      await maps.idle(P);
    }
    const get = (url: string, auth = true) =>
      app.fetch(
        new Request(`http://127.0.0.1:${PORT}${url}`, {
          headers: { host: `127.0.0.1:${PORT}`, ...(auth ? { authorization: `Bearer ${TOKEN}` } : {}) },
        }),
      );
    return { root, get };
  }

  const base = `/api/v1/projects/${P}`;
  const problemOf = async (res: Response) => ({ status: res.status, ...Problem.parse(await res.json()) });

  it('answers the files, the tables and a page of rows, each in its schema', async () => {
    const { get } = await rig();
    const files = DbFiles.parse(await (await get(`${base}/db`)).json());
    expect(files.files.map((f) => f.path)).toEqual(['prisma/dev.db']);
    const tables = DbTables.parse(await (await get(`${base}/db/sqlite/tables?path=prisma/dev.db`)).json());
    expect(tables.tables.map((t) => t.name)).toEqual(['emails', 'users', 'we"ird']);
    const rows = DbRows.parse(
      await (await get(`${base}/db/sqlite/rows?path=prisma/dev.db&table=users&offset=0&limit=1`)).json(),
    );
    expect(rows.rows).toHaveLength(1);
    expect(rows.total).toBe(2);
  });

  it('refuses a path that leaves the root, a link, an absolute or drive path, a UNC path and a file that is not SQLite', async () => {
    const { get } = await rig();
    const tables = (p: string) => get(`${base}/db/sqlite/tables?path=${encodeURIComponent(p)}`);
    for (const p of [
      '../outside.db',
      'prisma/../../x.db',
      '/etc/x.db',
      'C:/x.db',
      'C:\\x.db',
      '\\\\server\\share\\x.db',
    ]) {
      const res = await problemOf(await tables(p));
      expect([p, res.code, res.detail]).toEqual([p, 'outside-project', 'path']);
    }
    const linked = await problemOf(await tables('linked/outside.db'));
    expect([linked.code, linked.detail]).toEqual(['outside-project', 'link']);
    const notDb = await problemOf(await tables('notes.db'));
    expect([notDb.status, notDb.code, notDb.detail]).toEqual([404, 'not-found', 'database']);
    const notSqliteName = await problemOf(await tables('package.json'));
    expect([notSqliteName.code, notSqliteName.detail]).toEqual(['not-found', 'database']);
    // A file the search would not list is not opened by its path either (security finding D1 at R5).
    for (const p of ['node_modules/kit/cache.db', '.env/data.db', 'a/b/c/d/e/f/g/x.db']) {
      const res = await problemOf(await tables(p));
      expect([p, res.code, res.detail]).toEqual([
        p,
        p.startsWith('a/') ? 'not-found' : 'file-hidden',
        p.startsWith('a/') ? 'path' : 'sensitive',
      ]);
    }
  });

  it('refuses a table that is not in the file, a page beyond the limit, and a call without the token', async () => {
    const { get } = await rig();
    const table = await problemOf(await get(`${base}/db/sqlite/rows?path=prisma/dev.db&table=nope`));
    expect([table.status, table.code, table.detail]).toEqual([404, 'not-found', 'table']);
    const view = await problemOf(await get(`${base}/db/sqlite/rows?path=prisma/dev.db&table=emails`));
    expect([view.status, view.code, view.detail]).toEqual([403, 'file-hidden', 'view']);
    expect((await get(`${base}/db/sqlite/rows?path=prisma/dev.db&table=users&limit=101`)).status).toBe(422);
    expect((await get(`${base}/db`, false)).status).toBe(401);
  });

  it('answers before the map is made, as it reads the root alone, and 404 for a project it does not know', async () => {
    const { get } = await rig({ scan: false });
    const early = DbFiles.parse(await (await get(`${base}/db`)).json());
    expect(early.files.map((f) => f.path)).toEqual(['prisma/dev.db']);
    const unknown = await problemOf(await get('/api/v1/projects/nobody/db'));
    expect([unknown.status, unknown.code]).toEqual([404, 'not-found']);
  });
});
