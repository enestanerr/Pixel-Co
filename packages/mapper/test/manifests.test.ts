// group: BRM-TARAYICI
// What each ecosystem's manifest and lock file say (docs/10 §3, §8.1): every dependency with its name,
// its range as written, whether it is for development only and the line that declares it, and the
// exact version a lock file pins. Each fixture is a small file written here; the expected values are
// read off the fixture by hand (the line numbers are counted in it, not taken from a run).
import { afterAll, describe, expect, it } from 'vitest';
import { ProjectIndex } from '../src/index/project-index.ts';
import {
  type Dep,
  normalizePy,
  pep508,
  readCargo,
  readComposer,
  readComposerLock,
  readCsproj,
  readGemfile,
  readGemfileLock,
  readGoMod,
  readJsonc,
  readPackageJson,
  readPackageLock,
  readPipfile,
  readPipfileLock,
  readPnpmLock,
  readPnpmWorkspace,
  readPom,
  readPyProject,
  readRequirements,
  readTomlLock,
  readYarnLock,
} from '../src/scan/manifests.ts';
import { parseToml, tomlList, tomlTable, tomlText } from '../src/scan/toml.ts';
import { parseYaml } from '../src/scan/yaml.ts';
import { cleanup, project } from './helpers.ts';

afterAll(cleanup);

const text = (...lines: string[]): string => lines.join('\n');

/** What a test compares of a dependency: its name, range as written, dev flag and line. */
const rows = (deps: readonly Dep[]) => deps.map((d) => ({ name: d.name, spec: d.spec, dev: d.dev, line: d.line }));
/** The same without the line. */
const named = (deps: readonly Dep[]) => deps.map((d) => ({ name: d.name, spec: d.spec, dev: d.dev }));

