// group: BRM-DEDEKTOR
// The lens views of the map page (docs/10 §6.2, §6.3, §7.2, §8.3, §8.4, docs/18 §4): what the API,
// data, model, UI and tests lenses make of a map, and what every lens but the architecture one says
// it cannot read (`notRead`, docs/10 §10). The maps are built by hand, then two small projects are
// scanned end to end; every expected row is worked out by hand from the items and edges written
// here and from the rules each lens states (`API_READS` and its kin). A fact of the wrong type is
// left out and its row stays. Their speed on a large map and on hostile facts is measured in perf-lenses.test.ts.
import {
  ApiLens,
  DataLens,
  LENS_IDS,
  LensView,
  type MapNode,
  ModelLens,
  type ProjectMap,
  type RunCommand,
  TestsLens,
  UI_COMPONENTS_MAX,
  UiLens,
} from '@seyir/core';
import { afterAll, describe, expect, it } from 'vitest';
import { ProjectIndex } from '../src/index/project-index.ts';
import { API_READS } from '../src/lenses/api.ts';
import { DATA_READS } from '../src/lenses/data.ts';
import { ENV_READS } from '../src/lenses/env.ts';
import { MODEL_READS } from '../src/lenses/model.ts';
import { TESTS_READS } from '../src/lenses/tests.ts';
import { UI_READS } from '../src/lenses/ui.ts';
import { lens } from '../src/query.ts';
import { LANGUAGES } from '../src/scan/languages.ts';
import { cleanup, project } from './helpers.ts';
import { coverageOf, edge, file, item, languages, lib, mapOf, notReadOf, stackAt } from './lens-fixtures.ts';

afterAll(cleanup);

const lines = (...l: string[]): string => `${l.join('\n')}\n`;
const scan = (files: Record<string, string>): Promise<ProjectMap> => new ProjectIndex(project(files)).scan();

describe('[BRM-DEDEKTOR] the API lens', () => {
  it('each endpoint with its answering file, the tables it reads and writes and the tests of that file', () => {
    const get = 'endpoint:app/api/orders/route.ts#GET /api/orders';
    const post = 'endpoint:server/main.py#POST /items/{id}';
    const broken = 'endpoint:x.ts#GET /broken';
    const map = mapOf(
      [
        item(broken, 'endpoint', 'api', {
          title: 'GET /broken',
          facts: { method: 5, path: null, handler: {}, framework: ['next'], router: 3, params: 'id', auth: true },
        }),
        item(post, 'endpoint', 'api', {
          title: 'POST /items/{id}',
          path: 'server/main.py',
          line: 10,
          confidence: 'likely',
          facts: {
            method: 'POST',
            path: '/items/{id}',
            handler: 'create_item',
            router: 'router',
            framework: 'fastapi',
            params: ['id', 7],
            auth: 'maybe',
          },
        }),
        item(get, 'endpoint', 'api', {
          title: 'GET /api/orders',
          path: 'app/api/orders/route.ts',
          line: 2,
          facts: { method: 'GET', path: '/api/orders', handler: 'GET', framework: 'next', params: [], auth: 'no' },
        }),
        file('app/api/orders/route.ts', 'api'),
        file('server/api.py', 'api'),
        file('server/items.py', 'api'),
        file('tests/orders.test.ts', 'test'),
        file('tests/b.test.ts', 'test'),
        file('tests/test_api.py', 'test'),
        item('table:orders', 'table', 'data', { title: 'orders', path: 'db/schema.sql', line: 3 }),
        item('table:items', 'table', 'data', { title: 'items', path: 'db/schema.sql', line: 9 }),
      ],
      [
        edge(get, 'file:app/api/orders/route.ts', 'handles'),
        // Two answering files: the first in path order is the one.
        edge(post, 'file:server/items.py', 'handles'),
        edge(post, 'file:server/api.py', 'handles'),
        edge(broken, 'library:npm:next', 'handles'),
        edge(get, 'table:orders', 'reads'),
        edge(get, 'table:customers', 'reads'),
        edge(post, 'table:items', 'writes'),
        edge(post, 'table:items', 'writes'),
        edge(post, 'table:orders', 'reads'),
        edge('file:tests/orders.test.ts', 'file:app/api/orders/route.ts', 'tests'),
        edge('file:tests/b.test.ts', 'file:app/api/orders/route.ts', 'tests'),
        edge('file:tests/test_api.py', 'file:server/api.py', 'tests'),
        edge('file:tests/test_items.py', 'file:server/items.py', 'tests'),
      ],
    );
    const view = lens(map, 'api');
    ApiLens.parse(view);
    const orders = { id: 'table:orders', kind: 'table', layer: 'data', title: 'orders', path: 'db/schema.sql' };
    expect(view).toEqual({
      lens: 'api',
      items: [
        {
          id: get,
          method: 'GET',
          path: '/api/orders',
          handler: 'GET',
          framework: 'next',
          params: [],
          file: 'app/api/orders/route.ts',
          line: 2,
          handlerFile: 'app/api/orders/route.ts',
          auth: 'no',
          // `table:customers` is no item on the map.
          reads: [orders],
          writes: [],
          tests: ['tests/b.test.ts', 'tests/orders.test.ts'],
          confidence: 'certain',
        },
        {
          id: post,
          method: 'POST',
          path: '/items/{id}',
          handler: 'create_item',
          framework: 'fastapi',
          router: 'router',
          params: ['id'],
          file: 'server/main.py',
          line: 10,
          handlerFile: 'server/api.py',
          reads: [orders],
          writes: [{ id: 'table:items', kind: 'table', layer: 'data', title: 'items', path: 'db/schema.sql' }],
          tests: ['tests/test_api.py'],
          confidence: 'likely',
        },
        {
          id: broken,
          method: '',
          path: '',
          handler: '',
          framework: '',
          params: [],
          file: '',
          reads: [],
          writes: [],
          tests: [],
          confidence: 'certain',
        },
      ],
    });
  });
});

