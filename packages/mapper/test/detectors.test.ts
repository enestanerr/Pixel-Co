// group: BRM-DEDEKTOR, GUV-SIR
// D-15 (environment variables, docs/10 §8.2) and D-18 (run commands, docs/10 §6.1): each pattern
// with two snippets that must be found and one that must not. Lines and kinds were worked out by
// hand from the snippets. GUV-SIR: a default value written beside a read reaches no part of the
// map, the lens or the file index (decision 0021 item 5).
import type { ProjectMap } from '@seyir/core';
import { afterAll, describe, expect, it } from 'vitest';
import type { EnvVarFacts } from '../src/detectors/env-vars.ts';
import { ProjectIndex } from '../src/index/project-index.ts';
import { lens } from '../src/query.ts';
import { cleanup, project } from './helpers.ts';

afterAll(cleanup);

const scan = (files: Record<string, string>) => new ProjectIndex(project(files)).scan();

/** Each variable as `NAME file:line …`, defaults marked with `=`. */
async function reads(files: Record<string, string>): Promise<string[]> {
  const map = await scan(files);
  return map.nodes
    .filter((n) => n.kind === 'env-var')
    .map((n) => {
      const f = n.facts as unknown as EnvVarFacts;
      return [n.title + (f.hasDefault ? '=' : ''), ...f.usedIn.map((u) => `${u.path}:${u.line}`)].join(' ');
    });
}

async function declared(files: Record<string, string>): Promise<string[]> {
  const map = await scan(files);
  return map.nodes
    .filter((n) => n.kind === 'env-var')
    .map((n) => {
      const f = n.facts as unknown as EnvVarFacts;
      return [n.title, ...f.declaredIn.map((d) => `${d.source}@${d.path}:${d.line}`)].join(' ');
    });
}

const runs = (map: ProjectMap) =>
  map.runCommands.map((r) => `${r.kind} | ${r.command} | ${r.source} | ${r.path || '.'}:${r.evidence.line}`);

describe('[BRM-DEDEKTOR] D-15 reads in TypeScript and JavaScript', () => {
  it('process.env.NAME', async () => {
    expect(
      await reads({
        'a.ts': 'export const url = process.env.API_URL;\n',
        'b.js': '\nfetch(process.env.BASE_URL + "/x");\n',
        'c.ts': 'const v = config.env.NOT_READ;\nconst w = process.envy.ALSO_NOT;\n',
      }),
    ).toEqual(['API_URL a.ts:1', 'BASE_URL b.js:2']);
  });

  it('process.env["NAME"]', async () => {
    expect(
      await reads({
        'a.ts': 'const a = process.env["A_B"];\n',
        'b.ts': "const b = process.env['C_D'];\n",
        'c.ts': 'const name = "X";\nconst c = process.env[name];\n',
      }),
    ).toEqual(['A_B a.ts:1', 'C_D b.ts:1']);
  });

  it('import.meta.env', async () => {
    expect(
      await reads({
        'a.ts': 'export const api = import.meta.env.VITE_API_URL;\n',
        'b.tsx': 'export const on = import.meta.env["VITE_FLAG"] === "1";\n',
        'c.ts': 'export const here = import.meta.url;\n',
      }),
    ).toEqual(['VITE_API_URL a.ts:1', 'VITE_FLAG b.tsx:1']);
  });

  it('Bun.env', async () => {
    expect(
      await reads({
        'a.ts': 'const port = Bun.env.PORT;\n',
        'b.ts': 'const host = Bun.env["HOST"];\n',
        'c.ts': 'const p = Bunny.env.PORT_NOT;\n',
      }),
    ).toEqual(['HOST b.ts:1', 'PORT a.ts:1']);
  });

  it('Deno.env.get', async () => {
    expect(
      await reads({
        'a.ts': 'const url = Deno.env.get("SUPABASE_URL");\n',
        'b.ts': "const key = Deno.env.get('KEY') ?? 'x';\n",
        'c.ts': 'const all = Deno.env.toObject();\nconst one = Deno.env.get(name);\n',
      }),
    ).toEqual(['KEY= b.ts:1', 'SUPABASE_URL a.ts:1']);
  });

  it('destructuring from process.env, with and without a default', async () => {
    expect(
      await reads({
        'a.ts': "const {\n  DB_HOST,\n  DB_PORT = '5432',\n  DB_USER: user,\n} = process.env;\n",
        'b.js': 'const { NODE_ENV } = process.env;\n',
        'c.ts': 'const { NOT_ENV } = config;\n',
      }),
    ).toEqual(['DB_HOST a.ts:2', 'DB_PORT= a.ts:3', 'DB_USER a.ts:4', 'NODE_ENV b.js:1']);
  });

  it('a fallback with ?? or || is a default; && is not', async () => {
    expect(
      await reads({
        'a.ts': "const port = process.env.PORT ?? '3000';\n",
        'b.ts': "const host = process.env.HOST || 'localhost';\n",
        'c.ts': 'const dbg = process.env.DEBUG && console.log("x");\n',
      }),
    ).toEqual(['DEBUG c.ts:1', 'HOST= b.ts:1', 'PORT= a.ts:1']);
  });

  it('rebuilds the excerpt from the name: a default written in the code is not copied', async () => {
    const map = await scan({ 'a.ts': 'const t = process.env.TOKEN ?? "sk-ant-api03-SAHTE-default-0000";\n' });
    const node = map.nodes.find((n) => n.id === 'env-var:TOKEN');
    expect(node?.evidence).toEqual([{ path: 'a.ts', line: 1, excerpt: 'process.env.TOKEN' }]);
    expect(JSON.stringify(map)).not.toContain('SAHTE');
  });
});

