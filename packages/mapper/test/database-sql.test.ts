// group: BRM-DEDEKTOR
// D-07 (SQL schema) and D-20 (Supabase), docs/10 §6.3: tables from DDL, migrations applied in the
// order of their names (create, then alter, then drop), the tolerant reader for what node-sql-parser
// rejects (`likely`), row level security and policies, Supabase functions as endpoints, and hostile
// SQL read in bounded time. Expected values are worked out by hand from the fragments below.
import type { MapNode, ProjectMap } from '@seyir/core';
import { afterAll, describe, expect, it } from 'vitest';
import { prisma } from '../src/detectors/database/prisma.ts';
import { type Step, schemaDrafts } from '../src/detectors/database/schema.ts';
import { readSql } from '../src/detectors/database/sql.ts';
import type { ScanContext } from '../src/detectors/detector.ts';
import { ProjectIndex } from '../src/index/project-index.ts';
import { cleanup, project } from './helpers.ts';

afterAll(cleanup);

const scan = (files: Record<string, string>) => new ProjectIndex(project(files)).scan();
const byId = (a: MapNode, b: MapNode) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0);
const tables = (map: ProjectMap) => map.nodes.filter((n) => n.kind === 'table').sort(byId);
const lines = (...l: string[]) => `${l.join('\n')}\n`;

