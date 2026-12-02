// group: BRM-KARNE
// Every scorecard criterion of decision 0025 ("Karne"): a project that passes it, one that fails it
// and, where it has one, one it does not apply to. Each project is scanned as the engine scans it;
// what only the engine knows (git, sessions, the last test run, the plan, the findings it keeps) is
// written by hand. FULL, WEB and EMPTY are in scorecard-fixtures.ts; each expectation below was
// worked out by hand from the criterion's rule and the files the test writes.
import { afterAll, describe, expect, it } from 'vitest';
import { CONTRACT_MARKER } from '../src/health/profile.ts';
import { cleanup } from './helpers.ts';
import {
  card,
  EMPTY,
  type Files,
  FULL,
  FULL_PACKAGE,
  FULL_README,
  finding,
  fullInputs,
  GIT,
  judged,
  lines,
  once,
  places,
  result,
  stateOf,
  WEB,
} from './scorecard-fixtures.ts';

afterAll(cleanup);

const fullMap = once(FULL);
const emptyMap = once(EMPTY);
const full = async () => card(await fullMap(), fullInputs());
const empty = async () => card(await emptyMap());
const without = (files: Files, ...rels: string[]): Files =>
  Object.fromEntries(Object.entries(files).filter(([rel]) => !rels.includes(rel)));

describe('[BRM-KARNE] FULL passes and EMPTY fails or skips every criterion', () => {
  it('FULL with its inputs passes all 36 but KR-G5, which has no table to look at', async () => {
    const c = await full();
    const states = Object.fromEntries(c.categories.flatMap((x) => x.criteria).map((x) => [x.id, x.state]));
    const notPassed = Object.entries(states).filter(([, s]) => s !== 'pass');
    expect(notPassed).toEqual([['KR-G5', 'na']]);
  });

  it('EMPTY, with no inputs, as each rule says', async () => {
    const c = await empty();
    const states = Object.fromEntries(c.categories.flatMap((x) => x.criteria).map((x) => [x.id, x.state]));
    expect(states).toEqual({
      'KR-C1': 'fail',
      'KR-C2': 'na',
      'KR-C3': 'na',
      'KR-C4': 'na',
      'KR-C5': 'fail',
      'KR-T1': 'fail',
      'KR-T2': 'fail',
      'KR-T3': 'na',
      'KR-T4': 'na',
      'KR-T5': 'fail',
      'KR-G1': 'pass',
      'KR-G2': 'pass',
      'KR-G3': 'na',
      'KR-G4': 'na',
      'KR-G5': 'na',
      'KR-B1': 'fail',
      'KR-B2': 'na',
      'KR-B3': 'fail',
      'KR-B4': 'fail',
      'KR-Y1': 'fail',
      'KR-Y2': 'na',
      'KR-Y3': 'na',
      'KR-Y4': 'na',
      'KR-Y5': 'na',
      'KR-S1': 'fail',
      'KR-S2': 'na',
      'KR-S3': 'na',
      'KR-S4': 'na',
      'KR-I1': 'fail',
      'KR-I2': 'na',
      'KR-I3': 'fail',
      'KR-I4': 'fail',
      'KR-D1': 'na',
      'KR-D2': 'na',
      'KR-D3': 'na',
      'KR-D4': 'na',
    });
  });
});