/** One way of reading a variable, with a made-up default plainly in the code beside it. */
interface ReadForm {
  form: string;
  path: string;
  code: string;
  name: string;
  line: number;
  /** How the excerpt is rebuilt from the name (env-vars.ts), written by hand. */
  excerpt: string;
  value: string;
}

function form(n: number, f: Omit<ReadForm, 'code' | 'value'> & { code: (value: string) => string }): ReadForm {
  const value = `SAHTE-varsayilan-${n}`;
  return { ...f, code: f.code(value), value };
}

const SETTINGS = (v: string) =>
  `from pydantic_settings import BaseSettings\n\nclass Settings(BaseSettings):\n    api_token: str = "${v}"\n`;
const PREFIXED = (v: string) =>
  'from pydantic_settings import BaseSettings, SettingsConfigDict\n\nclass Shop(BaseSettings):\n' +
  `    model_config = SettingsConfigDict(env_prefix="SHOP_")\n    secret_key: str = "${v}"\n`;

const FORMS: ReadForm[] = [
  form(1, {
    form: 'os.getenv("X", "…")',
    path: 'a.py',
    code: (v) => `import os\ntoken = os.getenv("API_TOKEN", "${v}")\n`,
    name: 'API_TOKEN',
    line: 2,
    excerpt: 'os.getenv("API_TOKEN", …)',
  }),
  form(2, {
    form: 'os.getenv("X", default="…")',
    path: 'a.py',
    code: (v) => `import os\ntoken = os.getenv("API_TOKEN", default="${v}")\n`,
    name: 'API_TOKEN',
    line: 2,
    excerpt: 'os.getenv("API_TOKEN", …)',
  }),
  form(3, {
    form: 'getenv("X", "…") imported from os',
    path: 'a.py',
    code: (v) => `from os import getenv\nhost = getenv("DB_HOST", "${v}")\n`,
    name: 'DB_HOST',
    line: 2,
    excerpt: 'os.getenv("DB_HOST", …)',
  }),
  form(4, {
    form: 'os.environ.get("X", "…")',
    path: 'a.py',
    code: (v) => `import os\nurl = os.environ.get("DATABASE_URL", "${v}")\n`,
    name: 'DATABASE_URL',
    line: 2,
    excerpt: 'os.environ.get("DATABASE_URL", …)',
  }),
  form(5, {
    form: 'environ.get("X", "…") imported from os',
    path: 'a.py',
    code: (v) => `from os import environ\nkey = environ.get("SECRET_KEY", "${v}")\n`,
    name: 'SECRET_KEY',
    line: 2,
    excerpt: 'os.environ.get("SECRET_KEY", …)',
  }),
  form(6, {
    form: 'os.environ["X"]',
    path: 'a.py',
    code: (v) => `import os\nurl = os.environ["DB_URL"] or "${v}"\n`,
    name: 'DB_URL',
    line: 2,
    excerpt: 'os.environ["DB_URL"]',
  }),
  form(7, {
    form: 'environ["X"] imported from os',
    path: 'a.py',
    code: (v) => `from os import environ\nurl = environ["DB_URL"] or "${v}"\n`,
    name: 'DB_URL',
    line: 2,
    excerpt: 'os.environ["DB_URL"]',
  }),
  form(8, {
    form: 'a pydantic BaseSettings field with a default',
    path: 'settings.py',
    code: SETTINGS,
    name: 'API_TOKEN',
    line: 4,
    excerpt: 'Settings.api_token',
  }),
  form(9, {
    form: 'a pydantic BaseSettings field under env_prefix',
    path: 'settings.py',
    code: PREFIXED,
    name: 'SHOP_SECRET_KEY',
    line: 5,
    excerpt: 'Shop.secret_key',
  }),
  form(10, {
    form: 'process.env.X ?? "…"',
    path: 'a.ts',
    code: (v) => `export const token = process.env.API_TOKEN ?? "${v}";\n`,
    name: 'API_TOKEN',
    line: 1,
    excerpt: 'process.env.API_TOKEN',
  }),
  form(11, {
    form: 'process.env["X"] ?? "…"',
    path: 'a.ts',
    code: (v) => `export const token = process.env["API_TOKEN"] ?? "${v}";\n`,
    name: 'API_TOKEN',
    line: 1,
    excerpt: 'process.env["API_TOKEN"]',
  }),
  form(12, {
    form: 'Bun.env.X || "…"',
    path: 'a.js',
    code: (v) => `export const port = Bun.env.PORT || "${v}";\n`,
    name: 'PORT',
    line: 1,
    excerpt: 'Bun.env.PORT',
  }),
  form(13, {
    form: 'Deno.env.get("X") ?? "…"',
    path: 'a.ts',
    code: (v) => `export const url = Deno.env.get("SUPABASE_URL") ?? "${v}";\n`,
    name: 'SUPABASE_URL',
    line: 1,
    excerpt: 'Deno.env.get("SUPABASE_URL")',
  }),
  form(14, {
    form: 'const { X = "…" } = process.env',
    path: 'a.ts',
    code: (v) => `const { DB_PASSWORD = "${v}" } = process.env;\n`,
    name: 'DB_PASSWORD',
    line: 1,
    excerpt: '{ DB_PASSWORD } = process.env',
  }),
  form(15, {
    form: 'const { X: x = "…" } = process.env',
    path: 'a.js',
    code: (v) => `const { DB_USER: user = "${v}" } = process.env;\n`,
    name: 'DB_USER',
    line: 1,
    excerpt: '{ DB_USER } = process.env',
  }),
  form(16, {
    form: 'import.meta.env.X || "…"',
    path: 'a.tsx',
    code: (v) => `export const api = import.meta.env.VITE_API_URL || "${v}";\n`,
    name: 'VITE_API_URL',
    line: 1,
    excerpt: 'import.meta.env.VITE_API_URL',
  }),
  form(17, {
    form: 'import.meta.env["X"] ?? "…"',
    path: 'a.ts',
    code: (v) => `export const api = import.meta.env["VITE_API_URL"] ?? "${v}";\n`,
    name: 'VITE_API_URL',
    line: 1,
    excerpt: 'import.meta.env["VITE_API_URL"]',
  }),
  form(18, {
    form: 'const { X = "…" } = import.meta.env',
    path: 'a.ts',
    code: (v) => `const { VITE_API_URL = "${v}" } = import.meta.env;\n`,
    name: 'VITE_API_URL',
    line: 1,
    excerpt: '{ VITE_API_URL } = import.meta.env',
  }),
  form(19, {
    form: 'a default on the next line',
    path: 'a.ts',
    code: (v) => `export const token =\n  process.env.API_TOKEN ??\n  "${v}";\n`,
    name: 'API_TOKEN',
    line: 2,
    excerpt: 'process.env.API_TOKEN',
  }),
];

