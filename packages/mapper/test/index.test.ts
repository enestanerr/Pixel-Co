// group: ENT-DIZIN
// The incremental index (docs/10 §9): after each batch of changes the map is the one a full scan
// of the same files gives, the diff names exactly the items that changed, and the version grows.
// A change to a manifest or an ignore rule goes through a full scan.
import fs from 'node:fs';
import path from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import { type FileChange, needsFullScan, ProjectIndex } from '../src/index/project-index.ts';
import { cleanup, comparable, countingAnalyzer, project, remove, write } from './helpers.ts';

afterAll(cleanup);

const start = () =>
  project({
    'package.json': JSON.stringify({
      name: 'app',
      dependencies: { express: '^4.21.0' },
      scripts: { dev: 'node src/server.js' },
    }),
    'src/server.js': "const express = require('express');\nconst routes = require('./routes');\n",
    'src/routes.js': "const db = require('./db');\nmodule.exports = db;\n",
    'src/db.js': 'const url = process.env.DATABASE_URL;\nmodule.exports = url;\n',
    'tools/report.py': 'import os\nprint(os.environ.get("REPORT_DIR", "."))\n',
    '.env.example': 'DATABASE_URL=\n',
    'README.md': '# app\n\n```bash\nnpm install\nnpm run dev\n```\n',
  });

async function same(index: ProjectIndex): Promise<void> {
  const fresh = await new ProjectIndex(index.root).scan();
  expect(index.map && comparable(index.map)).toEqual(comparable(fresh));
}

describe('[ENT-DIZIN] an update gives the map a full scan gives', () => {
  it('after edits, new files, deletions and a rename', async () => {
    const root = start();
    const index = new ProjectIndex(root);
    const v0 = (await index.scan()).generatedAt;

    // An edit that adds an import and an env read.
    write(
      root,
      'src/routes.js',
      "const db = require('./db');\nconst log = require('./log');\nconst k = process.env.API_KEY;\n",
    );
    write(root, 'src/log.js', 'module.exports = console.log;\n');
    let diff = await index.update([
      { kind: 'change', rel: 'src/routes.js' },
      { kind: 'add', rel: 'src/log.js' },
    ]);
    await same(index);
    expect(diff.added).toEqual(['env-var:API_KEY', 'file:src/log.js']);
    expect(diff.changed).toEqual(['file:src/routes.js']);
    expect(diff.removed).toEqual([]);
    expect(diff.generatedAt).toBeGreaterThan(v0);

    // A deletion: the importer loses its edge, the env var it alone read goes.
    remove(root, 'src/log.js');
    write(root, 'src/routes.js', "const db = require('./db');\nmodule.exports = db;\n");
    diff = await index.update([
      { kind: 'unlink', rel: 'src/log.js' },
      { kind: 'change', rel: 'src/routes.js' },
    ]);
    await same(index);
    expect(diff.removed).toEqual(['env-var:API_KEY', 'file:src/log.js']);
    expect(diff.changed).toEqual(['file:src/routes.js']);

    // A rename: the old path goes, the new one comes, its importer changes.
    fs.renameSync(path.join(root, 'src', 'db.js'), path.join(root, 'src', 'database.js'));
    write(root, 'src/routes.js', "const db = require('./database');\nmodule.exports = db;\n");
    diff = await index.update([
      { kind: 'unlink', rel: 'src/db.js' },
      { kind: 'add', rel: 'src/database.js' },
      { kind: 'change', rel: 'src/routes.js' },
    ]);
    await same(index);
    expect(diff.added).toEqual(['file:src/database.js']);
    expect(diff.removed).toEqual(['file:src/db.js']);
    expect(diff.changed).toContain('file:src/routes.js');
    expect(diff.changed).toContain('env-var:DATABASE_URL');
  });

  it('reads only the changed files when nothing of the project changed', async () => {
    const root = start();
    const counting = countingAnalyzer();
    const index = new ProjectIndex(root, { analyzer: counting });
    await index.scan();
    counting.asked.length = 0;
    write(root, 'tools/report.py', 'import os\nprint(os.getenv("OUT", "."))\n');
    const diff = await index.update([{ kind: 'change', rel: 'tools/report.py' }]);
    expect(counting.asked).toEqual(['tools/report.py']);
    expect(diff.added).toEqual(['env-var:OUT']);
    expect(diff.removed).toEqual(['env-var:REPORT_DIR']);
    await same(index);
  });

  it('an edit that changes nothing gives an empty diff', async () => {
    const root = start();
    const index = new ProjectIndex(root);
    await index.scan();
    const diff = await index.update([{ kind: 'change', rel: 'src/db.js' }]);
    expect([diff.added, diff.changed, diff.removed]).toEqual([[], [], []]);
  });

  it('a manifest, a lock file or an ignore rule changes how every file is read: a full scan', async () => {
    const root = start();
    const counting = countingAnalyzer();
    const index = new ProjectIndex(root, { analyzer: counting });
    await index.scan();

    // A lock file: the package manager of every script changes, and the pinned version appears.
    write(
      root,
      'pnpm-lock.yaml',
      "lockfileVersion: '9.0'\nimporters:\n  .:\n    dependencies:\n      express:\n        specifier: ^4.21.0\n        version: 4.21.2\n",
    );
    counting.asked.length = 0;
    let diff = await index.update([{ kind: 'add', rel: 'pnpm-lock.yaml' }]);
    await same(index);
    expect(diff.changed).toContain('library:npm:express');
    expect(index.map?.runCommands.map((r) => r.command)).toContain('pnpm run dev');
    // The package manager is part of what package.json's facts were read with: it is read again.
    expect(counting.asked).toContain('package.json');

    // An ignore rule: the folder leaves the map.
    write(root, '.gitignore', 'tools/\n');
    diff = await index.update([{ kind: 'add', rel: '.gitignore' }]);
    await same(index);
    expect(diff.removed).toEqual(['env-var:REPORT_DIR', 'file:tools/report.py']);
    expect(diff.added).toEqual(['file:.gitignore']);

    // A file under an ignored folder is not taken in by an update either.
    write(root, 'tools/new.py', 'x = 1\n');
    diff = await index.update([{ kind: 'add', rel: 'tools/new.py' }]);
    expect([diff.added, diff.changed, diff.removed]).toEqual([[], [], []]);
    await same(index);
  });

  it('names the changes that need a full scan', () => {
    const full: FileChange[] = [
      { kind: 'change', rel: 'package.json' },
      { kind: 'change', rel: 'web/package.json' },
      { kind: 'add', rel: 'uv.lock' },
      { kind: 'change', rel: 'pyproject.toml' },
      { kind: 'change', rel: 'tsconfig.json' },
      { kind: 'change', rel: 'apps/web/tsconfig.json' },
      { kind: 'change', rel: 'src/.gitignore' },
      { kind: 'addDir', rel: 'src/new' },
      { kind: 'unlinkDir', rel: 'src/old' },
    ];
    const small: FileChange[] = [
      { kind: 'change', rel: 'src/app.ts' },
      { kind: 'add', rel: 'README.md' },
      { kind: 'unlink', rel: '.env.example' },
    ];
    expect(full.filter(needsFullScan)).toEqual(full);
    expect(small.filter(needsFullScan)).toEqual([]);
  });
});
