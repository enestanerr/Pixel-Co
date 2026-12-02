// D-17 · Tests (docs/10 §7, §8.4): one `test-suite` item per project folder and test framework,
// with how many test files and tests it holds (`def test_…`, `it(…)`, `test(…)`), the config file
// that sets it up and, when a coverage report sits in the folder, the total line coverage. A test
// file says its framework by what it imports; one that relies on globals gets the runner the
// project declares (a dependency, a script, a config file), the nearest folder first.
import type { Confidence, Evidence, MapEdge, MapNode } from '@seyir/core';
import type { Node } from 'web-tree-sitter';
import { baseOf } from '../../scan/manifests.ts';
import type { Detector, Finding, ParsedFile, ScanContext } from '../detector.ts';
import {
  byPlace,
  byText,
  calleeOf,
  carried,
  carrier,
  excerpt,
  IMPORT_TYPES,
  importsIn,
  isCode,
  Lines,
  lineOf,
  nodesOf,
  projectOf,
} from './common.ts';

const ID = 'D-17';

// --- Which files are tests -------------------------------------------------------------------

const SCRIPT_EXTS = ['.js', '.jsx', '.ts', '.tsx', '.mjs', '.cjs', '.mts', '.cts'];
const NOT_TEST_DIRS = new Set(['fixtures', '__fixtures__', '__mocks__', '__snapshots__', 'node_modules', 'testdata']);
const TEST_DIRS = new Set(['test', 'tests', '__tests__', 'spec', 'specs']);
/** Folders inside a test folder that hold helpers rather than tests. */
const SUPPORT_DIRS = new Set(['helpers', 'helper', 'utils', 'util', 'support', 'mocks', 'factories', 'setup', 'lib']);
/** Names of the helpers a test folder holds besides its tests. */
const SUPPORT = [
  'setup',
  'teardown',
  'helper',
  'util',
  'fixture',
  'mock',
  'factor',
  'globalsetup',
  'globalteardown',
  'testutil',
  'testhelper',
  'conftest',
  'support',
];

/** Whether a stem (`app.test`) has `word` as one of its dot-separated parts after the first. */
function hasPart(stem: string, word: string): boolean {
  for (let at = stem.indexOf(`.${word}`); at > 0; at = stem.indexOf(`.${word}`, at + 1)) {
    const end = at + word.length + 1;
    if (end === stem.length || stem[end] === '.') return true;
  }
  return false;
}

/**
 * Whether a path is a test file: Python `test_*.py`, `*_test.py`, `tests.py`; JavaScript and
 * TypeScript `*.test.*`, `*.spec.*`, `*.cy.*`, `*_test.*`, `*-test.*`, anything under `__tests__/`,
 * and files under `test/` or `tests/` other than their helpers. Fixtures and mocks are not tests.
 */
export function isTestFile(rel: string): boolean {
  const base = baseOf(rel);
  const lower = base.toLowerCase();
  const dirs = rel.split('/').slice(0, -1);
  if (dirs.some((d) => NOT_TEST_DIRS.has(d.toLowerCase()))) return false;
  if (lower.endsWith('.py')) {
    const stem = lower.slice(0, -3);
    return stem.startsWith('test_') || stem.endsWith('_test') || stem === 'tests';
  }
  const ext = SCRIPT_EXTS.find((e) => lower.endsWith(e));
  if (!ext || lower.endsWith(`.d${ext}`)) return false;
  const stem = lower.slice(0, -ext.length);
  if (stem === '') return false;
  if (hasPart(stem, 'test') || hasPart(stem, 'spec') || hasPart(stem, 'cy') || hasPart(stem, 'e2e')) return true;
  if (stem.endsWith('_test') || stem.endsWith('-test')) return true;
  const lowerDirs = dirs.map((d) => d.toLowerCase());
  if (lowerDirs.includes('__tests__')) return true;
  const testDir = lowerDirs.findIndex((d) => TEST_DIRS.has(d));
  if (testDir < 0 || lowerDirs.slice(testDir + 1).some((d) => SUPPORT_DIRS.has(d))) return false;
  let plain = '';
  for (const ch of stem) if ((ch >= 'a' && ch <= 'z') || (ch >= '0' && ch <= '9')) plain += ch;
  return !(plain === 'index' || plain === 'types' || SUPPORT.some((s) => plain.startsWith(s)));
}