describe('[BRM-DEDEKTOR] D-15 excerpts are rebuilt from the name, one way of reading after another', () => {
  it.each(FORMS)('$form → $excerpt', async ({ path, code, name, line, excerpt }) => {
    const map = await scan({ [path]: code });
    const node = map.nodes.find((n) => n.id === `env-var:${name}`);
    expect(node?.evidence).toEqual([{ path, line, excerpt }]);
    const edge = map.edges.find((e) => e.kind === 'uses-env' && e.to === `env-var:${name}`);
    expect(edge).toEqual({
      from: `file:${path}`,
      to: `env-var:${name}`,
      kind: 'uses-env',
      evidence: { path, line, excerpt },
    });
  });
});

describe('[GUV-SIR] D-15: a default written beside a read reaches neither the map, the lens nor the file index', () => {
  it.each(FORMS)('$form', async ({ path, code, name, value }) => {
    const index = new ProjectIndex(project({ [path]: code }));
    const map = await index.scan();
    // The read was found, so its absence below is not for want of looking.
    expect(map.nodes.some((n) => n.id === `env-var:${name}`)).toBe(true);
    expect(JSON.stringify(map)).not.toContain(value);
    expect(JSON.stringify(lens(map, 'env'))).not.toContain(value);
    expect(JSON.stringify(index.files())).not.toContain(value);
  });

  it('all the forms in one project: no made-up default anywhere', async () => {
    const files: Record<string, string> = {};
    FORMS.forEach((f, i) => {
      files[`f${i + 1}/${f.path}`] = f.code;
    });
    const index = new ProjectIndex(project(files));
    const map = await index.scan();
    const names = map.nodes.filter((n) => n.kind === 'env-var').map((n) => n.title);
    expect(names.sort()).toEqual([...new Set(FORMS.map((f) => f.name))].sort());
    for (const text of [JSON.stringify(map), JSON.stringify(lens(map, 'env')), JSON.stringify(index.files())]) {
      expect(text).not.toContain('SAHTE-varsayilan');
    }
  });
});