describe('[BRM-TARAYICI] npm: package.json, its workspace and lock files', () => {
  const PACKAGE = text(
    '{', //                                                                                 1
    '  "name": "@acme/web",', //                                                            2
    '  "private": true,', //                                                                3
    '  "packageManager": "pnpm@9.12.0",', //                                                4
    '  "main": "./dist/index.js",', //                                                      5
    '  "types": "./dist/index.d.ts",', //                                                   6
    '  "bin": { "acme": "./bin/acme.js" },', //                                             7
    '  "exports": { ".": { "import": "./dist/index.mjs", "require": "./dist/index.cjs" } },', // 8
    '  "engines": { "node": ">=24" },', //                                                  9
    '  "workspaces": ["packages/*"],', //                                                   10
    '  "scripts": { "dev": "vite", "test": "vitest run" },', //                             11
    '  "dependencies": {', //                                                               12
    '    "react": "^19.0.0",', //                                                           13
    '    "lodash": "4.17.21"', //                                                           14
    '  },', //                                                                              15
    '  "devDependencies": {', //                                                            16
    '    "vite": "^6.0.0",', //                                                             17
    '    "vitest": "^2.1.0"', //                                                            18
    '  },', //                                                                              19
    '  "optionalDependencies": {', //                                                       20
    '    "fsevents": "^2.3.3"', //                                                          21
    '  },', //                                                                              22
    '  "peerDependencies": {', //                                                           23
    '    "react-dom": "^19.0.0"', //                                                        24
    '  }', //                                                                               25
    '}', //                                                                                 26
  );

  it('package.json: dependencies, devDependencies and optionalDependencies, each at its line', () => {
    const { deps } = readPackageJson('web/package.json', PACKAGE);
    expect(rows(deps)).toEqual([
      { name: 'react', spec: '^19.0.0', dev: false, line: 13 },
      { name: 'lodash', spec: '4.17.21', dev: false, line: 14 },
      { name: 'vite', spec: '^6.0.0', dev: true, line: 17 },
      { name: 'vitest', spec: '^2.1.0', dev: true, line: 18 },
      { name: 'fsevents', spec: '^2.3.3', dev: false, line: 21 },
    ]);
    // Peer dependencies are the host's to install, not this package's.
    expect(deps.every((d) => d.ecosystem === 'npm' && d.manifest === 'web/package.json')).toBe(true);
    expect(deps[0]?.excerpt).toBe('"react": "^19.0.0",');
  });

  it('package.json: name, scripts, workspaces, package manager, entry files and engines', () => {
    const { manifest } = readPackageJson('web/package.json', PACKAGE);
    expect(manifest).toEqual({
      file: 'web/package.json',
      dir: 'web',
      name: '@acme/web',
      scripts: { dev: 'vite', test: 'vitest run' },
      workspaces: ['packages/*'],
      packageManager: 'pnpm@9.12.0',
      entries: ['dist/index.js', 'bin/acme.js', 'dist/index.mjs', 'dist/index.cjs'],
      exports: { '.': { import: './dist/index.mjs', require: './dist/index.cjs' } },
      main: './dist/index.js',
      types: './dist/index.d.ts',
      engines: { node: '>=24' },
    });
  });

  it('package.json: the workspaces object of yarn, a range that is not text, a file that is not an object', () => {
    const yarn = readPackageJson(
      'package.json',
      '{ "workspaces": { "packages": ["apps/*"] }, "dependencies": { "a": "1.0.0", "b": 2 } }',
    );
    expect(yarn.manifest?.workspaces).toEqual(['apps/*']);
    expect(yarn.deps.map((d) => d.name)).toEqual(['a']);
    expect(readPackageJson('package.json', '{ "name": "x", ')).toEqual({ deps: [] });
    expect(readPackageJson('package.json', '["not", "a", "manifest"]')).toEqual({ deps: [] });
  });

  it('pnpm-workspace.yaml: the package globs, quoted or not', () => {
    const yaml = text('packages:', "  - 'apps/*'", '  - "packages/*"', '  - tools/cli', "  - '!**/test/**'", '');
    expect(readPnpmWorkspace(yaml)).toEqual(['apps/*', 'packages/*', 'tools/cli', '!**/test/**']);
  });

  it('package-lock.json v3: the folder of the manifest first, then what is hoisted to the root', () => {
    const lock = JSON.stringify(
      {
        name: 'app',
        lockfileVersion: 3,
        packages: {
          '': { name: 'app', workspaces: ['web'] },
          'node_modules/express': { version: '4.21.2' },
          'node_modules/express/node_modules/debug': { version: '2.6.9' },
          'node_modules/debug': { version: '4.3.7' },
          'node_modules/@types/node': { version: '22.9.0' },
          'web/node_modules/react': { version: '19.0.0' },
          'node_modules/react': { version: '18.3.1' },
          'node_modules/web': { resolved: 'web', link: true },
          web: { name: 'web', version: '1.0.0' },
        },
      },
      null,
      2,
    );
    expect(Object.fromEntries(readPackageLock(lock, ''))).toEqual({
      express: '4.21.2',
      debug: '4.3.7',
      '@types/node': '22.9.0',
      react: '18.3.1',
    });
    expect(Object.fromEntries(readPackageLock(lock, 'web'))).toEqual({
      express: '4.21.2',
      debug: '4.3.7',
      '@types/node': '22.9.0',
      react: '19.0.0',
    });
  });

  it('package-lock.json v1 keeps its dependencies; a lock that is not JSON gives nothing', () => {
    const v1 = JSON.stringify({
      lockfileVersion: 1,
      dependencies: { express: { version: '4.17.1', requires: { debug: '2.6.9' } }, debug: { version: '2.6.9' } },
    });
    expect(Object.fromEntries(readPackageLock(v1, ''))).toEqual({ express: '4.17.1', debug: '2.6.9' });
    expect(readPackageLock('{ "packages": ', '').size).toBe(0);
  });

  it('pnpm-lock.yaml v9: each importer, peer suffixes dropped, workspace links and local files left out', () => {
    const lock = text(
      "lockfileVersion: '9.0'",
      '',
      'settings:',
      '  autoInstallPeers: true',
      '',
      'importers:',
      '',
      '  .:',
      '    devDependencies:',
      '      typescript:',
      '        specifier: ^5.6.3',
      '        version: 5.6.3',
      '',
      '  apps/web:',
      '    dependencies:',
      '      next:',
      '        specifier: 15.0.3',
      '        version: 15.0.3(react-dom@19.0.0(react@19.0.0))(react@19.0.0)',
      '      react:',
      '        specifier: ^19.0.0',
      '        version: 19.0.0',
      '      shared:',
      '        specifier: workspace:*',
      '        version: link:../../packages/shared',
      '      local-tool:',
      '        specifier: file:../../tools/local-tool',
      '        version: file:../../tools/local-tool',
      '',
      'packages:',
      '',
      '  next@15.0.3:',
      '    resolution: {integrity: sha512-abc}',
      '',
    );
    expect(Object.fromEntries(readPnpmLock(lock, ''))).toEqual({ typescript: '5.6.3' });
    expect(Object.fromEntries(readPnpmLock(lock, 'apps/web'))).toEqual({ next: '15.0.3', react: '19.0.0' });
    expect(readPnpmLock(lock, 'apps/none').size).toBe(0);
  });

  it('pnpm-lock.yaml v5: an importer keeps the version as a bare string', () => {
    const lock = text(
      'lockfileVersion: 5.4',
      'importers:',
      '  .:',
      '    specifiers:',
      '      express: ^4.18.2',
      '    dependencies:',
      '      express: 4.18.2',
      '',
    );
    expect(Object.fromEntries(readPnpmLock(lock, ''))).toEqual({ express: '4.18.2' });
  });

  it('yarn.lock, classic and berry: every `name@range` of an entry gets its version', () => {
    const classic = text(
      '# THIS IS AN AUTOGENERATED FILE. DO NOT EDIT THIS FILE DIRECTLY.',
      '# yarn lockfile v1',
      '',
      '',
      '"@babel/core@^7.0.0", "@babel/core@^7.26.0":',
      '  version "7.26.0"',
      '  resolved "https://registry.yarnpkg.com/@babel/core/-/core-7.26.0.tgz#abc"',
      '',
      'express@^4.21.0:',
      '  version "4.21.2"',
      '  dependencies:',
      '    debug "2.6.9"',
      '',
    );
    const v1 = readYarnLock(classic);
    expect(v1.get('@babel/core@^7.0.0')).toBe('7.26.0');
    expect(v1.get('@babel/core@^7.26.0')).toBe('7.26.0');
    expect(v1.get('express@^4.21.0')).toBe('4.21.2');
    expect(v1.has('debug@2.6.9')).toBe(false);

    const berry = text(
      '__metadata:',
      '  version: 8',
      '  cacheKey: 10c0',
      '',
      '"express@npm:^4.21.0":',
      '  version: 4.21.2',
      '  resolution: "express@npm:4.21.2"',
      '',
      '"lodash@npm:^4.17.0, lodash@npm:^4.17.21":',
      '  version: 4.17.21',
      '',
      '"@babel/core@npm:^7.26.0":',
      '  version: 7.26.0',
      '',
    );
    const v2 = readYarnLock(berry);
    expect(v2.get('express@^4.21.0')).toBe('4.21.2');
    expect(v2.get('lodash@^4.17.0')).toBe('4.17.21');
    expect(v2.get('lodash@^4.17.21')).toBe('4.17.21');
    expect(v2.get('@babel/core@^7.26.0')).toBe('7.26.0');
  });
});