describe('[BRM-DEDEKTOR] D-07 SQL schema', () => {
  it('reads tables, keys, references and indexes from DDL; data statements are not tables', async () => {
    const map = await scan({
      'db/schema.sql': lines(
        "-- The shop's schema.",
        'CREATE TABLE customers (',
        '  id SERIAL PRIMARY KEY,',
        '  email VARCHAR(255) NOT NULL UNIQUE,',
        '  name TEXT',
        ');',
        '',
        'CREATE TABLE orders (',
        '  id SERIAL PRIMARY KEY,',
        '  customer_id INTEGER NOT NULL REFERENCES customers(id),',
        '  total NUMERIC(10,2) NOT NULL DEFAULT 0,',
        '  placed_at TIMESTAMP WITH TIME ZONE',
        ');',
        '',
        'CREATE INDEX orders_customer_idx ON orders (customer_id);',
        "INSERT INTO customers (email) VALUES ('a@example.com');",
      ),
    });
    expect(tables(map)).toEqual([
      {
        id: 'table:customers',
        kind: 'table',
        layer: 'data',
        title: 'customers',
        path: 'db/schema.sql',
        line: 2,
        facts: {
          columns: [
            { name: 'id', type: 'serial', nullable: false, primaryKey: true },
            { name: 'email', type: 'varchar(255)', nullable: false, primaryKey: false },
            { name: 'name', type: 'text', nullable: true, primaryKey: false },
          ],
          indexes: [{ columns: ['email'], unique: true }],
          rls: 'disabled',
          policies: [],
          source: 'sql',
          definedIn: [{ path: 'db/schema.sql', line: 2, source: 'sql' }],
          models: [],
          mismatches: [],
        },
        evidence: [{ path: 'db/schema.sql', line: 2, excerpt: 'CREATE TABLE customers (' }],
        confidence: 'certain',
      },
      {
        id: 'table:orders',
        kind: 'table',
        layer: 'data',
        title: 'orders',
        path: 'db/schema.sql',
        line: 8,
        facts: {
          columns: [
            { name: 'id', type: 'serial', nullable: false, primaryKey: true },
            {
              name: 'customer_id',
              type: 'integer',
              nullable: false,
              primaryKey: false,
              references: { table: 'customers', column: 'id' },
            },
            { name: 'total', type: 'numeric(10,2)', nullable: false, primaryKey: false },
            { name: 'placed_at', type: 'timestamp with time zone', nullable: true, primaryKey: false },
          ],
          indexes: [{ name: 'orders_customer_idx', columns: ['customer_id'], unique: false }],
          rls: 'disabled',
          policies: [],
          source: 'sql',
          definedIn: [{ path: 'db/schema.sql', line: 8, source: 'sql' }],
          models: [],
          mismatches: [],
        },
        evidence: [{ path: 'db/schema.sql', line: 8, excerpt: 'CREATE TABLE orders (' }],
        confidence: 'certain',
      },
    ]);
  });

  it('applies migrations in the order of their names: create, then alter, then drop (2 before 10)', async () => {
    const map = await scan({
      'migrations/1_create.sql': lines(
        'CREATE TABLE accounts (',
        '  id INTEGER PRIMARY KEY,',
        '  login TEXT NOT NULL,',
        '  legacy_flag BOOLEAN',
        ');',
        'CREATE TABLE sessions (id INTEGER PRIMARY KEY, account_id INTEGER REFERENCES accounts(id));',
      ),
      'migrations/2_alter.sql': lines(
        'ALTER TABLE accounts ADD COLUMN created_at TIMESTAMP NOT NULL;',
        'ALTER TABLE accounts RENAME COLUMN login TO username;',
        'ALTER TABLE accounts DROP COLUMN legacy_flag;',
        'ALTER TABLE accounts ADD COLUMN nickname TEXT;',
      ),
      // In text order this file would come before 2_alter.sql and the nickname would stay.
      'migrations/10_drop.sql': lines('ALTER TABLE accounts DROP COLUMN nickname;', 'DROP TABLE sessions;'),
    });
    expect(tables(map)).toEqual([
      {
        id: 'table:accounts',
        kind: 'table',
        layer: 'data',
        title: 'accounts',
        path: 'migrations/1_create.sql',
        line: 1,
        facts: {
          columns: [
            { name: 'id', type: 'integer', nullable: false, primaryKey: true },
            { name: 'username', type: 'text', nullable: false, primaryKey: false },
            { name: 'created_at', type: 'timestamp', nullable: false, primaryKey: false },
          ],
          indexes: [],
          rls: 'disabled',
          policies: [],
          source: 'sql',
          definedIn: [{ path: 'migrations/1_create.sql', line: 1, source: 'sql' }],
          models: [],
          mismatches: [],
        },
        evidence: [{ path: 'migrations/1_create.sql', line: 1, excerpt: 'CREATE TABLE accounts (' }],
        confidence: 'certain',
      },
    ]);
  });

  it('a statement node-sql-parser rejects is read by the tolerant reader as likely; a table only altered is unsure', async () => {
    const map = await scan({
      'db/schema.sql': lines(
        'CREATE TABLE profiles (',
        '  id uuid PRIMARY KEY,',
        '  owner uuid NOT NULL REFERENCES auth.users ON DELETE SET NULL,',
        '  bio text,',
        '  LIKE base_profile INCLUDING ALL',
        ');',
        'ALTER TABLE audit ADD COLUMN note text;',
      ),
    });
    expect(tables(map)).toEqual([
      {
        id: 'table:audit',
        kind: 'table',
        layer: 'data',
        title: 'audit',
        path: 'db/schema.sql',
        line: 7,
        facts: {
          columns: [{ name: 'note', type: 'text', nullable: true, primaryKey: false }],
          indexes: [],
          rls: 'unknown',
          policies: [],
          source: 'sql',
          definedIn: [],
          models: [],
          mismatches: [],
        },
        evidence: [{ path: 'db/schema.sql', line: 7, excerpt: 'ALTER TABLE audit ADD COLUMN note text;' }],
        confidence: 'unsure',
      },
      {
        id: 'table:profiles',
        kind: 'table',
        layer: 'data',
        title: 'profiles',
        path: 'db/schema.sql',
        line: 1,
        facts: {
          columns: [
            { name: 'id', type: 'uuid', nullable: false, primaryKey: true },
            // `ON DELETE SET NULL` is an action, not the column's nullability.
            { name: 'owner', type: 'uuid', nullable: false, primaryKey: false, references: { table: 'auth.users' } },
            { name: 'bio', type: 'text', nullable: true, primaryKey: false },
          ],
          indexes: [],
          rls: 'disabled',
          policies: [],
          source: 'sql',
          definedIn: [{ path: 'db/schema.sql', line: 1, source: 'sql' }],
          models: [],
          mismatches: [],
        },
        evidence: [{ path: 'db/schema.sql', line: 1, excerpt: 'CREATE TABLE profiles (' }],
        confidence: 'likely',
      },
    ]);
  });

  it('row level security on and off, and the policies of a table', async () => {
    const map = await scan({
      'db/policies.sql': lines(
        'CREATE TABLE notes (id serial PRIMARY KEY, owner_id uuid NOT NULL);',
        'CREATE TABLE tags (id serial PRIMARY KEY);',
        'ALTER TABLE notes ENABLE ROW LEVEL SECURITY;',
        'CREATE POLICY "Owners read" ON notes FOR SELECT TO authenticated USING (auth.uid() = owner_id);',
        'CREATE POLICY owners_write ON public.notes AS RESTRICTIVE FOR UPDATE',
        '  USING (auth.uid() = owner_id) WITH CHECK (auth.uid() = owner_id);',
      ),
    });
    const [notes, tags] = tables(map);
    expect(notes?.facts.rls).toBe('enabled');
    expect(notes?.facts.policies).toEqual([
      {
        name: 'Owners read',
        command: 'SELECT',
        roles: ['authenticated'],
        using: 'auth.uid() = owner_id',
        path: 'db/policies.sql',
        line: 4,
      },
      {
        name: 'owners_write',
        command: 'UPDATE',
        roles: [],
        using: 'auth.uid() = owner_id',
        check: 'auth.uid() = owner_id',
        restrictive: true,
        path: 'db/policies.sql',
        line: 5,
      },
    ]);
    // Row level security makes the schema PostgreSQL's: a table that never enables it has it off.
    expect(tags?.id).toBe('table:tags');
    expect(tags?.facts.rls).toBe('disabled');
    expect(tags?.facts.policies).toEqual([]);
  });

  it('function bodies, DO blocks, triggers, comments, strings and undo migrations make no table', async () => {
    const map = await scan({
      'db/functions.sql': lines(
        'CREATE FUNCTION touch() RETURNS trigger AS $$',
        'BEGIN',
        '  CREATE TABLE inside_body (id int);',
        '  RETURN NEW;',
        'END;',
        '$$ LANGUAGE plpgsql;',
        'CREATE TRIGGER t BEFORE UPDATE ON kept FOR EACH ROW EXECUTE FUNCTION touch();',
        'DO $$ BEGIN CREATE TABLE in_do (id int); END $$;',
        '-- CREATE TABLE in_comment (id int);',
        "SELECT 'CREATE TABLE in_string (id int);';",
      ),
      'db/001_init.sql': lines('CREATE TABLE kept (id int);'),
      'db/001_init_rollback.sql': lines('DROP TABLE kept;'),
    });
    expect(tables(map).map((t) => t.id)).toEqual(['table:kept']);
    expect(map.coverage.detectorsRun).toContain('D-07');
  });
});

