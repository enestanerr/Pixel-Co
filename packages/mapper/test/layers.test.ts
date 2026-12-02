// group: BRM-TARAYICI
// Layers (docs/10 §1): `frontend` what the user sees, `api` the server face open to the outside,
// `service` business logic, `data` database definition and access, `ai` model calls and prompts
// (docs/01: the places where models are called), `test`, `config`, `docs`, `tooling` scripts and
// build. Each rule of `layerOf`, `hintOf` and `libraryLayer` has a row that must match and a near
// miss that must not; the expected layer of every row was worked out by hand from those words.
import type { LayerId } from '@seyir/core';
import { afterAll, describe, expect, it } from 'vitest';
import { ProjectIndex } from '../src/index/project-index.ts';
import { hintOf, layerOf, libraryLayer } from '../src/scan/layers.ts';
import { cleanup, project } from './helpers.ts';

afterAll(cleanup);

type Hint = Parameters<typeof layerOf>[2];

interface Row {
  rel: string;
  lang: string;
  hint?: Hint;
  layer: LayerId;
  why: string;
}

const FILES: Row[] = [
  // Tests: a test file is a test, whatever it imports.
  { rel: 'tests/test_orders.py', lang: 'python', layer: 'test', why: 'a tests folder' },
  { rel: 'src/cart.test.ts', lang: 'typescript', layer: 'test', why: 'a .test. file' },
  { rel: 'conftest.py', lang: 'python', layer: 'test', why: 'pytest fixtures' },
  { rel: 'tests/test_llm.py', lang: 'python', hint: 'ai', layer: 'test', why: 'a test that imports a model SDK' },
  { rel: 'tests/fixtures/seed.sql', lang: 'sql', layer: 'test', why: 'SQL kept for the tests' },
  { rel: 'src/latest.ts', lang: 'typescript', layer: 'service', why: 'not a test: "test" inside a word' },
  // Tooling: scripts and build, whatever they import.
  { rel: 'scripts/seed.py', lang: 'python', hint: 'data', layer: 'tooling', why: 'a scripts folder' },
  { rel: 'bin/cli.js', lang: 'javascript', layer: 'tooling', why: 'a bin folder' },
  { rel: 'deploy.sh', lang: 'shell', layer: 'tooling', why: 'a shell script' },
  { rel: 'Makefile', lang: 'makefile', layer: 'tooling', why: 'a build file' },
  { rel: 'src/transcripts/parse.py', lang: 'python', layer: 'service', why: 'not tooling: "scripts" inside a word' },
  // Config: settings, the environment and the dependency lists.
  { rel: '.env.example', lang: 'env', layer: 'config', why: 'the example settings file' },
  { rel: '.env', lang: 'env', layer: 'config', why: 'the settings file itself' },
  { rel: 'package.json', lang: 'json', layer: 'config', why: 'a manifest' },
  { rel: 'pyproject.toml', lang: 'toml', layer: 'config', why: 'a manifest' },
  { rel: 'tsconfig.json', lang: 'json', layer: 'config', why: 'compiler settings' },
  { rel: 'docs/configuration.md', lang: 'markdown', layer: 'docs', why: 'not config: writing about settings' },
  // Docs.
  { rel: 'README.md', lang: 'markdown', layer: 'docs', why: 'a readme' },
  { rel: 'docs/setup.md', lang: 'markdown', layer: 'docs', why: 'a docs folder' },
  { rel: 'PLAN.md', lang: 'markdown', layer: 'docs', why: 'the plan' },
  { rel: 'LICENSE', lang: 'other', layer: 'docs', why: 'a doc by its name alone' },
  { rel: 'CHANGELOG', lang: 'other', layer: 'docs', why: 'a doc by its name alone' },
  { rel: 'src/history.ts', lang: 'typescript', layer: 'service', why: 'not docs: code named like a doc' },
  { rel: 'app/readme.py', lang: 'python', hint: 'api', layer: 'api', why: 'not docs: code named like a doc' },
  // Data: database definition and access.
  { rel: 'db/queries.sql', lang: 'sql', layer: 'data', why: 'SQL' },
  { rel: 'prisma/schema.prisma', lang: 'prisma', layer: 'data', why: 'the Prisma schema' },
  { rel: 'prisma/views.prisma', lang: 'prisma', layer: 'data', why: 'a Prisma file' },
  { rel: 'migrations/0001_init.sql', lang: 'sql', layer: 'data', why: 'a migration' },
  { rel: 'alembic/versions/0001_create.py', lang: 'python', layer: 'data', why: 'an Alembic migration' },
  { rel: 'app/models.py', lang: 'python', layer: 'data', why: 'table models' },
  { rel: 'src/db.ts', lang: 'typescript', hint: 'data', layer: 'data', why: 'imports a database client' },
  { rel: 'src/modeling.py', lang: 'python', layer: 'service', why: 'not data: "model" inside a word' },
  // AI: prompts and model calls.
  { rel: 'prompts/summarize.md', lang: 'markdown', layer: 'ai', why: 'a prompts folder, before the .md' },
  { rel: 'src/agent.prompt.txt', lang: 'text', layer: 'ai', why: 'a .prompt file' },
  { rel: 'src/llm.ts', lang: 'typescript', hint: 'ai', layer: 'ai', why: 'imports a model SDK' },
  { rel: 'docs/prompting.md', lang: 'markdown', layer: 'docs', why: 'not ai: writing about prompts' },
  // Frontend: what the user sees.
  { rel: 'src/styles/app.css', lang: 'css', layer: 'frontend', why: 'a style sheet' },
  { rel: 'app/page.tsx', lang: 'typescript', layer: 'frontend', why: 'a page' },
  { rel: 'src/components/Button.tsx', lang: 'typescript', layer: 'frontend', why: 'a component' },
  { rel: 'public/logo.svg', lang: 'other', layer: 'frontend', why: 'a picture the page shows' },
  { rel: 'assets/fonts/inter.woff2', lang: 'other', layer: 'frontend', why: 'a font the page shows' },
  { rel: 'src/view.ts', lang: 'typescript', hint: 'frontend', layer: 'frontend', why: 'imports a UI library' },
  { rel: 'src/assets.py', lang: 'python', layer: 'service', why: 'not frontend: code about assets' },
  // API: the server face.
  { rel: 'app/routers/orders.py', lang: 'python', layer: 'api', why: 'a routers folder' },
  { rel: 'app/api/users/route.ts', lang: 'typescript', layer: 'api', why: 'a route handler' },
  { rel: 'shop/urls.py', lang: 'python', layer: 'api', why: 'Django URLs' },
  { rel: 'src/server.ts', lang: 'typescript', hint: 'api', layer: 'api', why: 'imports a web server' },
  { rel: 'src/apiClient.ts', lang: 'typescript', layer: 'service', why: 'not api: a client is no server face' },
  // Service: business logic, any code nothing else claims.
  { rel: 'src/orders/pricing.py', lang: 'python', layer: 'service', why: 'code without a hint' },
  { rel: 'src/utils/format.ts', lang: 'typescript', layer: 'service', why: 'code without a hint' },
];

