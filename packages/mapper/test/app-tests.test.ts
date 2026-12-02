// group: BRM-DEDEKTOR
// D-17 (tests, docs/10 §7 and §8.4): one suite per project folder and framework with its files,
// tests, config and coverage total; a test file's framework from its imports or from what its
// folder declares; Cobertura, lcov and Istanbul totals; which paths are test files. Counts,
// lines and percentages were worked out by hand from the snippets.
import type { MapNode, ProjectMap } from '@seyir/core';
import { afterAll, describe, expect, it } from 'vitest';
import { coverageOf, isTestFile, isTestSide, testsEdges } from '../src/detectors/app/tests.ts';
import { ProjectIndex } from '../src/index/project-index.ts';
import { cleanup, project } from './helpers.ts';

afterAll(cleanup);

const scan = (files: Record<string, string>) => new ProjectIndex(project(files)).scan();
const byId = (a: MapNode, b: MapNode) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0);
const suites = (map: ProjectMap) => map.nodes.filter((n) => n.kind === 'test-suite').sort(byId);

describe('[BRM-DEDEKTOR] D-17 test suites', () => {
  it('vitest, playwright and pytest at the root and jest in a subproject, with configs and a coverage total', async () => {
    const map = await scan({
      'package.json': JSON.stringify({
        devDependencies: { vitest: '^2.0.0', '@playwright/test': '^1.45.0' },
        scripts: { test: 'vitest run', e2e: 'playwright test' },
      }),
      'vitest.config.ts': 'export default {};\n',
      'playwright.config.ts': 'export default {};\n',
      'src/math.test.ts': [
        "import { describe, expect, it } from 'vitest';",
        '',
        "describe('math', () => {",
        "  it('adds', () => expect(1 + 1).toBe(2));",
        "  it.skip('subtracts', () => {});",
        "  test.each([[1, 2]])('doubles %i', (a, b) => {});",
        '});',
        '',
      ].join('\n'),
      'src/util.spec.ts': ["describe('util', () => {", "  test('a', () => {});", "  test.todo('b');", '});', ''].join(
        '\n',
      ),
      'e2e/login.spec.ts': [
        "import { test, expect } from '@playwright/test';",
        '',
        "test('logs in', async ({ page }) => {",
        "  await page.goto('/');",
        '});',
        "test.describe('menu', () => {",
        "  test('opens', async () => {});",
        '});',
        '',
      ].join('\n'),
      'pyproject.toml': '[project]\nname = "svc"\n\n[tool.pytest.ini_options]\ntestpaths = ["tests"]\n',
      'tests/test_api.py': [
        'import pytest',
        '',
        'def test_health():',
        '    assert True',
        '',
        '@pytest.mark.parametrize("n", [1, 2])',
        'def test_double(n):',
        '    assert n * 2',
        '',
        'class TestUsers:',
        '    def test_list(self):',
        '        pass',
        '    def helper(self):',
        '        pass',
        '',
      ].join('\n'),
      'tests/test_legacy.py': [
        'import unittest',
        '',
        'class LegacyTest(unittest.TestCase):',
        '    def test_old(self):',
        '        pass',
        '',
      ].join('\n'),
      'tests/conftest.py': 'import pytest\n',
      'tests/helpers.py': 'def test_like_helper():\n    pass\n',
      'coverage.xml': [
        '<?xml version="1.0" ?>',
        '<coverage version="7.4.1" lines-valid="120" lines-covered="105" line-rate="0.875" branch-rate="0">',
        '</coverage>',
        '',
      ].join('\n'),
      'apps/web/package.json': JSON.stringify({ devDependencies: { jest: '^29.7.0' } }),
      'apps/web/src/__tests__/App.tsx': "it('renders', () => {});\n",
    });
    expect(suites(map).map((n) => [n.id, n.title, n.facts, n.confidence])).toEqual([
      [
        'test-suite:#playwright',
        'playwright',
        { framework: 'playwright', files: 1, tests: 2, config: 'playwright.config.ts' },
        'certain',
      ],
      [
        'test-suite:#pytest',
        'pytest',
        {
          framework: 'pytest',
          files: 2,
          tests: 4,
          config: 'pyproject.toml',
          coverage: { percent: 87.5, path: 'coverage.xml' },
        },
        'certain',
      ],
      [
        'test-suite:#vitest',
        'vitest',
        { framework: 'vitest', files: 2, tests: 5, config: 'vitest.config.ts' },
        'certain',
      ],
      ['test-suite:apps/web#jest', 'jest (apps/web)', { framework: 'jest', files: 1, tests: 1 }, 'certain'],
    ]);
    const vitest = suites(map).find((n) => n.id === 'test-suite:#vitest');
    expect(vitest).toMatchObject({ kind: 'test-suite', layer: 'test' });
    expect(vitest?.evidence).toEqual([
      { path: 'src/math.test.ts', line: 4, excerpt: "it('adds', () => expect(1 + 1).toBe(2));" },
      { path: 'src/util.spec.ts', line: 2, excerpt: "test('a', () => {});" },
    ]);
    expect(suites(map).find((n) => n.id === 'test-suite:#pytest')?.evidence).toEqual([
      { path: 'tests/test_api.py', line: 3, excerpt: 'def test_health():' },
      { path: 'tests/test_legacy.py', line: 4, excerpt: 'def test_old(self):' },
    ]);
  });

  it('lcov and Istanbul totals go to the unit suite of their folder', async () => {
    const map = await scan({
      'package.json': JSON.stringify({ devDependencies: { jest: '^29.7.0' } }),
      'src/a.test.js': "test('x', () => {});\n",
      'lcov.info': 'TN:\nSF:src/a.js\nDA:1,1\nLF:4\nLH:3\nend_of_record\nSF:src/b.js\nLF:6\nLH:3\nend_of_record\n',
      'packages/ui/package.json': JSON.stringify({ devDependencies: { vitest: '^2.0.0' } }),
      'packages/ui/src/x.test.ts': "import { it } from 'vitest';\nit('y', () => {});\n",
      'packages/ui/coverage-final.json': JSON.stringify({
        '/Users/demo/app/src/x.ts': {
          path: '/Users/demo/app/src/x.ts',
          statementMap: {
            '0': { start: { line: 1, column: 0 }, end: { line: 1, column: 10 } },
            '1': { start: { line: 2, column: 0 }, end: { line: 2, column: 10 } },
            '2': { start: { line: 2, column: 12 }, end: { line: 2, column: 20 } },
            '3': { start: { line: 4, column: 0 }, end: { line: 4, column: 9 } },
          },
          s: { '0': 1, '1': 0, '2': 3, '3': 0 },
        },
      }),
    });
    expect(suites(map).map((n) => [n.id, n.facts.coverage])).toEqual([
      ['test-suite:#jest', { percent: 60, path: 'lcov.info' }],
      ['test-suite:packages/ui#vitest', { percent: 66.67, path: 'packages/ui/coverage-final.json' }],
    ]);
  });

  it('a test file whose runner nothing declares is unsure; helpers, mocks and fixtures are no tests', async () => {
    const map = await scan({
      'lib/a.test.js': "it('x', () => {});\nit('y', () => {});\n",
      'src/__mocks__/api.test.ts': "it('mock', () => {});\n",
      'test/setup.ts': "it('setup', () => {});\n",
      'fixtures/test_data.py': 'def test_fixture():\n    pass\n',
    });
    expect(suites(map).map((n) => [n.id, n.facts, n.confidence])).toEqual([
      ['test-suite:#unknown', { framework: 'unknown', files: 1, tests: 2 }, 'unsure'],
    ]);
  });

  it('which paths are test files', () => {
    for (const rel of [
      'tests/test_api.py',
      'app/models_test.py',
      'shop/tests.py',
      'src/a.test.ts',
      'src/a.spec.tsx',
      'cypress/e2e/login.cy.ts',
      'src/__tests__/App.jsx',
      'test/api.js',
      'src/sum_test.mjs',
    ])
      expect(isTestFile(rel), rel).toBe(true);
    for (const rel of [
      'tests/conftest.py',
      'tests/helpers.py',
      'src/test-utils.tsx',
      'test/setup.ts',
      'test/helpers/db.ts',
      'src/__mocks__/a.test.ts',
      'types/a.test.d.ts',
      'src/testing.ts',
      'README.test.md',
    ])
      expect(isTestFile(rel), rel).toBe(false);
  });

  it('the test side of a tests edge: test files, conftest.py and the rest of a test folder', () => {
    for (const rel of [
      'tests/test_api.py',
      'tests/conftest.py',
      'app/conftest.py',
      'tests/helpers/db.ts',
      'tests/data.json',
      'e2e/fixtures.ts',
      'src/__mocks__/api.ts',
      'src/a.spec.ts',
    ])
      expect(isTestSide(rel), rel).toBe(true);
    for (const rel of ['src/a.ts', 'app/models.py', 'src/testing.ts', 'lib/contest.py', 'fixtures/seed.ts'])
      expect(isTestSide(rel), rel).toBe(false);
  });

  it('tests edges: each import from the test side to the code, with the import line', async () => {
    const map = await scan({
      'package.json': JSON.stringify({ devDependencies: { vitest: '^2.0.0' } }),
      'src/db.ts': 'export const db = {};\n',
      'src/a.ts': "import { db } from './db';\nexport const a = () => db;\n",
      'tests/a.test.ts': [
        "import { seed } from './helpers/seed';",
        "import { a } from '../src/a';",
        "it('a', () => a(seed()));",
        '',
      ].join('\n'),
      'tests/helpers/seed.ts': "import { db } from '../../src/db';\nexport const seed = () => db;\n",
      'app/__init__.py': '',
      'app/models.py': 'class User:\n    pass\n',
      'tests/conftest.py': 'import pytest\nfrom app.models import User\n',
    });
    // a.test.ts → helpers/seed.ts and src/a.ts → src/db.ts stay on one side: no tests edge.
    expect(
      testsEdges(map.edges)
        .map((e) => `${e.from} -> ${e.to} @${e.evidence?.line}`)
        .sort(),
    ).toEqual([
      'file:tests/a.test.ts -> file:src/a.ts @2',
      'file:tests/conftest.py -> file:app/models.py @2',
      'file:tests/helpers/seed.ts -> file:src/db.ts @1',
    ]);
  });

  it('coverage reports that say no total', () => {
    expect(coverageOf('coverage.xml', '<coverage line-rate="1.5">')).toBeUndefined();
    expect(coverageOf('coverage.xml', '<report line-rate="0.5">')).toBeUndefined();
    expect(coverageOf('lcov.info', 'SF:a.js\nLF:0\nLH:0\n')).toBeUndefined();
    expect(coverageOf('coverage-final.json', '{ not json')).toBeUndefined();
    expect(coverageOf('lcov.info', 'LF:8\nLH:2\n')).toEqual({
      percent: 25,
      line: 1,
      excerpt: 'LH 2 / LF 8',
      format: 'lcov',
    });
  });

  it('hostile tests and reports are read in bounded time', async () => {
    const many = Array.from({ length: 20_000 }, (_, i) => `it('t${i}', () => {});`).join('\n');
    const started = performance.now();
    const map = await scan({
      'package.json': JSON.stringify({ devDependencies: { mocha: '^10.0.0' } }),
      'test/many.js': `${many}\n`,
      'coverage.xml': `<coverage ${'a="b" '.repeat(100_000)}`,
      'lcov.info': `LF:${'9'.repeat(900_000)}\n`,
    });
    const ms = performance.now() - started;
    expect(suites(map).map((n) => [n.id, n.facts])).toEqual([
      ['test-suite:#mocha', { framework: 'mocha', files: 1, tests: 20_000 }],
    ]);
    expect(ms).toBeLessThan(20_000);
  });
});
