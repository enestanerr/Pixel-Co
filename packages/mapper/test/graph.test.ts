// group: BRM-CIZGE
// The import graph (docs/10 §5): imports read from Python and TypeScript, each resolved to a file,
// a library, a builtin or "could not resolve"; impact three steps back; rings and orphans. The
// expected edges were worked out by hand from the files each test writes.
import type { LayerId, MapNode, ProjectMap } from '@seyir/core';
import { afterAll, describe, expect, it } from 'vitest';
import type { ImportRef } from '../src/grammar/imports.ts';
import { cyclesOf, impactOf, orphansOf } from '../src/graph/graph.ts';
import { type ResolveIndex, resolveImport } from '../src/graph/resolve.ts';
import { ProjectIndex } from '../src/index/project-index.ts';
import { cleanup, importEdges, project } from './helpers.ts';

afterAll(cleanup);

const scan = (files: Record<string, string>) => new ProjectIndex(project(files)).scan();
const libsOf = (map: ProjectMap) =>
  map.edges.filter((e) => e.to.startsWith('library:')).map((e) => `${e.from.replace(/^file:/, '')} -> ${e.to}`);

describe('[BRM-CIZGE] Python imports and where they lead', () => {
  const files = {
    'pyproject.toml': '[project]\nname = "shop"\ndependencies = ["requests>=2.31", "PyYAML==6.0.2"]\n',
    'src/shop/__init__.py': '',
    'src/shop/main.py': [
      'import os',
      'import shop.db',
      'from shop import models',
      'from shop.models import Order',
      'from . import util',
      'from .sub.helper import run as go',
      'import requests',
      'import yaml',
      'import numpy',
      'from typing import TYPE_CHECKING',
      '',
    ].join('\n'),
    'src/shop/db.py': 'x = 1\n',
    'src/shop/models.py': 'class Order: ...\n',
    'src/shop/util.py': 'from .models import Order\n',
    'src/shop/sub/__init__.py': '',
    'src/shop/sub/helper.py': 'from .. import db\nfrom ..missing import nothing\n',
    'tests/test_main.py': 'from shop.main import go\n',
    'scripts/tool.py': 'import helpers\n',
    'scripts/helpers.py': '',
  };

  it('resolves relative, package and src-layout imports to files, by hand', async () => {
    const map = await scan(files);
    expect(importEdges(map).filter((e) => !e.includes('library:'))).toEqual([
      'scripts/tool.py -> scripts/helpers.py',
      'src/shop/main.py -> src/shop/db.py',
      'src/shop/main.py -> src/shop/models.py',
      'src/shop/main.py -> src/shop/sub/helper.py',
      'src/shop/main.py -> src/shop/util.py',
      'src/shop/sub/helper.py -> src/shop/db.py',
      'src/shop/util.py -> src/shop/models.py',
      'tests/test_main.py -> src/shop/main.py',
    ]);
  });

  it('links declared distributions by their import names, counts the stdlib as builtin and the rest as unresolved', async () => {
    const map = await scan(files);
    expect(libsOf(map).sort()).toEqual([
      'src/shop/main.py -> library:pypi:pyyaml',
      'src/shop/main.py -> library:pypi:requests',
    ]);
    // `import numpy` (not declared) and `from ..missing import nothing` (no such module).
    expect(map.coverage.unresolvedImports).toBe(2);
    const yaml = map.nodes.find((n) => n.id === 'library:pypi:pyyaml');
    expect(yaml?.facts).toMatchObject({ name: 'pyyaml', version: '==6.0.2', exact: false, usedIn: 1 });
    expect(yaml?.title).toBe('PyYAML');
  });

  it('keeps the line and the filtered text of each import as evidence', async () => {
    const map = await scan(files);
    const edge = map.edges.find((e) => e.from === 'file:src/shop/main.py' && e.to === 'file:src/shop/util.py');
    expect(edge?.evidence).toEqual({ path: 'src/shop/main.py', line: 5, excerpt: 'from . import util' });
  });
});