describe('[BRM-DEDEKTOR] the data lens', () => {
  it('each table in its final shape with what reads and writes it; foreign keys to tables on the map or by name', () => {
    const get = item('endpoint:api/orders.ts#GET /orders', 'endpoint', 'api', {
      title: 'GET /orders',
      path: 'api/orders.ts',
      line: 1,
    });
    const post = item('endpoint:api/orders.ts#POST /orders', 'endpoint', 'api', {
      title: 'POST /orders',
      path: 'api/orders.ts',
      line: 4,
    });
    const map = mapOf(
      [
        item('table:orders', 'table', 'data', {
          title: 'Orders',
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
              { name: 'owner', type: 'uuid', nullable: true, primaryKey: false, references: { table: 'auth.users' } },
              { name: 'org', type: 'bigint', references: { table: 'Public.Orgs', column: 'id' } },
              { name: 'bad_ref', nullable: 'no', references: { table: 7, column: 'id' } },
              { name: 5, type: 'text' },
              'junk',
            ],
            indexes: [
              { name: 'orders_customer_idx', columns: ['customer_id'], unique: false },
              { columns: ['id', 3], unique: 'yes' },
              'x',
              { name: 9, columns: 'id', unique: true },
            ],
            rls: 'enabled',
            policies: [
              {
                name: 'Owners read',
                command: 'SELECT',
                roles: ['authenticated'],
                using: 'auth.uid() = owner',
                path: 'db/policies.sql',
                line: 4,
              },
              { name: 'No line', command: 'ALL', roles: [], path: 'db/policies.sql', line: 0 },
              {
                name: 'Owners write',
                command: 'UPDATE',
                roles: 'authenticated',
                check: 'true',
                restrictive: true,
                path: 'db/policies.sql',
                line: 6,
              },
            ],
            source: 'sql',
            definedIn: [
              { path: 'db/schema.sql', line: 8, source: 'sql' },
              { path: 'prisma/schema.prisma', line: '12', source: 'prisma' },
            ],
            models: ['Order', 4],
            mismatches: [
              { column: 'note', in: ['prisma'], missingIn: ['sql'] },
              { column: 1, in: [], missingIn: [] },
            ],
            provider: 'postgresql',
          },
        }),
        item('table:customers', 'table', 'data', { title: 'customers', path: 'db/schema.sql', line: 2 }),
        item('table:orgs', 'table', 'data', {
          title: 'orgs',
          path: 'db/orgs.sql',
          line: 1,
          confidence: 'unsure',
          facts: { rls: 'on', provider: 3, columns: 'id' },
        }),
        item('table:audit.log', 'table', 'data', {
          title: 'audit.log',
          path: 'db/audit.sql',
          line: 1,
          facts: { columns: [{ name: 'order_id', references: { table: 'public.orders' } }] },
        }),
        get,
        post,
        file('jobs/sync.ts', 'service'),
      ],
      [
        edge(get.id, 'table:orders', 'reads'),
        edge(get.id, 'table:customers', 'reads'),
        edge(post.id, 'table:orders', 'writes'),
        edge(post.id, 'table:orders', 'writes'),
        edge('file:jobs/sync.ts', 'table:orders', 'writes'),
        edge('endpoint:gone#GET /x', 'table:orders', 'reads'),
      ],
    );
    const view = lens(map, 'data');
    DataLens.parse(view);
    const getRef = { id: get.id, kind: 'endpoint', layer: 'api', title: 'GET /orders', path: 'api/orders.ts' };
    const postRef = { id: post.id, kind: 'endpoint', layer: 'api', title: 'POST /orders', path: 'api/orders.ts' };
    const empty = {
      columns: [],
      indexes: [],
      rls: 'unknown',
      policies: [],
      definedIn: [],
      models: [],
      mismatches: [],
      readBy: [],
      writtenBy: [],
    };
    expect(view).toEqual({
      lens: 'data',
      items: [
        {
          ...empty,
          id: 'table:audit.log',
          name: 'audit.log',
          file: 'db/audit.sql',
          line: 1,
          columns: [{ name: 'order_id', references: { table: 'public.orders' } }],
          confidence: 'certain',
        },
        {
          ...empty,
          id: 'table:customers',
          name: 'customers',
          file: 'db/schema.sql',
          line: 2,
          readBy: [getRef],
          confidence: 'certain',
        },
        {
          id: 'table:orders',
          name: 'Orders',
          file: 'db/schema.sql',
          line: 8,
          columns: [
            { name: 'id', type: 'serial', nullable: false, primaryKey: true },
            {
              name: 'customer_id',
              type: 'integer',
              nullable: false,
              primaryKey: false,
              references: { table: 'customers', column: 'id' },
            },
            { name: 'owner', type: 'uuid', nullable: true, primaryKey: false, references: { table: 'auth.users' } },
            { name: 'org', type: 'bigint', references: { table: 'Public.Orgs', column: 'id' } },
            { name: 'bad_ref' },
          ],
          indexes: [
            { name: 'orders_customer_idx', columns: ['customer_id'], unique: false },
            { columns: ['id'], unique: false },
            { columns: [], unique: true },
          ],
          rls: 'enabled',
          policies: [
            {
              name: 'Owners read',
              command: 'SELECT',
              roles: ['authenticated'],
              using: 'auth.uid() = owner',
              path: 'db/policies.sql',
              line: 4,
            },
            {
              name: 'Owners write',
              command: 'UPDATE',
              roles: [],
              check: 'true',
              restrictive: true,
              path: 'db/policies.sql',
              line: 6,
            },
          ],
          definedIn: [{ path: 'db/schema.sql', line: 8, source: 'sql' }],
          models: ['Order'],
          mismatches: [{ column: 'note', in: ['prisma'], missingIn: ['sql'] }],
          provider: 'postgresql',
          // `endpoint:gone` is no item; the repeated write is one.
          readBy: [getRef],
          writtenBy: [
            postRef,
            { id: 'file:jobs/sync.ts', kind: 'file', layer: 'service', title: 'jobs/sync.ts', path: 'jobs/sync.ts' },
          ],
          confidence: 'certain',
        },
        { ...empty, id: 'table:orgs', name: 'orgs', file: 'db/orgs.sql', line: 1, confidence: 'unsure' },
      ],
      relations: [
        { from: 'table:audit.log', column: 'order_id', to: 'table:orders', known: true },
        { from: 'table:orders', column: 'customer_id', to: 'table:customers', toColumn: 'id', known: true },
        // `Public.Orgs` is `orgs` on the map: lower case, the default schema dropped.
        { from: 'table:orders', column: 'org', to: 'table:orgs', toColumn: 'id', known: true },
        { from: 'table:orders', column: 'owner', to: 'auth.users', known: false },
      ],
    });
  });
});

