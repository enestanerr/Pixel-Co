// group: BRM-DEDEKTOR
// One table found by several detectors (docs/10 §6.3): `mergeTable` joins columns by name (the
// first definition's first: model code before SQL, SQL before Alembic), records a column some
// sources have and others lack as a mismatch, unions the code names, and gives the same node
// whichever node comes first. Expected values are worked out by hand from the nodes below.
import type { MapNode } from '@seyir/core';
import { afterAll, describe, expect, it } from 'vitest';
import { mergeTable } from '../src/detectors/database/index.ts';
import { joinTables } from '../src/detectors/database/model.ts';
import { ProjectIndex } from '../src/index/project-index.ts';
import { cleanup, comparable, project } from './helpers.ts';

afterAll(cleanup);

const lines = (...l: string[]) => `${l.join('\n')}\n`;

const PRISMA = { path: 'prisma/schema.prisma', line: 10, source: 'prisma' } as const;
const SQL = { path: 'db/migrations/001_init.sql', line: 1, source: 'sql' } as const;
const ALEMBIC = { path: 'alembic/versions/a1_init.py', line: 12, source: 'alembic' } as const;

const policy = {
  name: 'own rows',
  command: 'SELECT',
  roles: [],
  using: 'id = current_user_id()',
  path: SQL.path,
  line: 9,
};

const fromPrisma: MapNode = {
  id: 'table:users',
  kind: 'table',
  layer: 'data',
  title: 'users',
  path: PRISMA.path,
  line: PRISMA.line,
  facts: {
    columns: [
      { name: 'id', type: 'Int', nullable: false, primaryKey: true },
      { name: 'email', type: 'String', nullable: false, primaryKey: false },
      { name: 'nickname', type: 'String', nullable: true, primaryKey: false },
      { name: 'org_id', type: 'Int', nullable: false, primaryKey: false },
    ],
    indexes: [{ columns: ['email'], unique: true }],
    rls: 'unknown',
    policies: [],
    source: 'prisma',
    definedIn: [PRISMA],
    models: ['User'],
    mismatches: [],
    provider: 'postgresql',
  },
  evidence: [{ path: PRISMA.path, line: PRISMA.line, excerpt: 'model User {' }],
  confidence: 'certain',
};

const fromSql: MapNode = {
  id: 'table:users',
  kind: 'table',
  layer: 'data',
  title: 'Users',
  path: SQL.path,
  line: SQL.line,
  facts: {
    columns: [
      { name: 'id', type: 'serial', nullable: false, primaryKey: true },
      { name: 'EMAIL', type: 'text', nullable: false, primaryKey: false },
      {
        name: 'org_id',
        type: 'integer',
        nullable: false,
        primaryKey: false,
        references: { table: 'orgs', column: 'id' },
      },
      { name: 'created_at', type: 'timestamp', nullable: false, primaryKey: false },
    ],
    indexes: [{ name: 'users_email_key', columns: ['email'], unique: true }],
    rls: 'enabled',
    policies: [policy],
    source: 'sql',
    definedIn: [SQL],
    models: [],
    mismatches: [],
  },
  evidence: [{ path: SQL.path, line: SQL.line, excerpt: 'CREATE TABLE Users (' }],
  confidence: 'likely',
};

const fromAlembic: MapNode = {
  id: 'table:users',
  kind: 'table',
  layer: 'data',
  title: 'users',
  path: ALEMBIC.path,
  line: ALEMBIC.line,
  facts: {
    columns: [
      { name: 'id', type: 'Integer', nullable: false, primaryKey: true },
      { name: 'email', type: 'String', nullable: false, primaryKey: false },
      { name: 'legacy', type: 'Boolean', nullable: true, primaryKey: false },
    ],
    indexes: [],
    rls: 'unknown',
    policies: [],
    source: 'alembic',
    definedIn: [ALEMBIC],
    models: [],
    mismatches: [],
  },
  evidence: [{ path: ALEMBIC.path, line: ALEMBIC.line, excerpt: 'op.create_table(' }],
  confidence: 'certain',
};