describe('[BRM-KARNE] C · running', () => {
  it('KR-C1 passes on a heading about installing, with that heading as evidence', async () => {
    expect(result(await full(), 'KR-C1')).toEqual({
      id: 'KR-C1',
      weight: 3,
      state: 'pass',
      evidence: [{ path: 'README.md', line: 5, excerpt: 'Install' }],
    });
  });

  it('KR-C1 passes on a code block whose first line is a known command, on a Turkish heading, on a README.rst title', async () => {
    const block = await judged({ 'README.md': lines('# Shop', '', '```sh', '$ npm ci', '```') });
    expect(result(block, 'KR-C1').evidence).toEqual([{ path: 'README.md', line: 4, excerpt: '$ npm ci' }]);
    const turkish = await judged({ 'README.md': lines('# Araç', '', '## Çalıştırma', '', 'Önce kur.') });
    expect(result(turkish, 'KR-C1').evidence).toEqual([{ path: 'README.md', line: 3, excerpt: 'Çalıştırma' }]);
    const rst = await judged({ 'README.rst': lines('Shop', '====', '', 'Installing', '----------', '', 'Use pip.') });
    expect(result(rst, 'KR-C1').evidence).toEqual([{ path: 'README.rst', line: 4, excerpt: 'Installing' }]);
  });

  it('KR-C1 fails when no heading names running and no block starts with a command; "Rundown" is not "run"', async () => {
    const c = await judged({
      'README.md': lines('# Shop', '', '## Rundown', '', '## Yapılacaklar', '', '```', 'hello there', '```'),
    });
    expect(result(c, 'KR-C1')).toEqual({
      id: 'KR-C1',
      weight: 3,
      state: 'fail',
      evidence: [{ path: 'README.md', line: 1, excerpt: '' }],
    });
    expect(result(await empty(), 'KR-C1').evidence).toEqual([]);
  });

  it('KR-C2 passes when each manifest folder has a lock there or above it, or pinned requirements', async () => {
    expect(result(await full(), 'KR-C2')).toEqual({ id: 'KR-C2', weight: 2, state: 'pass', evidence: [] });
    const c = await judged({
      'package.json': '{ "name": "root", "private": true, "workspaces": ["packages/*"] }\n',
      'packages/web/package.json': '{ "name": "web" }\n',
      'pnpm-lock.yaml': "lockfileVersion: '9.0'\n",
      'api/requirements.txt': lines('flask==3.0.3', '# the mail client', 'requests==2.32.3'),
    });
    expect(stateOf(c, 'KR-C2')).toBe('pass');
  });

  it('KR-C2 fails on a manifest without a lock and on an unpinned requirement, with the count and the first path', async () => {
    const c = await judged({ 'package.json': '{ "name": "a" }\n', 'requirements.txt': lines('flask>=3.0') });
    expect(result(c, 'KR-C2')).toEqual({
      id: 'KR-C2',
      weight: 2,
      state: 'fail',
      evidence: [
        { path: 'package.json', line: 1, excerpt: '' },
        { path: 'requirements.txt', line: 1, excerpt: 'flask>=3.0' },
      ],
      params: { count: 2, path: 'package.json' },
    });
    // A requirements file with no requirement locks nothing.
    const bare = await judged({ 'requirements.txt': lines('# nothing yet') });
    expect(result(bare, 'KR-C2').params).toEqual({ count: 1, path: 'requirements.txt' });
  });

  it('KR-C2 does not apply without a manifest', async () => {
    expect(stateOf(await empty(), 'KR-C2')).toBe('na');
  });

  it('KR-C3 passes on a dev script, fails on a web project with none, does not apply to a script project', async () => {
    const c = await full();
    expect(result(c, 'KR-C3').state).toBe('pass');
    expect(places(result(c, 'KR-C3').evidence)).toEqual(['package.json:6']);
    expect(result(await judged(WEB()), 'KR-C3')).toEqual({ id: 'KR-C3', weight: 2, state: 'fail', evidence: [] });
    const tool = await judged({
      'package.json': '{ "name": "tool", "scripts": { "dev": "node tool.js" } }\n',
      'tool.js': "console.log('hi');\n",
    });
    expect(stateOf(tool, 'KR-C3')).toBe('na');
  });

  it('KR-C4 passes when an example file names every variable read, with the example file as evidence', async () => {
    expect(result(await full(), 'KR-C4')).toEqual({
      id: 'KR-C4',
      weight: 2,
      state: 'pass',
      evidence: [{ path: '.env.example', line: 1, excerpt: '' }],
    });
  });

  it('KR-C4 fails on each variable the example file leaves out, naming the first five', async () => {
    const files = { ...FULL(), '.env.example': lines('API_URL=') };
    const c = await judged(files, fullInputs());
    expect(result(c, 'KR-C4').params).toEqual({ count: 1, names: 'NODE_ENV' });
    expect(places(result(c, 'KR-C4').evidence)).toEqual(['src/server.ts:6']);
    const six = await judged({
      'app.py': lines(
        'import os',
        "A = os.environ['A_ONE']",
        "B = os.environ['B_TWO']",
        "C = os.environ['C_THREE']",
        "D = os.environ['D_FOUR']",
        "E = os.environ['E_FIVE']",
        "F = os.environ['F_SIX']",
      ),
    });
    expect(result(six, 'KR-C4').params).toEqual({ count: 6, names: 'A_ONE, B_TWO, C_THREE, D_FOUR, E_FIVE, …' });
    expect(places(result(six, 'KR-C4').evidence)).toEqual([
      'app.py:2',
      'app.py:3',
      'app.py:4',
      'app.py:5',
      'app.py:6',
      'app.py:7',
    ]);
  });

  it('KR-C4 does not apply when the code reads no variable', async () => {
    expect(stateOf(await empty(), 'KR-C4')).toBe('na');
  });

  it('KR-C5 passes on engines, .nvmrc or requires-python and fails without a pin', async () => {
    expect(result(await full(), 'KR-C5').evidence).toEqual([
      { path: 'package.json', line: 4, excerpt: '"engines": { "node": ">=20" },' },
    ]);
    expect(result(await judged({ '.nvmrc': '20\n' }), 'KR-C5').evidence).toEqual([
      { path: '.nvmrc', line: 1, excerpt: '' },
    ]);
    const py = await judged({ 'pyproject.toml': lines('[project]', 'name = "x"', 'requires-python = ">=3.11"') });
    expect(result(py, 'KR-C5').evidence).toEqual([
      { path: 'pyproject.toml', line: 3, excerpt: 'requires-python = ">=3.11"' },
    ]);
    const unpinned = { ...FULL(), 'package.json': FULL_PACKAGE.replace('  "engines": { "node": ">=20" },\n', '') };
    expect(result(await judged(unpinned), 'KR-C5')).toEqual({ id: 'KR-C5', weight: 1, state: 'fail', evidence: [] });
  });
});