describe('[BRM-DEDEKTOR] the model lens', () => {
  const chat = 'endpoint:app/api/chat/route.ts#POST /api/chat';
  const three = 'endpoint:app/three.ts#GET /three';
  const four = 'endpoint:app/four.ts#GET /four';
  const own = 'endpoint:lib/ai.ts#GET /ai';
  const env = (name: string, facts: Record<string, unknown>): MapNode =>
    item(`env-var:${name}`, 'env-var', 'config', { title: name, facts });
  const map = mapOf(
    [
      file('app/api/chat/route.ts', 'api'),
      file('app/two.ts', 'service'),
      file('app/three.ts', 'api'),
      file('app/four.ts', 'api'),
      file('lib/agent.ts', 'service'),
      file('lib/ai.ts', 'ai'),
      file('lib/keys.ts', 'config'),
      file('lib/deep.ts', 'config'),
      file('worker/run.py', 'ai'),
      item(chat, 'endpoint', 'api', { title: 'POST /api/chat', path: 'app/api/chat/route.ts', line: 1 }),
      item(three, 'endpoint', 'api', { title: 'GET /three', path: 'app/three.ts', line: 1 }),
      item(four, 'endpoint', 'api', { title: 'GET /four', path: 'app/four.ts', line: 1 }),
      item(own, 'endpoint', 'api', { title: 'GET /ai', path: 'lib/ai.ts', line: 40 }),
      item('endpoint:app/none.ts#GET /none', 'endpoint', 'api', { title: 'GET /none', path: 'app/none.ts' }),
      item('model-call:lib/ai.ts:12', 'model-call', 'ai', {
        title: 'chat.completions.create',
        path: 'lib/ai.ts',
        line: 12,
        facts: {
          provider: 'openai',
          sdk: 'openai',
          call: 'chat.completions.create',
          model: 'gpt-4o',
          streaming: true,
          tools: 'yes',
          models: ['gpt-4o', 'gpt-4o-mini', 3],
        },
      }),
      item('model-call:lib/ai.ts:30', 'model-call', 'ai', {
        title: 'messages.create',
        path: 'lib/ai.ts',
        line: 30,
        facts: { provider: 'anthropic', sdk: '@anthropic-ai/sdk', call: 'messages.create', model: '', tools: true },
      }),
      item('model-call:worker/run.py:5', 'model-call', 'ai', {
        title: 'call',
        path: 'worker/run.py',
        line: 5,
        confidence: 'likely',
        facts: { provider: 7, sdk: null, call: ['x'], model: 'gpt-4o', streaming: 'true', models: 'claude' },
      }),
      item('prompt-file:prompts/system.md', 'prompt-file', 'ai', {
        title: 'system.md',
        path: 'prompts/system.md',
        line: 1,
        facts: { format: 'markdown', reason: 'folder' },
      }),
      item('prompt-file:prompts/unused.txt', 'prompt-file', 'ai', {
        title: 'unused.txt',
        path: 'prompts/unused.txt',
        facts: { format: 3, reason: ['folder'] },
      }),
      env('OPENAI_API_KEY', {
        name: 'OPENAI_API_KEY',
        usedIn: [{ path: 'lib/keys.ts', line: 3 }],
        clientExposed: false,
      }),
      // No name fact: the title is the name.
      env('GITHUB_TOKEN', { usedIn: [{ path: 'lib/keys.ts', line: 4 }] }),
      env('NEXT_PUBLIC_AI_TOKEN', {
        name: 'NEXT_PUBLIC_AI_TOKEN',
        usedIn: [{ path: 'lib/ai.ts', line: 2 }],
        clientExposed: true,
      }),
      env('DATABASE_URL', { name: 'DATABASE_URL', usedIn: [{ path: 'lib/ai.ts', line: 3 }] }),
      env('SESSION_SECRET', { name: 'SESSION_SECRET', usedIn: [{ path: 'lib/agent.ts', line: 1 }] }),
      env('STRIPE_SECRET_KEY', { name: 'STRIPE_SECRET_KEY', usedIn: [{ path: 'lib/deep.ts', line: 1 }] }),
      env('ANTHROPIC_API_KEY', {
        name: 'ANTHROPIC_API_KEY',
        usedIn: [{ path: 'worker/run.py', line: 2 }, { path: 5 }, 'junk', null],
        clientExposed: 'yes',
      }),
    ],
    [
      // lib/ai.ts is step 0; agent 1; the chat route and two 2; three 3; four would be 4.
      edge('file:app/api/chat/route.ts', 'file:lib/agent.ts', 'imports'),
      edge('file:app/two.ts', 'file:lib/agent.ts', 'imports'),
      edge('file:app/three.ts', 'file:app/two.ts', 'imports'),
      edge('file:app/four.ts', 'file:app/three.ts', 'imports'),
      edge('file:lib/agent.ts', 'file:lib/ai.ts', 'imports'),
      edge('file:lib/agent.ts', 'file:app/two.ts', 'imports'),
      edge('file:lib/ai.ts', 'file:lib/keys.ts', 'imports'),
      edge('file:lib/ai.ts', 'library:npm:openai', 'imports'),
      edge('file:lib/keys.ts', 'file:lib/deep.ts', 'imports'),
      edge(chat, 'file:app/api/chat/route.ts', 'handles'),
      edge(three, 'file:app/three.ts', 'handles'),
      edge(four, 'file:app/four.ts', 'handles'),
      edge(own, 'file:lib/ai.ts', 'handles'),
      edge('model-call:lib/ai.ts:12', 'prompt-file:prompts/system.md', 'references'),
      edge('model-call:lib/ai.ts:12', 'env-var:OPENAI_API_KEY', 'references'),
      edge('model-call:lib/ai.ts:30', 'prompt-file:prompts/system.md', 'references'),
      edge('model-call:lib/ai.ts:30', 'prompt-file:prompts/system.md', 'references'),
      edge('model-call:worker/run.py:5', 'prompt-file:missing.md', 'references'),
      edge('file:lib/agent.ts', 'prompt-file:prompts/unused.txt', 'references'),
    ],
  );

  it('each call with the endpoints three imports away, its prompt files and the key-like variables near it', () => {
    const view = lens(map, 'model');
    ModelLens.parse(view);
    const endpoints = [
      { id: chat, kind: 'endpoint', layer: 'api', title: 'POST /api/chat', path: 'app/api/chat/route.ts' },
      { id: three, kind: 'endpoint', layer: 'api', title: 'GET /three', path: 'app/three.ts' },
      { id: own, kind: 'endpoint', layer: 'api', title: 'GET /ai', path: 'lib/ai.ts' },
    ];
    const system = {
      id: 'prompt-file:prompts/system.md',
      kind: 'prompt-file',
      layer: 'ai',
      title: 'system.md',
      path: 'prompts/system.md',
    };
    // In lib/ai.ts or lib/keys.ts, which it imports; not in lib/agent.ts (it imports ai) nor lib/deep.ts (two away).
    const keys = [
      { name: 'GITHUB_TOKEN', clientExposed: false },
      { name: 'NEXT_PUBLIC_AI_TOKEN', clientExposed: true },
      { name: 'OPENAI_API_KEY', clientExposed: false },
    ];
    expect(view).toEqual({
      lens: 'model',
      items: [
        {
          id: 'model-call:lib/ai.ts:12',
          provider: 'openai',
          sdk: 'openai',
          call: 'chat.completions.create',
          model: 'gpt-4o',
          streaming: true,
          file: 'lib/ai.ts',
          line: 12,
          endpoints,
          endpointsTotal: 3,
          prompts: [system],
          keys,
          confidence: 'certain',
        },
        {
          id: 'model-call:lib/ai.ts:30',
          provider: 'anthropic',
          sdk: '@anthropic-ai/sdk',
          call: 'messages.create',
          tools: true,
          file: 'lib/ai.ts',
          line: 30,
          endpoints,
          endpointsTotal: 3,
          prompts: [system],
          keys,
          confidence: 'certain',
        },
        {
          id: 'model-call:worker/run.py:5',
          provider: '',
          sdk: '',
          call: '',
          model: 'gpt-4o',
          file: 'worker/run.py',
          line: 5,
          endpoints: [],
          endpointsTotal: 0,
          prompts: [],
          keys: [{ name: 'ANTHROPIC_API_KEY', clientExposed: false }],
          confidence: 'likely',
        },
      ],
      prompts: [
        {
          id: 'prompt-file:prompts/system.md',
          title: 'system.md',
          file: 'prompts/system.md',
          line: 1,
          format: 'markdown',
          reason: 'folder',
          usedBy: 2,
          confidence: 'certain',
        },
        // A file referencing it is no model call.
        {
          id: 'prompt-file:prompts/unused.txt',
          title: 'unused.txt',
          file: 'prompts/unused.txt',
          format: '',
          reason: '',
          usedBy: 0,
          confidence: 'certain',
        },
      ],
      models: [
        { name: 'gpt-4o', files: ['lib/ai.ts', 'worker/run.py'] },
        { name: 'gpt-4o-mini', files: ['lib/ai.ts'] },
      ],
    });
  });
});

