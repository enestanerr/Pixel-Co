// `pnpm gate <phase>` — runs the checks and every test group opened up to the phase,
// fails when a group named in the gate has no tests, and writes the automatic part
// of raporlar/kapi-<phase>.md (docs/19 §2 and §8). The agent completes the rest.
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  acceptanceReport,
  expand,
  judge,
  KNOWN_LIMITS,
  openFindings,
  securityLimits,
  traceRows,
} from './acceptance.ts';
import { runChecks, type StepResult } from './checks.ts';
import { type CoverageRow, coverageLines, runCoverage } from './coverage.ts';
import { buildWeb, DESKTOP_SPEC, installPacked, runPlaywright } from './e2e.ts';
import { isLiveGroup, isPhase, openedGroups, type Phase, requiredGroups } from './groups.ts';
import { findTests, root, runBin, type TestFile } from './lib.ts';
import { gateEnv, metricLines } from './metrics.ts';

interface Counts {
  passed: number;
  failed: number;
  skipped: number;
}

interface FileOutcome extends Counts {
  failures: string[];
  /** Counts per `[GROUP]` label of the outer describe; '' for a test without a label. */
  byLabel: Map<string, Counts>;
  loadFailed: boolean;
}

const LABEL = /^\[([A-Z0-9]+(?:-[A-Z0-9]+)*)\]/;

interface GroupRow {
  group: string;
  files: number;
  tests: number;
  passed: number;
  failed: number;
  skipped: number;
  note: string;
}

const AUTO_START = '<!-- gate:auto:start -->';
const AUTO_END = '<!-- gate:auto:end -->';

function rel(abs: string): string {
  return path.relative(root, abs).split(path.sep).join('/');
}

interface VitestJson {
  testResults?: Array<{
    name: string;
    status?: string;
    message?: string;
    assertionResults?: Array<{
      status: string;
      fullName?: string;
      title?: string;
      ancestorTitles?: string[];
      failureMessages?: string[];
    }>;
  }>;
}

function runVitest(files: readonly string[], tmp: string): { step: StepResult; outcomes: Map<string, FileOutcome> } {
  const out = path.join(tmp, 'vitest.json');
  const res = runBin('vitest', ['run', '--reporter=dot', '--reporter=json', `--outputFile.json=${out}`, ...files], {
    quiet: true,
    env: gateEnv(process.env, path.join(tmp, 'metrics.jsonl')),
  });
  const outcomes = new Map<string, FileOutcome>();
  if (existsSync(out)) {
    const json = JSON.parse(readFileSync(out, 'utf8')) as VitestJson;
    for (const suite of json.testResults ?? []) {
      const o: FileOutcome = { passed: 0, failed: 0, skipped: 0, failures: [], byLabel: new Map(), loadFailed: false };
      for (const a of suite.assertionResults ?? []) {
        const label = LABEL.exec(a.ancestorTitles?.[0] ?? a.fullName ?? '')?.[1] ?? '';
        const c = o.byLabel.get(label) ?? { passed: 0, failed: 0, skipped: 0 };
        o.byLabel.set(label, c);
        if (a.status === 'passed') {
          o.passed++;
          c.passed++;
        } else if (a.status === 'failed') {
          o.failed++;
          c.failed++;
          o.failures.push(a.fullName ?? a.title ?? '?');
        } else {
          o.skipped++;
          c.skipped++;
        }
      }
      if ((suite.assertionResults ?? []).length === 0 && suite.status === 'failed') {
        o.failed++;
        o.loadFailed = true;
        o.failures.push(`suite failed to load: ${(suite.message ?? '').split('\n')[0]}`);
      }
      outcomes.set(rel(suite.name), o);
    }
  }
  return {
    step: {
      name: `vitest (${files.length} files)`,
      ok: res.status === 0,
      ms: res.ms,
      output: `${res.stdout}${res.stderr}`,
    },
    outcomes,
  };
}

interface PlaywrightSuite {
  title: string;
  file?: string;
  specs?: Array<{ title: string; tests?: Array<{ results?: Array<{ status?: string }> }> }>;
  suites?: PlaywrightSuite[];
}

interface PlaywrightJson {
  suites?: PlaywrightSuite[];
  errors?: Array<{ message?: string }>;
}

/**
 * The commit the gate ran on and how many files differ from it (T11, A3 audit). The reports
 * folder is left out: the gate writes its report there itself.
 */