describe('[BRM-DEDEKTOR] D-15 reads in Python', () => {
  it('os.environ["NAME"] and environ["NAME"]', async () => {
    expect(
      await reads({
        'a.py': 'import os\nurl = os.environ["DB_URL"]\n',
        'b.py': "from os import environ\nkey = environ['SECRET_KEY']\n",
        'c.py': 'import os\nkey = "X"\nv = os.environ[key]\n',
      }),
    ).toEqual(['DB_URL a.py:2', 'SECRET_KEY b.py:2']);
  });

  it('os.environ.get, with and without a default', async () => {
    expect(
      await reads({
        'a.py': 'import os\na = os.environ.get("A")\n',
        'b.py': 'import os\nb = os.environ.get("B", "x")\n',
        'c.py': 'c = settings.get("C")\n',
      }),
    ).toEqual(['A a.py:2', 'B= b.py:2']);
  });

  it('os.getenv and getenv', async () => {
    expect(
      await reads({
        'a.py': 'import os\na = os.getenv("G1")\n',
        'b.py': 'from os import getenv\nb = getenv("G2", "1")\n',
        'c.py': 'c = mygetenv("G3")\n',
      }),
    ).toEqual(['G1 a.py:2', 'G2= b.py:2']);
  });

  it('pydantic settings fields, with the prefix of model_config or of class Config', async () => {
    expect(
      await reads({
        'a.py': [
          'from pydantic_settings import BaseSettings, SettingsConfigDict',
          '',
          'class Settings(BaseSettings):',
          '    model_config = SettingsConfigDict(env_prefix="APP_")',
          '    debug: bool = False',
          '    name: str',
          '',
        ].join('\n'),
        'b.py': [
          'import pydantic',
          '',
          'class Legacy(pydantic.BaseSettings):',
          '    class Config:',
          '        env_prefix = "SVC_"',
          '    token: str',
          '',
        ].join('\n'),
        'c.py': 'from pydantic import BaseModel\n\nclass Plain(BaseModel):\n    title: str\n',
      }),
    ).toEqual(['APP_DEBUG= a.py:5', 'APP_NAME a.py:6', 'SVC_TOKEN b.py:6']);
  });
});