/** Folders whose every file belongs to the tests: test folders, browser-test folders, mocks. */
const TEST_SIDE_DIRS = new Set([...TEST_DIRS, 'e2e', 'cypress', '__mocks__', '__fixtures__']);

/**
 * The test side of a `tests` edge: a test file, or what only tests use: a pytest `conftest.py`
 * and every file of a test folder (`tests/helpers/db.ts`, `tests/data.json`, `src/__mocks__/api.ts`).
 */
export function isTestSide(rel: string): boolean {
  if (isTestFile(rel)) return true;
  const parts = rel.toLowerCase().split('/');
  if (parts[parts.length - 1] === 'conftest.py') return true;
  for (let i = 0; i < parts.length - 1; i++) if (TEST_SIDE_DIRS.has(parts[i] ?? '')) return true;
  return false;
}

/**
 * The `tests` edges (docs/10 §8.4): each import from the test side (`isTestSide`) to a file that is
 * not, with the import's evidence. Pure; the map builder calls it once the import edges are drawn.
 */
export function testsEdges(edges: readonly MapEdge[]): MapEdge[] {
  const out: MapEdge[] = [];
  const seen = new Set<string>();
  for (const e of edges) {
    if (e.kind !== 'imports' || !e.from.startsWith('file:') || !e.to.startsWith('file:')) continue;
    if (!isTestSide(e.from.slice(5)) || isTestSide(e.to.slice(5))) continue;
    const key = `${e.from}\n${e.to}`;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push({ from: e.from, to: e.to, kind: 'tests', ...(e.evidence ? { evidence: e.evidence } : {}) });
  }
  return out;
}

// --- What one file says ----------------------------------------------------------------------

const JS_TEST_FNS = new Set(['it', 'test', 'xit', 'fit', 'xtest']);
const JS_MODIFIERS = new Set(['only', 'skip', 'todo', 'fixme', 'fail', 'failing', 'concurrent', 'sequential']);

/** A test runner a JavaScript file imports. */
function runnerOfModule(module: string): string | undefined {
  const is = (m: string) => module === m || module.startsWith(`${m}/`);
  if (is('vitest')) return 'vitest';
  if (is('@jest/globals')) return 'jest';
  if (is('@playwright/test') || module.startsWith('@playwright/experimental-ct-')) return 'playwright';
  if (module === 'node:test' || module === 'test') return 'node:test';
  if (module === 'bun:test') return 'bun';
  if (is('ava')) return 'ava';
  if (is('mocha')) return 'mocha';
  if (is('cypress')) return 'cypress';
  return undefined;
}

/** Whether a call declares one test: `it('…')`, `test.skip('…')`, `test.each(table)('…')`. */
function isTestCall(call: Node): boolean {
  const first = call.childForFieldName('arguments')?.namedChildren[0];
  if (first?.type !== 'string' && first?.type !== 'template_string') return false;
  const fn = call.childForFieldName('function');
  if (!fn) return false;
  const c = fn.type === 'call_expression' ? calleeOf(fn, false) : calleeOf(call, false);
  if (c?.root === undefined || !JS_TEST_FNS.has(c.root)) return false;
  const names = c.names;
  if (fn.type === 'call_expression') {
    // `test.each(table)` returns the function that declares the test.
    if (names[names.length - 1] !== 'each') return false;
    return names.slice(0, -1).every((n) => JS_MODIFIERS.has(n));
  }
  return names.every((n) => JS_MODIFIERS.has(n));
}