function treeState(): { head: string; dirty: number } {
  const git = (args: string[]) => spawnSync('git', args, { cwd: root, encoding: 'utf8' });
  const head = git(['rev-parse', '--short', 'HEAD']).stdout?.trim() || '?';
  const dirty = (git(['status', '--porcelain', '--untracked-files=all']).stdout ?? '')
    .split('\n')
    .filter((l) => l.trim() !== '' && !l.slice(3).startsWith('raporlar/')).length;
  return { head, dirty };
}

/**
 * The browser tests (docs/19 §1): the workshop is built, then Playwright runs the given files. The
 * desktop app's tests need the app: it is built first and named to them (A13).
 */
async function runBrowser(
  files: readonly string[],
  tmp: string,
): Promise<{ step: StepResult; outcomes: Map<string, FileOutcome> }> {
  const outcomes = new Map<string, FileOutcome>();
  const build = buildWeb(true);
  if (build.status !== 0) {
    return { step: { name: 'web build', ok: false, ms: 0, output: build.output }, outcomes };
  }
  const more: NodeJS.ProcessEnv = {};
  if (files.some((f) => DESKTOP_SPEC.test(f))) {
    // In a child process: electron-builder would set this process's exit code (tools/desktop.ts).
    const { buildDesktopApart, DESKTOP_EXE } = await import('./desktop.ts');
    const app = buildDesktopApart();
    if (app.status !== 0) {
      const output = `${app.stdout}${app.stderr}`;
      return { step: { name: 'desktop app build', ok: false, ms: app.ms, output }, outcomes };
    }
    more.E2E_DESKTOP = DESKTOP_EXE;
  }
  // Timing tests run after the others, alone and on one worker (T3, A3 audit): a second browser
  // at work beside them would make their numbers say something about the machine, not the page.
  const timed = files.filter((f) => /perf\.spec\.ts$/.test(f));
  const batches: Array<[readonly string[], string[]]> = [
    [files.filter((f) => !timed.includes(f)), []],
    [timed, ['--workers=1']],
  ];
  const steps: StepResult[] = [];
  for (const [i, [batch, extra]] of batches.entries()) {
    if (batch.length === 0) continue;
    steps.push(runBrowserBatch(batch, extra, path.join(tmp, `playwright-${i}.json`), tmp, outcomes, more));
  }
  return {
    step: {
      name: `playwright (${files.length} files)`,
      ok: steps.every((s) => s.ok),
      ms: steps.reduce((sum, s) => sum + s.ms, 0),
      output: steps.map((s) => s.output).join(''),
    },
    outcomes,
  };
}

/**
 * A13 (PLAN §3 A13 gate): the browser tests again, every engine started from the published package
 * installed into an empty folder with no network. The timing tests stay with the source run: they
 * measure the page, which is the same build. A failure here fails the gate as a step.
 */
async function runPackedBrowser(files: readonly string[], tmp: string): Promise<StepResult> {
  const started = performance.now();
  let installed: { cli: string; folder: string };
  try {
    installed = await installPacked();
  } catch (e) {
    return { name: 'package install', ok: false, ms: 0, output: e instanceof Error ? e.message : String(e) };
  }
  try {
    const outcomes = new Map<string, FileOutcome>();
    // The desktop app carries this package; its own tests ran with the source run.
    const batch = files.filter((f) => !/perf\.spec\.ts$/.test(f) && !DESKTOP_SPEC.test(f));
    const step = runBrowserBatch(batch, [], path.join(tmp, 'playwright-packed.json'), tmp, outcomes, {
      E2E_CLI: installed.cli,
    });
    const passed = [...outcomes.values()].reduce((n, o) => n + o.passed, 0);
    const failed = [...outcomes.values()].reduce((n, o) => n + o.failed + o.skipped, 0);
    const failures = [...outcomes.entries()].flatMap(([file, o]) => o.failures.map((f) => `${file}: ${f}`));
    return {
      name: `playwright, published package (${batch.length} files) — ${passed} passed, ${failed} not passed`,
      ok: step.ok && failed === 0 && passed > 0,
      ms: Math.round(performance.now() - started),
      output: `${failures.join('\n')}\n${step.output}`,
    };
  } finally {
    rmSync(installed.folder, { recursive: true, force: true });
  }
}