describe('[BRM-CIZGE] TypeScript and JavaScript imports and where they lead', () => {
  const files = {
    'package.json': JSON.stringify({
      name: 'web',
      dependencies: { react: '^18.3.1' },
      devDependencies: { vitest: '^2.1.0' },
    }),
    'tsconfig.json':
      '{\n  // comments are allowed\n  "compilerOptions": { "baseUrl": ".", "paths": { "@/*": ["src/*"] } }\n}\n',
    'src/index.ts': [
      "import React from 'react';",
      "import { a } from './a';",
      "import { b } from './b.js';",
      "import type { T } from './types';",
      "export * from './lib';",
      "import { s } from '@/utils/str';",
      "import fs from 'node:fs';",
      "import path from 'path';",
      "const lazy = () => import('./lazy');",
      "const cfg = require('./config.json');",
      "import './styles.css';",
      "import missing from './missing';",
      "import pad from 'left-pad';",
      "import { render } from 'react-dom/client';",
      '',
    ].join('\n'),
    'src/a.ts': "export { b } from './b';\n",
    'src/b.ts': 'export const b = 1;\n',
    'src/types.ts': 'export type T = string;\n',
    'src/lib/index.ts': 'export const x = 1;\n',
    'src/utils/str.ts': "import { a } from '../a';\nexport const s = a;\n",
    'src/lazy.tsx': 'export default function Lazy() { return null; }\n',
    'src/config.json': '{}\n',
    'src/styles.css': 'body {}\n',
    'src/index.test.ts': "import { describe } from 'vitest';\nimport { a } from './a';\n",
  };

  it('resolves relative paths with extension and index probing, .js to .ts, and tsconfig paths', async () => {
    const map = await scan(files);
    expect(importEdges(map).filter((e) => !e.includes('library:'))).toEqual([
      'src/a.ts -> src/b.ts',
      'src/index.test.ts -> src/a.ts',
      'src/index.ts -> src/a.ts',
      'src/index.ts -> src/b.ts',
      'src/index.ts -> src/config.json',
      'src/index.ts -> src/lazy.tsx',
      'src/index.ts -> src/lib/index.ts',
      'src/index.ts -> src/styles.css',
      'src/index.ts -> src/types.ts',
      'src/index.ts -> src/utils/str.ts',
      'src/utils/str.ts -> src/a.ts',
    ]);
  });

  it('links packages by name, subpaths included; builtins are not unresolved; undeclared ones are', async () => {
    const map = await scan(files);
    expect(libsOf(map).sort()).toEqual([
      'src/index.test.ts -> library:npm:vitest',
      'src/index.ts -> library:npm:react',
    ]);
    // './missing', 'left-pad' and 'react-dom/client' (react-dom is not declared).
    expect(map.coverage.unresolvedImports).toBe(3);
    expect(map.nodes.find((n) => n.id === 'library:npm:react')?.facts).toMatchObject({ usedIn: 1, dev: false });
    expect(map.nodes.find((n) => n.id === 'library:npm:vitest')?.facts).toMatchObject({ usedIn: 1, dev: true });
  });

  it('follows workspace packages through exports and main, and tsconfig extends', async () => {
    const map = await scan({
      'package.json': JSON.stringify({ name: 'root', private: true, workspaces: ['packages/*', 'apps/*'] }),
      'tsconfig.base.json': JSON.stringify({ compilerOptions: { paths: { '#lib/*': ['./lib/*'] } } }),
      'packages/shared/package.json': JSON.stringify({
        name: '@demo/shared',
        exports: { '.': './src/index.ts', './util': { import: './src/util.ts', default: './src/util.ts' } },
      }),
      'packages/shared/src/index.ts': "export * from './util';\n",
      'packages/shared/src/util.ts': 'export const u = 1;\n',
      'packages/old/package.json': JSON.stringify({ name: 'old', main: 'dist/index.js' }),
      'packages/old/src/index.ts': 'export const o = 1;\n',
      'apps/web/package.json': JSON.stringify({ name: 'web', dependencies: { '@demo/shared': 'workspace:*' } }),
      'apps/web/tsconfig.json': JSON.stringify({ extends: '../../tsconfig.base.json' }),
      'apps/web/src/main.ts':
        "import { u } from '@demo/shared';\nimport { v } from '@demo/shared/util';\nimport { o } from 'old';\n",
      'lib/tool.ts': 'export const t = 1;\n',
      'apps/web/src/uses-lib.ts': "import { t } from '#lib/tool';\n",
    });
    expect(importEdges(map)).toEqual([
      'apps/web/src/main.ts -> packages/old/src/index.ts',
      'apps/web/src/main.ts -> packages/shared/src/index.ts',
      'apps/web/src/main.ts -> packages/shared/src/util.ts',
      'apps/web/src/uses-lib.ts -> lib/tool.ts',
      'packages/shared/src/index.ts -> packages/shared/src/util.ts',
    ]);
    expect(map.nodes.some((n) => n.kind === 'library')).toBe(false);
    expect(map.coverage.unresolvedImports).toBe(0);
  });
});

