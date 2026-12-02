// group: BRM-TARAYICI
// Stack detection (docs/10 §3): every rule of the table with files that match and files that must not,
// the folder each stack is written to, the services and ports of a compose file, and the Python data
// tools. Expected stacks are written by hand from the doc's table and the files each case gives.
import type { Stack } from '@seyir/core';
import { afterAll, describe, expect, it } from 'vitest';
import { ProjectIndex } from '../src/index/project-index.ts';
import type { Dep, NpmManifest } from '../src/scan/manifests.ts';
import { detectStacks } from '../src/scan/stacks.ts';
import { cleanup, project } from './helpers.ts';

afterAll(cleanup);

/** A package.json as the manifest reader gives it. */
const pkg = (dir: string, extra: Partial<NpmManifest> = {}): NpmManifest => ({
  file: dir === '' ? 'package.json' : `${dir}/package.json`,
  dir,
  scripts: {},
  workspaces: [],
  entries: [],
  ...extra,
});

/** A declared dependency, as a manifest reader gives it. */
const dep = (manifest: string, name: string, ecosystem: Dep['ecosystem'], spec?: string, dev = false): Dep => ({
  name,
  ecosystem,
  ...(spec === undefined ? {} : { spec }),
  dev,
  manifest,
  line: 3,
  excerpt: `"${name}": "${spec ?? ''}"`,
});

interface Case {
  files: string[];
  npm?: NpmManifest[];
  deps?: Dep[];
  /** Text of the compose files, by path; a file not here was not read. */
  text?: Record<string, string>;
}

const detect = (c: Case) =>
  detectStacks({
    files: c.files.map((rel) => ({ rel })),
    npm: c.npm ?? [],
    deps: c.deps ?? [],
    text: (rel) => c.text?.[rel],
  });

/** `kind:name=version@path`; the version only when the evidence states one, `@` alone for the root. */
const label = (s: Stack): string => `${s.kind}:${s.name}${s.version === undefined ? '' : `=${s.version}`}@${s.path}`;

interface Row extends Case {
  rule: string;
  kinds: Array<Stack['kind']>;
  want: string[];
}

