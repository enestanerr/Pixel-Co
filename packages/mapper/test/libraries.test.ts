// group: BRM-TARAYICI
// What a library is for (docs/10 §8.1): the embedded dictionary first, then the registry when
// outside requests are on, else nothing. The dictionary holds at least 300 packages with one short
// sentence in each language, keyed the way the map looks them up (npm names as they are, Python
// names normalized by PEP 503) and sorted; the registry starts closed and asks nothing. A direct
// dependency nothing imports is "maybe unused", only where imports are read (npm, PyPI) and never
// for development dependencies or `@types/*`: tools and the compiler use those, not imports.
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import { OfflineRegistry, type ProjectMap, packageKey } from '@seyir/core';
import { afterAll, afterEach, describe, expect, it, vi } from 'vitest';
import { ProjectIndex } from '../src/index/project-index.ts';
import { dictionarySize, purposeOf } from '../src/scan/purposes.ts';
import { cleanup, project } from './helpers.ts';

type Table = Record<string, Record<string, Record<string, unknown>>>;
const table = JSON.parse(fs.readFileSync(new URL('../src/data/libraries.json', import.meta.url), 'utf8')) as Table;

afterEach(() => {
  vi.unstubAllGlobals();
});
afterAll(cleanup);

const scan = (files: Record<string, string>) => new ProjectIndex(project(files)).scan();

/** Each library's use facts, with only the keys the map set. */
function useOf(map: ProjectMap): Record<string, Record<string, unknown>> {
  const out: Record<string, Record<string, unknown>> = {};
  for (const n of map.nodes) {
    if (n.kind !== 'library') continue;
    const row: Record<string, unknown> = { confidence: n.confidence };
    if ('usedIn' in n.facts) row.usedIn = n.facts.usedIn;
    if ('unused' in n.facts) row.unused = n.facts.unused;
    out[n.id] = row;
  }
  return out;
}

describe('[BRM-TARAYICI] library dictionary', () => {
  it('holds at least 300 packages, npm and pypi', () => {
    const size = dictionarySize();
    expect(Object.keys(size).sort()).toEqual(['npm', 'pypi']);
    expect((size.npm ?? 0) + (size.pypi ?? 0)).toBeGreaterThanOrEqual(300);
  });

  it('one short sentence in each language, nothing else', () => {
    const bad: string[] = [];
    for (const [eco, entries] of Object.entries(table)) {
      for (const [name, entry] of Object.entries(entries)) {
        if (Object.keys(entry).sort().join(',') !== 'en,tr') bad.push(`${eco}:${name} keys`);
        for (const lang of ['tr', 'en']) {
          const s = entry[lang];
          const ok = typeof s === 'string' && s.length > 0 && s.length <= 120 && s === s.trim() && s.endsWith('.');
          if (!ok) bad.push(`${eco}:${name} ${lang}`);
        }
      }
    }
    expect(bad).toEqual([]);
  });

  it('keyed as the map looks them up, in order', () => {
    const npm = Object.keys(table.npm ?? {});
    const pypi = Object.keys(table.pypi ?? {});
    expect(npm.filter((n) => !/^(@[a-z0-9][a-z0-9._-]*\/)?[a-z0-9][a-z0-9._-]*$/.test(n))).toEqual([]);
    expect(pypi.filter((n) => n !== n.toLowerCase().replace(/[-_.]+/g, '-'))).toEqual([]);
    for (const keys of [npm, pypi]) expect(keys).toEqual([...keys].sort());
  });

  it('purposeOf reads the entry; an unknown package or ecosystem has none', () => {
    const express = table.npm?.express;
    expect(purposeOf('npm', 'express')).toEqual({ tr: express?.tr, en: express?.en });
    expect(purposeOf('pypi', 'no-such-package-here')).toBeUndefined();
    expect(purposeOf('cargo', 'serde')).toBeUndefined();
  });
});

describe('[BRM-TARAYICI] the registry starts closed', () => {
  it('OfflineRegistry knows nothing and sends no request', async () => {
    const fetch = vi.fn(() => Promise.reject(new Error('no request may leave the machine')));
    vi.stubGlobal('fetch', fetch);
    const registry = new OfflineRegistry();
    const asked = [
      { ecosystem: 'npm', name: 'express', version: '4.21.2' },
      { ecosystem: 'pypi', name: 'fastapi' },
    ];
    expect(registry.online).toBe(false);
    expect([...(await registry.describe(asked))]).toEqual([]);
    expect([...(await registry.advisories(asked))]).toEqual([]);
    expect(fetch).not.toHaveBeenCalled();
    expect(asked.map(packageKey)).toEqual(['npm:express', 'pypi:fastapi']);
  });
});