describe('[BRM-KARNE] T · tests', () => {
  it('KR-T1 passes on a test suite and fails without one; KR-T2 counts test files of any language', async () => {
    const c = await full();
    expect(result(c, 'KR-T1').state).toBe('pass');
    expect(result(c, 'KR-T2')).toEqual({
      id: 'KR-T2',
      weight: 3,
      state: 'pass',
      evidence: [{ path: 'test/server.test.ts', line: 1, excerpt: '' }],
      params: { count: 1 },
    });
    const go = await judged({ 'main.go': 'package main\n', 'main_test.go': 'package main\n' });
    expect(stateOf(go, 'KR-T1')).toBe('fail');
    expect(result(go, 'KR-T2').params).toEqual({ count: 1 });
    const e = await empty();
    expect(result(e, 'KR-T1')).toEqual({ id: 'KR-T1', weight: 2, state: 'fail', evidence: [] });
    expect(result(e, 'KR-T2')).toEqual({ id: 'KR-T2', weight: 3, state: 'fail', evidence: [] });
  });

  it('KR-T1 passes on a pytest file', async () => {
    const c = await judged({
      'tests/test_app.py': lines('import pytest', '', '', 'def test_one():', '    assert 1 == 1'),
    });
    expect(stateOf(c, 'KR-T1')).toBe('pass');
    expect(result(c, 'KR-T2').params).toEqual({ count: 1 });
  });

  it('KR-T3 needs the last run in the newest session and passing; without a session it does not apply', async () => {
    const map = await fullMap();
    const run = (sessionId: string, ok: boolean) => ({ sessionId, at: 2, ok });
    expect(stateOf(card(map, { latestSessionId: 's2', lastRun: run('s2', true) }), 'KR-T3')).toBe('pass');
    expect(stateOf(card(map, { latestSessionId: 's2', lastRun: run('s1', true) }), 'KR-T3')).toBe('fail');
    expect(stateOf(card(map, { latestSessionId: 's2', lastRun: run('s2', false) }), 'KR-T3')).toBe('fail');
    expect(stateOf(card(map, { latestSessionId: 's2' }), 'KR-T3')).toBe('fail');
    expect(stateOf(card(map, { lastRun: run('s2', true) }), 'KR-T3')).toBe('na');
  });

  it('KR-T4 passes when a test reaches half of the endpoints, fails below half, does not apply without endpoints', async () => {
    const router = (name: string) =>
      lines(
        "import { Router } from 'express';",
        '',
        `export const ${name} = Router();`,
        `${name}.get('/${name}', (req, res) => res.send('${name}'));`,
      );
    expect(result(await full(), 'KR-T4')).toEqual({
      id: 'KR-T4',
      weight: 2,
      state: 'pass',
      evidence: [],
      params: { tested: 1, total: 1 },
    });
    const half = await judged({ ...FULL(), 'src/admin.ts': router('admin') });
    expect(result(half, 'KR-T4').params).toEqual({ tested: 1, total: 2 });
    expect(result(half, 'KR-T4').state).toBe('pass');
    const less = await judged({ ...FULL(), 'src/admin.ts': router('admin'), 'src/cart.ts': router('cart') });
    expect(result(less, 'KR-T4').state).toBe('fail');
    expect(result(less, 'KR-T4').params).toEqual({ tested: 1, total: 3 });
    expect(places(result(less, 'KR-T4').evidence)).toEqual(['src/admin.ts:4', 'src/cart.ts:4']);
    expect(stateOf(await empty(), 'KR-T4')).toBe('na');
  });

  it('KR-T5 passes on --coverage in a script, a coverage library, a test config or a .coveragerc; fails otherwise', async () => {
    expect(result(await full(), 'KR-T5').evidence).toEqual([
      { path: 'package.json', line: 8, excerpt: '"test": "vitest run --coverage"' },
    ]);
    expect(places(result(await judged({ 'requirements.txt': 'pytest-cov==6.0.0\n' }), 'KR-T5').evidence)).toEqual([
      'requirements.txt:1',
    ]);
    const config = await judged({
      'vitest.config.ts': lines(
        "import { defineConfig } from 'vitest/config';",
        "export default defineConfig({ test: { coverage: { provider: 'v8' } } });",
      ),
    });
    expect(places(result(config, 'KR-T5').evidence)).toEqual(['vitest.config.ts:2']);
    expect(places(result(await judged({ '.coveragerc': '[run]\n' }), 'KR-T5').evidence)).toEqual(['.coveragerc:1']);
    const toml = await judged({
      'pyproject.toml': lines('[project]', 'name = "x"', '', '[tool.coverage.run]', 'branch = true'),
    });
    expect(places(result(toml, 'KR-T5').evidence)).toEqual(['pyproject.toml:4']);
    const plain = { ...FULL(), 'package.json': FULL_PACKAGE.replace('vitest run --coverage', 'vitest run') };
    expect(result(await judged(plain), 'KR-T5')).toEqual({ id: 'KR-T5', weight: 1, state: 'fail', evidence: [] });
  });
});