/** Python tests: `test*` functions, and `test*` methods of `Test*` classes and `TestCase` subclasses. */
function pythonTests(root: Node): { tests: number; first?: number; plain: boolean; unit: boolean } {
  let tests = 0;
  let first: number | undefined;
  let plain = false;
  let unit = false;
  const visit = (block: Node, inClass: boolean, depth: number): void => {
    for (const st of block.namedChildren) {
      const def = st.type === 'decorated_definition' ? st.childForFieldName('definition') : st;
      if (!def) continue;
      const name = def.childForFieldName('name')?.text ?? '';
      if (def.type === 'function_definition') {
        if (!name.startsWith('test')) continue;
        tests++;
        first ??= lineOf(def);
        if (!inClass) plain = true;
      } else if (def.type === 'class_definition' && depth < 8) {
        const supers = def.childForFieldName('superclasses')?.text ?? '';
        const testCase = supers.includes('TestCase');
        if (!name.startsWith('Test') && !testCase) continue;
        if (testCase) unit = true;
        const body = def.childForFieldName('body');
        if (body) visit(body, true, depth + 1);
      }
    }
  };
  visit(root, false, 0);
  return first === undefined ? { tests, plain, unit } : { tests, first, plain, unit };
}

interface TestFileScan {
  kind: 'file';
  python: boolean;
  /** The framework the file imports. */
  framework?: string;
  /** Python without a framework import: plain `test_` functions, or only `TestCase` classes. */
  style?: 'plain' | 'unittest';
  tests: number;
  line: number;
  excerpt: string;
}

function scanTestFile(file: ParsedFile, lines: Lines): TestFileScan | undefined {
  const root = file.root;
  if (!root) return undefined;
  const python = file.lang === 'python';
  if (python) {
    const sites = importsIn(nodesOf(root, new Set(IMPORT_TYPES.python)), true);
    const pytest = sites.some((s) => s.module === 'pytest' || s.module.startsWith('pytest.'));
    const t = pythonTests(root);
    const line = t.first ?? 1;
    const base = {
      kind: 'file' as const,
      python,
      tests: t.tests,
      line,
      excerpt: lines.evidence(file.rel, line).excerpt,
    };
    if (pytest) return { ...base, framework: 'pytest' };
    return { ...base, style: t.unit && !t.plain ? 'unittest' : 'plain' };
  }
  const nodes = nodesOf(root, new Set(IMPORT_TYPES.script));
  let framework: string | undefined;
  for (const s of importsIn(nodes, false)) {
    framework = runnerOfModule(s.module);
    if (framework) break;
  }
  let tests = 0;
  let first: number | undefined;
  for (const n of nodes) {
    if (n.type !== 'call_expression' || !isTestCall(n)) continue;
    tests++;
    first ??= lineOf(n);
  }
  const line = first ?? 1;
  const base = { kind: 'file' as const, python, tests, line, excerpt: lines.evidence(file.rel, line).excerpt };
  return framework ? { ...base, framework } : base;
}

/** Runners a `package.json` declares: dependencies, `scripts`, a `jest` key. */
interface DeclareScan {
  kind: 'declare';
  runners: string[];
  /** The line of a top-level `jest` key: Jest's config in the manifest. */
  jestLine?: number;
}

const DEP_RUNNERS: Readonly<Record<string, string>> = {
  vitest: 'vitest',
  jest: 'jest',
  'ts-jest': 'jest',
  'babel-jest': 'jest',
  '@jest/core': 'jest',
  '@playwright/test': 'playwright',
  mocha: 'mocha',
  cypress: 'cypress',
  ava: 'ava',
};

const MAX_SCRIPT = 1000;

function scriptRunners(script: string): string[] {
  const words = script.slice(0, MAX_SCRIPT).split(/\s+/);
  const out: string[] = [];
  words.forEach((w, i) => {
    const next = words[i + 1];
    if (w === 'vitest') out.push('vitest');
    else if (w === 'jest') out.push('jest');
    else if (w === 'mocha') out.push('mocha');
    else if (w === 'ava') out.push('ava');
    else if (w === 'cypress') out.push('cypress');
    else if (w === 'playwright' && next === 'test') out.push('playwright');
    else if (w === 'bun' && next === 'test') out.push('bun');
    else if (w === '--test' && words.slice(0, i).some((p) => p === 'node' || p === 'tsx')) out.push('node:test');
  });
  return out;
}