describe('[BRM-DEDEKTOR] D-15 declarations', () => {
  it('.env example files and .env files, by name only', async () => {
    expect(
      await declared({
        '.env.example': 'A=1\nexport B=2\n# C=3\n',
        'web/.env.sample': 'D=\n',
        '.env': 'E=not-read\n',
      }),
    ).toEqual(['A example@.env.example:1', 'B example@.env.example:2', 'D example@web/.env.sample:1', 'E env@.env:1']);
  });

  it('docker-compose environment, as a map and as a list', async () => {
    expect(
      await declared({
        'docker-compose.yml': [
          'services:',
          '  api:',
          '    image: demo/api',
          '    environment:',
          '      KEY1: x',
          '  worker:',
          '    environment:',
          '      - KEY2=y',
          '      - KEY3',
          '    ports:',
          '      - "8000:8000"',
          '',
        ].join('\n'),
        'config.yml': 'environment:\n  NOT_COMPOSE: 1\n',
      }),
    ).toEqual([
      'KEY1 compose@docker-compose.yml:5',
      'KEY2 compose@docker-compose.yml:8',
      'KEY3 compose@docker-compose.yml:9',
    ]);
  });

  it('CI workflow env at the top, on a job and on a step', async () => {
    expect(
      await declared({
        '.github/workflows/ci.yml': [
          'name: ci',
          'env:',
          '  CI_TOP: 1',
          'jobs:',
          '  test:',
          '    runs-on: ubuntu-latest',
          '    env:',
          '      CI_JOB: 2',
          '    steps:',
          '      - run: pytest',
          '        env:',
          '          CI_STEP: 3',
          '',
        ].join('\n'),
        '.github/dependabot.yml': 'version: 2\nenv:\n  NOT_A_WORKFLOW: 1\n',
      }),
    ).toEqual([
      'CI_JOB ci@.github/workflows/ci.yml:8',
      'CI_STEP ci@.github/workflows/ci.yml:12',
      'CI_TOP ci@.github/workflows/ci.yml:3',
    ]);
  });

  it('names the browser can see: NEXT_PUBLIC_, VITE_ and the other client prefixes', async () => {
    const map = await scan({ '.env.example': 'NEXT_PUBLIC_A=\nVITE_B=\nSERVER_C=\n' });
    expect(map.nodes.map((n) => [n.title, n.facts.clientExposed]).filter(([t]) => t !== '.env.example')).toEqual([
      ['NEXT_PUBLIC_A', true],
      ['SERVER_C', false],
      ['VITE_B', true],
    ]);
  });

  it('joins reads and declarations of one name across files', async () => {
    const map = await scan({
      '.env.example': 'DATABASE_URL=\n',
      'a.py': 'import os\nos.getenv("DATABASE_URL")\n',
      'b.ts': 'process.env.DATABASE_URL;\n',
    });
    const f = map.nodes.find((n) => n.id === 'env-var:DATABASE_URL')?.facts as unknown as EnvVarFacts;
    expect(f.usedIn).toEqual([
      { path: 'a.py', line: 2 },
      { path: 'b.ts', line: 1 },
    ]);
    expect(f.declaredIn).toEqual([{ path: '.env.example', line: 1, source: 'example' }]);
    expect(map.edges.filter((e) => e.kind === 'uses-env').map((e) => e.from)).toEqual(['file:a.py', 'file:b.ts']);
  });
});