/** A map of files only, for the graph questions. */
function graph(
  edges: Array<[string, string]>,
  layers: Record<string, LayerId> = {},
  extra: Partial<Record<string, Record<string, unknown>>> = {},
): ProjectMap {
  const paths = [...new Set(edges.flat())].sort();
  const into = new Map<string, number>();
  for (const [, to] of edges) into.set(to, (into.get(to) ?? 0) + 1);
  const nodes: MapNode[] = paths.map((p) => ({
    id: `file:${p}`,
    kind: 'file',
    layer: layers[p] ?? 'service',
    title: p,
    path: p,
    facts: { lang: 'python', importedBy: into.get(p) ?? 0, ...(extra[p] ?? {}) },
    evidence: [{ path: p, line: 1, excerpt: '' }],
    confidence: 'certain',
  }));
  return {
    root: '/demo',
    generatedAt: 1,
    stacks: [],
    layers: [],
    nodes,
    edges: edges.map(([from, to]) => ({ from: `file:${from}`, to: `file:${to}`, kind: 'imports' })),
    runCommands: [],
    subprojects: [],
    stats: { files: nodes.length, lines: 0, byLanguage: {}, skipped: 0, links: 0 },
    coverage: { languages: [], unresolvedImports: 0, partiallyParsed: [], detectorsRun: [], detectorsSkipped: [] },
  };
}

describe('[BRM-CIZGE] impact: who a change reaches, three steps back', () => {
  // e imports d, d imports c, c imports b, b imports a; x imports a too.
  const map = graph(
    [
      ['b.py', 'a.py'],
      ['x.py', 'a.py'],
      ['c.py', 'b.py'],
      ['d.py', 'c.py'],
      ['e.py', 'd.py'],
    ],
    { 'x.py': 'api', 'c.py': 'test' },
  );

  it('counts direct importers and the indirect ones up to the third step, by layer', () => {
    expect(impactOf(map, 'a.py')).toEqual({
      path: 'a.py',
      direct: 2,
      indirect: 2,
      steps: [
        { depth: 1, files: ['b.py', 'x.py'], byLayer: { service: 1, api: 1 } },
        { depth: 2, files: ['c.py'], byLayer: { test: 1 } },
        { depth: 3, files: ['d.py'], byLayer: { service: 1 } },
      ],
      byLayer: { service: 2, api: 1, test: 1 },
    });
  });

  it('is empty for a file nobody imports and absent for a file not in the map', () => {
    expect(impactOf(map, 'e.py')).toEqual({ path: 'e.py', direct: 0, indirect: 0, steps: [], byLayer: {} });
    expect(impactOf(map, 'nope.py')).toBeUndefined();
  });

  it('does not count a file twice when a ring leads back', () => {
    const ring = graph([
      ['b.py', 'a.py'],
      ['a.py', 'b.py'],
      ['c.py', 'b.py'],
    ]);
    expect(impactOf(ring, 'a.py')).toMatchObject({ direct: 1, indirect: 1 });
  });
});