function runBrowserBatch(
  files: readonly string[],
  extra: readonly string[],
  out: string,
  tmp: string,
  outcomes: Map<string, FileOutcome>,
  more: NodeJS.ProcessEnv = {},
): StepResult {
  const web = path.join(root, 'apps', 'web');
  const env = {
    ...gateEnv(process.env, path.join(tmp, 'metrics.jsonl')),
    ...more,
    PLAYWRIGHT_JSON_OUTPUT_FILE: out,
  };
  // Paths relative to the config's folder; Playwright reads each as a pattern for the files to run.
  const relative = files.map((f) => path.relative(web, path.join(root, f)).split(path.sep).join('/'));
  const res = runPlaywright(['--reporter=dot,json', ...extra, ...relative], { quiet: true, env });
  if (existsSync(out)) {
    const json = JSON.parse(readFileSync(out, 'utf8')) as PlaywrightJson;
    for (const fileSuite of json.suites ?? []) {
      const o: FileOutcome = { passed: 0, failed: 0, skipped: 0, failures: [], byLabel: new Map(), loadFailed: false };
      const visit = (suite: PlaywrightSuite, label: string, names: string[]) => {
        for (const spec of suite.specs ?? []) {
          const c = o.byLabel.get(label) ?? { passed: 0, failed: 0, skipped: 0 };
          o.byLabel.set(label, c);
          for (const t of spec.tests ?? []) {
            const status = t.results?.[t.results.length - 1]?.status ?? 'skipped';
            if (status === 'passed') {
              o.passed++;
              c.passed++;
            } else if (status === 'skipped') {
              o.skipped++;
              c.skipped++;
            } else {
              o.failed++;
              c.failed++;
              o.failures.push([...names, spec.title].join(' > '));
            }
          }
        }
        for (const child of suite.suites ?? []) {
          visit(child, label || (LABEL.exec(child.title)?.[1] ?? ''), [...names, child.title]);
        }
      };
      visit(fileSuite, '', []);
      outcomes.set(rel(path.join(web, 'e2e', fileSuite.file ?? fileSuite.title)), o);
    }
  }
  return {
    name: `playwright (${files.length} files${extra.length > 0 ? `, ${extra.join(' ')}` : ''})`,
    ok: res.status === 0,
    ms: res.ms,
    output: `${res.stdout}${res.stderr}`,
  };
}

function groupRows(
  groups: readonly string[],
  tests: readonly TestFile[],
  outcomes: Map<string, FileOutcome>,
): GroupRow[] {
  return groups.map((group) => {
    const files = tests.filter((t) => t.groups.includes(group));
    const row: GroupRow = { group, files: files.length, tests: 0, passed: 0, failed: 0, skipped: 0, note: '' };
    if (isLiveGroup(group)) {
      row.note = files.length === 0 ? 'TEST YOK' : 'canlı: çalıştırılmadı';
      return row;
    }
    for (const f of files) {
      const o = outcomes.get(f.file);
      if (!o) {
        row.note = 'sonuç yok';
        continue;
      }
      // A file may serve several groups; each test counts once, for the group in its label.
      // A test without a label counts for the file's first group; a file that failed to
      // load fails every group it serves.
      for (const c of [o.byLabel.get(group), f.groups[0] === group ? o.byLabel.get('') : undefined]) {
        if (!c) continue;
        row.passed += c.passed;
        row.failed += c.failed;
        row.skipped += c.skipped;
      }
      if (o.loadFailed) row.failed++;
    }
    row.tests = row.passed + row.failed + row.skipped;
    if (files.length === 0) row.note = 'TEST YOK';
    return row;
  });
}

/** raporlar/kabul.md (docs/23 §6): written whole by the A13 gate from docs/24 and the outcomes. */
function writeAcceptance(
  outcomes: ReadonlyMap<string, FileOutcome>,
  verdict: string,
  thresholds: readonly string[],
  live: readonly string[],
): string {
  const read = (rel: string) => readFileSync(path.join(root, rel), 'utf8');
  const { features, principles } = traceRows(read('docs/24-izlenebilirlik.md'));
  const expanded = (rows: typeof features) =>
    rows.map((r) => ({ ...r, files: r.files.flatMap((f) => expand(f, root)) }));
  const text = acceptanceReport({
    features: expanded(features).map((r) => judge(r, outcomes, KNOWN_LIMITS)),
    principles: expanded(principles).map((r) => judge(r, outcomes)),
    verdict,
    thresholds,
    live,
    open: openFindings(read('ILERLEME.md')),
    limits: securityLimits(read('SECURITY.md')),
  });
  const file = path.join(root, 'raporlar', 'kabul.md');
  mkdirSync(path.dirname(file), { recursive: true });
  writeFileSync(file, text);
  return file;
}

