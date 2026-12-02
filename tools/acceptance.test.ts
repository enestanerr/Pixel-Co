// group: BRM-MIMARI
// The acceptance report (docs/23 §6, docs/24 §4): the traceability tables are read, each feature and
// principle is judged from the gate's outcomes, and the report says tamam, kısmi or yok with its
// evidence. A live test is never counted as run; a failing or skipped test makes "yok"; a file with
// no result is "kısmi", never "tamam". Every expected row is written by hand.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import {
  acceptanceReport,
  expand,
  judge,
  type Outcome,
  openFindings,
  securityLimits,
  traceRows,
} from './acceptance.ts';

const DOC = [
  '# 24',
  '',
  '## 2. Özellik → aşama → doküman → test',
  '',
  '| No | Özellik | Aşama | Doküman | Test grupları | Kanıtlayan dosyalar |',
  '| --- | --- | --- | --- | --- | --- |',
  '| Ö-01 | Geçmiş | A1 | 06 | BRM-KAYIT, ENT-DEPO | `adp:claude-code/transcript.test.ts`, `cli:import.test.ts` |',
  '| Ö-02 | Canlı akış | A2 | 04 | ENT-ALICI, CNL-CC | `eng:ingest.test.ts`, `live:cnl-cc.test.ts` (çalıştırılmadı) |',
  '| Ö-35 | Bant | A9 | 13 | BRM-MOD, CNL-MOD | `tools/mod/band.test.ts`, `plugin/test/pane.test.tsx` (çalıştırılmadı) |',
  '| Ö-45 | Masaüstü | A13 | 21 | U2U-IZLE, GUV-YEREL | `e2e:masaustu.spec.ts`, `unknown:x.test.ts` |',
  '',
  '## 3. İlke → test',
  '',
  '| İlke | Kanıtlayan test |',
  '| --- | --- |',
  '| İ-07 Sır saklanmaz | BRM-SIR (`core:redact/redact.test.ts`); GUV-SIR (`eng:ingest.test.ts`, `adp:*/private.test.ts`) |',
  '',
  '## 4. Kabul tablosu',
  '',
].join('\n');

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'acceptance-'));
afterAll(() => fs.rmSync(tmp, { recursive: true, force: true }));

const pass = (passed: number): Outcome => ({ passed, failed: 0, skipped: 0 });