describe('[BRM-DEDEKTOR] mergeTable', () => {
  it('a model and a migration that disagree: one node, the mismatches recorded, whichever comes first', () => {
    const before = structuredClone([fromPrisma, fromSql]);
    const merged = mergeTable(fromSql, fromPrisma);
    expect(merged).toEqual({
      id: 'table:users',
      kind: 'table',
      layer: 'data',
      // The model is the first definition: its title, place and column types.
      title: 'users',
      path: PRISMA.path,
      line: PRISMA.line,
      facts: {
        columns: [
          { name: 'id', type: 'Int', nullable: false, primaryKey: true },
          { name: 'email', type: 'String', nullable: false, primaryKey: false },
          { name: 'nickname', type: 'String', nullable: true, primaryKey: false },
          // The key only the migration knows is kept.
          {
            name: 'org_id',
            type: 'Int',
            nullable: false,
            primaryKey: false,
            references: { table: 'orgs', column: 'id' },
          },
          { name: 'created_at', type: 'timestamp', nullable: false, primaryKey: false },
        ],
        // One index on `email`, named as the migration names it.
        indexes: [{ name: 'users_email_key', columns: ['email'], unique: true }],
        rls: 'enabled',
        policies: [policy],
        source: 'prisma',
        definedIn: [PRISMA, SQL],
        models: ['User'],
        mismatches: [
          { column: 'nickname', in: ['prisma'], missingIn: ['sql'] },
          { column: 'created_at', in: ['sql'], missingIn: ['prisma'] },
        ],
        provider: 'postgresql',
      },
      evidence: [
        { path: PRISMA.path, line: PRISMA.line, excerpt: 'model User {' },
        { path: SQL.path, line: SQL.line, excerpt: 'CREATE TABLE Users (' },
      ],
      confidence: 'certain',
    });
    expect(mergeTable(fromPrisma, fromSql)).toEqual(merged);
    // The inputs are not changed.
    expect([fromPrisma, fromSql]).toEqual(before);
  });

  it('three sources join to the same node in any grouping', () => {
    const left = mergeTable(mergeTable(fromPrisma, fromSql), fromAlembic);
    const right = mergeTable(fromPrisma, mergeTable(fromAlembic, fromSql));
    expect(right).toEqual(left);
    expect(left.facts.definedIn).toEqual([PRISMA, SQL, ALEMBIC]);
    expect(left.facts.mismatches).toEqual([
      { column: 'nickname', in: ['prisma'], missingIn: ['sql', 'alembic'] },
      { column: 'org_id', in: ['prisma', 'sql'], missingIn: ['alembic'] },
      { column: 'created_at', in: ['sql'], missingIn: ['prisma', 'alembic'] },
      { column: 'legacy', in: ['alembic'], missingIn: ['prisma', 'sql'] },
    ]);
    expect(left.evidence.map((e) => e.excerpt)).toEqual(['model User {', 'CREATE TABLE Users (', 'op.create_table(']);
  });

  it('twenty thousand nodes of one table (a hostile project) join in bounded time, within the limits', () => {
    // File i defines c(i)..c(i+39): each file adds one column, up to the 2000 a table keeps.
    const found = Array.from({ length: 20_000 }, (_, i) => ({
      type: 'node' as const,
      node: {
        id: 'table:users',
        kind: 'table',
        layer: 'data',
        title: 'users',
        path: `src/f${i}.ts`,
        line: 1,
        facts: {
          columns: Array.from({ length: 40 }, (_, k) => ({
            name: `c${(i + k) % 3000}`,
            type: 'integer',
            nullable: true,
            primaryKey: false,
          })),
          indexes: [{ name: `ix${i}`, columns: ['c0'], unique: false }],
          rls: 'unknown',
          policies: [],
          source: 'drizzle',
          definedIn: [{ path: `src/f${i}.ts`, line: 1, source: 'drizzle' }],
          models: [`users${i}`],
          mismatches: [],
        },
        evidence: [{ path: `src/f${i}.ts`, line: 1, excerpt: `export const users${i} = pgTable(` }],
        confidence: 'certain',
      } satisfies MapNode,
    }));
    const t0 = performance.now();
    const out = joinTables(found);
    expect(performance.now() - t0).toBeLessThan(3000);
    expect(out).toHaveLength(1);
    const node = out[0]?.type === 'node' ? out[0].node : undefined;
    const columns = (node?.facts.columns ?? []) as Array<{ name: string }>;
    const definedIn = (node?.facts.definedIn ?? []) as Array<{ path: string }>;
    expect([columns.length, columns[0]?.name, columns[1999]?.name]).toEqual([2000, 'c0', 'c1999']);
    // Files in the order of their names, numbers as numbers: f0 … f99.
    expect([definedIn.length, definedIn[0]?.path, definedIn[99]?.path]).toEqual([100, 'src/f0.ts', 'src/f99.ts']);
    expect(node?.evidence.map((e) => e.path)).toEqual(Array.from({ length: 10 }, (_, i) => `src/f${i}.ts`));
    // One index on c0: the first name stays.
    expect(node?.facts.indexes).toEqual([{ name: 'ix0', columns: ['c0'], unique: false }]);
    expect(((node?.facts.models ?? []) as string[]).length).toBe(100);
    expect(node?.facts.mismatches).toEqual([]);
  });
});