const ROWS: Row[] = [
  // Node: language, runtime, package manager.
  {
    rule: 'Node: a tsconfig.json beside package.json is TypeScript',
    files: ['package.json', 'tsconfig.json'],
    npm: [pkg('')],
    kinds: ['language'],
    want: ['language:typescript@'],
  },
  {
    rule: 'Node: typescript declared by the manifest is TypeScript',
    files: ['package.json'],
    npm: [pkg('')],
    deps: [dep('package.json', 'typescript', 'npm', '^5.6.3', true)],
    kinds: ['language'],
    want: ['language:typescript@'],
  },
  {
    rule: 'Node (no): neither a tsconfig.json nor typescript is JavaScript',
    files: ['package.json', 'jsconfig.json', 'src/index.js'],
    npm: [pkg('')],
    deps: [dep('package.json', 'express', 'npm', '^4.21.0')],
    kinds: ['language'],
    want: ['language:javascript@'],
  },
  {
    rule: 'Node: one runtime per package.json folder, with the engines range when there is one',
    files: ['package.json', 'web/package.json'],
    npm: [pkg('', { engines: { node: '>=24' } }), pkg('web')],
    kinds: ['runtime'],
    want: ['runtime:node=>=24@', 'runtime:node@web'],
  },
  {
    rule: 'Node: packageManager names the manager and its version, ahead of a lock file',
    files: ['package.json', 'package-lock.json'],
    npm: [pkg('', { packageManager: 'pnpm@9.12.0+sha512.0123abcd' })],
    kinds: ['package-manager'],
    want: ['package-manager:pnpm=9.12.0@'],
  },
  ...(
    [
      ['pnpm-lock.yaml', 'pnpm'],
      ['package-lock.json', 'npm'],
      ['npm-shrinkwrap.json', 'npm'],
      ['yarn.lock', 'yarn'],
      ['bun.lockb', 'bun'],
      ['bun.lock', 'bun'],
    ] as const
  ).map(
    ([lock, pm]): Row => ({
      rule: `Node: without packageManager, ${lock} in the same folder is ${pm}`,
      files: ['package.json', lock],
      npm: [pkg('')],
      kinds: ['package-manager'],
      want: [`package-manager:${pm}@`],
    }),
  ),
  {
    rule: 'Node (no): no packageManager and no lock file, no package manager',
    files: ['package.json', 'README.md'],
    npm: [pkg('')],
    kinds: ['package-manager'],
    want: [],
  },
  {
    rule: "Node: the root's lock file is the root's, not a workspace package's",
    files: ['package.json', 'pnpm-lock.yaml', 'apps/web/package.json'],
    npm: [pkg(''), pkg('apps/web')],
    kinds: ['package-manager'],
    want: ['package-manager:pnpm@'],
  },

  // npm frameworks.
  {
    rule: 'npm: the eleven framework packages of the table, each with its range',
    files: ['package.json'],
    npm: [pkg('')],
    deps: [
      dep('package.json', 'next', 'npm', '15.0.3'),
      dep('package.json', 'react', 'npm', '^19.0.0'),
      dep('package.json', 'vue', 'npm', '^3.5.0'),
      dep('package.json', 'svelte', 'npm', '^5.0.0'),
      dep('package.json', '@angular/core', 'npm', '^19.0.0'),
      dep('package.json', 'astro', 'npm', '^4.16.0'),
      dep('package.json', 'express', 'npm', '^4.21.0'),
      dep('package.json', 'hono', 'npm', '^4.6.0'),
      dep('package.json', 'fastify', 'npm', '^5.1.0'),
      dep('package.json', '@nestjs/core', 'npm', '^10.4.0'),
      dep('package.json', 'vite', 'npm', '^6.0.0', true),
    ],
    kinds: ['framework'],
    want: [
      'framework:angular=^19.0.0@',
      'framework:astro=^4.16.0@',
      'framework:express=^4.21.0@',
      'framework:fastify=^5.1.0@',
      'framework:hono=^4.6.0@',
      'framework:nestjs=^10.4.0@',
      'framework:next=15.0.3@',
      'framework:react=^19.0.0@',
      'framework:svelte=^5.0.0@',
      'framework:vite=^6.0.0@',
      'framework:vue=^3.5.0@',
    ],
  },
  {
    rule: 'npm (no): packages next to those names are not frameworks',
    files: ['package.json'],
    npm: [pkg('')],
    deps: [
      dep('package.json', 'react-dom', 'npm', '^19.0.0'),
      dep('package.json', '@angular/common', 'npm', '^19.0.0'),
      dep('package.json', '@nestjs/common', 'npm', '^10.4.0'),
      dep('package.json', 'nextra', 'npm', '^3.0.0'),
      dep('package.json', 'next-auth', 'npm', '^4.24.0'),
      dep('package.json', 'vitest', 'npm', '^2.1.0', true),
      dep('package.json', '@vitejs/plugin-react', 'npm', '^4.3.0', true),
      dep('package.json', 'express-session', 'npm', '^1.18.0'),
      dep('package.json', 'svelte-check', 'npm', '^4.0.0', true),
      dep('package.json', '@hono/node-server', 'npm', '^1.13.0'),
    ],
    kinds: ['framework'],
    want: [],
  },
  {
    rule: 'npm: a framework is written to the folder of the manifest that declares it',
    files: ['apps/web/package.json', 'apps/api/package.json'],
    npm: [pkg('apps/web'), pkg('apps/api')],
    deps: [
      dep('apps/web/package.json', 'next', 'npm', '15.0.3'),
      dep('apps/api/package.json', 'express', 'npm', '^4.21.0'),
    ],
    kinds: ['framework'],
    want: ['framework:express=^4.21.0@apps/api', 'framework:next=15.0.3@apps/web'],
  },

  // Python.
  {
    rule: 'Python: each manifest of the table, in the folder it is in',
    files: [
      'pyproject.toml',
      'svc/uv.lock',
      'legacy/Pipfile',
      'api/requirements.txt',
      'api/requirements-dev.txt',
      'tools/setup.py',
      'lib/setup.cfg',
    ],
    kinds: ['language'],
    want: [
      'language:python@',
      'language:python@api',
      'language:python@legacy',
      'language:python@lib',
      'language:python@svc',
      'language:python@tools',
    ],
  },
  {
    rule: 'Python: a requirements file kept in a requirements/ folder belongs to the folder above it',
    files: ['requirements/requirements-dev.txt', 'svc/requirements/requirements.txt'],
    kinds: ['language', 'package-manager'],
    want: ['language:python@', 'language:python@svc', 'package-manager:pip@', 'package-manager:pip@svc'],
  },
  {
    rule: 'Python (no): lock files alone, a requirements.in and look-alike names are not Python',
    files: ['Pipfile.lock', 'poetry.lock', 'requirements.in', 'docs/requirements.md', 'notes/pyproject.toml.bak'],
    kinds: ['language'],
    want: [],
  },
  {
    rule: 'Python: frameworks and data tools by their PEP 503 names, with their ranges',
    files: ['pyproject.toml'],
    deps: [
      dep('pyproject.toml', 'FastAPI', 'pypi', '>=0.115'),
      dep('pyproject.toml', 'Flask', 'pypi', '>=3.0'),
      dep('pyproject.toml', 'Django', 'pypi', '~=5.1'),
      dep('pyproject.toml', 'pytest', 'pypi', '>=8.3', true),
      dep('pyproject.toml', 'SQLAlchemy', 'pypi', '>=2.0'),
      dep('pyproject.toml', 'alembic', 'pypi'),
    ],
    kinds: ['framework', 'data-tool'],
    want: [
      'framework:django=~=5.1@',
      'framework:fastapi=>=0.115@',
      'framework:flask=>=3.0@',
      'framework:pytest=>=8.3@',
      'data-tool:alembic@',
      'data-tool:sqlalchemy=>=2.0@',
    ],
  },
  {
    rule: 'Python (no): plugins of those are neither, and an npm package of the same name is not Python',
    files: ['pyproject.toml', 'package.json'],
    npm: [pkg('')],
    deps: [
      dep('pyproject.toml', 'flask-sqlalchemy', 'pypi', '>=3.1'),
      dep('pyproject.toml', 'django-environ', 'pypi', '>=0.11'),
      dep('pyproject.toml', 'pytest-cov', 'pypi', '>=6.0', true),
      dep('pyproject.toml', 'sqlalchemy-utils', 'pypi', '>=0.41'),
      dep('pyproject.toml', 'alembic-utils', 'pypi', '>=0.8'),
      dep('pyproject.toml', 'fastapi-users', 'pypi', '>=14.0'),
      dep('package.json', 'django', 'npm', '^1.0.0'),
      dep('package.json', 'flask', 'npm', '^0.2.0'),
    ],
    kinds: ['framework', 'data-tool'],
    want: [],
  },
  {
    rule: 'Python: a framework or a data tool is written to the folder of its manifest',
    files: ['services/api/pyproject.toml', 'services/worker/requirements.txt'],
    deps: [
      dep('services/api/pyproject.toml', 'fastapi', 'pypi', '>=0.115'),
      dep('services/worker/requirements.txt', 'SQLAlchemy', 'pypi', '==2.0.36'),
    ],
    kinds: ['framework', 'data-tool'],
    want: ['framework:fastapi=>=0.115@services/api', 'data-tool:sqlalchemy===2.0.36@services/worker'],
  },
  {
    rule: 'Python: uv.lock, poetry.lock, Pipfile and a requirements file name their package manager',
    files: ['uv/uv.lock', 'poetry/poetry.lock', 'pipenv/Pipfile', 'pip/requirements.txt'],
    kinds: ['package-manager'],
    want: [
      'package-manager:pip@pip',
      'package-manager:pipenv@pipenv',
      'package-manager:poetry@poetry',
      'package-manager:uv@uv',
    ],
  },
  {
    rule: 'Python (no): requirements beside uv.lock or poetry.lock are not pip; Pipfile.lock alone is not pipenv',
    files: ['a/uv.lock', 'a/requirements.txt', 'b/poetry.lock', 'b/requirements-dev.txt', 'c/Pipfile.lock'],
    kinds: ['package-manager'],
    want: ['package-manager:uv@a', 'package-manager:poetry@b'],
  },

  // The other ecosystems: language only (docs/10 §3), and the Deno runtime.
  {
    rule: 'other ecosystems: go.mod, Cargo.toml, Gemfile, composer.json, pom.xml, Gradle, deno.json, *.csproj',
    files: [
      'go/go.mod',
      'rust/Cargo.toml',
      'ruby/Gemfile',
      'php/composer.json',
      'java/pom.xml',
      'gradle/build.gradle',
      'kotlin/build.gradle.kts',
      'deno/deno.json',
      'dotnet/Shop.Api.csproj',
    ],
    kinds: ['language'],
    want: [
      'language:typescript@deno',
      'language:csharp@dotnet',
      'language:go@go',
      'language:java@gradle',
      'language:java@java',
      'language:kotlin@kotlin',
      'language:php@php',
      'language:ruby@ruby',
      'language:rust@rust',
    ],
  },
  {
    rule: 'other ecosystems (no): their lock files and neighbours are not the manifest',
    files: [
      'go.sum',
      'Cargo.lock',
      'Gemfile.lock',
      'composer.lock',
      'settings.gradle',
      'gradle.properties',
      'deno.lock',
      'Shop.csproj.user',
      'Directory.Build.props',
      'pom.xml.orig',
    ],
    kinds: ['language', 'runtime'],
    want: [],
  },
  {
    rule: 'Deno: deno.json and deno.jsonc are the deno runtime, in their folder',
    files: ['deno.json', 'edge/deno.jsonc'],
    kinds: ['runtime'],
    want: ['runtime:deno@', 'runtime:deno@edge'],
  },
  {
    rule: 'Deno: deno.jsonc names TypeScript as deno.json does',
    files: ['edge/deno.jsonc'],
    kinds: ['language'],
    want: ['language:typescript@edge'],
  },

  // Containers.
  {
    rule: 'Docker: a Dockerfile, also with a suffix, once per folder',
    files: ['Dockerfile', 'Dockerfile.dev', 'apps/api/Dockerfile.prod'],
    kinds: ['container'],
    want: ['container:docker@', 'container:docker@apps/api'],
  },
  {
    rule: 'Docker (no): .dockerignore and the files of a docker folder are not a Dockerfile',
    files: ['.dockerignore', 'docker/README.md', 'docker/entrypoint.sh'],
    kinds: ['container'],
    want: [],
  },
  {
    rule: 'Compose: docker-compose and compose files, .yml or .yaml, with an override or a stage suffix',
    files: [
      'docker-compose.yml',
      'deploy/compose.yaml',
      'deploy/docker-compose.override.yml',
      'ops/compose.prod.yml',
      'old/docker-compose.yaml',
    ],
    kinds: ['container'],
    want: [
      'container:docker-compose@',
      'container:docker-compose@deploy',
      'container:docker-compose@old',
      'container:docker-compose@ops',
    ],
  },
  {
    rule: 'Compose (no): a backup, another extension, another prefix or a folder named compose',
    files: ['docker-compose.yml.bak', 'compose.txt', 'my-compose.yml', 'compose/README.md'],
    kinds: ['container'],
    want: [],
  },

  // Data tools.
  {
    rule: 'data tools: prisma/ and supabase/ at the root, drizzle.config.* and alembic.ini in their folder',
    files: [
      'prisma/schema.prisma',
      'prisma/migrations/0001_init/migration.sql',
      'supabase/config.toml',
      'supabase/migrations/0001_todos.sql',
      'drizzle.config.ts',
      'api/drizzle.config.json',
      'db/alembic.ini',
    ],
    kinds: ['data-tool'],
    want: [
      'data-tool:drizzle@',
      'data-tool:prisma@',
      'data-tool:supabase@',
      'data-tool:drizzle@api',
      'data-tool:alembic@db',
    ],
  },
  {
    rule: 'data tools: prisma/ and supabase/ of a subproject are its own; schema.prisma alone, its folder',
    files: ['apps/web/prisma/schema.prisma', 'services/api/supabase/migrations/0001.sql', 'packages/db/schema.prisma'],
    kinds: ['data-tool'],
    want: ['data-tool:prisma@apps/web', 'data-tool:prisma@packages/db', 'data-tool:supabase@services/api'],
  },
  {
    rule: 'data tools (no): names that only look like them',
    files: [
      'src/prismatic.ts',
      'docs/prisma.md',
      'src/supabaseClient.ts',
      'lib/supabase.ts',
      'drizzle/0000_init.sql',
      'src/drizzle.ts',
      'drizzle.config.ts.bak',
      'alembic/env.py',
      'alembic.ini.example',
    ],
    kinds: ['data-tool'],
    want: [],
  },

  // CI and hosting.
  {
    rule: 'CI: the workflows of .github/workflows/ and .gitlab-ci.yml, written to the root',
    files: ['.github/workflows/ci.yml', '.github/workflows/release.yaml', '.gitlab-ci.yml'],
    kinds: ['ci'],
    want: ['ci:github-actions@', 'ci:gitlab-ci@'],
  },
  {
    rule: 'CI (no): other files under .github, a folder below workflows/ and workflows elsewhere',
    files: [
      '.github/dependabot.yml',
      '.github/ISSUE_TEMPLATE/bug.yml',
      '.github/workflows/README.md',
      '.github/workflows/scripts/build.yml',
      'workflows/ci.yml',
      'docs/.gitlab-ci.yml.example',
    ],
    kinds: ['ci'],
    want: [],
  },
  {
    rule: 'hosting: vercel.json, netlify.toml, fly.toml and render.yaml, in their folder',
    files: ['vercel.json', 'apps/web/netlify.toml', 'apps/api/fly.toml', 'render.yaml'],
    kinds: ['hosting'],
    want: ['hosting:render@', 'hosting:vercel@', 'hosting:fly@apps/api', 'hosting:netlify@apps/web'],
  },
  {
    rule: 'hosting (no): another spelling, an example copy, a note',
    files: ['render.yml', 'fly.toml.example', 'config/netlify.toml.sample', 'docs/vercel.md'],
    kinds: ['hosting'],
    want: [],
  },
];