describe('[BRM-TARAYICI] Python: requirements, pyproject.toml (PEP 621, PEP 735, uv, Poetry), Pipfile and locks', () => {
  it('a PEP 508 requirement: name, extras, version, markers and direct references', () => {
    expect(pep508('fastapi[standard]>=0.115')).toEqual({ name: 'fastapi', spec: '>=0.115' });
    expect(pep508('requests (>=2.0,<3)')).toEqual({ name: 'requests', spec: '>=2.0,<3' });
    expect(pep508('pydantic-settings>=2.6 ; python_version >= "3.12"')).toEqual({
      name: 'pydantic-settings',
      spec: '>=2.6',
    });
    expect(pep508('  Django==5.1.3')).toEqual({ name: 'Django', spec: '==5.1.3' });
    expect(pep508('alembic')).toEqual({ name: 'alembic' });
    expect(pep508('mylib @ https://example.com/mylib-1.0.tar.gz')).toEqual({ name: 'mylib' });
    expect(pep508('-e .')).toBeUndefined();
    expect(pep508('')).toBeUndefined();
  });

  it('PEP 503 names: lower case, runs of - _ . as one -', () => {
    expect(['Flask_SQLAlchemy', 'zope.interface', 'A--B__c..D', 'SQLAlchemy'].map(normalizePy)).toEqual([
      'flask-sqlalchemy',
      'zope-interface',
      'a-b-c-d',
      'sqlalchemy',
    ]);
  });

  const PEP621 = text(
    '[project]', //                                                                 1
    'name = "orders-api"', //                                                       2
    'version = "0.1.0"', //                                                         3
    'description = "Orders service on FastAPI and SQLAlchemy"', //                  4
    'requires-python = ">=3.12"', //                                                5
    'dependencies = [', //                                                          6
    '    "fastapi[standard]>=0.115",', //                                           7
    '    "SQLAlchemy>=2.0",', //                                                    8
    '    "alembic",', //                                                            9
    `    "pydantic-settings>=2.6 ; python_version >= '3.12'",`, //                   10
    ']', //                                                                         11
    '', //                                                                          12
    '[project.optional-dependencies]', //                                           13
    'postgres = ["psycopg[binary]>=3.2"]', //                                       14
    'docs = ["mkdocs>=1.6"]', //                                                    15
    '', //                                                                          16
    '[project.scripts]', //                                                         17
    'orders = "orders.cli:main"', //                                                18
    '', //                                                                          19
    '[dependency-groups]', //                                                       20
    'dev = ["pytest>=8.3", "ruff"]', //                                             21
    'bench = ["pytest-benchmark>=4"]', //                                           22
    '', //                                                                          23
    '[tool.uv]', //                                                                 24
    'dev-dependencies = ["mypy>=1.13"]', //                                         25
  );

  const POETRY = text(
    '[tool.poetry]', //                                                             1
    'name = "legacy-shop"', //                                                      2
    'version = "1.2.0"', //                                                         3
    'description = "Shop on Django"', //                                            4
    '', //                                                                          5
    '[tool.poetry.dependencies]', //                                                6
    'python = "^3.11"', //                                                          7
    'Django = "^5.1"', //                                                           8
    'celery = { version = "^5.4", extras = ["redis"] }', //                         9
    'requests = "*"', //                                                            10
    '', //                                                                          11
    '[tool.poetry.dev-dependencies]', //                                            12
    'black = "^24.10"', //                                                          13
    '', //                                                                          14
    '[tool.poetry.group.test.dependencies]', //                                     15
    'pytest = "^8.3"', //                                                           16
    '', //                                                                          17
    '[tool.poetry.group.main.dependencies]', //                                     18
    'gunicorn = "^23.0"', //                                                        19
    '', //                                                                          20
    '[tool.poetry.scripts]', //                                                     21
    'shop = "shop.cli:run"', //                                                     22
  );

  const PIPFILE = text(
    '[[source]]', //                                                                1
    'url = "https://pypi.org/simple"', //                                           2
    'verify_ssl = true', //                                                         3
    'name = "pypi"', //                                                             4
    '', //                                                                          5
    '[packages]', //                                                                6
    'flask = ">=3.0"', //                                                           7
    'sqlalchemy = {version = ">=2.0", extras = ["asyncio"]}', //                    8
    'gunicorn = "*"', //                                                            9
    '', //                                                                          10
    '[dev-packages]', //                                                            11
    'pytest-cov = "*"', //                                                          12
    'pytest = ">=8"', //                                                            13
    '', //                                                                          14
    '[requires]', //                                                                15
    'python_version = "3.12"', //                                                   16
  );

  it('pyproject.toml, PEP 621 and PEP 735: the groups that are for development, and those that are not', () => {
    const p = readPyProject('pyproject.toml', PEP621);
    expect(named(p.deps)).toEqual([
      { name: 'fastapi', spec: '>=0.115', dev: false },
      { name: 'SQLAlchemy', spec: '>=2.0', dev: false },
      { name: 'alembic', spec: undefined, dev: false },
      { name: 'pydantic-settings', spec: '>=2.6', dev: false },
      // optional-dependencies: an extra named like a development group is one.
      { name: 'psycopg', spec: '>=3.2', dev: false },
      { name: 'mkdocs', spec: '>=1.6', dev: true },
      // dependency-groups are never installed with the package.
      { name: 'pytest', spec: '>=8.3', dev: true },
      { name: 'ruff', spec: undefined, dev: true },
      { name: 'pytest-benchmark', spec: '>=4', dev: true },
      { name: 'mypy', spec: '>=1.13', dev: true },
    ]);
    expect(p.deps.every((d) => d.ecosystem === 'pypi' && d.manifest === 'pyproject.toml')).toBe(true);
    expect(p).toMatchObject({
      name: 'orders-api',
      usesPoetry: false,
      usesUv: true,
      scripts: [{ name: 'orders', command: 'orders.cli:main', runner: 'console' }],
    });
  });

  it('pyproject.toml, Poetry: dependencies, the old dev table and groups; python is not a dependency; `*` is no range', () => {
    const p = readPyProject('pyproject.toml', POETRY);
    expect(named(p.deps)).toEqual([
      { name: 'Django', spec: '^5.1', dev: false },
      { name: 'celery', spec: '^5.4', dev: false },
      // `*` names no version (a Dep has no range then), as in a Pipfile.
      { name: 'requests', spec: undefined, dev: false },
      { name: 'black', spec: '^24.10', dev: true },
      { name: 'pytest', spec: '^8.3', dev: true },
      { name: 'gunicorn', spec: '^23.0', dev: false },
    ]);
    expect(p).toMatchObject({
      name: 'legacy-shop',
      usesPoetry: true,
      usesUv: false,
      scripts: [{ name: 'shop', command: 'shop.cli:run', runner: 'poetry' }],
    });
  });

  it('Pipfile: packages and dev-packages; `*` is no range', () => {
    expect(named(readPipfile('Pipfile', PIPFILE))).toEqual([
      { name: 'flask', spec: '>=3.0', dev: false },
      { name: 'sqlalchemy', spec: '>=2.0', dev: false },
      { name: 'gunicorn', spec: undefined, dev: false },
      { name: 'pytest-cov', spec: undefined, dev: true },
      { name: 'pytest', spec: '>=8', dev: true },
    ]);
  });

  it('pyproject.toml and Pipfile: each dependency points at the line that declares it', () => {
    // Not at a description that names the framework, not at a longer name that starts with it.
    expect(readPyProject('pyproject.toml', PEP621).deps.map((d) => [d.name, d.line])).toEqual([
      ['fastapi', 7],
      ['SQLAlchemy', 8],
      ['alembic', 9],
      ['pydantic-settings', 10],
      ['psycopg', 14],
      ['mkdocs', 15],
      ['pytest', 21],
      ['ruff', 21],
      ['pytest-benchmark', 22],
      ['mypy', 25],
    ]);
    expect(readPyProject('pyproject.toml', POETRY).deps.map((d) => [d.name, d.line])).toEqual([
      ['Django', 8],
      ['celery', 9],
      ['requests', 10],
      ['black', 13],
      ['pytest', 16],
      ['gunicorn', 19],
    ]);
    expect(readPipfile('Pipfile', PIPFILE).map((d) => [d.name, d.line])).toEqual([
      ['flask', 7],
      ['sqlalchemy', 8],
      ['gunicorn', 9],
      ['pytest-cov', 12],
      ['pytest', 13],
    ]);
  });

  it('pyproject.toml: a list that only names a package (keywords, a tool setting) does not hold its line', () => {
    const toml = text(
      '[project]', //                                          1
      'name = "shop"', //                                      2
      'keywords = ["fastapi", "web"]', //                      3
      'classifiers = [', //                                    4
      '  "Framework :: FastAPI",', //                          5
      ']', //                                                  6
      'dependencies = [', //                                   7
      '  "fastapi>=0.115",', //                                8
      '  "uvicorn[standard]>=0.30",', //                       9
      ']', //                                                  10
      'optional-dependencies = { test = ["pytest>=8"] }', //   11
      '', //                                                   12
      '[tool.ruff.lint.isort]', //                             13
      'known-third-party = ["httpx"]', //                      14
      '', //                                                   15
      '[dependency-groups]', //                                16
      'dev = ["httpx>=0.27"]', //                              17
    );
    // Each name is found at the item of the array that lists it as a requirement.
    expect(readPyProject('pyproject.toml', toml).deps.map((d) => [d.name, d.line, d.dev])).toEqual([
      ['fastapi', 8, false],
      ['uvicorn', 9, false],
      ['pytest', 11, true],
      ['httpx', 17, true],
    ]);
  });

  it('requirements files: options, includes, editable installs and URLs skipped, comments dropped', () => {
    const reqs = text(
      '# tools for development', //                                  1
      '-r requirements.txt', //                                      2
      '--index-url https://pypi.org/simple', //                      3
      '-e ./libs/shared', //                                         4
      'pytest>=8.3  # test runner', //                               5
      'ruff==0.8.0', //                                              6
      'mylib @ https://example.com/mylib-1.0.tar.gz', //             7
      'https://example.com/other-2.0.tar.gz', //                     8
      '', //                                                         9
      'types-requests ; python_version >= "3.10"', //                10
    );
    const deps = readRequirements('requirements-dev.txt', reqs);
    expect(rows(deps)).toEqual([
      { name: 'pytest', spec: '>=8.3', dev: true, line: 5 },
      { name: 'ruff', spec: '==0.8.0', dev: true, line: 6 },
      { name: 'mylib', spec: undefined, dev: true, line: 7 },
      { name: 'types-requests', spec: undefined, dev: true, line: 10 },
    ]);
    expect(deps[0]?.excerpt).toBe('pytest>=8.3  # test runner');
  });

  it('requirements files: the file name tells whether they are for development', () => {
    const dev = (file: string) => readRequirements(file, 'flask==3.1.0\n')[0]?.dev;
    expect(
      [
        'requirements.txt',
        'requirements-dev.txt',
        'requirements_test.txt',
        'requirements-docs.txt',
        'requirements-lint.txt',
        'requirements-prod.txt',
        'api/requirements.txt',
      ].map(dev),
    ).toEqual([false, true, true, true, true, false, false]);
  });

  it('requirements files: a line continued with `\\` (pip-compile --generate-hashes) keeps its range clean', () => {
    const compiled = text(
      '#', //                                                        1
      '# This file is autogenerated by pip-compile with Python 3.12', // 2
      '#', //                                                        3
      'fastapi==0.115.4 \\', //                                      4
      '    --hash=sha256:0f8e1d4b9e7f \\', //                        5
      '    --hash=sha256:2a5d9c3b1e6f', //                           6
      '    # via -r requirements.in', //                             7
      'starlette==0.41.2 \\', //                                     8
      '    --hash=sha256:9e4f7a1c2b3d', //                           9
      '    # via fastapi', //                                        10
    );
    expect(rows(readRequirements('requirements.txt', compiled))).toEqual([
      { name: 'fastapi', spec: '==0.115.4', dev: false, line: 4 },
      { name: 'starlette', spec: '==0.41.2', dev: false, line: 8 },
    ]);
  });

  it('uv.lock and poetry.lock: [[package]] versions by PEP 503 name', () => {
    const uv = text(
      'version = 1',
      'requires-python = ">=3.12"',
      '',
      '[[package]]',
      'name = "fastapi"',
      'version = "0.115.4"',
      'source = { registry = "https://pypi.org/simple" }',
      'dependencies = [',
      '    { name = "pydantic" },',
      '    { name = "starlette" },',
      ']',
      '',
      '[[package]]',
      'name = "sqlalchemy"',
      'version = "2.0.36"',
      '',
      '[[package]]',
      'name = "orders-api"',
      'version = "0.1.0"',
      'source = { editable = "." }',
    );
    expect(Object.fromEntries(readTomlLock(uv, true))).toEqual({
      fastapi: '0.115.4',
      sqlalchemy: '2.0.36',
      'orders-api': '0.1.0',
    });
    const poetry = text(
      '[[package]]',
      'name = "Django"',
      'version = "5.1.3"',
      'description = "A high-level Python web framework."',
      'optional = false',
      '',
      '[[package]]',
      'name = "typing_extensions"',
      'version = "4.12.2"',
    );
    expect(Object.fromEntries(readTomlLock(poetry, true))).toEqual({ django: '5.1.3', 'typing-extensions': '4.12.2' });
  });

  it('Pipfile.lock: default and develop, the == dropped; a lock that is not JSON gives nothing', () => {
    const lock = JSON.stringify({
      _meta: { hash: { sha256: 'abc' }, 'pipfile-spec': 6 },
      default: { flask: { hashes: ['sha256:1'], version: '==3.1.0' }, SQLAlchemy: { version: '==2.0.36' } },
      develop: { pytest: { version: '==8.3.3' }, 'editable-pkg': { editable: true, path: '.' } },
    });
    expect(Object.fromEntries(readPipfileLock(lock))).toEqual({
      flask: '3.1.0',
      sqlalchemy: '2.0.36',
      pytest: '8.3.3',
    });
    expect(readPipfileLock('{ "default": ').size).toBe(0);
  });
});