describe('[BRM-DEDEKTOR] the UI lens', () => {
  const stack = (name: string, path: string) => ({ kind: 'framework' as const, name, path, evidence: [] });
  const run = (kind: RunCommand['kind'], name: string, command: string, at: string, line: number): RunCommand => ({
    kind,
    name,
    command,
    source: 'package.json',
    path: at === 'package.json' ? '' : at.slice(0, at.lastIndexOf('/')),
    evidence: { path: at, line, excerpt: `"${name}": "…",` },
  });

  it('pages, component files (pages/ is routes only where a file router is) and the dev and start commands', () => {
    const paths = [
      'apps/web/pages/Home.tsx',
      'apps/web/app/page.tsx',
      'apps/web/app/layout.tsx',
      'apps/web/app/dashboard/Chart.tsx',
      'apps/web/components/nav.tsx',
      'apps/webshop/pages/Cart.tsx',
      'apps/admin/src/pages/Users.tsx',
      'apps/admin/src/Button.stories.tsx',
      'apps/admin/src/App.test.tsx',
      'apps/admin/src/main.tsx',
      'apps/admin/src/views/Settings/index.tsx',
      'apps/admin/src/Widget.vue',
    ];
    const dev = { ...run('dev', 'dev', 'pnpm run dev', 'apps/web/package.json', 5), port: 4000 };
    const start = run('start', 'start', 'pnpm run start', 'apps/web/package.json', 6);
    const adminDev = run('dev', 'dev', 'pnpm run dev', 'apps/admin/package.json', 4);
    const map = mapOf(
      [
        ...paths.map((p) => file(p, 'frontend')),
        item('page:apps/web/app/page.tsx#/', 'page', 'frontend', {
          title: '/',
          path: 'apps/web/app/page.tsx',
          line: 1,
          facts: { route: '/', framework: 'next' },
        }),
        // No route fact: the title is the route.
        item('page:apps/admin/src/routes.tsx#/users', 'page', 'frontend', {
          title: '/users',
          path: 'apps/admin/src/routes.tsx',
          line: 7,
          confidence: 'likely',
          facts: { route: 5, framework: 'react-router' },
        }),
      ],
      [],
      {
        stacks: [stack('next', 'apps/web'), stack('react', 'apps/admin'), stack('vite', 'apps/admin')],
        runCommands: [
          run('install', 'install', 'pnpm install', 'package.json', 1),
          adminDev,
          run('build', 'build', 'pnpm run build', 'apps/web/package.json', 4),
          dev,
          start,
          run('test', 'test', 'pnpm run test', 'apps/web/package.json', 7),
        ],
      },
    );
    const view = lens(map, 'ui');
    UiLens.parse(view);
    expect(view).toEqual({
      lens: 'ui',
      pages: [
        {
          id: 'page:apps/admin/src/routes.tsx#/users',
          route: '/users',
          framework: 'react-router',
          file: 'apps/admin/src/routes.tsx',
          line: 7,
          confidence: 'likely',
        },
        {
          id: 'page:apps/web/app/page.tsx#/',
          route: '/',
          framework: 'next',
          file: 'apps/web/app/page.tsx',
          line: 1,
          confidence: 'certain',
        },
      ],
      // Next.js routes apps/web only: apps/webshop and apps/admin keep their pages/ components.
      components: [
        'apps/admin/src/Widget.vue',
        'apps/admin/src/pages/Users.tsx',
        'apps/admin/src/views/Settings/index.tsx',
        'apps/web/app/dashboard/Chart.tsx',
        'apps/web/components/nav.tsx',
        'apps/webshop/pages/Cart.tsx',
      ],
      componentsTotal: 6,
      devServers: [adminDev, dev, start],
    });
  });

  it('a file router at the root takes pages/ from every folder; without one they are components', () => {
    const files = ['pages/About.tsx', 'src/pages/Team.tsx', 'app/Header.tsx'].map((p) => file(p, 'frontend'));
    const routed = lens(mapOf(files, [], { stacks: [stack('astro', '')] }), 'ui');
    expect(routed).toMatchObject({ components: ['app/Header.tsx'], componentsTotal: 1 });
    expect(lens(mapOf(files), 'ui')).toMatchObject({
      components: ['app/Header.tsx', 'pages/About.tsx', 'src/pages/Team.tsx'],
      componentsTotal: 3,
    });
  });

  it(`lists at most ${UI_COMPONENTS_MAX} component files, the first in path order, and counts them all`, () => {
    const files = Array.from({ length: 600 }, (_, i) => file(`components/C${i}.tsx`, 'frontend'));
    const view = UiLens.parse(lens(mapOf(files), 'ui'));
    expect(view.componentsTotal).toBe(600);
    expect(view.components).toHaveLength(500);
    // C0, then everything starting with 1 (C1, C10, C100…C109, C11, …: 111 names), then 2, 3, 4, and
    // the 500th is the 55th name starting with 5: C5, C50, C500…C509, …, C54, C540…C548.
    expect(view.components.slice(0, 4)).toEqual([
      'components/C0.tsx',
      'components/C1.tsx',
      'components/C10.tsx',
      'components/C100.tsx',
    ]);
    expect(view.components[499]).toBe('components/C548.tsx');
  });
});

