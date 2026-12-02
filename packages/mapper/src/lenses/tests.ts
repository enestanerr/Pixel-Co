// The tests lens (docs/10 §8.4): the test suites, how many code files some test imports and how many
// none does, per layer, and the endpoints whose answering file no test imports. Suites and endpoints
// are in id order; the layer counts in the order of the layers (docs/01 §3), a layer with none left
// out. The last test run comes from events: the engine adds it. `notRead` names what holds tests
// D-17 does not read.
import { LAYER_IDS, type LayerId, type MapNode, type ProjectMap, type SuiteRow, type TestsLens } from '@seyir/core';
import { isTestSide } from '../detectors/app/tests.ts';
import {
  countOf,
  EdgeIndex,
  GENERAL_PURPOSE_LANGUAGES,
  type LensReads,
  nodesOf,
  notReadOf,
  record,
  refOf,
  text,
  withNotRead,
} from './common.ts';

/**
 * D-17 (docs/10 §8.4) reads the test files of Python (pytest, unittest) and of JavaScript and
 * TypeScript (Vitest, Jest, Playwright, `node:test`, Bun, AVA, Mocha, Cypress). A test lives in a
 * general-purpose language's code or a shell or PowerShell script (Bats, Pester); a component or a
 * notebook holds none. The libraries are runners whose tests live in files it does not read
 * (Gherkin features, Robot suites) and the test frameworks of the ecosystems whose code is only
 * counted.
 */
export const TESTS_READS: LensReads = {
  reads: ['pytest', 'unittest', 'vitest', 'jest', 'playwright', 'node:test', 'bun', 'ava', 'mocha', 'cypress'],
  unreadLanguages: [...GENERAL_PURPOSE_LANGUAGES, 'shell', 'powershell'],
  unreadLibraries: [
    'npm:@cucumber/cucumber',
    'pypi:behave',
    'pypi:robotframework',
    'rubygems:rspec',
    'rubygems:minitest',
    'packagist:phpunit/phpunit',
    'maven:org.junit.jupiter:junit-jupiter',
    'maven:junit:junit',
    'nuget:xunit',
    'nuget:nunit',
  ],
};

const SUITE = 'test-suite:';

/** A suite's id is `test-suite:<dir>#<framework>`; a folder may hold `#`, a framework does not. */
function suiteRow(n: MapNode): SuiteRow {
  const f = n.facts;
  const rest = n.id.startsWith(SUITE) ? n.id.slice(SUITE.length) : '';
  const hash = rest.lastIndexOf('#');
  const cov = record(f.coverage);
  const percent = cov?.percent;
  const covPath = cov?.path;
  return {
    id: n.id,
    framework: text(f.framework, hash >= 0 ? rest.slice(hash + 1) : ''),
    dir: hash >= 0 ? rest.slice(0, hash) : rest,
    files: countOf(f.files),
    tests: countOf(f.tests),
    ...(typeof f.config === 'string' ? { config: f.config } : {}),
    ...(typeof percent === 'number' && percent >= 0 && percent <= 100 && typeof covPath === 'string'
      ? { coverage: { percent, path: covPath } }
      : {}),
    confidence: n.confidence,
  };
}

/**
 * A code file a test could import: a file whose imports were read (the map builder counts its
 * importers only then), outside the test layer and not on the test side (fixtures, mocks), which
 * `tests` edges never point at.
 */
const isCodeFile = (n: MapNode): n is MapNode & { path: string } =>
  n.kind === 'file' &&
  n.path !== undefined &&
  n.path !== '' &&
  n.layer !== 'test' &&
  typeof n.facts.importedBy === 'number' &&
  !isTestSide(n.path);

type ByLayer = Partial<Record<LayerId, number>>;

const inLayerOrder = (counts: Map<LayerId, number>): ByLayer => {
  const out: ByLayer = {};
  for (const id of LAYER_IDS) {
    const c = counts.get(id);
    if (c) out[id] = c;
  }
  return out;
};

export function testsLens(map: ProjectMap): TestsLens {
  const ix = new EdgeIndex(map, ['handles', 'tests']);
  const tested = new Map<LayerId, number>();
  const untested = new Map<LayerId, number>();
  const seen = new Set<string>();
  for (const n of map.nodes) {
    if (!isCodeFile(n) || seen.has(n.path)) continue;
    seen.add(n.path);
    const counts = ix.sources('tests', n.id).length > 0 ? tested : untested;
    counts.set(n.layer, (counts.get(n.layer) ?? 0) + 1);
  }
  return {
    lens: 'tests',
    ...withNotRead(notReadOf(map, TESTS_READS)),
    items: nodesOf(map, 'test-suite').map(suiteRow),
    tested: inLayerOrder(tested),
    untested: inLayerOrder(untested),
    untestedEndpoints: nodesOf(map, 'endpoint')
      .filter((e) => {
        const h = ix.handlerFile(e.id);
        return h === undefined || ix.sources('tests', `file:${h}`).length === 0;
      })
      .map(refOf),
  };
}