describe('[BRM-CIZGE] rings and orphans', () => {
  it('finds every ring of files that import each other, smallest file first', () => {
    const map = graph([
      ['a.py', 'b.py'],
      ['b.py', 'a.py'],
      ['c.py', 'd.py'],
      ['d.py', 'e.py'],
      ['e.py', 'c.py'],
      ['e.py', 'f.py'],
      ['g.py', 'g.py'],
    ]);
    expect(cyclesOf(map)).toEqual([
      ['a.py', 'b.py'],
      ['c.py', 'd.py', 'e.py'],
    ]);
  });

  it('lists code files nothing imports that are no entry point, leaving out tests, configs and __init__', () => {
    const map = graph(
      [
        ['main.py', 'lib.py'],
        ['tests/test_lib.py', 'lib.py'],
        ['unused.py', 'lib.py'],
      ],
      { 'tests/test_lib.py': 'test' },
      { 'main.py': { entry: true } },
    );
    map.nodes.push({
      id: 'file:pkg/__init__.py',
      kind: 'file',
      layer: 'service',
      title: '__init__.py',
      path: 'pkg/__init__.py',
      facts: { lang: 'python', importedBy: 0 },
      evidence: [{ path: 'pkg/__init__.py', line: 1, excerpt: '' }],
      confidence: 'certain',
    });
    expect(orphansOf(map)).toEqual(['unused.py']);
  });

  it('marks entry points found from manifests, commands and conventions, so they are no orphans', async () => {
    const map = await scan({
      'package.json': JSON.stringify({ name: 'svc', main: 'server.js', scripts: { worker: 'node jobs/worker.js' } }),
      'server.js': "require('./lib');\n",
      'lib.js': 'module.exports = 1;\n',
      'jobs/worker.js': '',
      'jobs/forgotten.js': '',
      'app/page.tsx': 'export default function Page() { return null; }\n',
      'cli.py': 'if __name__ == "__main__":\n    print(1)\n',
      'vite.config.ts': 'export default {};\n',
    });
    const entry = map.nodes.filter((n) => n.facts.entry === true).map((n) => n.path);
    expect(entry.sort()).toEqual(['app/page.tsx', 'cli.py', 'jobs/worker.js', 'server.js', 'vite.config.ts']);
    expect(orphansOf(map)).toEqual(['jobs/forgotten.js']);
  });
});

// Python namespace packages (docs/10 §5, decision 0021 item 8, PEP 420): a folder without
// __init__.py is only a namespace portion. A regular package found elsewhere on the path comes
// first, and an installed distribution or a standard library package is one: Python's path finder
// keeps a portion aside and goes on looking, so `import alembic.env` reads the installed Alembic
// even with an `alembic/env.py` in the project. Without such a package the portion is imported.
// A folder with __init__.py is a regular package and wins where it stands. Each expectation was
// worked out by hand from that rule and the files each test writes.

const PYPROJECT = (deps: string[]) =>
  `[project]\nname = "app"\ndependencies = [${deps.map((d) => `"${d}"`).join(', ')}]\n`;

describe('[BRM-CIZGE] Python namespace folders in the map (PEP 420)', () => {
  it('a folder without __init__.py and no package of that name: its file is imported', async () => {
    const map = await scan({ 'main.py': 'from pkg import mod\nimport pkg.mod\n', 'pkg/mod.py': 'x = 1\n' });
    expect(importEdges(map)).toEqual(['main.py -> pkg/mod.py']);
    expect(map.coverage.unresolvedImports).toBe(0);
  });

  it('the same folder when a declared distribution has the name: the library, not the file', async () => {
    const map = await scan({
      'pyproject.toml': PYPROJECT(['pkg>=1.0']),
      'main.py': 'from pkg import mod\nimport pkg.mod\n',
      'pkg/mod.py': 'x = 1\n',
    });
    expect(importEdges(map)).toEqual(['main.py -> library:pypi:pkg']);
    expect(map.nodes.find((n) => n.id === 'library:pypi:pkg')?.facts.usedIn).toBe(1);
    expect(map.coverage.unresolvedImports).toBe(0);
  });

  it('a local email/ folder without __init__.py: the standard library email, no edge and not unresolved', async () => {
    const map = await scan({
      'main.py': 'import email\nfrom email import utils\nimport email.utils\n',
      'email/utils.py': 'x = 1\n',
    });
    expect(importEdges(map)).toEqual([]);
    expect(map.coverage.unresolvedImports).toBe(0);
    expect(map.nodes.find((n) => n.id === 'file:email/utils.py')?.facts.importedBy).toBe(0);
  });

  it('import alembic.env beside a project alembic/ folder without __init__.py: the Alembic library', async () => {
    const map = await scan({
      'pyproject.toml': PYPROJECT(['alembic>=1.14']),
      'migrate.py': 'import alembic.env\n',
      'alembic/env.py': 'from alembic import context\n',
    });
    expect(importEdges(map)).toEqual(['alembic/env.py -> library:pypi:alembic', 'migrate.py -> library:pypi:alembic']);
    expect(map.nodes.find((n) => n.id === 'library:pypi:alembic')?.facts.usedIn).toBe(2);
    expect(map.coverage.unresolvedImports).toBe(0);
  });

  it('not a folder with __init__.py: a regular local package stays local, whatever else has its name', async () => {
    const map = await scan({
      'pyproject.toml': PYPROJECT(['alembic>=1.14']),
      'migrate.py': 'import alembic.env\nfrom email import utils\n',
      'alembic/__init__.py': '',
      'alembic/env.py': 'x = 1\n',
      'email/__init__.py': '',
      'email/utils.py': 'y = 1\n',
    });
    expect(importEdges(map)).toEqual(['migrate.py -> alembic/env.py', 'migrate.py -> email/utils.py']);
    expect(map.nodes.find((n) => n.id === 'library:pypi:alembic')?.facts.usedIn).toBe(0);
    expect(map.coverage.unresolvedImports).toBe(0);
  });
});