describe('[BRM-DEDEKTOR] D-18 package.json scripts', () => {
  const scripts = {
    dev: 'vite',
    build: 'vite build',
    test: 'vitest run',
    lint: 'eslint .',
    start: 'node server.js',
    postinstall: 'patch-package',
    seed: 'node scripts/seed.js',
  };

  it('each script, its kind from its name or command, run with npm when there is no lock file', async () => {
    const map = await scan({ 'package.json': JSON.stringify({ name: 'a', scripts }, null, 2) });
    expect(runs(map)).toEqual([
      'dev | npm run dev | package.json | .:4',
      'build | npm run build | package.json | .:5',
      'test | npm run test | package.json | .:6',
      'lint | npm run lint | package.json | .:7',
      'start | npm run start | package.json | .:8',
      'install | npm run postinstall | package.json | .:9',
      'other | npm run seed | package.json | .:10',
    ]);
  });

  it('with the package manager its lock file names, in its own folder', async () => {
    const map = await scan({
      'package.json': JSON.stringify({ name: 'root', scripts: { test: 'vitest' } }, null, 2),
      'pnpm-lock.yaml': "lockfileVersion: '9.0'\n",
      'web/package.json': JSON.stringify({ name: 'web', scripts: { dev: 'next dev' } }, null, 2),
      'web/yarn.lock': '# yarn lockfile v1\n',
    });
    expect(runs(map)).toEqual([
      'test | pnpm run test | package.json | .:4',
      'dev | yarn run dev | package.json | web:4',
    ]);
  });

  it('a dev or start script says its port; a Vite one takes server.port from its own folder', async () => {
    const map = await scan({
      'package.json': JSON.stringify(
        { name: 'a', scripts: { dev: 'vite', build: 'vite build', start: 'PORT=3001 node server.js' } },
        null,
        2,
      ),
      'vite.config.ts':
        "import { defineConfig } from 'vite';\nexport default defineConfig({\n  server: { port: 5174 },\n});\n",
      'api/package.json': JSON.stringify({ name: 'api', scripts: { dev: 'next dev -p 4000' } }, null, 2),
      // Its folder has no Vite config, and the root's is not its own; no default port is assumed.
      'web/package.json': JSON.stringify({ name: 'web', scripts: { dev: 'vite' } }, null, 2),
    });
    expect(map.runCommands.map((r) => `${r.path || '.'} ${r.name} ${r.port ?? '-'}`)).toEqual([
      '. dev 5174',
      '. build -',
      '. start 3001',
      'api dev 4000',
      'web dev -',
    ]);
  });

  it('a Vite script that starts no dev server takes no server.port: vite preview, vite build, vite optimize', async () => {
    const map = await scan({
      'package.json': JSON.stringify(
        {
          name: 'a',
          scripts: {
            dev: 'cross-env X=1 vite dev',
            start: 'vite preview',
            serve: 'vite --host',
            watch: 'vite optimize',
          },
        },
        null,
        2,
      ),
      'vite.config.ts': 'export default {\n  server: { port: 5174 },\n  preview: { port: 4173 },\n};\n',
    });
    // `serve` and `watch` are dev scripts by their names (docs/10 §6.4); only the first and third start
    // Vite's dev server. `preview.port` is the preview server's and is never taken.
    expect(map.runCommands.map((r) => `${r.name} ${r.kind} ${r.port ?? '-'}`)).toEqual([
      'dev dev 5174',
      'start start -',
      'serve dev 5174',
      'watch dev -',
    ]);
  });

  it('not a script that is no string, nor a package.json that is no JSON', async () => {
    const map = await scan({
      'package.json': JSON.stringify({ name: 'a', scripts: { odd: 1 } }),
      'b/package.json': '{ "scripts": { "dev": "vite" ',
    });
    expect(runs(map)).toEqual([]);
  });
});