describe('[BRM-TARAYICI] layerOf: a file by its place, its name and what it imports', () => {
  it.each(FILES)('$rel → $layer ($why)', ({ rel, lang, hint, layer }) => {
    expect(layerOf(rel, lang, hint)).toBe(layer);
  });

  it('a model call over a web server: the place where a model is called is the ai layer', () => {
    expect(layerOf('src/server.ts', 'typescript', hintOf(['express', 'openai'], false))).toBe('ai');
  });
});

describe('[BRM-TARAYICI] hintOf: the layer imports point to, the strongest first', () => {
  const NPM: Array<[string[], Hint]> = [
    [['@anthropic-ai/sdk'], 'ai'],
    [['openai'], 'ai'],
    [['ai'], 'ai'],
    [['@ai-sdk/openai'], 'ai'],
    [['@langchain/core/prompts'], 'ai'],
    [['express'], 'api'],
    [['next/server'], 'api'],
    [['@hono/node-server'], 'api'],
    [['pg'], 'data'],
    [['drizzle-orm/pg-core'], 'data'],
    [['@prisma/client'], 'data'],
    [['react'], 'frontend'],
    [['react-dom/client'], 'frontend'],
    [['next/link'], 'frontend'],
    [['vitest'], 'test'],
    [['@testing-library/react'], 'test'],
    // The strongest wins: a model SDK, then a web server, a database, a UI library, a test library.
    [['express', 'openai'], 'ai'],
    [['pg', 'express'], 'api'],
    [['react', 'pg'], 'data'],
    [['vitest', 'react'], 'frontend'],
    // Near misses.
    [['./openai'], undefined],
    [['../db/pg'], undefined],
    [['next'], undefined],
    [['ai-tools'], undefined],
    [['@ai-sdkx/core'], undefined],
    [['expressive'], undefined],
    [['lodash'], undefined],
    [['fastapi'], undefined],
  ];
  const PY: Array<[string[], Hint]> = [
    [['anthropic'], 'ai'],
    [['openai'], 'ai'],
    [['google.genai'], 'ai'],
    [['langchain_openai'], 'ai'],
    [['fastapi'], 'api'],
    [['flask'], 'api'],
    [['django.urls'], 'api'],
    [['rest_framework.views'], 'api'],
    [['sqlalchemy.orm'], 'data'],
    [['django.db.models'], 'data'],
    [['sqlite3'], 'data'],
    [['alembic'], 'data'],
    [['streamlit'], 'frontend'],
    [['pytest'], 'test'],
    [['unittest.mock'], 'test'],
    [['fastapi', 'anthropic'], 'ai'],
    [['sqlalchemy', 'fastapi'], 'api'],
    [['pytest', 'sqlalchemy'], 'data'],
    // Near misses.
    [['.models'], undefined],
    [['..db'], undefined],
    [['google'], undefined],
    [['google.cloud.storage'], undefined],
    [['django'], undefined],
    [['django.contrib.auth'], undefined],
    [['openai_helpers'], undefined],
    [['express'], undefined],
  ];

  it.each(NPM)('npm %j → %s', (specs, layer) => {
    expect(hintOf(specs, false)).toBe(layer);
  });

  it.each(PY)('python %j → %s', (specs, layer) => {
    expect(hintOf(specs, true)).toBe(layer);
  });
});