/** A resolver index of these files and declared import names, written by hand; one root, the project's. */
function pyIndex(files: string[], modules: Record<string, string> = {}): ResolveIndex {
  const dirs = new Set<string>();
  for (const f of files) {
    const parts = f.split('/');
    for (let i = 1; i < parts.length; i++) dirs.add(parts.slice(0, i).join('/'));
  }
  return {
    files: new Set(files),
    dirs,
    workspaces: new Map(),
    tsconfigs: [],
    pyRoots: [''],
    npmDeps: new Set(),
    pyModules: new Map(Object.entries(modules)),
  };
}

const imp = (spec: string, names?: string[]): ImportRef =>
  names ? { spec, line: 1, names, text: '' } : { spec, line: 1, text: '' };

describe('[BRM-CIZGE] Python namespace folders in the resolver (PEP 420)', () => {
  const resolve = (idx: ResolveIndex, ref: ImportRef) => resolveImport('main.py', 'python', ref, idx);

  it('a namespace portion with no other package of its name resolves to its file', () => {
    const idx = pyIndex(['main.py', 'pkg/mod.py']);
    expect(resolve(idx, imp('pkg', ['mod']))).toEqual([{ kind: 'file', to: 'pkg/mod.py' }]);
    expect(resolve(idx, imp('pkg.mod'))).toEqual([{ kind: 'file', to: 'pkg/mod.py' }]);
    // The folder itself has no file: a namespace package, neither an edge nor unresolved.
    expect(resolve(idx, imp('pkg'))).toEqual([{ kind: 'none' }]);
  });

  it('a declared distribution of the same name comes first', () => {
    const idx = pyIndex(['main.py', 'pkg/mod.py'], { pkg: 'pkg' });
    expect(resolve(idx, imp('pkg', ['mod']))).toEqual([{ kind: 'library', ecosystem: 'pypi', name: 'pkg' }]);
    expect(resolve(idx, imp('pkg.mod'))).toEqual([{ kind: 'library', ecosystem: 'pypi', name: 'pkg' }]);
  });

  it('the standard library comes first: email is builtin, not a local file and not unresolved', () => {
    const idx = pyIndex(['main.py', 'email/utils.py']);
    expect(resolve(idx, imp('email'))).toEqual([{ kind: 'builtin' }]);
    expect(resolve(idx, imp('email', ['utils']))).toEqual([{ kind: 'builtin' }]);
    expect(resolve(idx, imp('email.utils'))).toEqual([{ kind: 'builtin' }]);
  });

  it('import alembic.env with a declared alembic and a local alembic/ portion: the library', () => {
    const idx = pyIndex(['main.py', 'alembic/env.py'], { alembic: 'alembic' });
    expect(resolve(idx, imp('alembic.env'))).toEqual([{ kind: 'library', ecosystem: 'pypi', name: 'alembic' }]);
    expect(resolve(idx, imp('alembic', ['context']))).toEqual([
      { kind: 'library', ecosystem: 'pypi', name: 'alembic' },
    ]);
  });

  it('not a regular package: with __init__.py the local files win over a distribution and the stdlib', () => {
    const idx = pyIndex(['main.py', 'alembic/__init__.py', 'alembic/env.py', 'email/__init__.py', 'email/utils.py'], {
      alembic: 'alembic',
    });
    expect(resolve(idx, imp('alembic.env'))).toEqual([{ kind: 'file', to: 'alembic/env.py' }]);
    expect(resolve(idx, imp('email', ['utils']))).toEqual([{ kind: 'file', to: 'email/utils.py' }]);
    expect(resolve(idx, imp('email'))).toEqual([{ kind: 'file', to: 'email/__init__.py' }]);
  });
});