function writeReport(phase: Phase, auto: string): string {
  const dir = path.join(root, 'raporlar');
  mkdirSync(dir, { recursive: true });
  const file = path.join(dir, `kapi-${phase}.md`);
  const block = `${AUTO_START}\n${auto.trim()}\n${AUTO_END}`;
  if (existsSync(file)) {
    const current = readFileSync(file, 'utf8');
    const start = current.indexOf(AUTO_START);
    const end = current.indexOf(AUTO_END);
    if (start >= 0 && end > start) {
      writeFileSync(file, `${current.slice(0, start)}${block}${current.slice(end + AUTO_END.length)}`);
      return file;
    }
  }
  const draft = [
    `# Kapı raporu · ${phase}`,
    '',
    '## 1. Özet',
    '',
    '(ajan doldurur: geçti, koşullu geçti ya da kaldı; bir paragraf)',
    '',
    block,
    '',
    '## 6. Denetçi bulguları',
    '',
    '(ajan doldurur)',
    '',
    '## 7. Doğrulananlar',
    '',
    '(ajan doldurur)',
    '',
    '## 8. Sapmalar ve açık sorular',
    '',
    '(ajan doldurur)',
    '',
    "## 9. Enes'in deneyeceği şey",
    '',
    '(ajan doldurur: üç adım)',
    '',
  ].join('\n');
  writeFileSync(file, draft);
  return file;
}