describe('[BRM-TARAYICI] stack rules, each with files that match and files that must not', () => {
  it.each(ROWS)('$rule', (row) => {
    const got = detect(row).stacks.filter((s) => row.kinds.includes(s.kind));
    expect(got.map(label)).toEqual(row.want);
  });

  it('the doc lists sqlalchemy and alembic as data tools: never a framework, and alembic.ini with the dependency is one', () => {
    const { stacks } = detect({
      files: ['alembic.ini', 'pyproject.toml'],
      deps: [dep('pyproject.toml', 'alembic', 'pypi', '>=1.14'), dep('pyproject.toml', 'SQLAlchemy', 'pypi', '>=2.0')],
    });
    const tools = stacks.filter((s) => s.kind === 'framework' || s.kind === 'data-tool');
    expect(tools.map((s) => `${s.kind}:${s.name}@${s.path}`)).toEqual(['data-tool:alembic@', 'data-tool:sqlalchemy@']);
  });

  it('orders the stacks by kind, then folder, then name', () => {
    const { stacks } = detect({
      files: [
        'vercel.json',
        '.github/workflows/ci.yml',
        'prisma/schema.prisma',
        'Dockerfile',
        'pnpm-lock.yaml',
        'tsconfig.json',
        'package.json',
        'api/requirements.txt',
      ],
      npm: [pkg('')],
      deps: [dep('package.json', 'next', 'npm', '15.0.3'), dep('api/requirements.txt', 'flask', 'pypi', '==3.1.0')],
    });
    expect(stacks.map(label)).toEqual([
      'language:typescript@',
      'language:python@api',
      'framework:next=15.0.3@',
      'framework:flask===3.1.0@api',
      'package-manager:pnpm@',
      'package-manager:pip@api',
      'runtime:node@',
      'container:docker@',
      'data-tool:prisma@',
      'ci:github-actions@',
      'hosting:vercel@',
    ]);
  });

  it('each stack names the file that says so, and the line for a declared package', () => {
    const { stacks } = detect({
      files: [
        'package.json',
        'tsconfig.json',
        'web/package.json',
        'web/yarn.lock',
        'pyproject.toml',
        'deploy/compose.yaml',
      ],
      npm: [pkg('', { packageManager: 'pnpm@9.12.0' }), pkg('web')],
      deps: [
        dep('web/package.json', 'typescript', 'npm', '^5.6.3', true),
        dep('web/package.json', 'react', 'npm', '^19.0.0'),
        dep('pyproject.toml', 'fastapi', 'pypi', '>=0.115'),
      ],
    });
    const where = (s: Stack) => `${label(s)} <- ${s.evidence.map((e) => `${e.path}:${e.line}`).join(', ')}`;
    expect(stacks.map(where)).toEqual([
      'language:python@ <- pyproject.toml:1',
      'language:typescript@ <- tsconfig.json:1',
      'language:typescript@web <- web/package.json:1',
      'framework:fastapi=>=0.115@ <- pyproject.toml:3',
      'framework:react=^19.0.0@web <- web/package.json:3',
      'package-manager:pnpm=9.12.0@ <- package.json:1',
      'package-manager:yarn@web <- web/yarn.lock:1',
      'runtime:node@ <- package.json:1',
      'runtime:node@web <- web/package.json:1',
      'container:docker-compose@deploy <- deploy/compose.yaml:1',
    ]);
    const react = stacks.find((s) => s.name === 'react');
    expect(react?.evidence).toEqual([{ path: 'web/package.json', line: 3, excerpt: '"react": "^19.0.0"' }]);
  });

  it('tells each package.json folder the manager that runs its scripts', () => {
    const { packageManagers } = detect({
      files: ['package.json', 'tools/package.json', 'tools/package-lock.json', 'docs/package.json'],
      npm: [pkg('', { packageManager: 'pnpm@9.12.0' }), pkg('tools'), pkg('docs')],
    });
    expect(packageManagers).toEqual({ '': 'pnpm', tools: 'npm' });
  });
});