function scanPackageJson(file: ParsedFile, lines: Lines): DeclareScan | undefined {
  let json: unknown;
  try {
    json = JSON.parse(file.text);
  } catch {
    return undefined;
  }
  if (!json || typeof json !== 'object') return undefined;
  const pkg = json as Record<string, unknown>;
  const runners = new Set<string>();
  for (const field of ['dependencies', 'devDependencies', 'peerDependencies', 'optionalDependencies']) {
    const deps = pkg[field];
    if (!deps || typeof deps !== 'object') continue;
    for (const name of Object.keys(deps)) {
      const r = DEP_RUNNERS[name];
      if (r) runners.add(r);
    }
  }
  const scripts = pkg.scripts;
  if (scripts && typeof scripts === 'object')
    for (const s of Object.values(scripts as Record<string, unknown>))
      if (typeof s === 'string') for (const r of scriptRunners(s)) runners.add(r);
  let jestLine: number | undefined;
  if (pkg.jest && typeof pkg.jest === 'object') {
    for (let n = 1; n <= Math.min(lines.count, 4096); n++) {
      const t = lines.at(n).trimStart();
      if (t.startsWith('"jest"') && t.slice(6).trimStart().startsWith(':') && t.includes('{')) {
        jestLine = n;
        break;
      }
    }
    runners.add('jest');
    jestLine ??= 1;
  }
  if (runners.size === 0 && jestLine === undefined) return undefined;
  const out: DeclareScan = { kind: 'declare', runners: [...runners].sort(byText) };
  return jestLine === undefined ? out : { ...out, jestLine };
}

/** A pytest section of `pyproject.toml`, `setup.cfg` or `tox.ini`. */
interface ConfigScan {
  kind: 'config';
  framework: string;
  line: number;
}

const PYTEST_SECTIONS: Readonly<Record<string, readonly string[]>> = {
  'pyproject.toml': ['[tool.pytest.ini_options]', '[tool.pytest]'],
  'setup.cfg': ['[tool:pytest]'],
  'tox.ini': ['[pytest]'],
};

function scanPytestSection(file: ParsedFile, lines: Lines): ConfigScan | undefined {
  const sections = PYTEST_SECTIONS[baseOf(file.rel)];
  if (!sections) return undefined;
  for (let n = 1; n <= Math.min(lines.count, 20_000); n++) {
    const l = lines.at(n);
    if (l.length > 200 || !l.startsWith('[')) continue;
    if (sections.includes(l.trimEnd())) return { kind: 'config', framework: 'pytest', line: n };
  }
  return undefined;
}

// --- Coverage reports ------------------------------------------------------------------------

const COVERAGE_FILES = new Set(['coverage.xml', 'coverage-final.json', 'lcov.info']);
/** Larger reports are not read; the scan does not read files over 1 MiB in any case. */
const MAX_COVERAGE = 1024 * 1024;

export interface CoverageTotal {
  /** Line coverage, 0–100, two decimals. */
  percent: number;
  line: number;
  excerpt: string;
  format: 'cobertura' | 'lcov' | 'istanbul';
}

const round2 = (x: number): number => Math.round(x * 100) / 100;

function cobertura(text: string): CoverageTotal | undefined {
  const at = text.indexOf('<coverage');
  if (at < 0 || at > 64 * 1024) return undefined;
  const end = text.indexOf('>', at);
  if (end < 0 || end - at > 4096) return undefined;
  const tag = text.slice(at, end);
  const k = tag.indexOf(' line-rate=');
  const quote = k < 0 ? undefined : tag[k + 11];
  if (quote !== '"' && quote !== "'") return undefined;
  const close = tag.indexOf(quote, k + 12);
  const raw = close < 0 ? '' : tag.slice(k + 12, close);
  const rate = raw === '' || raw.length > 20 ? Number.NaN : Number(raw);
  if (!Number.isFinite(rate) || rate < 0 || rate > 1) return undefined;
  let line = 1;
  for (let i = text.indexOf('\n'); i >= 0 && i < at; i = text.indexOf('\n', i + 1)) line++;
  return { percent: round2(rate * 100), line, excerpt: excerpt(`line-rate="${raw}"`), format: 'cobertura' };
}