async function main(): Promise<number> {
  const phaseArg = process.argv[2] ?? '';
  if (!isPhase(phaseArg)) {
    process.stderr.write(`usage: pnpm gate <A0..A13>; got "${phaseArg}"\n`);
    return 2;
  }
  const phase = phaseArg;
  const tmp = mkdtempSync(path.join(os.tmpdir(), 'gate-'));
  const problems: string[] = [];
  try {
    const steps: StepResult[] = runChecks();
    const tests = findTests();
    const opened = openedGroups(phase);
    const required = requiredGroups(phase);

    for (const t of tests) if (t.groups.length === 0) problems.push(`grup etiketi yok: ${t.file}`);
    const unknown = tests.flatMap((t) =>
      t.groups.filter((g) => !openedGroups('A13').includes(g)).map((g) => `${t.file}: ${g}`),
    );
    for (const u of unknown) problems.push(`bilinmeyen grup: ${u}`);

    // Live groups need their test files too; only running them is left to Enes (docs/19 §2).
    for (const g of required) {
      if (!tests.some((t) => t.groups.includes(g))) problems.push(`${g} grubunun hiç testi yok (bu kapı istiyor)`);
    }

    const vitestFiles = tests
      .filter((t) => t.runner === 'vitest' && t.groups.some((g) => opened.includes(g)))
      .map((t) => t.file);
    let outcomes = new Map<string, FileOutcome>();
    if (vitestFiles.length > 0) {
      const v = runVitest(vitestFiles, tmp);
      steps.push(v.step);
      outcomes = v.outcomes;
    }
    // A discovered test that vitest did not run would otherwise pass silently.
    for (const f of vitestFiles) {
      if (!outcomes.has(f))
        problems.push(`sonuç yok: ${f} (vitest koşmadı; vitest.config.ts include kalıplarına bakın)`);
    }
    const browserFiles = tests
      .filter((t) => t.runner === 'playwright' && t.groups.some((g) => opened.includes(g)))
      .map((t) => t.file);
    if (browserFiles.length > 0) {
      const b = await runBrowser(browserFiles, tmp);
      steps.push(b.step);
      for (const [file, o] of b.outcomes) outcomes.set(file, o);
    }
    for (const f of browserFiles) {
      if (!outcomes.has(f)) problems.push(`sonuç yok: ${f} (playwright koşmadı)`);
    }
    if (phase === 'A13' && browserFiles.length > 0) steps.push(await runPackedBrowser(browserFiles, tmp));
    // The coverage targets are the last gate's measure (docs/19 §10, PLAN A13).
    let coverage: CoverageRow[] = [];
    if (phase === 'A13') {
      const c = runCoverage(tmp);
      steps.push(c.step);
      coverage = c.rows;
      for (const r of coverage) {
        if (!r.ok) problems.push(`kapsama hedefi tutmadı: ${r.name} (${r.percent ?? 'ölçülmedi'}; hedef %${r.target})`);
      }
    }

    const rows = groupRows(opened, tests, outcomes);
    for (const r of rows) {
      if (r.failed > 0) problems.push(`${r.group}: ${r.failed} test kaldı`);
      if (r.skipped > 0) problems.push(`${r.group}: ${r.skipped} test atlandı (atlama yasak)`);
    }
    for (const s of steps) if (!s.ok) problems.push(`adım başarısız: ${s.name}`);

    const liveRequired = required.filter(isLiveGroup);
    // A pass is tied to a commit: with uncommitted files in the tree the tests also ran on those.
    const tree = treeState();
    const verdict =
      problems.length > 0
        ? 'kaldı'
        : liveRequired.length > 0
          ? 'koşullu (canlı testler çalıştırılmadı)'
          : tree.dirty > 0
            ? `koşullu (ağaçta işlenmemiş ${tree.dirty} dosya)`
            : 'geçti';

    const failures = [...outcomes.entries()].flatMap(([file, o]) => o.failures.map((f) => `- ${file}: ${f}`));
    const metricsFile = path.join(tmp, 'metrics.jsonl');
    const measured = existsSync(metricsFile) ? metricLines(readFileSync(metricsFile, 'utf8')) : [];
    const thresholds = [
      ...measured,
      ...(coverage.length > 0
        ? [
            '',
            '### Kapsama (docs/19 §10)',
            '',
            ...coverageLines(coverage),
            '',
            '`apps/web` hedefi bileşen mantığı içindir: bileşenlerin yanındaki `.ts` dosyaları. Sayfaları çizen `.tsx` dosyaları tarayıcı testlerinde koşar, vitest\'te koşmaz; "tümü" satırı bu payı gösterir.',
          ]
        : []),
    ];
    const auto = [
      `Komutun hükmü: **${verdict}** · aşama ${phase} · HEAD ${tree.head} · işlenmemiş dosya ${tree.dirty} · Node ${process.version} · ${process.platform}`,
      '',
      '## 2. Komutlar',
      '',
      '| Adım | Sonuç | Süre |',
      '| --- | --- | --- |',
      ...steps.map((s) => `| ${s.name} | ${s.ok ? 'geçti' : 'KALDI'} | ${s.ms} ms |`),
      '',
      '## 3. Test grupları',
      '',
      '| Grup | Dosya | Test | Geçen | Kalan | Atlanan | Not |',
      '| --- | --- | --- | --- | --- | --- | --- |',
      ...rows.map(
        (r) =>
          `| ${required.includes(r.group) ? `**${r.group}**` : r.group} | ${r.files} | ${r.tests} | ${r.passed} | ${r.failed} | ${r.skipped} | ${r.note} |`,
      ),
      '',
      'Kalın yazılan gruplar bu kapının paragrafında geçer; diğerleri önceki aşamalardan açıktır.',
      ...(failures.length > 0 ? ['', 'Kalan testler:', '', ...failures] : []),
      '',
      '## 4. Canlı testler',
      '',
      ...(liveRequired.length > 0
        ? liveRequired.map((g) => `- ${g}: çalıştırılmadı (Enes'in makinesinde gerçek oturum ister)`)
        : ['- Bu kapıda canlı test yok.']),
      '',
      '## 5. Eşikler',
      '',
      ...(measured.length > 0
        ? measured
        : required.some((g) => g.startsWith('ALT-') || g.startsWith('PRF-'))
          ? ['- Ölçüm satırı gelmedi: ölçen test koşmadı ya da düştü.']
          : ['- Bu kapıda ölçüm yok.']),
      ...thresholds.slice(measured.length),
      ...(problems.length > 0 ? ['', '### Kapı sorunları', '', ...problems.map((p) => `- ${p}`)] : []),
    ].join('\n');
    const report = writeReport(phase, auto);
    if (phase === 'A13') {
      const line = `Kapının hükmü: **${verdict}** · HEAD ${tree.head} · işlenmemiş dosya ${tree.dirty} · Node ${process.version} · ${process.platform}.`;
      process.stdout.write(`acceptance: ${rel(writeAcceptance(outcomes, line, thresholds, liveRequired))}\n`);
    }

    for (const s of steps) process.stdout.write(`${s.ok ? 'ok  ' : 'FAIL'} ${s.name} (${s.ms} ms)\n`);
    for (const s of steps)
      if (!s.ok) process.stdout.write(`\n--- ${s.name}\n${s.output.split('\n').slice(-40).join('\n')}\n`);
    for (const r of rows)
      process.stdout.write(`${r.group.padEnd(16)} files=${r.files} tests=${r.tests} failed=${r.failed} ${r.note}\n`);
    for (const p of problems) process.stdout.write(`problem: ${p}\n`);
    process.stdout.write(`gate ${phase}: ${verdict}\nreport: ${rel(report)}\n`);
    return problems.length > 0 ? 1 : 0;
  } finally {
    rmSync(tmp, { recursive: true, force: true });
  }
}

process.exitCode = await main();