describe('[BRM-TARAYICI] compose files: services and their ports', () => {
  const COMPOSE = [
    'services:',
    '  web:',
    '    build: .',
    '    ports:',
    '      - "8000:8000"',
    '      - 9229:9229',
    '  db:',
    '    image: postgres:17',
    '    ports: ["5432:5432"]',
    '  proxy:',
    '    image: nginx:1.27',
    '    ports:',
    '      - target: 80',
    '        published: "8080"',
    '        protocol: tcp',
    '      - target: 443',
    '        published: 8443',
    '  worker:',
    '    image: shop-worker',
    '    expose:',
    '      - "9000"',
    '',
  ].join('\n');

  it('names every service in the order written, with its published ports in the short and the long syntax', () => {
    const { stacks } = detect({ files: ['docker-compose.yml'], text: { 'docker-compose.yml': COMPOSE } });
    expect(stacks).toEqual([
      {
        kind: 'container',
        name: 'docker-compose',
        path: '',
        evidence: [{ path: 'docker-compose.yml', line: 1, excerpt: '' }],
        facts: {
          services: [
            { name: 'web', ports: ['8000:8000', '9229:9229'] },
            { name: 'db', ports: ['5432:5432'] },
            { name: 'proxy', ports: ['8080', '8443'] },
            { name: 'worker', ports: [] },
          ],
        },
      },
    ]);
  });

  it('a compose file that was not read still counts, with no services', () => {
    const { stacks } = detect({ files: ['ops/compose.yaml'] });
    expect(stacks.map((s) => [label(s), s.facts])).toEqual([['container:docker-compose@ops', { services: [] }]]);
  });

  it('an extension field with an anchor before the services does not hide them', () => {
    const text = [
      'x-logging: &default-logging',
      '  driver: json-file',
      '  options:',
      '    max-size: "10m"',
      '',
      'services:',
      '  api:',
      '    image: shop-api',
      '    logging: *default-logging',
      '    ports:',
      '      - "8000:8000"',
      '  db:',
      '    image: postgres:17',
      '    ports:',
      '      - "5432:5432"',
      '',
    ].join('\n');
    const { stacks } = detect({ files: ['compose.yaml'], text: { 'compose.yaml': text } });
    expect(stacks[0]?.facts).toEqual({
      services: [
        { name: 'api', ports: ['8000:8000'] },
        { name: 'db', ports: ['5432:5432'] },
      ],
    });
  });
});