describe('[BRM-DEDEKTOR] D-20 Supabase', () => {
  const files = {
    'supabase/migrations/20240101000000_init.sql': lines(
      'create table public.projects (',
      '  id bigint generated always as identity primary key,',
      '  owner uuid not null references auth.users (id),',
      '  name text not null',
      ');',
      'create table public.members (project_id bigint references public.projects, user_id uuid);',
      'alter table public.projects enable row level security;',
      'create policy "Owners manage projects" on public.projects for all to authenticated using (owner = auth.uid());',
    ),
    'supabase/migrations/20240102000000_more.sql': lines(
      'alter table public.members enable row level security;',
      'alter table public.members disable row level security;',
      'drop policy "Owners manage projects" on public.projects;',
      'create policy "Members read" on public.projects for select using (true);',
    ),
    'supabase/functions/send-mail/index.ts': lines(
      "import { serve } from 'https://deno.land/std/http/server.ts';",
      '',
      "serve(async (req) => new Response('ok'));",
    ),
    'supabase/functions/hello/index.ts': lines("Deno.serve(() => new Response('hi'));"),
    'supabase/functions/_shared/index.ts': lines('export const cors = {};'),
  };

  it('migrations in order: row level security per table, policies created and dropped', async () => {
    const map = await scan(files);
    expect(tables(map)).toEqual([
      {
        id: 'table:members',
        kind: 'table',
        layer: 'data',
        title: 'members',
        path: 'supabase/migrations/20240101000000_init.sql',
        line: 6,
        facts: {
          columns: [
            // `references public.projects` names no column: the key of projects.
            {
              name: 'project_id',
              type: 'bigint',
              nullable: true,
              primaryKey: false,
              references: { table: 'projects', column: 'id' },
            },
            { name: 'user_id', type: 'uuid', nullable: true, primaryKey: false },
          ],
          indexes: [],
          rls: 'disabled',
          policies: [],
          source: 'sql',
          definedIn: [{ path: 'supabase/migrations/20240101000000_init.sql', line: 6, source: 'sql' }],
          models: [],
          mismatches: [],
        },
        evidence: [
          {
            path: 'supabase/migrations/20240101000000_init.sql',
            line: 6,
            excerpt: 'create table public.members (project_id bigint references public.projects, user_id uuid);',
          },
        ],
        confidence: 'likely',
      },
      {
        id: 'table:projects',
        kind: 'table',
        layer: 'data',
        title: 'projects',
        path: 'supabase/migrations/20240101000000_init.sql',
        line: 1,
        facts: {
          columns: [
            { name: 'id', type: 'bigint', nullable: false, primaryKey: true },
            {
              name: 'owner',
              type: 'uuid',
              nullable: false,
              primaryKey: false,
              references: { table: 'auth.users', column: 'id' },
            },
            { name: 'name', type: 'text', nullable: false, primaryKey: false },
          ],
          indexes: [],
          rls: 'enabled',
          policies: [
            {
              name: 'Members read',
              command: 'SELECT',
              roles: [],
              using: 'true',
              path: 'supabase/migrations/20240102000000_more.sql',
              line: 4,
            },
          ],
          source: 'sql',
          definedIn: [{ path: 'supabase/migrations/20240101000000_init.sql', line: 1, source: 'sql' }],
          models: [],
          mismatches: [],
        },
        evidence: [
          { path: 'supabase/migrations/20240101000000_init.sql', line: 1, excerpt: 'create table public.projects (' },
        ],
        confidence: 'likely',
      },
    ]);
  });

  it('each function folder is an endpoint at /functions/v1/<name> handled by its file; _shared is not', async () => {
    const map = await scan(files);
    const endpoints = map.nodes.filter((n) => n.kind === 'endpoint' && n.facts.framework === 'supabase').sort(byId);
    const fn = (name: string, line: number, excerpt: string): MapNode => ({
      id: `endpoint:supabase/functions/${name}/index.ts#ANY /functions/v1/${name}`,
      kind: 'endpoint',
      layer: 'api',
      title: `ANY /functions/v1/${name}`,
      path: `supabase/functions/${name}/index.ts`,
      line,
      facts: {
        method: 'ANY',
        path: `/functions/v1/${name}`,
        handler: `supabase/functions/${name}/index.ts`,
        framework: 'supabase',
        params: [],
        // D-19 (A7): a function's caller check (its JWT setting, a check in its code) is not read.
        auth: 'unsure',
      },
      evidence: [{ path: `supabase/functions/${name}/index.ts`, line, excerpt }],
      confidence: 'certain',
    });
    expect(endpoints).toEqual([
      fn('hello', 1, "Deno.serve(() => new Response('hi'));"),
      fn('send-mail', 3, "serve(async (req) => new Response('ok'));"),
    ]);
    const handles = map.edges.filter((e) => e.kind === 'handles' && e.from.includes('#ANY /functions/v1/'));
    expect(handles.map((e) => `${e.from} -> ${e.to} @${e.evidence?.line}`).sort()).toEqual([
      'endpoint:supabase/functions/hello/index.ts#ANY /functions/v1/hello -> file:supabase/functions/hello/index.ts @1',
      'endpoint:supabase/functions/send-mail/index.ts#ANY /functions/v1/send-mail -> file:supabase/functions/send-mail/index.ts @3',
    ]);
  });

  it('without a supabase folder there is no Supabase detector and no function endpoint', async () => {
    const map = await scan({
      'functions/hello/index.ts': lines("Deno.serve(() => new Response('hi'));"),
      'db/migrations/0001.sql': lines('create table things (id int primary key);'),
    });
    expect(map.coverage.detectorsRun).not.toContain('D-20');
    expect(map.nodes.filter((n) => n.facts.framework === 'supabase')).toEqual([]);
    // The SQL is still read, by D-07: a table it creates and never puts under row level security has none.
    expect(tables(map).map((t) => [t.id, t.facts.rls])).toEqual([['table:things', 'disabled']]);
  });
});