describe('[BRM-DEDEKTOR] the tests lens', () => {
  it('suites, code files some test imports and those none does per layer, endpoints no test reaches', () => {
    const map = mapOf(
      [
        item('test-suite:services/api#pytest', 'test-suite', 'test', {
          title: 'pytest (services/api)',
          confidence: 'likely',
          facts: { framework: 'pytest', files: 2, tests: -1, config: 4, coverage: { percent: 140, path: 'x' } },
        }),
        item('test-suite:#vitest', 'test-suite', 'test', {
          title: 'vitest',
          facts: {
            framework: 'vitest',
            files: 3,
            tests: 12,
            config: 'vitest.config.ts',
            coverage: { percent: 81.5, path: 'coverage/coverage-summary.json' },
          },
        }),
        // A folder may hold `#`: the framework is after the last one.
        item('test-suite:odd#dir#jest', 'test-suite', 'test', { facts: { files: 2.5, tests: '7' } }),
        file('src/api/orders.ts', 'api', { importedBy: 1 }),
        file('src/api/users.ts', 'api'),
        file('src/lib/money.ts', 'service', { importedBy: 2 }),
        file('src/ui/App.tsx', 'frontend'),
        file('src/ui/Old.tsx', 'frontend'),
        file('src/db/client.ts', 'data'),
        // Not code files a test could import: no imports read, the test layer, the test side.
        file('src/db/schema.ts', 'data', { importedBy: '3' }),
        file('README.md', 'docs', {}),
        file('tests/orders.test.ts', 'test'),
        file('src/__mocks__/db.ts', 'data'),
        item('endpoint:src/api/orders.ts#GET /orders', 'endpoint', 'api', {
          title: 'GET /orders',
          path: 'src/api/orders.ts',
          line: 1,
        }),
        item('endpoint:src/api/users.ts#GET /users', 'endpoint', 'api', {
          title: 'GET /users',
          path: 'src/api/users.ts',
          line: 1,
        }),
        item('endpoint:src/api/users.ts#POST /users', 'endpoint', 'api', {
          title: 'POST /users',
          path: 'src/api/users.ts',
          line: 5,
        }),
      ],
      [
        edge('file:tests/orders.test.ts', 'file:src/api/orders.ts', 'tests'),
        edge('file:tests/money.test.ts', 'file:src/lib/money.ts', 'tests'),
        edge('file:tests/db.test.ts', 'file:src/db/client.ts', 'tests'),
        edge('file:tests/orders.test.ts', 'file:src/db/schema.ts', 'tests'),
        // An import is no test.
        edge('file:tests/orders.test.ts', 'file:src/api/users.ts', 'imports'),
        edge('endpoint:src/api/orders.ts#GET /orders', 'file:src/api/orders.ts', 'handles'),
        edge('endpoint:src/api/users.ts#GET /users', 'file:src/api/users.ts', 'handles'),
      ],
    );
    const view = lens(map, 'tests');
    TestsLens.parse(view);
    expect(view).toEqual({
      lens: 'tests',
      items: [
        {
          id: 'test-suite:#vitest',
          framework: 'vitest',
          dir: '',
          files: 3,
          tests: 12,
          config: 'vitest.config.ts',
          coverage: { percent: 81.5, path: 'coverage/coverage-summary.json' },
          confidence: 'certain',
        },
        { id: 'test-suite:odd#dir#jest', framework: 'jest', dir: 'odd#dir', files: 0, tests: 0, confidence: 'certain' },
        {
          id: 'test-suite:services/api#pytest',
          framework: 'pytest',
          dir: 'services/api',
          files: 2,
          tests: 0,
          confidence: 'likely',
        },
      ],
      tested: { api: 1, service: 1, data: 1 },
      untested: { frontend: 2, api: 1 },
      untestedEndpoints: [
        {
          id: 'endpoint:src/api/users.ts#GET /users',
          kind: 'endpoint',
          layer: 'api',
          title: 'GET /users',
          path: 'src/api/users.ts',
        },
        // No answering file: nothing a test could import.
        {
          id: 'endpoint:src/api/users.ts#POST /users',
          kind: 'endpoint',
          layer: 'api',
          title: 'POST /users',
          path: 'src/api/users.ts',
        },
      ],
    });
    // Layers in their order (docs/01 §3); the last run is the engine's to add.
    expect(Object.keys((view as TestsLens).tested)).toEqual(['api', 'service', 'data']);
    expect(Object.keys((view as TestsLens).untested)).toEqual(['frontend', 'api']);
    expect('lastRun' in view).toBe(false);
  });
});

