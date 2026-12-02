// Database lens routes (decision 0043 §7, decision 0044): the project's SQLite files, a file's tables,
// and a page of a table's rows. Read-only through and through: no route takes a server address, none
// writes, and each file is held to the guards in `db/sqlite.ts` before it is opened.
import { CommonQuery, DbRowsQuery, DbTablesQuery } from '@seyir/core';
import type { Context, Hono } from 'hono';
import { type DbRefusal, findSqliteFiles, guardSqlite, sqliteRows, sqliteTables } from '../db/sqlite.ts';
import type { MapService } from '../map/service.ts';
import type { Store } from '../store/store.ts';
import { problem, query } from './http.ts';
import { MAP_NOT_READY } from './map.ts';

export interface DbRoutesDeps {
  store: Store;
  maps: MapService;
}

function refusal(c: Context, r: DbRefusal): Response {
  return problem(c, r.refused, r.reason);
}

export function mountDb(app: Hono, deps: DbRoutesDeps): void {
  const { store, maps } = deps;

  app.get('/api/v1/projects/:id/db', async (c) => {
    const q = query(c, CommonQuery);
    if (!q.ok) return q.response;
    const projectId = c.req.param('id');
    if (!store.getProject(projectId)) return problem(c, 'not-found');
    const target = maps.target(projectId);
    if (!target) return problem(c, 'conflict', MAP_NOT_READY);
    const found = await findSqliteFiles(target.root, target.excluded);
    return c.json({ projectId, ...found });
  });

  app.get('/api/v1/projects/:id/db/sqlite/tables', async (c) => {
    const q = query(c, DbTablesQuery);
    if (!q.ok) return q.response;
    const projectId = c.req.param('id');
    if (!store.getProject(projectId)) return problem(c, 'not-found');
    const target = maps.target(projectId);
    if (!target) return problem(c, 'conflict', MAP_NOT_READY);
    const file = await guardSqlite(target.root, q.data.path, target.excluded);
    if ('refused' in file) return refusal(c, file);
    const read = sqliteTables(file.real);
    if ('refused' in read) return refusal(c, read);
    return c.json({ path: q.data.path, ...read });
  });

  app.get('/api/v1/projects/:id/db/sqlite/rows', async (c) => {
    const q = query(c, DbRowsQuery);
    if (!q.ok) return q.response;
    const projectId = c.req.param('id');
    if (!store.getProject(projectId)) return problem(c, 'not-found');
    const target = maps.target(projectId);
    if (!target) return problem(c, 'conflict', MAP_NOT_READY);
    const { path, table, offset, limit } = q.data;
    const file = await guardSqlite(target.root, path, target.excluded);
    if ('refused' in file) return refusal(c, file);
    const page = sqliteRows(file.real, path, table, offset, limit);
    if ('refused' in page) return refusal(c, page);
    return c.json(page);
  });
}
