// Line coverage against the targets of docs/19 §10, for the last gate (PLAN A13, test finding T1 and
// plan finding P3 at the A13 gate). The unit project runs once more with v8 coverage; the summary is
// read per package and written to §5 of the gate report.
//
// `apps/web` is measured two ways. The target (60%) is for the components' logic: the plain `.ts`
// files beside the components (models, routes, the store, i18n), whose weight is not in the end-to-end
// tests. The `.tsx` files draw the pages; the browser tests run them, and vitest does not. Both numbers
// are written, so the drawing's share is never hidden behind the logic's.
import { readFileSync } from 'node:fs';
import path from 'node:path';
import type { StepResult } from './checks.ts';
import { root, runBin } from './lib.ts';

export interface CoverageArea {
  name: string;
  /** Folder under the repository root, forward slashes. */
  dir: string;
  /** Only files whose name matches; every file when absent. */
  only?: RegExp;
  /** The docs/19 §10 target in percent; absent: shown, not judged. */
  target?: number;
}

export const COVERAGE_AREAS: readonly CoverageArea[] = [
  { name: 'core', dir: 'packages/core/src', target: 95 },
  { name: 'adapters', dir: 'packages/adapters/src', target: 90 },
  { name: 'mapper', dir: 'packages/mapper/src', target: 85 },
  { name: 'engine', dir: 'packages/engine/src', target: 80 },
  { name: 'apps/web, bileşen mantığı (.ts)', dir: 'apps/web/src', only: /\.ts$/, target: 60 },
  { name: 'apps/web, tümü (.ts ve .tsx)', dir: 'apps/web/src' },
  { name: 'apps/cli', dir: 'apps/cli/src' },
];

/** One file of v8's `coverage-summary.json`. */
interface FileSummary {
  lines?: { total?: number; covered?: number };
}

export interface CoverageRow {
  name: string;
  files: number;
  covered: number;
  total: number;
  /** Covered share in percent, one decimal; undefined for an area with no lines. */
  percent: number | undefined;
  target: number | undefined;
  /** False only when there is a target and the share is under it, or nothing was measured. */
  ok: boolean;
}

/** Sums the summary's files into the areas. Keys are absolute paths; `total` is left out. */
export function coverageRows(
  summary: Readonly<Record<string, FileSummary>>,
  base: string,
  areas: readonly CoverageArea[] = COVERAGE_AREAS,
): CoverageRow[] {
  const files = Object.entries(summary)
    .filter(([key]) => key !== 'total')
    .map(([key, s]) => ({ rel: path.relative(base, key).split(path.sep).join('/'), s }));
  return areas.map((a) => {
    const mine = files.filter(
      (f) => f.rel.startsWith(`${a.dir}/`) && (a.only === undefined || a.only.test(path.posix.basename(f.rel))),
    );
    const covered = mine.reduce((n, f) => n + (f.s.lines?.covered ?? 0), 0);
    const total = mine.reduce((n, f) => n + (f.s.lines?.total ?? 0), 0);
    const percent = total > 0 ? Math.floor((covered / total) * 1000) / 10 : undefined;
    const ok = a.target === undefined || (percent !== undefined && percent >= a.target);
    return { name: a.name, files: mine.length, covered, total, percent, target: a.target, ok };
  });
}

/** The report's lines for §5. */
export function coverageLines(rows: readonly CoverageRow[]): string[] {
  return [
    '| Alan | Dosya | Satır | Kapsama | Hedef | Sonuç |',
    '| --- | --- | --- | --- | --- | --- |',
    ...rows.map((r) => {
      const pct = r.percent === undefined ? 'ölçülmedi' : `%${r.percent.toFixed(1).replace('.', ',')}`;
      const target = r.target === undefined ? '—' : `%${r.target}`;
      const verdict = r.target === undefined ? 'bilgi' : r.ok ? 'tuttu' : 'TUTMADI';
      return `| ${r.name} | ${r.files} | ${r.covered}/${r.total} | ${pct} | ${target} | ${verdict} |`;
    }),
  ];
}

/** Runs the unit project with coverage into `tmp` and reads the summary. */
export function runCoverage(tmp: string): { step: StepResult; rows: CoverageRow[] } {
  const dir = path.join(tmp, 'coverage');
  const res = runBin(
    'vitest',
    [
      'run',
      '--project',
      'unit',
      '--reporter=dot',
      '--testTimeout=60000',
      '--coverage.enabled',
      '--coverage.provider=v8',
      '--coverage.reporter=json-summary',
      '--coverage.reportOnFailure',
      `--coverage.reportsDirectory=${dir}`,
      ...COVERAGE_AREAS.map((a) => `--coverage.include=${a.dir}/**/*.{ts,tsx}`),
      '--coverage.exclude=**/*.test.{ts,tsx}',
    ],
    { quiet: true },
  );
  let rows: CoverageRow[] = [];
  try {
    const summary = JSON.parse(readFileSync(path.join(dir, 'coverage-summary.json'), 'utf8')) as Record<
      string,
      FileSummary
    >;
    rows = coverageRows(summary, root);
  } catch {
    // No summary: every judged area reads "ölçülmedi" and fails below.
    rows = coverageRows({}, root);
  }
  return {
    step: { name: 'kapsama (vitest, unit)', ok: res.status === 0, ms: res.ms, output: `${res.stdout}${res.stderr}` },
    rows,
  };
}