describe('[BRM-KARNE] G · security, from the findings the engine keeps', () => {
  it('KR-G1 counts open critical risks only: a dismissed or resolved one, a high one or a safeguard does not', async () => {
    const map = await emptyMap();
    const first = finding('G-01', 'risk', 'critical');
    const second = finding('G-07', 'risk', 'critical');
    expect(result(card(map, { findings: [first, second] }), 'KR-G1')).toEqual({
      id: 'KR-G1',
      weight: 5,
      state: 'fail',
      evidence: [...first.evidence, ...second.evidence],
      params: { count: 2 },
    });
    const quiet = [
      finding('G-01', 'risk', 'critical', 'dismissed'),
      finding('G-01', 'risk', 'critical', 'resolved'),
      finding('G-04', 'risk', 'high'),
      finding('G-12', 'safeguard', 'critical'),
    ];
    expect(result(card(map, { findings: quiet }), 'KR-G1')).toEqual({
      id: 'KR-G1',
      weight: 5,
      state: 'pass',
      evidence: [],
    });
  });

  it('KR-G2 counts open high risks only', async () => {
    const map = await emptyMap();
    const high = finding('G-04', 'risk', 'high');
    expect(result(card(map, { findings: [high, finding('G-01', 'risk', 'critical')] }), 'KR-G2')).toEqual({
      id: 'KR-G2',
      weight: 3,
      state: 'fail',
      evidence: high.evidence,
      params: { count: 1 },
    });
    expect(stateOf(card(map, { findings: [finding('G-04', 'risk', 'high', 'dismissed')] }), 'KR-G2')).toBe('pass');
  });

  it('KR-G3 passes with no tracked sensitive file and .env ignored, fails otherwise, does not apply without git', async () => {
    const map = await fullMap();
    expect(result(card(map, { git: GIT }), 'KR-G3')).toEqual({
      id: 'KR-G3',
      weight: 1,
      state: 'pass',
      evidence: [{ path: '.gitignore', line: 1, excerpt: '' }],
    });
    const tracked = finding('G-02', 'risk', 'high');
    expect(result(card(map, { git: GIT, findings: [tracked] }), 'KR-G3')).toEqual({
      id: 'KR-G3',
      weight: 1,
      state: 'fail',
      evidence: tracked.evidence,
    });
    const open = await judged({ ...FULL(), '.gitignore': lines('node_modules/') }, { git: GIT });
    expect(result(open, 'KR-G3')).toEqual({ id: 'KR-G3', weight: 1, state: 'fail', evidence: [] });
    expect(stateOf(card(map), 'KR-G3')).toBe('na');
  });

  it("KR-G4 passes on G-03's open safeguard, fails without it, does not apply when no variable is read", async () => {
    const map = await fullMap();
    const safeguard = finding('G-03', 'safeguard', 'low');
    expect(result(card(map, { findings: [safeguard] }), 'KR-G4')).toEqual({
      id: 'KR-G4',
      weight: 1,
      state: 'pass',
      evidence: safeguard.evidence,
    });
    const risk = finding('G-03', 'risk', 'low');
    expect(result(card(map, { findings: [risk] }), 'KR-G4')).toEqual({
      id: 'KR-G4',
      weight: 1,
      state: 'fail',
      evidence: risk.evidence,
    });
    expect(result(card(map), 'KR-G4')).toEqual({ id: 'KR-G4', weight: 1, state: 'fail', evidence: [] });
    expect(stateOf(card(await emptyMap(), { findings: [safeguard] }), 'KR-G4')).toBe('na');
  });

  it('KR-G5 is judged on the G-06 findings not resolved: open risks fail it, a dismissed one does not', async () => {
    const map = await emptyMap();
    expect(stateOf(card(map), 'KR-G5')).toBe('na');
    expect(stateOf(card(map, { findings: [finding('G-06', 'risk', 'high', 'resolved')] }), 'KR-G5')).toBe('na');
    const rls = finding('G-06', 'safeguard', 'low');
    expect(result(card(map, { findings: [rls] }), 'KR-G5')).toEqual({
      id: 'KR-G5',
      weight: 1,
      state: 'pass',
      evidence: rls.evidence,
    });
    expect(result(card(map, { findings: [finding('G-06', 'risk', 'high', 'dismissed')] }), 'KR-G5')).toEqual({
      id: 'KR-G5',
      weight: 1,
      state: 'pass',
      evidence: [],
    });
    const off = finding('G-06', 'risk', 'high');
    expect(result(card(map, { findings: [off, rls] }), 'KR-G5')).toEqual({
      id: 'KR-G5',
      weight: 1,
      state: 'fail',
      evidence: off.evidence,
      params: { count: 1 },
    });
  });
});