describe('[BRM-TARAYICI] libraryLayer: a library by what it is for, else a tool or business logic', () => {
  const LIBS: Array<[name: string, ecosystem: string, dev: boolean, layer: LayerId]> = [
    ['openai', 'npm', false, 'ai'],
    ['@anthropic-ai/sdk', 'npm', false, 'ai'],
    ['express', 'npm', false, 'api'],
    ['pg', 'npm', false, 'data'],
    ['react', 'npm', false, 'frontend'],
    ['vitest', 'npm', true, 'test'],
    ['typescript', 'npm', true, 'tooling'],
    ['@types/react', 'npm', true, 'tooling'],
    ['lodash', 'npm', false, 'service'],
    ['anthropic', 'pypi', false, 'ai'],
    ['langchain-openai', 'pypi', false, 'ai'],
    ['fastapi', 'pypi', false, 'api'],
    ['sqlalchemy', 'pypi', false, 'data'],
    ['pytest', 'pypi', true, 'test'],
    ['ruff', 'pypi', true, 'tooling'],
    ['requests', 'pypi', false, 'service'],
    // A distribution imported under another name is known by that name: Gemini's SDK is imported
    // as `google.genai`, psycopg2-binary as `psycopg2`.
    ['google-genai', 'pypi', false, 'ai'],
    ['psycopg2-binary', 'pypi', false, 'data'],
    // The tables belong to their ecosystem: no hint for a name of another one.
    ['fastapi', 'npm', false, 'service'],
    ['express', 'pypi', false, 'service'],
    ['serde', 'cargo', false, 'service'],
    ['criterion', 'cargo', true, 'tooling'],
    ['github.com/google/uuid', 'go', false, 'service'],
  ];

  it.each(LIBS)('%s (%s, dev %s) → %s', (name, ecosystem, dev, layer) => {
    expect(libraryLayer(name, ecosystem, dev)).toBe(layer);
  });
});

describe('[BRM-TARAYICI] layers in a scanned project come from the real imports', () => {
  it('a model SDK over a web server is ai; a web server, a database client, a UI library each their own', async () => {
    const map = await new ProjectIndex(
      project({
        'package.json': JSON.stringify({
          name: 'app',
          dependencies: { express: '^4.21.0', '@anthropic-ai/sdk': '^0.69.0', pg: '^8.13.0', react: '^18.3.1' },
        }),
        'src/chat-server.ts': "import express from 'express';\nimport Anthropic from '@anthropic-ai/sdk';\n",
        'src/server.ts': "import express from 'express';\n",
        'src/db.ts': "import pg from 'pg';\n",
        'src/view.ts': "import { createElement } from 'react';\n",
        'src/local.ts': "import { a } from './openai';\n",
        'src/openai.ts': 'export const a = 1;\n',
        'app/chat.py': 'from fastapi import FastAPI\nimport anthropic\n',
        'app/web.py': 'from fastapi import FastAPI\n',
        'app/store.py': 'from sqlalchemy.orm import Session\n',
        'app/pricing.py': 'TOTAL = 1\n',
      }),
    ).scan();
    const layers = Object.fromEntries(
      map.nodes.filter((n) => n.kind === 'file' && /\.(ts|py)$/.test(n.path ?? '')).map((n) => [n.path, n.layer]),
    );
    expect(layers).toEqual({
      'app/chat.py': 'ai',
      'app/pricing.py': 'service',
      'app/store.py': 'data',
      'app/web.py': 'api',
      'src/chat-server.ts': 'ai',
      'src/db.ts': 'data',
      'src/local.ts': 'service',
      'src/openai.ts': 'service',
      'src/server.ts': 'api',
      'src/view.ts': 'frontend',
    });
  });
});