describe('[BRM-MIMARI] the acceptance report from docs/24', () => {
  it('reads the feature and principle rows: id, title, groups and files with their folders', () => {
    const { features, principles } = traceRows(DOC);
    expect(features).toEqual([
      {
        id: 'Ö-01',
        title: 'Geçmiş',
        groups: ['BRM-KAYIT', 'ENT-DEPO'],
        files: ['packages/adapters/src/claude-code/transcript.test.ts', 'apps/cli/test/import.test.ts'],
      },
      {
        id: 'Ö-02',
        title: 'Canlı akış',
        groups: ['ENT-ALICI', 'CNL-CC'],
        files: ['packages/engine/test/ingest.test.ts', 'tools/live/cnl-cc.test.ts'],
      },
      {
        id: 'Ö-35',
        title: 'Bant',
        groups: ['BRM-MOD', 'CNL-MOD'],
        files: ['tools/mod/band.test.ts', 'plugin/test/pane.test.tsx'],
      },
      // An unknown prefix names no folder: the file is left out rather than guessed.
      { id: 'Ö-45', title: 'Masaüstü', groups: ['U2U-IZLE', 'GUV-YEREL'], files: ['apps/web/e2e/masaustu.spec.ts'] },
    ]);
    expect(principles).toEqual([
      {
        id: 'İ-07',
        title: 'Sır saklanmaz',
        groups: ['BRM-SIR', 'GUV-SIR'],
        files: [
          'packages/core/src/redact/redact.test.ts',
          'packages/engine/test/ingest.test.ts',
          'packages/adapters/src/*/private.test.ts',
        ],
      },
    ]);
  });

  it('expands one folder star against the disk, in name order, keeping only files that exist', () => {
    for (const [dir, has] of [
      ['b-agent', true],
      ['a-agent', true],
      ['c-agent', false],
    ] as const) {
      fs.mkdirSync(path.join(tmp, 'src', dir), { recursive: true });
      if (has) fs.writeFileSync(path.join(tmp, 'src', dir, 'private.test.ts'), '');
    }
    expect(expand('src/*/private.test.ts', tmp)).toEqual([
      'src/a-agent/private.test.ts',
      'src/b-agent/private.test.ts',
    ]);
    expect(expand('src/plain.test.ts', tmp)).toEqual(['src/plain.test.ts']);
    expect(expand('missing/*/x.test.ts', tmp)).toEqual([]);
  });

  it('every file ran and passed: tamam, with the count beside each file and the known limit', () => {
    const [row] = traceRows(DOC).features;
    if (!row) throw new Error('no row');
    const outcomes = new Map([
      ['packages/adapters/src/claude-code/transcript.test.ts', pass(12)],
      ['apps/cli/test/import.test.ts', pass(3)],
    ]);
    expect(judge(row, outcomes, { 'Ö-01': 'yalnız geçmiş' })).toEqual({
      id: 'Ö-01',
      title: 'Geçmiş',
      state: 'tamam',
      evidence: ['`packages/adapters/src/claude-code/transcript.test.ts` (12)', '`apps/cli/test/import.test.ts` (3)'],
      why: ['yalnız geçmiş'],
    });
  });

  it('a live test in the proof makes kısmi and is never counted as run', () => {
    const rows = traceRows(DOC).features;
    const outcomes = new Map([
      ['packages/engine/test/ingest.test.ts', pass(40)],
      ['tools/mod/band.test.ts', pass(9)],
      // Even if an outcome were there, a live file is not counted.
      ['tools/live/cnl-cc.test.ts', pass(5)],
    ]);
    expect(judge(rows[1] as never, outcomes)).toEqual({
      id: 'Ö-02',
      title: 'Canlı akış',
      state: 'kısmi',
      evidence: ['`packages/engine/test/ingest.test.ts` (40)', '`tools/live/cnl-cc.test.ts` (çalıştırılmadı)'],
      why: ['canlı test çalıştırılmadı: CNL-CC'],
    });
    expect(judge(rows[2] as never, outcomes)).toMatchObject({
      state: 'kısmi',
      evidence: ['`tools/mod/band.test.ts` (9)', '`plugin/test/pane.test.tsx` (çalıştırılmadı)'],
    });
  });

  it('a failing or skipped test is yok; no result is kısmi; nothing at all is yok', () => {
    const row = { id: 'Ö-09', title: 'x', groups: ['ENT-AKIS'], files: ['a.test.ts', 'b.test.ts'] };
    const failing = new Map([
      ['a.test.ts', { passed: 4, failed: 1, skipped: 0 }],
      ['b.test.ts', pass(2)],
    ]);
    expect(judge(row, failing)).toEqual({
      id: 'Ö-09',
      title: 'x',
      state: 'yok',
      evidence: ['`a.test.ts` (4, 1 kaldı)', '`b.test.ts` (2)'],
      why: ['kalan ya da atlanan test var'],
    });
    const skipped = new Map([
      ['a.test.ts', { passed: 4, failed: 0, skipped: 1 }],
      ['b.test.ts', pass(2)],
    ]);
    expect(judge(row, skipped).state).toBe('yok');
    const missing = new Map([['a.test.ts', pass(4)]]);
    expect(judge(row, missing)).toMatchObject({ state: 'kısmi', why: ['sonuç yok: b.test.ts'] });
    expect(judge(row, new Map())).toMatchObject({
      state: 'yok',
      why: ['geçen test yok', 'sonuç yok: a.test.ts', 'sonuç yok: b.test.ts'],
    });
  });

  it('open findings are the ILERLEME §7 rows that do not say closed; limits are the bold SECURITY.md titles', () => {
    const ilerleme = [
      '## 7. Ertelenen denetçi bulguları',
      '',
      '| Aşama | Denetçi | Bulgu | Neden ertelendi | Ne zaman ele alınacak |',
      '| --- | --- | --- | --- | --- |',
      '| A2 | test | T3: POSIX | Makine Windows | İlk CI koşusunda |',
      '| A2 | plan | P4: üst ajan | A3.5 | A3.5, `6fb4a83` ile kapandı |',
      '',
      '## 8. Oturum günlüğü',
      '| A9 | x | y | z | w |',
    ].join('\n');
    expect(openFindings(ilerleme)).toEqual(['A2 · test · T3: POSIX → İlk CI koşusunda']);
    const security = [
      '## Known limits',
      '',
      'These are known.',
      '',
      '- **The port while the engine is stopped.** Another program can listen.',
      '- **Setup backups are full copies.** Keys too.',
      '',
      '## Next',
      '- **Not a limit.** x',
    ].join('\n');
    expect(securityLimits(security)).toEqual(['The port while the engine is stopped', 'Setup backups are full copies']);
  });

  it('the report counts the states and keeps every section, even an empty one', () => {
    const row = { id: 'Ö-01', title: 'Geçmiş', state: 'tamam' as const, evidence: ['`a.test.ts` (2)'], why: [] };
    const text = acceptanceReport({
      features: [row, { ...row, id: 'Ö-02', state: 'kısmi' }],
      principles: [],
      verdict: 'Kapı: geçti.',
      thresholds: [],
      live: ['CNL-CC'],
      open: [],
      limits: [],
    });
    expect(text).toContain('Özellikler: tamam 1, kısmi 1, yok 0. İlkeler: tamam 0, kısmi 0, yok 0.');
    expect(text).toContain('| Ö-01 | Geçmiş | tamam | `a.test.ts` (2) | — |');
    expect(text).toContain('- CNL-CC: çalıştırılmadı');
    expect(text).toContain('- Açık bulgu yok.');
    expect(text).toContain('- Ölçüm yok.');
  });
});