describe('[BRM-TARAYICI] the other ecosystems: inventory and libraries only (docs/10 §3)', () => {
  it('go.mod: the require block and a single require; indirect ones left out', () => {
    const mod = text(
      'module github.com/acme/shop', //                    1
      '', //                                               2
      'go 1.23', //                                        3
      '', //                                               4
      'require (', //                                      5
      '\tgithub.com/gin-gonic/gin v1.10.0', //             6
      '\tgithub.com/jackc/pgx/v5 v5.7.1', //               7
      '\tgolang.org/x/sync v0.8.0 // indirect', //         8
      ')', //                                              9
      '', //                                               10
      'require github.com/stretchr/testify v1.9.0', //     11
    );
    const deps = readGoMod('go.mod', mod);
    expect(rows(deps)).toEqual([
      { name: 'github.com/gin-gonic/gin', spec: 'v1.10.0', dev: false, line: 6 },
      { name: 'github.com/jackc/pgx/v5', spec: 'v5.7.1', dev: false, line: 7 },
      { name: 'github.com/stretchr/testify', spec: 'v1.9.0', dev: false, line: 11 },
    ]);
    expect(deps[0]).toMatchObject({ ecosystem: 'go', manifest: 'go.mod', excerpt: 'github.com/gin-gonic/gin v1.10.0' });
  });

  it('Cargo.toml: dependencies, and dev and build dependencies as development', () => {
    const cargo = text(
      '[package]', //                                                  1
      'name = "shop"', //                                              2
      'version = "0.1.0"', //                                          3
      'edition = "2021"', //                                           4
      '', //                                                           5
      '[dependencies]', //                                             6
      'serde = { version = "1.0", features = ["derive"] }', //         7
      'tokio = { version = "1.41", features = ["full"] }', //          8
      'anyhow = "1"', //                                               9
      '', //                                                           10
      '[dev-dependencies]', //                                         11
      'insta = "1.40"', //                                             12
      '', //                                                           13
      '[build-dependencies]', //                                       14
      'cc = "1.1"', //                                                 15
    );
    const deps = readCargo('rust/Cargo.toml', cargo);
    expect(rows(deps)).toEqual([
      { name: 'serde', spec: '1.0', dev: false, line: 7 },
      { name: 'tokio', spec: '1.41', dev: false, line: 8 },
      { name: 'anyhow', spec: '1', dev: false, line: 9 },
      { name: 'insta', spec: '1.40', dev: true, line: 12 },
      { name: 'cc', spec: '1.1', dev: true, line: 15 },
    ]);
    expect(deps[0]).toMatchObject({
      ecosystem: 'cargo',
      manifest: 'rust/Cargo.toml',
      excerpt: 'serde = { version = "1.0", features = ["derive"] }',
    });
  });

  it('Cargo.toml: a crate of this project (`path =`) is not a library; a git one is', () => {
    const cargo = text(
      '[dependencies]', //                                          1
      'core = { path = "../core" }', //                             2
      'shared = { path = "crates/shared", version = "0.2" }', //    3
      'rand = { git = "https://github.com/rust-random/rand" }', //  4
      'serde = "1.0"', //                                           5
    );
    expect(rows(readCargo('Cargo.toml', cargo))).toEqual([
      { name: 'rand', spec: undefined, dev: false, line: 4 },
      { name: 'serde', spec: '1.0', dev: false, line: 5 },
    ]);
  });

  it('Gemfile: every version constraint; a block inside a group stays in it; a comment after `do`', () => {
    const gemfile = text(
      'gem "rails", ">= 7.1", "< 8"', //              1
      'gem "puma", "~> 6.4", require: false', //      2
      'group :development, :test do # tools', //      3
      '  platforms :mri, :windows do', //             4
      '    gem "debug"', //                           5
      '  end', //                                     6
      '  gem "rspec-rails"', //                       7
      'end', //                                       8
      "group 'test' do", //                           9
      '  gem "capybara"', //                          10
      'end', //                                       11
      'gem "pg"', //                                  12
    );
    expect(rows(readGemfile('Gemfile', gemfile))).toEqual([
      { name: 'rails', spec: '>= 7.1, < 8', dev: false, line: 1 },
      { name: 'puma', spec: '~> 6.4', dev: false, line: 2 },
      { name: 'debug', spec: undefined, dev: true, line: 5 },
      { name: 'rspec-rails', spec: undefined, dev: true, line: 7 },
      { name: 'capybara', spec: undefined, dev: true, line: 10 },
      { name: 'pg', spec: undefined, dev: false, line: 12 },
    ]);
  });

  it('Gemfile: gems with and without a version, development and test groups, block or inline', () => {
    const gemfile = text(
      'source "https://rubygems.org"', //                   1
      '', //                                                2
      'ruby "3.3.5"', //                                    3
      '', //                                                4
      'gem "rails", "~> 7.2.1"', //                         5
      'gem "pg", "~> 1.5"', //                              6
      'gem "bootsnap", require: false', //                  7
      '', //                                                8
      'group :development, :test do', //                    9
      '  gem "debug", platforms: %i[ mri windows ]', //     10
      '  gem "rspec-rails", "~> 7.0"', //                   11
      'end', //                                             12
      '', //                                                13
      'group :production do', //                            14
      '  gem "lograge"', //                                 15
      'end', //                                             16
      '', //                                                17
      'gem "rubocop", group: :development', //              18
    );
    const deps = readGemfile('Gemfile', gemfile);
    expect(rows(deps)).toEqual([
      { name: 'rails', spec: '~> 7.2.1', dev: false, line: 5 },
      { name: 'pg', spec: '~> 1.5', dev: false, line: 6 },
      { name: 'bootsnap', spec: undefined, dev: false, line: 7 },
      { name: 'debug', spec: undefined, dev: true, line: 10 },
      { name: 'rspec-rails', spec: '~> 7.0', dev: true, line: 11 },
      { name: 'lograge', spec: undefined, dev: false, line: 15 },
      { name: 'rubocop', spec: undefined, dev: true, line: 18 },
    ]);
    expect(deps.every((d) => d.ecosystem === 'rubygems')).toBe(true);
  });

  it('composer.json: require and require-dev; php and its extensions are not packages', () => {
    const composer = text(
      '{', //                                          1
      '    "name": "acme/shop",', //                   2
      '    "type": "project",', //                     3
      '    "require": {', //                           4
      '        "php": "^8.2",', //                     5
      '        "ext-mbstring": "*",', //               6
      '        "laravel/framework": "^11.0",', //      7
      '        "guzzlehttp/guzzle": "^7.8"', //        8
      '    },', //                                     9
      '    "require-dev": {', //                       10
      '        "phpunit/phpunit": "^11.0",', //        11
      '        "laravel/pint": "^1.13"', //            12
      '    }', //                                      13
      '}', //                                          14
    );
    const deps = readComposer('composer.json', composer);
    expect(rows(deps)).toEqual([
      { name: 'laravel/framework', spec: '^11.0', dev: false, line: 7 },
      { name: 'guzzlehttp/guzzle', spec: '^7.8', dev: false, line: 8 },
      { name: 'phpunit/phpunit', spec: '^11.0', dev: true, line: 11 },
      { name: 'laravel/pint', spec: '^1.13', dev: true, line: 12 },
    ]);
    expect(deps.every((d) => d.ecosystem === 'packagist')).toBe(true);
    expect(readComposer('composer.json', '{ "require": ')).toEqual([]);
  });

  it('*.csproj: package references with and without a version; project references are not packages', () => {
    const csproj = text(
      '<Project Sdk="Microsoft.NET.Sdk.Web">', //                                                    1
      '  <PropertyGroup>', //                                                                        2
      '    <TargetFramework>net9.0</TargetFramework>', //                                            3
      '  </PropertyGroup>', //                                                                       4
      '  <ItemGroup>', //                                                                            5
      '    <PackageReference Include="Microsoft.EntityFrameworkCore" Version="9.0.0" />', //         6
      '    <PackageReference Include="Serilog.AspNetCore" Version="8.0.3" />', //                    7
      '    <PackageReference Include="Swashbuckle.AspNetCore" />', //                                8
      '    <ProjectReference Include="..\\Shared\\Shared.csproj" />', //                             9
      '  </ItemGroup>', //                                                                           10
      '</Project>', //                                                                               11
    );
    const deps = readCsproj('src/Shop.Api/Shop.Api.csproj', csproj);
    expect(rows(deps)).toEqual([
      { name: 'Microsoft.EntityFrameworkCore', spec: '9.0.0', dev: false, line: 6 },
      { name: 'Serilog.AspNetCore', spec: '8.0.3', dev: false, line: 7 },
      { name: 'Swashbuckle.AspNetCore', spec: undefined, dev: false, line: 8 },
    ]);
    expect(deps.every((d) => d.ecosystem === 'nuget')).toBe(true);
  });

  it('*.csproj: a version given in a `<Version>` child or before the name', () => {
    const csproj = text(
      '<ItemGroup>', //                                                                    1
      '  <PackageReference Include="Newtonsoft.Json">', //                                2
      '    <Version>13.0.3</Version>', //                                                  3
      '  </PackageReference>', //                                                          4
      '  <PackageReference Version="2.1.0" Include="Dapper" />', //                       5
      '  <PackageReference Include="Polly">', //                                          6
      '    <PrivateAssets>all</PrivateAssets>', //                                         7
      '  </PackageReference>', //                                                          8
      '  <PackageReference Include="xunit"><Version>2.9.2</Version></PackageReference>', // 9
      '</ItemGroup>', //                                                                   10
    );
    expect(rows(readCsproj('App.csproj', csproj))).toEqual([
      { name: 'Newtonsoft.Json', spec: '13.0.3', dev: false, line: 2 },
      { name: 'Dapper', spec: '2.1.0', dev: false, line: 5 },
      { name: 'Polly', spec: undefined, dev: false, line: 6 },
      { name: 'xunit', spec: '2.9.2', dev: false, line: 9 },
    ]);
  });

  it('pom.xml: group and artifact, the version unless it is a property, test scope as development', () => {
    const pom = text(
      '<?xml version="1.0" encoding="UTF-8"?>', //                         1
      '<project xmlns="http://maven.apache.org/POM/4.0.0">', //            2
      '  <modelVersion>4.0.0</modelVersion>', //                           3
      '  <groupId>com.acme</groupId>', //                                  4
      '  <artifactId>shop</artifactId>', //                                5
      '  <version>1.0.0</version>', //                                     6
      '  <properties>', //                                                 7
      '    <jackson.version>2.18.1</jackson.version>', //                  8
      '  </properties>', //                                                9
      '  <dependencies>', //                                               10
      '    <dependency>', //                                               11
      '      <groupId>org.springframework.boot</groupId>', //              12
      '      <artifactId>spring-boot-starter-web</artifactId>', //         13
      '      <version>3.3.5</version>', //                                 14
      '    </dependency>', //                                              15
      '    <dependency>', //                                               16
      '      <groupId>com.fasterxml.jackson.core</groupId>', //            17
      '      <artifactId>jackson-databind</artifactId>', //                18
      // biome-ignore lint/suspicious/noTemplateCurlyInString: a Maven property, written as in pom.xml
      '      <version>${jackson.version}</version>', //                    19
      '    </dependency>', //                                              20
      '    <dependency>', //                                               21
      '      <groupId>org.junit.jupiter</groupId>', //                     22
      '      <artifactId>junit-jupiter</artifactId>', //                   23
      '      <version>5.11.3</version>', //                                24
      '      <scope>test</scope>', //                                      25
      '    </dependency>', //                                              26
      '  </dependencies>', //                                              27
      '</project>', //                                                     28
    );
    const deps = readPom('pom.xml', pom);
    expect(rows(deps)).toEqual([
      { name: 'org.springframework.boot:spring-boot-starter-web', spec: '3.3.5', dev: false, line: 11 },
      { name: 'com.fasterxml.jackson.core:jackson-databind', spec: undefined, dev: false, line: 16 },
      { name: 'org.junit.jupiter:junit-jupiter', spec: '5.11.3', dev: true, line: 21 },
    ]);
    expect(deps.every((d) => d.ecosystem === 'maven')).toBe(true);
  });

  it('Gemfile.lock: the specs of the GEM section, not their own dependencies or the DEPENDENCIES list', () => {
    const lock = text(
      'GEM',
      '  remote: https://rubygems.org/',
      '  specs:',
      '    actionpack (7.2.1)',
      '      actionview (= 7.2.1)',
      '    pg (1.5.8)',
      '    rails (7.2.1)',
      '      actionpack (= 7.2.1)',
      '',
      'PLATFORMS',
      '  ruby',
      '',
      'DEPENDENCIES',
      '  pg (~> 1.5)',
      '  rails (~> 7.2.1)',
      '',
      'BUNDLED WITH',
      '   2.5.16',
      '',
    );
    expect(Object.fromEntries(readGemfileLock(lock))).toEqual({ actionpack: '7.2.1', pg: '1.5.8', rails: '7.2.1' });
  });

  it('composer.lock: packages and packages-dev, the v dropped; Cargo.lock: names as they are', () => {
    const lock = JSON.stringify({
      packages: [
        { name: 'laravel/framework', version: 'v11.30.0' },
        { name: 'guzzlehttp/guzzle', version: '7.9.2' },
      ],
      'packages-dev': [{ name: 'phpunit/phpunit', version: '11.4.3' }],
    });
    expect(Object.fromEntries(readComposerLock(lock))).toEqual({
      'laravel/framework': '11.30.0',
      'guzzlehttp/guzzle': '7.9.2',
      'phpunit/phpunit': '11.4.3',
    });
    expect(readComposerLock('{ "packages": [').size).toBe(0);
    const cargo = text(
      '# This file is automatically @generated by Cargo.',
      'version = 4',
      '',
      '[[package]]',
      'name = "serde"',
      'version = "1.0.214"',
      'source = "registry+https://github.com/rust-lang/crates.io-index"',
      'dependencies = [',
      ' "serde_derive",',
      ']',
      '',
      '[[package]]',
      'name = "serde_derive"',
      'version = "1.0.214"',
    );
    expect(Object.fromEntries(readTomlLock(cargo, false))).toEqual({ serde: '1.0.214', serde_derive: '1.0.214' });
  });

  it('tsconfig.json: comments and trailing commas, a comment marker inside a string kept', () => {
    const tsconfig = text(
      '{',
      '  // line comment',
      '  "compilerOptions": {',
      '    "paths": { "@/*": ["./src/*"] }, /* block */',
      '    "note": "a // not a comment",',
      '    "quote": "say \\"hi\\"",',
      '  },',
      '}',
    );
    expect(readJsonc(tsconfig)).toEqual({
      compilerOptions: { paths: { '@/*': ['./src/*'] }, note: 'a // not a comment', quote: 'say "hi"' },
    });
    expect(readJsonc('{ "a": }')).toBeUndefined();
  });
});