describe('[BRM-KARNE] B · documentation', () => {
  it('KR-B1 passes on a long first paragraph or a purpose heading', async () => {
    expect(result(await full(), 'KR-B1').evidence).toEqual([
      {
        path: 'README.md',
        line: 3,
        excerpt: 'A small shop service that keeps the orders of a market and mails the buyer once one is paid.',
      },
    ]);
    const about = await judged({ 'README.md': lines('# Shop', '', '## About', '', 'Short.') });
    expect(result(about, 'KR-B1').evidence).toEqual([{ path: 'README.md', line: 3, excerpt: 'About' }]);
    const tr = await judged({ 'README.md': lines('# Dükkân', '', '## Genel bakış') });
    expect(result(tr, 'KR-B1').evidence).toEqual([{ path: 'README.md', line: 3, excerpt: 'Genel bakış' }]);
  });

  it('KR-B1 fails on badges and a short line, on a paragraph past line 30, and without a README', async () => {
    const badges = await judged({
      'README.md': lines(
        '# Shop',
        '',
        '[![build](https://example.org/b.svg)](https://example.org)',
        '',
        'Short words here.',
      ),
    });
    expect(result(badges, 'KR-B1')).toEqual({
      id: 'KR-B1',
      weight: 2,
      state: 'fail',
      evidence: [{ path: 'README.md', line: 1, excerpt: '' }],
    });
    const late = await judged({
      'README.md': `# Shop\n${'\n'.repeat(30)}A long paragraph that says what the shop does for the people who use it.\n`,
    });
    expect(stateOf(late, 'KR-B1')).toBe('fail');
    expect(result(await empty(), 'KR-B1').evidence).toEqual([]);
  });

  it('KR-B2 passes when each variable is in an example file or the README, fails on the others, skips code that reads none', async () => {
    expect(result(await full(), 'KR-B2')).toEqual({ id: 'KR-B2', weight: 1, state: 'pass', evidence: [] });
    const mailer = await judged({
      'app.py': lines('import os', "HOST = os.environ['MAIL_HOST']"),
      'README.md': lines('# Mailer', '', 'Set MAIL_HOST to the mail server.'),
    });
    expect(stateOf(mailer, 'KR-B2')).toBe('pass');
    expect(result(mailer, 'KR-C4').params).toEqual({ count: 1, names: 'MAIL_HOST' });
    const silent = await judged({
      ...FULL(),
      'README.md': FULL_README.replace('It reads API_URL and NODE_ENV.\n', ''),
      '.env.example': lines('API_URL='),
    });
    expect(result(silent, 'KR-B2').params).toEqual({ count: 1, names: 'NODE_ENV' });
    expect(places(result(silent, 'KR-B2').evidence)).toEqual(['src/server.ts:6']);
    expect(stateOf(await empty(), 'KR-B2')).toBe('na');
  });

  it('KR-B3 passes on a structure heading, a drawn tree or an architecture file; "Yapılacaklar" is no structure', async () => {
    expect(result(await full(), 'KR-B3').evidence).toEqual([
      { path: 'README.md', line: 11, excerpt: 'Project structure' },
    ]);
    const tree = await judged({ 'README.md': lines('# Shop', '', '```', '└── app.py', '```') });
    expect(result(tree, 'KR-B3').evidence).toEqual([{ path: 'README.md', line: 4, excerpt: '└── app.py' }]);
    const tr = await judged({ 'README.md': lines('# Dükkân', '', '## Proje yapısı') });
    expect(result(tr, 'KR-B3').evidence).toEqual([{ path: 'README.md', line: 3, excerpt: 'Proje yapısı' }]);
    expect(result(await judged({ 'ARCHITECTURE.md': '# How\n' }), 'KR-B3').evidence).toEqual([
      { path: 'ARCHITECTURE.md', line: 1, excerpt: '' },
    ]);
    expect(stateOf(await judged({ 'docs/architecture-notes.md': '# How\n' }), 'KR-B3')).toBe('pass');
    const todo = await judged({ 'README.md': lines('# Shop', '', '## Yapılacaklar', '', '- more') });
    expect(result(todo, 'KR-B3')).toEqual({ id: 'KR-B3', weight: 1, state: 'fail', evidence: [] });
  });

  it('KR-B4 passes on an instruction file at the root or in the folders named, with its path', async () => {
    expect(result(await full(), 'KR-B4')).toEqual({
      id: 'KR-B4',
      weight: 2,
      state: 'pass',
      evidence: [{ path: 'AGENTS.md', line: 1, excerpt: '' }],
      params: { path: 'AGENTS.md' },
    });
    for (const rel of ['GEMINI.md', '.cursorrules', '.github/copilot-instructions.md', '.cursor/rules/style.mdc']) {
      expect(result(await judged({ [rel]: 'Be brief.\n' }), 'KR-B4').params).toEqual({ path: rel });
    }
    expect(result(await judged({ 'docs/AGENTS.md': '# Rules\n' }), 'KR-B4')).toEqual({
      id: 'KR-B4',
      weight: 2,
      state: 'fail',
      evidence: [],
    });
  });
});