function lcov(text: string): CoverageTotal | undefined {
  let found = 0;
  let hit = 0;
  for (let start = 0; start < text.length; ) {
    const nl = text.indexOf('\n', start);
    const end = nl < 0 ? text.length : nl;
    // A count is a plain number on its own line; a longer value is no count, not its first digits.
    if (end - start <= 32 && (text.startsWith('LF:', start) || text.startsWith('LH:', start))) {
      const raw = text.slice(start + 3, end).trim();
      if (/^\d{1,12}$/.test(raw)) {
        if (text.startsWith('LF:', start)) found += Number(raw);
        else hit += Number(raw);
      }
    }
    start = end + 1;
  }
  if (found === 0 || hit > found) return undefined;
  return { percent: round2((hit / found) * 100), line: 1, excerpt: `LH ${hit} / LF ${found}`, format: 'lcov' };
}

/** Istanbul's line total: a line counts once, covered when any statement that starts on it ran. */
function istanbul(text: string): CoverageTotal | undefined {
  let json: unknown;
  try {
    json = JSON.parse(text);
  } catch {
    return undefined;
  }
  if (!json || typeof json !== 'object') return undefined;
  let total = 0;
  let covered = 0;
  for (const entry of Object.values(json as Record<string, unknown>)) {
    if (!entry || typeof entry !== 'object') continue;
    const { statementMap, s } = entry as { statementMap?: unknown; s?: unknown };
    if (!statementMap || typeof statementMap !== 'object' || !s || typeof s !== 'object') continue;
    const map = statementMap as Record<string, { start?: { line?: unknown } } | undefined>;
    const lines = new Map<number, number>();
    for (const [id, count] of Object.entries(s as Record<string, unknown>)) {
      const line = map[id]?.start?.line;
      if (typeof line !== 'number' || typeof count !== 'number') continue;
      lines.set(line, Math.max(lines.get(line) ?? 0, count));
    }
    total += lines.size;
    for (const c of lines.values()) if (c > 0) covered++;
  }
  if (total === 0) return undefined;
  return {
    percent: round2((covered / total) * 100),
    line: 1,
    excerpt: `lines ${covered} / ${total}`,
    format: 'istanbul',
  };
}

/** The total line coverage of a Cobertura (`coverage.xml`), lcov or Istanbul JSON report. */
export function coverageOf(rel: string, text: string): CoverageTotal | undefined {
  if (text.length > MAX_COVERAGE) return undefined;
  const base = baseOf(rel);
  if (base === 'coverage.xml') return cobertura(text);
  if (base === 'lcov.info') return lcov(text);
  if (base === 'coverage-final.json') return istanbul(text);
  return undefined;
}

// --- Across files ----------------------------------------------------------------------------

type Scan = TestFileScan | DeclareScan | ConfigScan | ({ kind: 'coverage' } & CoverageTotal);

/** Config files known by their name alone. */
function namedConfig(base: string): string | undefined {
  const lower = base.toLowerCase();
  const code = (prefix: string): boolean =>
    lower.startsWith(prefix) && /^\.[cm]?[jt]s$/.test(lower.slice(prefix.length));
  if (code('vitest.config') || code('vitest.workspace')) return 'vitest';
  if (code('jest.config') || lower === 'jest.config.json') return 'jest';
  if (code('playwright.config')) return 'playwright';
  if (code('cypress.config') || lower === 'cypress.json') return 'cypress';
  if (lower === '.mocharc' || /^\.mocharc\.(?:c?js|ya?ml|jsonc?)$/.test(lower)) return 'mocha';
  if (lower === 'pytest.ini') return 'pytest';
  if (lower === 'conftest.py') return 'conftest';
  return undefined;
}