describe('[BRM-TARAYICI] lock files pin what each ecosystem declares, through a scan', () => {
  const files = {
    'rust/Cargo.toml': text(
      '[package]',
      'name = "shop"',
      '',
      '[dependencies]',
      'serde = "1.0"',
      '',
      '[dev-dependencies]',
      'insta = "1.40"',
      '',
    ),
    'rust/Cargo.lock': text(
      'version = 4',
      '',
      '[[package]]',
      'name = "serde"',
      'version = "1.0.214"',
      '',
      '[[package]]',
      'name = "insta"',
      'version = "1.41.1"',
      '',
    ),
    'ruby/Gemfile': text(
      'source "https://rubygems.org"',
      '',
      'gem "rails", "~> 7.2.1"',
      '',
      'group :test do',
      '  gem "rspec-rails", "~> 7.0"',
      'end',
      '',
    ),
    'ruby/Gemfile.lock': text(
      'GEM',
      '  remote: https://rubygems.org/',
      '  specs:',
      '    rails (7.2.1)',
      '    rspec-rails (7.0.1)',
      '',
      'DEPENDENCIES',
      '  rails (~> 7.2.1)',
      '  rspec-rails (~> 7.0)',
      '',
    ),
    'php/composer.json': JSON.stringify(
      { require: { php: '^8.2', 'laravel/framework': '^11.0' }, 'require-dev': { 'phpunit/phpunit': '^11.0' } },
      null,
      4,
    ),
    'php/composer.lock': JSON.stringify({
      packages: [{ name: 'laravel/framework', version: 'v11.30.0' }],
      'packages-dev': [{ name: 'phpunit/phpunit', version: '11.4.3' }],
    }),
    'py-uv/pyproject.toml': '[project]\nname = "svc"\ndependencies = ["fastapi>=0.115"]\n',
    'py-uv/uv.lock': 'version = 1\n\n[[package]]\nname = "fastapi"\nversion = "0.115.4"\n',
    'py-poetry/pyproject.toml':
      '[tool.poetry]\nname = "legacy"\n\n[tool.poetry.dependencies]\npython = "^3.11"\nDjango = "^5.1"\n',
    'py-poetry/poetry.lock': '[[package]]\nname = "django"\nversion = "5.1.3"\n',
    'py-pipenv/Pipfile': '[packages]\nflask = ">=3.0"\n',
    'py-pipenv/Pipfile.lock': JSON.stringify({ default: { flask: { version: '==3.1.0' } }, develop: {} }),
    'go/go.mod': 'module example.com/shop\n\ngo 1.23\n\nrequire github.com/gin-gonic/gin v1.10.0\n',
    'dotnet/Shop.csproj':
      '<Project Sdk="Microsoft.NET.Sdk">\n  <ItemGroup>\n    <PackageReference Include="Serilog" Version="4.1.0" />\n  </ItemGroup>\n</Project>\n',
    'java/pom.xml':
      '<project>\n  <dependencies>\n    <dependency>\n      <groupId>org.slf4j</groupId>\n      <artifactId>slf4j-api</artifactId>\n      <version>2.0.16</version>\n    </dependency>\n  </dependencies>\n</project>\n',
  };

  it('the version is exact where a lock file pins it, else the declared range; dev as declared', async () => {
    const map = await new ProjectIndex(project(files)).scan();
    const libs = map.nodes
      .filter((n) => n.kind === 'library')
      .map((n) => [n.id, n.facts.version, n.facts.exact, n.facts.dev])
      .sort((a, b) => String(a[0]).localeCompare(String(b[0])));
    expect(libs).toEqual(
      [
        ['library:cargo:insta', '1.41.1', true, true],
        ['library:cargo:serde', '1.0.214', true, false],
        ['library:go:github.com/gin-gonic/gin', 'v1.10.0', false, false],
        ['library:maven:org.slf4j:slf4j-api', '2.0.16', false, false],
        ['library:nuget:Serilog', '4.1.0', false, false],
        ['library:packagist:laravel/framework', '11.30.0', true, false],
        ['library:packagist:phpunit/phpunit', '11.4.3', true, true],
        ['library:pypi:django', '5.1.3', true, false],
        ['library:pypi:fastapi', '0.115.4', true, false],
        ['library:pypi:flask', '3.1.0', true, false],
        ['library:rubygems:rails', '7.2.1', true, false],
        ['library:rubygems:rspec-rails', '7.0.1', true, true],
      ].sort((a, b) => String(a[0]).localeCompare(String(b[0]))),
    );
  });
});