describe('[BRM-TARAYICI] stacks through a scan: the folder each is written to and the subprojects', () => {
  const files = {
    'package.json': JSON.stringify(
      { name: 'shop', private: true, packageManager: 'pnpm@9.12.0', devDependencies: { typescript: '^5.6.3' } },
      null,
      2,
    ),
    '.github/workflows/ci.yml': 'name: ci\non: push\njobs:\n  test:\n    runs-on: ubuntu-latest\n',
    'docker-compose.yml':
      'services:\n  api:\n    build: ./apps/api\n    ports:\n      - "8000:8000"\n  db:\n    image: postgres:17\n    ports:\n      - "5432:5432"\n',
    'apps/web/package.json': JSON.stringify(
      { name: 'web', dependencies: { next: '15.0.3', react: '^19.0.0' } },
      null,
      2,
    ),
    'apps/web/tsconfig.json': '{ "compilerOptions": { "strict": true } }\n',
    'apps/web/vercel.json': '{}\n',
    'apps/api/pyproject.toml': '[project]\nname = "api"\ndependencies = ["fastapi>=0.115", "SQLAlchemy>=2.0"]\n',
    'apps/api/uv.lock': 'version = 1\n',
    'apps/api/alembic.ini': '[alembic]\nscript_location = migrations\n',
    'apps/api/Dockerfile': 'FROM python:3.12-slim\n',
    'apps/api/fly.toml': 'app = "shop-api"\n',
  };

  it('writes each stack to the folder of its evidence and lists each subproject with its own', async () => {
    const map = await new ProjectIndex(project(files)).scan();
    expect(map.stacks.map(label)).toEqual([
      'language:typescript@',
      'language:python@apps/api',
      'language:typescript@apps/web',
      'framework:fastapi=>=0.115@apps/api',
      'framework:next=15.0.3@apps/web',
      'framework:react=^19.0.0@apps/web',
      'package-manager:pnpm=9.12.0@',
      'package-manager:uv@apps/api',
      'runtime:node@',
      'runtime:node@apps/web',
      'container:docker-compose@',
      'container:docker@apps/api',
      'data-tool:alembic@apps/api',
      'data-tool:sqlalchemy=>=2.0@apps/api',
      'ci:github-actions@',
      'hosting:fly@apps/api',
      'hosting:vercel@apps/web',
    ]);
    expect(map.subprojects).toEqual([
      { path: 'apps/api', name: 'api', stacks: ['alembic', 'docker', 'fastapi', 'fly', 'python', 'sqlalchemy', 'uv'] },
      { path: 'apps/web', name: 'web', stacks: ['next', 'node', 'react', 'typescript', 'vercel'] },
    ]);
    const compose = map.stacks.find((s) => s.name === 'docker-compose');
    expect(compose?.facts).toEqual({
      services: [
        { name: 'api', ports: ['8000:8000'] },
        { name: 'db', ports: ['5432:5432'] },
      ],
    });
  });
});