describe('[BRM-KARNE] Y · structure', () => {
  it('KR-Y1 needs a formatter and a linter: Biome or Ruff count as both, Prettier alone is half', async () => {
    expect(result(await full(), 'KR-Y1').state).toBe('pass');
    expect(places(result(await full(), 'KR-Y1').evidence)).toEqual(['package.json:11']);
    expect(result(await judged({ 'ruff.toml': 'line-length = 100\n' }), 'KR-Y1').evidence).toEqual([
      { path: 'ruff.toml', line: 1, excerpt: '' },
    ]);
    const pair = await judged({ '.prettierrc': '{}\n', 'eslint.config.js': 'export default [];\n' });
    expect(stateOf(pair, 'KR-Y1')).toBe('pass');
    const toml = await judged({
      'pyproject.toml': lines('[tool.black]', 'line-length = 100', '', '[tool.pylint.main]', 'jobs = 1'),
    });
    expect(places(result(toml, 'KR-Y1').evidence)).toEqual(['pyproject.toml:1', 'pyproject.toml:4']);
    expect(result(await judged({ '.prettierrc': '{}\n' }), 'KR-Y1')).toEqual({
      id: 'KR-Y1',
      weight: 2,
      state: 'fail',
      evidence: [{ path: '.prettierrc', line: 1, excerpt: '' }],
    });
  });

  it('KR-Y2 passes on a strict tsconfig, one it extends, checkJs, or a mypy setup; fails on a folder left out', async () => {
    expect(result(await full(), 'KR-Y2').evidence).toEqual([
      { path: 'tsconfig.json', line: 1, excerpt: '"strict": true' },
    ]);
    const extended = await judged({
      'tsconfig.json': '{ "extends": "./tsconfig.base.json" }\n',
      'tsconfig.base.json': lines('{', '  "compilerOptions": {', '    "strict": true', '  }', '}'),
      'index.ts': 'export const a = 1;\n',
    });
    expect(result(extended, 'KR-Y2').evidence).toEqual([
      { path: 'tsconfig.base.json', line: 3, excerpt: '"strict": true' },
    ]);
    const checkJs = await judged({
      'jsconfig.json': '{ "compilerOptions": { "checkJs": true } }\n',
      'index.js': 'export const a = 1;\n',
    });
    expect(stateOf(checkJs, 'KR-Y2')).toBe('pass');
    const loose = await judged({ ...FULL(), 'tsconfig.json': '{ "compilerOptions": { "strict": false } }\n' });
    expect(result(loose, 'KR-Y2')).toEqual({
      id: 'KR-Y2',
      weight: 2,
      state: 'fail',
      evidence: [{ path: 'tsconfig.json', line: 1, excerpt: '' }],
    });
    const mono = await judged({
      'package.json': '{ "name": "root", "private": true }\n',
      'packages/a/package.json': '{ "name": "a" }\n',
      'packages/a/tsconfig.json': '{ "compilerOptions": { "strict": true } }\n',
      'packages/a/index.ts': 'export const a = 1;\n',
      'packages/b/package.json': '{ "name": "b" }\n',
      'packages/b/index.ts': 'export const b = 1;\n',
    });
    expect(result(mono, 'KR-Y2')).toEqual({
      id: 'KR-Y2',
      weight: 2,
      state: 'fail',
      evidence: [
        { path: 'packages/b/package.json', line: 1, excerpt: '' },
        { path: 'packages/a/tsconfig.json', line: 1, excerpt: '"strict": true' },
      ],
    });
  });

  it('KR-Y2 for Python: a mypy file, a [tool.mypy] section or mypy among the dependencies; not applicable without JS or Python', async () => {
    const app = { 'app.py': 'print(1)\n' };
    expect(result(await judged(app), 'KR-Y2')).toEqual({ id: 'KR-Y2', weight: 2, state: 'fail', evidence: [] });
    expect(result(await judged({ ...app, 'mypy.ini': '[mypy]\n' }), 'KR-Y2').evidence).toEqual([
      { path: 'mypy.ini', line: 1, excerpt: '' },
    ]);
    const toml = await judged({
      ...app,
      'pyproject.toml': lines('[project]', 'name = "x"', '[tool.mypy]', 'strict = true'),
    });
    expect(result(toml, 'KR-Y2').evidence).toEqual([{ path: 'pyproject.toml', line: 3, excerpt: '[tool.mypy]' }]);
    expect(stateOf(await judged({ ...app, 'requirements.txt': 'mypy==1.13.0\n' }), 'KR-Y2')).toBe('pass');
    expect(stateOf(await empty(), 'KR-Y2')).toBe('na');
  });

  it('KR-Y3 fails on an import cycle, passes without one, does not apply without imports between files', async () => {
    expect(result(await full(), 'KR-Y3')).toEqual({ id: 'KR-Y3', weight: 1, state: 'pass', evidence: [] });
    const ring = await judged({
      'src/a.ts': lines("import { b } from './b.ts';", 'export const a = () => b();'),
      'src/b.ts': lines("import { a } from './a.ts';", 'export const b = () => a;'),
    });
    expect(result(ring, 'KR-Y3').state).toBe('fail');
    expect(result(ring, 'KR-Y3').params).toEqual({ count: 1 });
    expect(places(result(ring, 'KR-Y3').evidence)).toEqual(['src/a.ts:1']);
    const alone = await judged({ 'tool.py': lines('import os', 'print(os.getcwd())') });
    expect(stateOf(alone, 'KR-Y3')).toBe('na');
    expect(stateOf(alone, 'KR-Y5')).toBe('na');
  });

  it('KR-Y4 allows one file over 500 lines per twenty source files', async () => {
    const body = (n: number) => 'x = 1\n'.repeat(n);
    expect(result(await full(), 'KR-Y4')).toEqual({
      id: 'KR-Y4',
      weight: 1,
      state: 'pass',
      evidence: [],
      params: { count: 0, limit: 0, total: 3 },
    });
    expect(result(await judged({ 'long.py': body(500), 'short.py': body(1) }), 'KR-Y4').params).toEqual({
      count: 0,
      limit: 0,
      total: 2,
    });
    expect(result(await judged({ 'long.py': body(501), 'short.py': body(1) }), 'KR-Y4')).toEqual({
      id: 'KR-Y4',
      weight: 1,
      state: 'fail',
      evidence: [{ path: 'long.py', line: 1, excerpt: '' }],
      params: { count: 1, limit: 0, total: 2 },
    });
    const twenty: Files = { 'long.py': body(600) };
    for (let i = 1; i <= 19; i++) twenty[`m${i}.py`] = body(1);
    const c = await judged(twenty);
    expect(result(c, 'KR-Y4').state).toBe('pass');
    expect(result(c, 'KR-Y4').params).toEqual({ count: 1, limit: 1, total: 20 });
    expect(stateOf(await empty(), 'KR-Y4')).toBe('na');
  });

  it('KR-Y5 fails on an import that resolves to nothing, with the count', async () => {
    expect(result(await full(), 'KR-Y5')).toEqual({ id: 'KR-Y5', weight: 1, state: 'pass', evidence: [] });
    const lost = await judged({ 'src/a.ts': lines("import { x } from './missing.ts';", 'export const y = x;') });
    expect(result(lost, 'KR-Y5')).toEqual({
      id: 'KR-Y5',
      weight: 1,
      state: 'fail',
      evidence: [],
      params: { count: 1 },
    });
  });
});