describe('[BRM-DEDEKTOR] every lens', () => {
  it('answers by its schema, the same view whatever the order of the items and edges; every lens has its detectors', () => {
    const map = mapOf(
      [
        file('src/a.ts', 'api'),
        file('src/b.tsx', 'frontend'),
        file('src/C.tsx', 'frontend'),
        item('endpoint:src/a.ts#GET /a', 'endpoint', 'api', { path: 'src/a.ts', line: 1, facts: { method: 'GET' } }),
        item('model-call:src/a.ts:3', 'model-call', 'ai', { path: 'src/a.ts', line: 3, facts: { model: 'm' } }),
        item('table:t', 'table', 'data', {
          path: 'db.sql',
          line: 1,
          facts: { columns: [{ name: 'u', references: { table: 'u' } }] },
        }),
        item('table:u', 'table', 'data', { path: 'db.sql', line: 4 }),
        item('test-suite:#vitest', 'test-suite', 'test', { facts: { files: 1, tests: 1 } }),
      ],
      [
        edge('endpoint:src/a.ts#GET /a', 'file:src/a.ts', 'handles'),
        edge('endpoint:src/a.ts#GET /a', 'table:t', 'reads'),
        edge('file:src/b.tsx', 'file:src/a.ts', 'imports'),
        edge('file:src/C.tsx', 'file:src/b.tsx', 'imports'),
        edge('file:src/a.test.ts', 'file:src/a.ts', 'tests'),
      ],
      { stacks: [{ kind: 'framework', name: 'next', path: '', evidence: [] }] },
    );
    const reversed = { ...map, nodes: [...map.nodes].reverse(), edges: [...map.edges].reverse() };
    for (const id of LENS_IDS) {
      const view = LensView.parse(lens(map, id));
      expect(view.lens).toBe(id);
      expect('unavailable' in view, id).toBe(false);
      if (id !== 'architecture') expect(lens(reversed, id), id).toEqual(lens(map, id));
    }
  });
});