/** pytest's config files, the one it reads first first. */
const PYTEST_RANK = ['pytest.ini', 'pyproject.toml', 'tox.ini', 'setup.cfg'];

/** What one folder declares: framework → its config file, when one is known. */
type Declared = Map<string, string | undefined>;

const UNIT_RUNNERS = ['vitest', 'jest', 'mocha', 'ava', 'node:test', 'bun'];
const PY_FRAMEWORKS = new Set(['pytest', 'unittest']);
const BROWSER_RUNNERS = new Set(['playwright', 'cypress']);
const RANK: Readonly<Record<Confidence, number>> = { certain: 2, likely: 1, unsure: 0 };

interface Suite {
  dir: string;
  framework: string;
  files: number;
  tests: number;
  confidence: Confidence;
  evidence: Evidence[];
  coverage?: { percent: number; path: string };
}

/** The declarations that reach a folder, nearest first: a subproject's own win over the root's. */
function levelsFor(dir: string, byDir: ReadonlyMap<string, Declared>, dirs: ReadonlySet<string>): Declared[] {
  const out: Declared[] = [];
  for (let d: string | undefined = dir; d !== undefined; d = d === '' ? undefined : projectOf(d, dirs)) {
    const here = byDir.get(d);
    if (here) out.push(here);
  }
  return out;
}

/** A framework's config file: the nearest folder's that names one. */
function configOf(framework: string, levels: readonly Declared[]): string | undefined {
  for (const level of levels) {
    const config = level.get(framework);
    if (config !== undefined) return config;
  }
  return undefined;
}

function frameworkOf(
  rel: string,
  scan: TestFileScan,
  levels: readonly Declared[],
): { framework: string; confidence: Confidence } {
  const has = (fw: string): boolean => levels.some((l) => l.has(fw));
  if (scan.python) {
    if (scan.framework) return { framework: scan.framework, confidence: 'certain' };
    if (has('pytest') || has('conftest')) return { framework: 'pytest', confidence: 'certain' };
    if (scan.style === 'unittest') return { framework: 'unittest', confidence: 'certain' };
    return { framework: 'pytest', confidence: 'likely' };
  }
  if (scan.framework) return { framework: scan.framework, confidence: 'certain' };
  const lower = rel.toLowerCase();
  const segs = lower.split('/');
  if (lower.includes('.cy.') || segs.includes('cypress'))
    return { framework: 'cypress', confidence: has('cypress') ? 'certain' : 'likely' };
  const e2e = lower.includes('.e2e.') || segs.some((s) => s === 'e2e' || s.endsWith('-e2e') || s === 'playwright');
  if (e2e && has('playwright')) return { framework: 'playwright', confidence: 'certain' };
  for (const level of levels) {
    const units = UNIT_RUNNERS.filter((u) => level.has(u));
    const unit = units[0];
    if (unit !== undefined) return { framework: unit, confidence: units.length === 1 ? 'certain' : 'likely' };
  }
  if (has('playwright')) return { framework: 'playwright', confidence: 'likely' };
  return { framework: 'unknown', confidence: 'unsure' };
}

function suiteNode(s: Suite): MapNode {
  const facts: Record<string, unknown> = { framework: s.framework, files: s.files, tests: s.tests };
  return {
    id: `test-suite:${s.dir}#${s.framework}`,
    kind: 'test-suite',
    layer: 'test',
    title: s.dir === '' ? s.framework : `${s.framework} (${s.dir})`,
    facts,
    evidence: s.evidence.sort(byPlace).slice(0, 10),
    confidence: s.confidence,
  };
}