describe('[BRM-KARNE] S · version control', () => {
  it('KR-S1 passes with git and fails without', async () => {
    const map = await emptyMap();
    expect(stateOf(card(map, { git: { commits: [] } }), 'KR-S1')).toBe('pass');
    expect(result(card(map), 'KR-S1')).toEqual({ id: 'KR-S1', weight: 3, state: 'fail', evidence: [] });
  });

  it('KR-S2 asks the root .gitignore for node_modules when there is JS, __pycache__ and a venv when there is Python', async () => {
    expect(result(await full(), 'KR-S2')).toEqual({
      id: 'KR-S2',
      weight: 2,
      state: 'pass',
      evidence: [{ path: '.gitignore', line: 1, excerpt: '' }],
    });
    const app = { 'app.py': 'print(1)\n' };
    expect(
      stateOf(await judged({ ...app, '.gitignore': lines('.venv/', '__pycache__/') }, { git: GIT }), 'KR-S2'),
    ).toBe('pass');
    expect(stateOf(await judged({ ...app, '.gitignore': lines('venv', '__pycache__') }, { git: GIT }), 'KR-S2')).toBe(
      'pass',
    );
    expect(result(await judged({ ...app, '.gitignore': lines('node_modules/') }, { git: GIT }), 'KR-S2')).toEqual({
      id: 'KR-S2',
      weight: 2,
      state: 'fail',
      evidence: [{ path: '.gitignore', line: 1, excerpt: '' }],
    });
    const js = await judged({ ...WEB(), '.gitignore': lines('__pycache__/') }, { git: GIT });
    expect(stateOf(js, 'KR-S2')).toBe('fail');
    const none = await judged(without(FULL(), '.gitignore'), { git: GIT });
    expect(result(none, 'KR-S2')).toEqual({ id: 'KR-S2', weight: 2, state: 'fail', evidence: [] });
    expect(stateOf(card(await fullMap()), 'KR-S2')).toBe('na');
  });

  it('KR-S3 counts changes left over a day; it does not apply without git, a commit or the count', async () => {
    const map = await emptyMap();
    const commits = GIT.commits;
    expect(result(card(map, { git: { commits, staleChanges: 0 } }), 'KR-S3').state).toBe('pass');
    expect(result(card(map, { git: { commits, staleChanges: 3 } }), 'KR-S3')).toEqual({
      id: 'KR-S3',
      weight: 1,
      state: 'fail',
      evidence: [],
      params: { count: 3 },
    });
    expect(stateOf(card(map, { git: { commits } }), 'KR-S3')).toBe('na');
    expect(stateOf(card(map, { git: { commits: [], staleChanges: 2 } }), 'KR-S3')).toBe('na');
    expect(stateOf(card(map), 'KR-S3')).toBe('na');
  });

  it('KR-S4 fails on an empty or one-word subject among the last 20 commits', async () => {
    const map = await emptyMap();
    const subjects = (...s: string[]) => ({ git: { commits: s.map((subject, i) => ({ at: 100 - i, subject })) } });
    expect(result(card(map, subjects('Add the cart page', 'fix', '', 'wip stuff', ' tidy\t')), 'KR-S4')).toEqual({
      id: 'KR-S4',
      weight: 1,
      state: 'fail',
      evidence: [],
      params: { count: 3 },
    });
    const old = [...Array.from({ length: 20 }, (_, i) => `Add page number ${i}`), 'x'];
    expect(stateOf(card(map, subjects(...old)), 'KR-S4')).toBe('pass');
    expect(stateOf(card(map, { git: { commits: [] } }), 'KR-S4')).toBe('na');
  });
});