describe('[BRM-DEDEKTOR] the lenses of a scanned project', () => {
  const pkg = lines(
    '{',
    '  "name": "shop",',
    '  "scripts": {',
    '    "dev": "next dev -p 4000",',
    '    "start": "next start",',
    '    "test": "vitest run"',
    '  },',
    '  "dependencies": { "next": "15.0.0", "react": "19.0.0" },',
    '  "devDependencies": { "vitest": "2.1.0" }',
    '}',
  );
  const page = (name: string): string => `export default function ${name}() {\n  return null;\n}\n`;
  const shop = {
    'package.json': pkg,
    'app/page.tsx': page('Home'),
    'app/about/page.tsx': page('About'),
    'app/layout.tsx': page('Layout'),
    'app/api/orders/route.ts': lines(
      "import { addOrder, listOrders } from '../../../lib/orders';",
      'export async function GET() {',
      '  return Response.json(listOrders());',
      '}',
      'export async function POST(request: Request) {',
      '  return Response.json(addOrder(await request.json()));',
      '}',
    ),
    'app/api/health/route.ts': lines('export function GET() {', "  return new Response('ok');", '}'),
    'lib/orders.ts': lines('export const listOrders = () => [];', 'export const addOrder = (o: unknown) => o;'),
    'components/Nav.tsx': page('Nav'),
    'components/ui/button.tsx': page('Button'),
    'tests/orders.test.ts': lines(
      "import { expect, it } from 'vitest';",
      "import { GET } from '../app/api/orders/route';",
      "it('lists orders', async () => {",
      '  expect((await GET()).status).toBe(200);',
      '});',
    ),
  };
  const health = 'endpoint:app/api/health/route.ts#GET /api/health';

  it('a Next.js shop: the API, UI and tests lenses', async () => {
    const map = await scan(shop);
    const orders = (method: string, line: number) => ({
      id: `endpoint:app/api/orders/route.ts#${method} /api/orders`,
      method,
      path: '/api/orders',
      handler: method,
      framework: 'next',
      params: [],
      file: 'app/api/orders/route.ts',
      line,
      handlerFile: 'app/api/orders/route.ts',
      reads: [],
      writes: [],
      tests: ['tests/orders.test.ts'],
      confidence: 'certain',
      // D-19: no middleware, no session read in the route file: nobody is asked to sign in.
      auth: 'no',
    });
    expect(ApiLens.parse(lens(map, 'api'))).toEqual({
      lens: 'api',
      items: [
        {
          id: health,
          method: 'GET',
          path: '/api/health',
          handler: 'GET',
          framework: 'next',
          params: [],
          file: 'app/api/health/route.ts',
          line: 1,
          handlerFile: 'app/api/health/route.ts',
          reads: [],
          writes: [],
          tests: [],
          confidence: 'certain',
          auth: 'no',
        },
        orders('GET', 2),
        orders('POST', 5),
      ],
    });

    expect(UiLens.parse(lens(map, 'ui'))).toEqual({
      lens: 'ui',
      pages: [
        {
          id: 'page:app/about/page.tsx#/about',
          route: '/about',
          framework: 'next',
          file: 'app/about/page.tsx',
          line: 1,
          confidence: 'certain',
        },
        {
          id: 'page:app/page.tsx#/',
          route: '/',
          framework: 'next',
          file: 'app/page.tsx',
          line: 1,
          confidence: 'certain',
        },
      ],
      // The app/ page and layout files are routes, not components.
      components: ['components/Nav.tsx', 'components/ui/button.tsx'],
      componentsTotal: 2,
      devServers: [
        {
          kind: 'dev',
          name: 'dev',
          command: 'npm run dev',
          source: 'package.json',
          path: '',
          evidence: { path: 'package.json', line: 4, excerpt: '"dev": "next dev -p 4000",' },
          port: 4000,
        },
        {
          kind: 'start',
          name: 'start',
          command: 'npm run start',
          source: 'package.json',
          path: '',
          evidence: { path: 'package.json', line: 5, excerpt: '"start": "next start",' },
        },
      ],
    });

    // Code files outside the test layer: the three app/ files and the two components (frontend),
    // the two routes (api; the orders route is imported by the test), lib/orders.ts (service).
    expect(TestsLens.parse(lens(map, 'tests'))).toEqual({
      lens: 'tests',
      items: [{ id: 'test-suite:#vitest', framework: 'vitest', dir: '', files: 1, tests: 1, confidence: 'certain' }],
      tested: { api: 1 },
      untested: { frontend: 5, api: 1, service: 1 },
      untestedEndpoints: [
        { id: health, kind: 'endpoint', layer: 'api', title: 'GET /api/health', path: 'app/api/health/route.ts' },
      ],
    });
    expect(lens(map, 'model')).toEqual({ lens: 'model', items: [], prompts: [], models: [] });
  });

  it('a SQL migration with foreign keys: the data lens and its relations', async () => {
    const map = await scan({
      'migrations/1_init.sql': lines(
        'CREATE TABLE customers (',
        '  id SERIAL PRIMARY KEY,',
        '  email TEXT NOT NULL',
        ');',
        'CREATE TABLE orders (',
        '  id SERIAL PRIMARY KEY,',
        '  customer_id INTEGER NOT NULL REFERENCES customers(id),',
        '  owner_id uuid REFERENCES auth.users (id)',
        ');',
      ),
      'migrations/2_index.sql': lines('CREATE INDEX orders_customer_idx ON orders (customer_id);'),
    });
    const none = { rls: 'disabled', policies: [], models: [], mismatches: [], readBy: [], writtenBy: [] };
    expect(DataLens.parse(lens(map, 'data'))).toEqual({
      lens: 'data',
      items: [
        {
          ...none,
          id: 'table:customers',
          name: 'customers',
          file: 'migrations/1_init.sql',
          line: 1,
          columns: [
            { name: 'id', type: 'serial', nullable: false, primaryKey: true },
            { name: 'email', type: 'text', nullable: false, primaryKey: false },
          ],
          indexes: [],
          definedIn: [{ path: 'migrations/1_init.sql', line: 1, source: 'sql' }],
          confidence: 'certain',
        },
        {
          ...none,
          id: 'table:orders',
          name: 'orders',
          file: 'migrations/1_init.sql',
          line: 5,
          columns: [
            { name: 'id', type: 'serial', nullable: false, primaryKey: true },
            {
              name: 'customer_id',
              type: 'integer',
              nullable: false,
              primaryKey: false,
              references: { table: 'customers', column: 'id' },
            },
            {
              name: 'owner_id',
              type: 'uuid',
              nullable: true,
              primaryKey: false,
              references: { table: 'auth.users', column: 'id' },
            },
          ],
          indexes: [{ name: 'orders_customer_idx', columns: ['customer_id'], unique: false }],
          definedIn: [{ path: 'migrations/1_init.sql', line: 5, source: 'sql' }],
          confidence: 'certain',
        },
      ],
      relations: [
        { from: 'table:orders', column: 'customer_id', to: 'table:customers', toColumn: 'id', known: true },
        // Supabase's auth schema is not in the project: the name as written.
        { from: 'table:orders', column: 'owner_id', to: 'auth.users', toColumn: 'id', known: false },
      ],
    });
  });
});

// --- What a lens cannot read (docs/10 §10) ------------------------------------------------------

