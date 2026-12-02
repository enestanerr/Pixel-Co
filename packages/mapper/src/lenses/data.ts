// The data lens (docs/10 §6.3): each table in its final shape, with what reads and writes it, and its
// foreign keys for the entity-relation drawing. Tables are in id order; a table's columns, indexes,
// policies, places, models and mismatches in the order the detectors wrote them; `readBy` and
// `writtenBy` in id order, each once; relations by table id, column, then target. `notRead` names
// what holds tables, or reads and writes them, that no detector reads.
import type { DataLens, MapNode, ProjectMap, TableColumn, TablePolicy, TableRelation, TableRow } from '@seyir/core';
import {
  byText,
  EdgeIndex,
  GENERAL_PURPOSE_LANGUAGES,
  type LensReads,
  lineOf,
  list,
  nodesOf,
  notReadOf,
  record,
  text,
  texts,
  withNotRead,
} from './common.ts';

/**
 * The table detectors (docs/10 §6.1, §6.3): D-07 SQL DDL, D-08 Prisma, D-09 SQLAlchemy, D-10
 * Alembic, D-11 Django models, D-12 Drizzle, D-20 Supabase migrations; and D-21, the reads and
 * writes of Python, JavaScript and TypeScript code. SQL and Prisma files are counted only in the
 * coverage, yet D-07 and D-08 read them. A table, a query or a model lives in a general-purpose
 * language's code or a notebook's cells; a component or a shell script holds none D-21 would
 * show. The libraries are ORMs and schema builders whose tables or queries none of them reads;
 * decision 0024 names knex and Prisma's Python client.
 */
export const DATA_READS: LensReads = {
  reads: ['sql', 'prisma', 'sqlalchemy', 'alembic', 'django', 'drizzle', 'supabase'],
  unreadLanguages: [...GENERAL_PURPOSE_LANGUAGES, 'notebook'],
  unreadLibraries: [
    'npm:typeorm',
    'npm:sequelize',
    'npm:mongoose',
    'npm:knex',
    'npm:kysely',
    'npm:objection',
    'npm:@mikro-orm/core',
    'pypi:prisma',
    'pypi:peewee',
    'pypi:tortoise-orm',
    'pypi:pony',
    'pypi:sqlmodel',
    'pypi:mongoengine',
    'pypi:ormar',
    'pypi:piccolo',
    'go:gorm.io/gorm',
    'go:github.com/uptrace/bun',
    'go:entgo.io/ent',
    'rubygems:rails',
    'rubygems:activerecord',
    'rubygems:sequel',
    'packagist:laravel/framework',
    'packagist:doctrine/orm',
    'cargo:diesel',
    'cargo:sea-orm',
    'maven:org.springframework.boot:spring-boot-starter-data-jpa',
    'maven:org.hibernate.orm:hibernate-core',
    'nuget:microsoft.entityframeworkcore',
  ],
};

const str = (v: unknown): string | undefined => (typeof v === 'string' ? v : undefined);
const bool = (v: unknown): boolean | undefined => (typeof v === 'boolean' ? v : undefined);

/** Of each entry that is an object, what `read` makes of it; an entry it refuses is left out. */
function each<T>(v: unknown, read: (r: Record<string, unknown>) => T | undefined): T[] {
  const out: T[] = [];
  for (const x of list(v)) {
    const r = record(x);
    const item = r ? read(r) : undefined;
    if (item !== undefined) out.push(item);
  }
  return out;
}

function column(c: Record<string, unknown>): TableColumn | undefined {
  const name = str(c.name);
  if (name === undefined) return undefined;
  const type = str(c.type);
  const nullable = bool(c.nullable);
  const primaryKey = bool(c.primaryKey);
  const ref = record(c.references);
  const table = str(ref?.table);
  const refColumn = str(ref?.column);
  return {
    name,
    ...(type !== undefined ? { type } : {}),
    ...(nullable !== undefined ? { nullable } : {}),
    ...(primaryKey !== undefined ? { primaryKey } : {}),
    ...(table ? { references: { table, ...(refColumn !== undefined ? { column: refColumn } : {}) } } : {}),
  };
}

function policy(p: Record<string, unknown>): TablePolicy | undefined {
  const name = str(p.name);
  const command = str(p.command);
  const path = str(p.path);
  const line = lineOf(p.line);
  if (name === undefined || command === undefined || path === undefined || line === undefined) return undefined;
  const using = str(p.using);
  const check = str(p.check);
  const restrictive = bool(p.restrictive);
  return {
    name,
    command,
    roles: texts(p.roles),
    ...(using !== undefined ? { using } : {}),
    ...(check !== undefined ? { check } : {}),
    ...(restrictive !== undefined ? { restrictive } : {}),
    path,
    line,
  };
}

function tableRow(n: MapNode, ix: EdgeIndex): TableRow {
  const f = n.facts;
  const provider = text(f.provider);
  return {
    id: n.id,
    name: n.title,
    ...(n.path !== undefined ? { file: n.path } : {}),
    ...(n.line !== undefined ? { line: n.line } : {}),
    columns: each(f.columns, column),
    indexes: each(f.indexes, (i) => {
      const name = str(i.name);
      return { ...(name !== undefined ? { name } : {}), columns: texts(i.columns), unique: i.unique === true };
    }),
    rls: f.rls === 'enabled' || f.rls === 'disabled' ? f.rls : 'unknown',
    policies: each(f.policies, policy),
    definedIn: each(f.definedIn, (d) => {
      const path = str(d.path);
      const line = lineOf(d.line);
      const source = str(d.source);
      return path === undefined || line === undefined || source === undefined ? undefined : { path, line, source };
    }),
    models: texts(f.models),
    mismatches: each(f.mismatches, (m) => {
      const col = str(m.column);
      return col === undefined ? undefined : { column: col, in: texts(m.in), missingIn: texts(m.missingIn) };
    }),
    ...(provider !== '' ? { provider } : {}),
    readBy: ix.refs(ix.sources('reads', n.id)),
    writtenBy: ix.refs(ix.sources('writes', n.id)),
    confidence: n.confidence,
  };
}

/** The id a referenced table has on the map: lower case, PostgreSQL's default `public` schema dropped. */
function tableId(name: string): string {
  const key = name.toLowerCase();
  return `table:${key.startsWith('public.') ? key.slice('public.'.length) : key}`;
}

export function dataLens(map: ProjectMap): DataLens {
  const ix = new EdgeIndex(map, ['reads', 'writes']);
  const items = nodesOf(map, 'table').map((n) => tableRow(n, ix));
  const tables = new Set(items.map((t) => t.id));
  const relations: TableRelation[] = [];
  for (const t of items) {
    for (const c of t.columns) {
      if (!c.references) continue;
      const id = tableId(c.references.table);
      const known = tables.has(id);
      relations.push({
        from: t.id,
        column: c.name,
        to: known ? id : c.references.table,
        ...(c.references.column !== undefined ? { toColumn: c.references.column } : {}),
        known,
      });
    }
  }
  relations.sort((a, b) => byText(a.from, b.from) || byText(a.column, b.column) || byText(a.to, b.to));
  return { lens: 'data', ...withNotRead(notReadOf(map, DATA_READS)), items, relations };
}