describe('[BRM-KARNE] I · traceability', () => {
  it('KR-I1 passes with a plan; KR-I2 needs a step moved in the newest session', async () => {
    const map = await emptyMap();
    expect(stateOf(card(map, { plan: { changedInLatestSession: false } }), 'KR-I1')).toBe('pass');
    expect(result(card(map), 'KR-I1')).toEqual({ id: 'KR-I1', weight: 3, state: 'fail', evidence: [] });
    const moved = (changed: boolean) => ({ plan: { changedInLatestSession: changed }, latestSessionId: 's1' });
    expect(stateOf(card(map, moved(true)), 'KR-I2')).toBe('pass');
    expect(stateOf(card(map, moved(false)), 'KR-I2')).toBe('fail');
    expect(stateOf(card(map, { plan: { changedInLatestSession: true } }), 'KR-I2')).toBe('na');
    expect(stateOf(card(map, { latestSessionId: 's1' }), 'KR-I2')).toBe('na');
  });

  it('KR-I3 passes on the begin marker in a root instruction file only', async () => {
    expect(result(await full(), 'KR-I3')).toEqual({
      id: 'KR-I3',
      weight: 1,
      state: 'pass',
      evidence: [{ path: 'AGENTS.md', line: 3, excerpt: CONTRACT_MARKER }],
    });
    expect(result(await judged({ 'CLAUDE.md': `${CONTRACT_MARKER}\n` }), 'KR-I3').evidence).toEqual([
      { path: 'CLAUDE.md', line: 1, excerpt: CONTRACT_MARKER },
    ]);
    const elsewhere = await judged({
      'AGENTS.md': '# Rules\n',
      'docs/AGENTS.md': `${CONTRACT_MARKER}\n`,
      'README.md': `# Shop\n\n${CONTRACT_MARKER}\n`,
    });
    expect(result(elsewhere, 'KR-I3')).toEqual({ id: 'KR-I3', weight: 1, state: 'fail', evidence: [] });
  });

  it('KR-I4 passes on a root change log or a .md in a decision folder', async () => {
    expect(result(await full(), 'KR-I4').evidence).toEqual([{ path: 'CHANGELOG.md', line: 1, excerpt: '' }]);
    expect(stateOf(await judged({ 'HISTORY.rst': 'History\n' }), 'KR-I4')).toBe('pass');
    expect(result(await judged({ 'docs/kararlar/0001-ilk.md': '# İlk\n' }), 'KR-I4').evidence).toEqual([
      { path: 'docs/kararlar/0001-ilk.md', line: 1, excerpt: '' },
    ]);
    expect(stateOf(await judged({ 'docs/adr/0001.txt': 'one\n', 'notes/CHANGELOG.md': '# x\n' }), 'KR-I4')).toBe(
      'fail',
    );
  });
});

describe('[BRM-KARNE] D · deployment', () => {
  it('KR-D1 passes on a build script, a Dockerfile or a [build-system]; fails on a web project with none', async () => {
    expect(places(result(await full(), 'KR-D1').evidence)).toEqual(['package.json:7', 'Dockerfile:1']);
    expect(stateOf(await judged({ ...WEB(), Dockerfile: 'FROM node:20\n' }), 'KR-D1')).toBe('pass');
    const py = await judged({
      'requirements.txt': 'flask==3.0.3\n',
      'pyproject.toml': lines('[build-system]', 'requires = ["hatchling"]'),
    });
    expect(result(py, 'KR-D1').evidence).toEqual([{ path: 'pyproject.toml', line: 1, excerpt: '[build-system]' }]);
    expect(result(await judged(WEB()), 'KR-D1')).toEqual({ id: 'KR-D1', weight: 2, state: 'fail', evidence: [] });
  });

  it('KR-D2 passes on a container or hosting stack; KR-D3 on a CI stack', async () => {
    const c = await full();
    expect(places(result(c, 'KR-D2').evidence)).toEqual(['Dockerfile:1']);
    expect(places(result(c, 'KR-D3').evidence)).toEqual(['.github/workflows/ci.yml:1']);
    expect(stateOf(await judged({ ...WEB(), 'vercel.json': '{}\n' }), 'KR-D2')).toBe('pass');
    expect(stateOf(await judged({ ...WEB(), '.gitlab-ci.yml': 'test:\n  script: npm test\n' }), 'KR-D3')).toBe('pass');
    const web = await judged(WEB());
    expect(result(web, 'KR-D2')).toEqual({ id: 'KR-D2', weight: 2, state: 'fail', evidence: [] });
    expect(result(web, 'KR-D3')).toEqual({ id: 'KR-D3', weight: 2, state: 'fail', evidence: [] });
  });

  it('KR-D4 passes on a variable that names the environment or a file per environment, named only', async () => {
    expect(places(result(await full(), 'KR-D4').evidence)).toEqual(['src/server.ts:6']);
    expect(result(await judged({ ...WEB(), '.env.production': 'SECRET=1\n' }), 'KR-D4').evidence).toEqual([
      { path: '.env.production', line: 1, excerpt: '' },
    ]);
    expect(stateOf(await judged({ ...WEB(), 'config/production.json': '{}\n' }), 'KR-D4')).toBe('pass');
    const reads = await judged({
      ...WEB(),
      'server.js': lines("import express from 'express';", 'const url = process.env.API_URL;', 'express();'),
    });
    expect(result(reads, 'KR-D4')).toEqual({ id: 'KR-D4', weight: 1, state: 'fail', evidence: [] });
  });

  it('a script project (no endpoint, page or web framework) skips the whole category and KR-C3', async () => {
    const c = await judged({
      'tool.py': lines('import os', "MODE = os.environ['APP_ENV']"),
      Dockerfile: 'FROM python:3.12\n',
      '.github/workflows/ci.yml': lines('on: push', 'jobs:', '  t:', '    runs-on: ubuntu-latest'),
      'requirements.txt': 'pytest==8.3.3\n',
    });
    const d = c.categories.find((x) => x.id === 'D');
    expect(d?.criteria.map((x) => x.state)).toEqual(['na', 'na', 'na', 'na']);
    expect(d?.score).toBeNull();
    expect(stateOf(c, 'KR-C3')).toBe('na');
  });
});