describe('[BRM-DEDEKTOR] database readers on hostile text', () => {
  it('long, deep, unbalanced and unclosed SQL and a hostile Prisma file are read in bounded time', () => {
    // About 6900 characters: short enough to be offered to the parser, which rejects it.
    const failing = `CREATE TABLE t (${Array.from({ length: 700 }, (_, i) => `c${i} int`).join(', ')}, generated by default);\n`;
    const cases: Array<[string, string]> = [
      ['one huge statement', `CREATE TABLE t (${'a int, '.repeat(200_000)}z int);`],
      ['long statements every parser rejects', failing.repeat(40)],
      ['deep unbalanced parentheses', `CREATE TABLE t (a int, b ${'('.repeat(5000)}x);\n`.repeat(50)],
      ['an unclosed string', `CREATE TABLE t (a text DEFAULT '${'x'.repeat(1_000_000)}`],
      ['unclosed nested comments', `/*${'/*'.repeat(200_000)}`],
      ['an unclosed dollar quote', `DO $$ ${'BEGIN; '.repeat(100_000)}`],
      ['many statements', 'CREATE TABLE t (a int);\nALTER TABLE t ADD COLUMN b int;\n'.repeat(20_000)],
    ];
    for (const [label, text] of cases) {
      const t0 = performance.now();
      const read = readSql(text, 'x.sql', 'sql');
      const ms = performance.now() - t0;
      expect(ms, label).toBeLessThan(3000);
      expect(read.steps.length, label).toBeLessThanOrEqual(20_000);
    }
    const ctx: ScanContext = { files: [], stacks: [], packageManagers: {}, projectDirs: [''] };
    const hostile = [
      'model A {',
      `  f String @relation(fields: [${'['.repeat(100_000)}])`,
      `  g ${'String @db.VarChar(1) '.repeat(50_000)}`,
      `  @@index([${'a, '.repeat(100_000)}])`,
      `${'"'.repeat(200_001)}`,
      '}',
    ].join('\n');
    const t0 = performance.now();
    const found = prisma.detect({ rel: 'schema.prisma', lang: 'prisma', text: hostile }, ctx);
    expect(performance.now() - t0).toBeLessThan(3000);
    expect(found).toHaveLength(1);
  });

  it('drops and renames that reach into thousands of tables, again and again, take bounded time', () => {
    const at = { path: 'x.sql', line: 1, source: 'sql', excerpt: '' } as const;
    const ref = (key: string) => ({ key, title: key });
    const toHub = { table: 'hub', column: 'id' };
    const steps: Step[] = [];
    for (let i = 0; i < 5000; i++) {
      const columns = Array.from({ length: 20 }, (_, k) => ({
        name: `c${k}`,
        type: 'int',
        nullable: true,
        primaryKey: false,
        unique: false,
        references: toHub,
      }));
      steps.push({
        op: { k: 'create', table: ref(`t${i}`), columns, constraints: [], ifNotExists: false },
        at,
        by: 'parser',
      });
    }
    for (let i = 0; i < 50_000; i++)
      steps.push(
        { op: { k: 'create', table: ref('hub'), columns: [], constraints: [], ifNotExists: false }, at, by: 'parser' },
        { op: { k: 'rename-table', table: ref('hub'), to: ref('hub2') }, at, by: 'parser' },
        { op: { k: 'drop-table', table: ref('hub2') }, at, by: 'parser' },
        { op: { k: 'drop-index', name: `ix${i}` }, at, by: 'parser' },
      );
    const t0 = performance.now();
    const drafts = schemaDrafts(steps, { pg: false });
    expect(performance.now() - t0).toBeLessThan(3000);
    expect(drafts.map((d) => d.key).filter((k) => k.startsWith('hub'))).toEqual([]);
    expect(drafts).toHaveLength(5000);
    // The first rename moved the keys to hub2, and its drop took them.
    expect(drafts.flatMap((d) => d.columns.filter((c) => c.references !== undefined))).toEqual([]);
  });
});