describe('[BRM-DEDEKTOR] one table from a Prisma model and its migration', () => {
  const files = {
    'prisma/schema.prisma': lines(
      'datasource db {',
      '  provider = "postgresql"',
      '  url      = env("DATABASE_URL")',
      '}',
      '',
      'model Note {',
      '  id    Int     @id @default(autoincrement())',
      '  body  String',
      '  draft Boolean @default(false)',
      '}',
    ),
    // The migration was made before `draft` was added to the model.
    'prisma/migrations/20240101000000_init/migration.sql': lines(
      '-- CreateTable',
      'CREATE TABLE "Note" (',
      '    "id" SERIAL NOT NULL,',
      '    "body" TEXT NOT NULL,',
      '',
      '    CONSTRAINT "Note_pkey" PRIMARY KEY ("id")',
      ');',
    ),
  };
  const migration = 'prisma/migrations/20240101000000_init/migration.sql';

  it('D-07 and D-08 give one node with the column the migration lacks as a mismatch', async () => {
    const map = await new ProjectIndex(project(files)).scan();
    expect(map.nodes.filter((n) => n.kind === 'table')).toEqual([
      {
        id: 'table:note',
        kind: 'table',
        layer: 'data',
        title: 'Note',
        path: 'prisma/schema.prisma',
        line: 6,
        facts: {
          columns: [
            { name: 'id', type: 'Int', nullable: false, primaryKey: true },
            { name: 'body', type: 'String', nullable: false, primaryKey: false },
            { name: 'draft', type: 'Boolean', nullable: false, primaryKey: false },
          ],
          indexes: [],
          // The migration creates the table and never puts it under row level security: off. The
          // model cannot say; the DDL's answer wins (decision 0024).
          rls: 'disabled',
          policies: [],
          source: 'prisma',
          definedIn: [
            { path: 'prisma/schema.prisma', line: 6, source: 'prisma' },
            { path: migration, line: 2, source: 'sql' },
          ],
          models: ['Note'],
          mismatches: [{ column: 'draft', in: ['prisma'], missingIn: ['sql'] }],
          provider: 'postgresql',
        },
        evidence: [
          { path: 'prisma/schema.prisma', line: 6, excerpt: 'model Note {' },
          { path: migration, line: 2, excerpt: 'CREATE TABLE "Note" (' },
        ],
        confidence: 'certain',
      },
    ]);
    expect(map.coverage.detectorsRun).toEqual(expect.arrayContaining(['D-07', 'D-08']));
  });

  it('the same files give the same map, whatever order they are written in', async () => {
    const reversed = Object.fromEntries(Object.entries(files).reverse());
    const a = await new ProjectIndex(project(files)).scan();
    const b = await new ProjectIndex(project(reversed)).scan();
    expect(comparable(b)).toEqual(comparable(a));
  });
});