function finalizeSuites(all: readonly Finding[], ctx: ScanContext): Finding[] {
  const dirs = new Set(ctx.projectDirs);
  dirs.add('');
  const where = (rel: string): string => projectOf(rel, dirs);
  const byDir = new Map<string, Declared>();
  const declare = (dir: string, fw: string, config?: string): void => {
    const d: Declared = byDir.get(dir) ?? new Map<string, string | undefined>();
    const prev = d.get(fw);
    const better =
      config !== undefined &&
      (prev === undefined ||
        (fw === 'pytest' && PYTEST_RANK.indexOf(baseOf(config)) < PYTEST_RANK.indexOf(baseOf(prev))));
    if (!d.has(fw) || better) d.set(fw, better ? config : prev);
    byDir.set(dir, d);
  };
  for (const f of ctx.files) {
    const fw = namedConfig(baseOf(f.rel));
    if (fw) declare(where(f.rel), fw, fw === 'conftest' ? undefined : f.rel);
  }
  for (const s of ctx.stacks)
    if (s.kind === 'framework' && s.name === 'pytest') declare(where(`${s.path}/_`), 'pytest');
  const scans = carried<Scan>(all, ID);
  for (const { rel, data } of scans) {
    if (data.kind === 'declare') {
      for (const r of data.runners)
        declare(where(rel), r, r === 'jest' && data.jestLine !== undefined ? rel : undefined);
    } else if (data.kind === 'config') declare(where(rel), data.framework, rel);
  }

  const suites = new Map<string, Suite>();
  for (const { rel, data } of scans) {
    if (data.kind !== 'file') continue;
    const dir = where(rel);
    const { framework, confidence } = frameworkOf(rel, data, levelsFor(dir, byDir, dirs));
    const key = `${dir}#${framework}`;
    const s = suites.get(key) ?? { dir, framework, files: 0, tests: 0, confidence: 'unsure', evidence: [] };
    s.files++;
    s.tests += data.tests;
    if (RANK[confidence] > RANK[s.confidence]) s.confidence = confidence;
    s.evidence.push({ path: rel, line: data.line, excerpt: data.excerpt });
    suites.set(key, s);
  }

  // A coverage report goes to the suite of its folder that wrote it: Python's for `coverage.xml`.
  for (const { rel, data } of scans) {
    if (data.kind !== 'coverage') continue;
    const dir = where(rel);
    const here = [...suites.values()].filter((s) => s.dir === dir && s.coverage === undefined);
    const fits = here.filter((s) =>
      data.format === 'cobertura'
        ? PY_FRAMEWORKS.has(s.framework)
        : !PY_FRAMEWORKS.has(s.framework) && !BROWSER_RUNNERS.has(s.framework),
    );
    const pick = (fits.length > 0 ? fits : here).sort(
      (a, b) => b.files - a.files || byText(a.framework, b.framework),
    )[0];
    if (pick) pick.coverage = { percent: data.percent, path: rel };
  }

  const out: Finding[] = [];
  for (const s of [...suites.values()].sort((a, b) => byText(`${a.dir}#${a.framework}`, `${b.dir}#${b.framework}`))) {
    const node = suiteNode(s);
    const config = configOf(s.framework, levelsFor(s.dir, byDir, dirs));
    if (config !== undefined) node.facts.config = config;
    if (s.coverage) node.facts.coverage = s.coverage;
    out.push({ type: 'node', node });
  }
  return out;
}

export const testSuites: Detector = {
  id: ID,
  title: 'Test suites',
  applies: () => true,
  files: (ctx) =>
    ctx.files
      .filter((f) => {
        const base = baseOf(f.rel);
        return (
          (isCode(f.lang) && isTestFile(f.rel)) ||
          base === 'package.json' ||
          PYTEST_SECTIONS[base] !== undefined ||
          COVERAGE_FILES.has(base)
        );
      })
      .map((f) => f.rel),
  detect(file) {
    const base = baseOf(file.rel);
    const lines = new Lines(file.text);
    let data: Scan | undefined;
    if (base === 'package.json') data = scanPackageJson(file, lines);
    else if (PYTEST_SECTIONS[base]) data = scanPytestSection(file, lines);
    else if (COVERAGE_FILES.has(base)) {
      const c = coverageOf(file.rel, file.text);
      data = c ? { kind: 'coverage', ...c } : undefined;
    } else if (isTestFile(file.rel)) data = scanTestFile(file, lines);
    return data ? [carrier(ID, file.rel, 'test-suite', data)] : [];
  },
  finalize: finalizeSuites,
};