describe('[BRM-DEDEKTOR] D-18 Makefile targets', () => {
  it('targets with and without prerequisites; not .PHONY, variables or pattern rules', async () => {
    const map = await scan({
      Makefile: [
        '.PHONY: build test',
        'CC := gcc',
        'VERSION = 1.0',
        'build: deps',
        '\tgo build ./...',
        'test:',
        '\tgo test ./...',
        '%.o: %.c',
        '\t$(CC) -c $<',
        'serve:',
        '\tpython -m http.server',
        '',
      ].join('\n'),
    });
    expect(runs(map)).toEqual([
      'build | make build | Makefile | .:4',
      'test | make test | Makefile | .:6',
      'dev | make serve | Makefile | .:10',
    ]);
  });
});

describe('[BRM-DEDEKTOR] D-18 pyproject scripts', () => {
  it('console scripts, taskipy tasks and poetry scripts, each with its runner', async () => {
    const map = await scan({
      'pyproject.toml': [
        '[project]',
        'name = "shop"',
        '',
        '[project.scripts]',
        'shop = "shop.cli:main"',
        '',
        '[tool.taskipy.tasks]',
        'test = "pytest -q"',
        '',
        '[tool.poetry.scripts]',
        'serve = "shop.main:run"',
        '',
      ].join('\n'),
    });
    expect(runs(map).sort()).toEqual([
      'dev | poetry run serve | pyproject | .:11',
      'other | shop | pyproject | .:5',
      'test | task test | pyproject | .:8',
    ]);
  });

  it('none from a pyproject without scripts', async () => {
    const map = await scan({ 'pyproject.toml': '[project]\nname = "x"\ndependencies = ["requests"]\n' });
    expect(runs(map)).toEqual([]);
  });
});

describe('[BRM-DEDEKTOR] D-18 compose files', () => {
  it('docker-compose.yml and a named compose file; not another YAML file', async () => {
    const map = await scan({
      'docker-compose.yml': 'services:\n  api:\n    image: demo\n',
      'deploy/compose.dev.yaml': 'name: dev\nservices:\n  db:\n    image: postgres\n',
      'config.yml': 'services:\n  - a\n',
    });
    expect(runs(map)).toEqual([
      'start | docker compose up | docker-compose | .:1',
      'start | docker compose -f compose.dev.yaml up | docker-compose | deploy:2',
    ]);
  });
});

describe('[BRM-DEDEKTOR] D-18 README shell blocks', () => {
  const readme = [
    '# App', //                                   1
    '', //                                        2
    '```bash', //                                 3
    'npm install', //                             4
    'cd web', //                                  5
    'npm run dev', //                             6
    '```', //                                     7
    '', //                                        8
    '```console', //                              9
    '$ pytest -q', //                             10
    '===== 3 passed =====', //                    11
    '$ make build', //                            12
    '```', //                                     13
    '', //                                        14
    '```python', //                               15
    'import os', //                               16
    '```', //                                     17
    '', //                                        18
    '```', //                                     19
    'python -m venv .venv', //                    20
    'source .venv/bin/activate', //               21
    'pip install -r requirements.txt', //         22
    'uvicorn app.main:app --reload', //           23
    'python main.py', //                          24
    '```', //                                     25
    '',
  ].join('\n');

  it('install, run, test and build lines of shell blocks; not shell steps, output or other languages', async () => {
    const map = await scan({ 'README.md': readme, 'package.json': '{"name":"a"}' });
    expect(runs(map)).toEqual([
      'install | npm install | README | .:4',
      'dev | npm run dev | README | .:6',
      'test | pytest -q | README | .:10',
      'build | make build | README | .:12',
      'install | python -m venv .venv | README | .:20',
      'install | pip install -r requirements.txt | README | .:22',
      'dev | uvicorn app.main:app --reload | README | .:23',
      'start | python main.py | README | .:24',
    ]);
  });

  it('a README is read in a project folder; one in a folder without a manifest is not', async () => {
    const map = await scan({
      'docs/README.md': '```bash\nnpm test\n```\n',
      'api/package.json': '{"name":"api"}',
      'api/README.md': '```sh\nnpm test\n```\n',
    });
    expect(runs(map)).toEqual(['test | npm test | README | api:2']);
  });
});