describe('[BRM-TARAYICI] "maybe unused" libraries (docs/10 §8.1)', () => {
  it('npm: a runtime dependency nothing imports is maybe unused; dev ones, @types and an imported one are not', async () => {
    const map = await scan({
      'package.json': JSON.stringify(
        {
          name: 'app',
          dependencies: { express: '^4.21.0', lodash: '^4.17.21', '@types/node': '^22.0.0' },
          devDependencies: { typescript: '^5.6.0', eslint: '^9.0.0' },
        },
        null,
        2,
      ),
      'src/server.ts': "import express from 'express';\n",
    });
    expect(useOf(map)).toEqual({
      'library:npm:@types/node': { confidence: 'certain', usedIn: 0 },
      'library:npm:eslint': { confidence: 'certain', usedIn: 0 },
      'library:npm:express': { confidence: 'certain', usedIn: 1 },
      'library:npm:lodash': { confidence: 'unsure', usedIn: 0, unused: true },
      'library:npm:typescript': { confidence: 'certain', usedIn: 0 },
    });
  });

  it('PyPI: the same rule, a dependency group counting as development', async () => {
    const map = await scan({
      'pyproject.toml':
        '[project]\nname = "svc"\ndependencies = ["requests>=2.31", "rich>=13"]\n\n[dependency-groups]\ndev = ["pytest>=8"]\n',
      'svc/main.py': 'import requests\n',
    });
    expect(useOf(map)).toEqual({
      'library:pypi:pytest': { confidence: 'certain', usedIn: 0 },
      'library:pypi:requests': { confidence: 'certain', usedIn: 1 },
      'library:pypi:rich': { confidence: 'unsure', usedIn: 0, unused: true },
    });
  });

  it('Go and Cargo: imports are not read, so neither a use count nor "maybe unused"', async () => {
    const map = await scan({
      'go.mod':
        'module example.com/app\n\ngo 1.22\n\nrequire (\n\tgithub.com/google/uuid v1.6.0\n\tgithub.com/pkg/errors v0.9.1\n)\n',
      'main.go': 'package main\n\nimport "github.com/google/uuid"\n\nfunc main() { _ = uuid.New() }\n',
      'Cargo.toml': '[package]\nname = "app"\nversion = "0.1.0"\n\n[dependencies]\nserde = "1"\nanyhow = "1"\n',
      'src/main.rs': 'use serde::Serialize;\nfn main() {}\n',
    });
    expect(useOf(map)).toEqual({
      'library:cargo:anyhow': { confidence: 'certain' },
      'library:cargo:serde': { confidence: 'certain' },
      'library:go:github.com/google/uuid': { confidence: 'certain' },
      'library:go:github.com/pkg/errors': { confidence: 'certain' },
    });
  });
});

describe('[BRM-TARAYICI] what a PyPI library is for', () => {
  it('purposeOf knows fastapi, in both languages', () => {
    const fastapi = table.pypi?.fastapi;
    const p = purposeOf('pypi', 'fastapi');
    expect(p).toEqual({ tr: fastapi?.tr, en: fastapi?.en });
    expect(p?.tr.length).toBeGreaterThan(0);
    expect(p?.en.length).toBeGreaterThan(0);
  });

  it('every library samples/fastapi-shop declares, all in the dictionary, carries its sentence on the map', async () => {
    // Read by hand from samples/fastapi-shop/pyproject.toml (PEP 503 names: SQLAlchemy is
    // sqlalchemy) and looked up by hand in the pypi table of src/data/libraries.json: all ten are there.
    const declared = [
      'alembic',
      'anthropic',
      'fastapi',
      'httpx',
      'pydantic',
      'pydantic-settings',
      'pytest',
      'ruff',
      'sqlalchemy',
      'uvicorn',
    ];
    const root = fileURLToPath(new URL('../../../samples/fastapi-shop/', import.meta.url));
    const map = await new ProjectIndex(root).scan();
    for (const name of declared) {
      const entry = table.pypi?.[name];
      expect(entry, name).toBeDefined();
      const node = map.nodes.find((n) => n.id === `library:pypi:${name}`);
      expect(node?.facts.purpose, name).toEqual({ tr: entry?.tr, en: entry?.en });
    }
  });

  it('a declared library the dictionary does not know has no sentence', async () => {
    const map = await scan({
      'pyproject.toml': '[project]\nname = "svc"\ndependencies = ["fastapi>=0.115", "zzz-internal-lib>=1"]\n',
    });
    expect(map.nodes.find((n) => n.id === 'library:pypi:fastapi')?.facts.purpose).toBeDefined();
    const unknown = map.nodes.find((n) => n.id === 'library:pypi:zzz-internal-lib');
    expect(unknown).toBeDefined();
    expect(unknown?.facts).not.toHaveProperty('purpose');
  });
});
