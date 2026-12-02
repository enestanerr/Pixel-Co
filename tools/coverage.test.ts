// group: BRM-MIMARI
// The gate's coverage table (docs/19 §10): files are summed into their package, the web logic target
// counts only `.ts` files, an area under its target or with nothing measured fails, and an area with no
// target is shown, never judged. Every expected number below is worked out by hand.
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { type CoverageArea, coverageLines, coverageRows } from './coverage.ts';

const BASE = path.resolve('/repo');
const at = (rel: string) => path.join(BASE, ...rel.split('/'));
const lines = (covered: number, total: number) => ({ lines: { covered, total } });

const AREAS: CoverageArea[] = [
  { name: 'core', dir: 'packages/core/src', target: 95 },
  { name: 'web logic', dir: 'apps/web/src', only: /\.ts$/, target: 60 },
  { name: 'web all', dir: 'apps/web/src' },
  { name: 'engine', dir: 'packages/engine/src', target: 80 },
];

describe('[BRM-MIMARI] coverage against the docs/19 §10 targets', () => {
  const summary = {
    total: lines(1, 1),
    [at('packages/core/src/a.ts')]: lines(190, 200),
    [at('packages/core/src/sub/b.ts')]: lines(96, 100),
    // A folder whose name only starts like core's is not core.
    [at('packages/core/srcx/c.ts')]: lines(0, 50),
    [at('apps/web/src/model.ts')]: lines(30, 40),
    [at('apps/web/src/page.tsx')]: lines(10, 60),
  };

  it('sums the files of each area; .tsx counts for "all" and not for the logic', () => {
    const rows = coverageRows(summary, BASE, AREAS);
    // core: (190 + 96) / (200 + 100) = 286 / 300 = 95.33… → 95.3, at or above 95.
    expect(rows[0]).toEqual({ name: 'core', files: 2, covered: 286, total: 300, percent: 95.3, target: 95, ok: true });
    // web logic: 30 / 40 = 75.0.
    expect(rows[1]).toEqual({ name: 'web logic', files: 1, covered: 30, total: 40, percent: 75, target: 60, ok: true });
    // web all: (30 + 10) / (40 + 60) = 40.0, no target: shown, not judged.
    expect(rows[2]).toEqual({
      name: 'web all',
      files: 2,
      covered: 40,
      total: 100,
      percent: 40,
      target: undefined,
      ok: true,
    });
  });

  it('an area with nothing measured fails rather than passing unmeasured', () => {
    const rows = coverageRows(summary, BASE, AREAS);
    expect(rows[3]).toEqual({
      name: 'engine',
      files: 0,
      covered: 0,
      total: 0,
      percent: undefined,
      target: 80,
      ok: false,
    });
  });

  it('a share under the target fails; the share is cut, never rounded up to the target', () => {
    // 1899 / 2000 = 94.95 → 94.9, under 95.
    const rows = coverageRows({ [at('packages/core/src/a.ts')]: lines(1899, 2000) }, BASE, AREAS.slice(0, 1));
    expect(rows[0]).toMatchObject({ percent: 94.9, ok: false });
  });

  it('writes one row per area, with the comma decimal and the verdict in words', () => {
    const rows = coverageRows(summary, BASE, AREAS);
    expect(coverageLines(rows)).toEqual([
      '| Alan | Dosya | Satır | Kapsama | Hedef | Sonuç |',
      '| --- | --- | --- | --- | --- | --- |',
      '| core | 2 | 286/300 | %95,3 | %95 | tuttu |',
      '| web logic | 1 | 30/40 | %75,0 | %60 | tuttu |',
      '| web all | 2 | 40/100 | %40,0 | — | bilgi |',
      '| engine | 0 | 0/0 | ölçülmedi | %80 | TUTMADI |',
    ]);
  });
});