describe('[BRM-DEDEKTOR] what each lens says it cannot read (notRead)', () => {
  // A Go server beside Python scripts and a Nuxt app, an Angular admin, a SvelteKit site and a plain
  // Svelte widget; a Dockerfile and GitLab CI; libraries some lens has no detector for.
  const nodes = [
    file('main.go', 'api'),
    file('setup.py', 'config'),
    file('tools/setup.py', 'config'),
    file('android/build.gradle.kts', 'config'),
    file('package.json', 'config'),
    lib('go', 'github.com/go-chi/chi/v5'),
    lib('go', 'github.com/go-chi/render'),
    lib('npm', 'typeorm'),
    lib('npm', '@cucumber/cucumber'),
    lib('npm', 'vitest'),
    lib('pypi', 'transformers'),
    lib('pypi', 'anthropic'),
    lib('pypi', 'python-decouple'),
    lib('pypi', 'jinja2'),
  ];
  const map = mapOf(nodes, [], {
    stacks: [
      stackAt('language', 'go', ''),
      stackAt('language', 'python', ''),
      stackAt('framework', 'nuxt', 'apps/shop'),
      stackAt('framework', 'nuxt', 'apps/blog'),
      stackAt('framework', 'angular', 'apps/admin'),
      stackAt('framework', 'svelte', 'apps/site'),
      stackAt('framework', 'sveltekit', 'apps/site'),
      stackAt('framework', 'svelte', 'apps/widget'),
      stackAt('framework', 'fastapi', ''),
      stackAt('framework', 'flask', 'legacy'),
      stackAt('container', 'docker', ''),
      stackAt('container', 'docker-compose', ''),
      stackAt('ci', 'gitlab-ci', ''),
      stackAt('ci', 'github-actions', ''),
      stackAt('data-tool', 'prisma', ''),
    ],
    // HTML is no code language, so the coverage never lists it; a map that does still shows it nowhere.
    coverage: coverageOf(
      languages(
        ['go', 14, 'inventory-only'],
        ['python', 9, 'full'],
        ['html', 5, 'inventory-only'],
        ['shell', 4, 'inventory-only'],
        ['sql', 3, 'inventory-only'],
        ['vue', 2, 'inventory-only'],
        ['prisma', 1, 'inventory-only'],
        ['notebook', 1, 'inventory-only'],
      ),
    ),
  });

  it('each lens names the counted-only languages that can hold what it shows, then its unread stacks and libraries', () => {
    const go = { what: 'go', files: 14 };
    const shell = { what: 'shell', files: 4 };
    const vue = { what: 'vue', files: 2 };
    const prisma = { what: 'prisma', files: 1 };
    const notebook = { what: 'notebook', files: 1 };
    // Languages in the coverage's order (most files first), then stacks in the map's order (Nuxt
    // once for its two folders; SvelteKit's `+server` routes are read by no endpoint detector), then
    // libraries in id order. Python is read; docker is no API concern. SQL and Prisma define tables,
    // a shell script or a notebook answers no request, a Vue component holds no route.
    expect(notReadOf(lens(map, 'api'))).toEqual([
      go,
      { what: 'nuxt' },
      { what: 'sveltekit' },
      { what: 'github.com/go-chi/chi/v5' },
    ]);
    // D-07 and D-08 read SQL and Prisma files; a notebook's cells query tables D-21 does not read;
    // TypeORM's entities are read by no table detector.
    expect(notReadOf(lens(map, 'data'))).toEqual([go, notebook, { what: 'typeorm' }]);
    // A Vue component's script and a notebook's cells can call a model.
    expect(notReadOf(lens(map, 'model'))).toEqual([go, vue, notebook, { what: 'transformers' }]);
    // Vue files are listed as components; Svelte beside SvelteKit in apps/site is SvelteKit's, the
    // widget's is not; Flask renders Jinja templates no detector reads.
    expect(notReadOf(lens(map, 'ui'))).toEqual([
      go,
      { what: 'angular' },
      { what: 'svelte' },
      { what: 'flask' },
      { what: 'jinja2' },
    ]);
    // A shell script can be a test suite (Bats); a component or a notebook is none.
    expect(notReadOf(lens(map, 'tests'))).toEqual([go, shell, { what: '@cucumber/cucumber' }]);
    // docker-compose and GitHub Actions are read; a Dockerfile and GitLab CI are not. A shell script,
    // a component's `import.meta.env`, Prisma's `env("…")` and a notebook read variables D-15 does
    // not open; SQL reads none.
    expect(notReadOf(lens(map, 'env'))).toEqual([
      go,
      shell,
      vue,
      prisma,
      notebook,
      { what: 'docker' },
      { what: 'gitlab-ci' },
      { what: 'python-decouple' },
    ]);
    // Two setup.py files and one Gradle Kotlin script hold dependencies no reader takes; package.json is read.
    expect(notReadOf(lens(map, 'libraries'))).toEqual([
      { what: 'setup.py', files: 2 },
      { what: 'build.gradle.kts', files: 1 },
    ]);
    expect(notReadOf(lens(map, 'architecture'))).toBeUndefined();
    for (const id of LENS_IDS) LensView.parse(lens(map, id));
  });

  it('a lens that reads all the map found has no notRead: it looked and found what is there', () => {
    const plain = mapOf([file('app/main.py', 'api'), lib('pypi', 'fastapi')], [], {
      stacks: [stackAt('language', 'python', ''), stackAt('framework', 'fastapi', '')],
      coverage: coverageOf(languages(['python', 1, 'full'])),
    });
    for (const id of LENS_IDS) expect('notRead' in lens(plain, id), id).toBe(false);
  });

  it('a Go module is matched without its major version and named as the map names it', () => {
    const at = (name: string) => mapOf([lib('go', name)]);
    expect(notReadOf(lens(at('github.com/gin-gonic/gin'), 'api'))).toEqual([{ what: 'github.com/gin-gonic/gin' }]);
    expect(notReadOf(lens(at('github.com/labstack/echo/v4'), 'api'))).toEqual([
      { what: 'github.com/labstack/echo/v4' },
    ]);
    // `/vx` is no major version; a Go web framework of another name is not on the list.
    expect(notReadOf(lens(at('github.com/labstack/echo/vx'), 'api'))).toBeUndefined();
    expect(notReadOf(lens(at('github.com/acme/router'), 'api'))).toBeUndefined();
    // Past the bound of a name, the rule's own name stands in.
    const long = `github.com/go-chi/chi/v${'9'.repeat(300)}`;
    expect(notReadOf(lens(at(long), 'api'))).toEqual([{ what: 'github.com/go-chi/chi' }]);
  });

  it('the language rule: only counted-only code that can hold what the lens shows, never SQL, Prisma only for env', () => {
    const rules = {
      api: API_READS,
      data: DATA_READS,
      model: MODEL_READS,
      ui: UI_READS,
      tests: TESTS_READS,
      env: ENV_READS,
    };
    const countedCode = Object.entries(LANGUAGES)
      .filter(([, l]) => l.code && l.support === 'inventory-only')
      .map(([name]) => name);
    for (const [id, rule] of Object.entries(rules)) {
      // A name the coverage can list: no markup, style or data format, no misspelling.
      for (const l of rule.unreadLanguages) expect(countedCode, `${id}: ${l}`).toContain(l);
      // Every lens names the languages of whole applications (a Go or a Ruby app holds any of it).
      for (const l of ['go', 'rust', 'java', 'kotlin', 'csharp', 'ruby', 'php', 'swift', 'scala', 'dart'])
        expect(rule.unreadLanguages, `${id}: ${l}`).toContain(l);
      // SQL holds no route, model call, page, test or variable read, and D-07 reads its tables.
      expect(rule.unreadLanguages, id).not.toContain('sql');
      // Prisma defines tables (D-08 reads them) and reads variables only by `env("…")`.
      expect(rule.unreadLanguages.includes('prisma'), id).toBe(id === 'env');
    }
    // No counted-only code language is left without a ruling: SQL is the one no lens names.
    const named = new Set(Object.values(rules).flatMap((r) => r.unreadLanguages));
    expect(countedCode.filter((l) => !named.has(l))).toEqual(['sql']);
  });
});