describe('[BRM-TARAYICI] the TOML reader: what the manifests need, and a bad line is skipped', () => {
  it('strings of all four kinds, with escapes and a line-ending backslash', () => {
    const t = parseToml(
      text(
        'basic = "tab\\there \\"quoted\\" \\u00e9"',
        "literal = 'C:\\Users\\app'",
        'multi = """',
        'one \\',
        '    two"""',
        "raw = '''",
        'first',
        "second'''",
      ),
    );
    expect(t).toEqual({
      basic: 'tab\there "quoted" é',
      literal: 'C:\\Users\\app',
      multi: 'one two',
      raw: 'first\nsecond',
    });
  });

  it('numbers, booleans, a date as text, arrays over lines with comments, nested arrays and inline tables', () => {
    const t = parseToml(
      text(
        'n = 1_000',
        'f = 3.5',
        'neg = -2',
        'on = true',
        'off = false',
        'when = 1979-05-27',
        'list = [',
        '  "a", # first',
        '  "b",',
        ']',
        'nested = [[1, 2], ["x"]]',
        'point = { x = 1, y = { z = "deep" } }',
      ),
    );
    expect(t).toEqual({
      n: 1000,
      f: 3.5,
      neg: -2,
      on: true,
      off: false,
      when: '1979-05-27',
      list: ['a', 'b'],
      nested: [[1, 2], ['x']],
      point: { x: 1, y: { z: 'deep' } },
    });
  });

  it('tables, dotted and quoted keys, arrays of tables and a sub-table of the last one', () => {
    const t = parseToml(
      text(
        'title = "root"',
        'a.b.c = 1',
        '"quoted.key" = 2',
        'site."google.com" = true',
        '',
        '[server]',
        'host = "localhost"',
        '',
        '[server.tls]',
        'on = true',
        '',
        '[[package]]',
        'name = "first"',
        '',
        '[[package]]',
        'name = "second"',
        '',
        '[package.metadata]',
        'note = "of the second"',
      ),
    );
    expect(t).toEqual({
      title: 'root',
      a: { b: { c: 1 } },
      'quoted.key': 2,
      site: { 'google.com': true },
      server: { host: 'localhost', tls: { on: true } },
      package: [{ name: 'first' }, { name: 'second', metadata: { note: 'of the second' } }],
    });
  });

  it('a line it cannot read is skipped and the rest is read; Windows line ends; nothing throws', () => {
    const t = parseToml(
      text('good = 1', 'this is not toml', 'unterminated = "no end', '[broken', 'after = 2', 'also = "ok"'),
    );
    expect(t).toEqual({ good: 1, after: 2, also: 'ok' });
    expect(parseToml('a = 1\r\nb = "x"\r\n')).toEqual({ a: 1, b: 'x' });
    expect(parseToml('')).toEqual({});
    expect([tomlTable([1]), tomlTable('x'), tomlList('x'), tomlText(1)]).toEqual([{}, {}, [], undefined]);
  });
});

describe('[BRM-TARAYICI] the YAML reader: the shapes of compose, pnpm and workflow files', () => {
  it('mappings, sequences of scalars and of mappings, a sequence at the indent of its key, flow collections', () => {
    const doc = parseYaml(
      text(
        '---',
        'name: ci # the workflow',
        'on: [push, pull_request]',
        'env:',
        '  NODE_ENV: test',
        '  QUOTED: "a: b # not a comment"',
        "  SINGLE: 'it''s'",
        'jobs:',
        '  test:',
        '    steps:',
        '    - uses: actions/checkout@v4',
        '    - name: install',
        '      run: npm ci',
        '    matrix: { node: [24, 26], os: ubuntu-latest }',
        '',
      ),
    );
    expect(doc).toEqual({
      name: 'ci',
      on: ['push', 'pull_request'],
      env: { NODE_ENV: 'test', QUOTED: 'a: b # not a comment', SINGLE: "it's" },
      jobs: {
        test: {
          steps: [{ uses: 'actions/checkout@v4' }, { name: 'install', run: 'npm ci' }],
          matrix: { node: ['24', '26'], os: 'ubuntu-latest' },
        },
      },
    });
  });
});
