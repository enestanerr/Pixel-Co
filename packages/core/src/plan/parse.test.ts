// group: BRM-PLAN
// Plan file parser (docs/09 §3.2). Every sample below was written by hand; the expected steps are
// read off the sample line by line, not off the parser. The package's own PLAN.md and ILERLEME.md
// are read in packages/engine/test/plan-files.test.ts (core tests do not open files).
import { describe, expect, it } from 'vitest';
import {
  leafSteps,
  MAX_PLAN_LINE,
  MAX_PLAN_STEPS,
  mergePlan,
  type ParsedStep,
  parsePlanFile,
  parsePlanText,
  readStatus,
  readWeight,
  splitId,
  titleId,
} from './parse.ts';

const pick = (steps: readonly ParsedStep[]) =>
  steps.map((s) => ({
    id: s.id,
    title: s.title,
    status: s.status,
    weight: s.weight,
    parentId: s.parentId,
    ...(s.unreadable ? { unreadable: true } : {}),
  }));

describe('[BRM-PLAN] status words, in two languages and any case', () => {
  const cases: Array<[string, ReturnType<typeof readStatus>]> = [
    ['Bitti', 'done'],
    ['GEÇTİ', 'done'],
    ['gecti', 'done'],
    ['Koşullu geçti', 'done'],
    ['Tamam', 'done'],
    ['Tamamlandı', 'done'],
    ['Done', 'done'],
    ['COMPLETED', 'done'],
    ['✅', 'done'],
    ['Sürüyor', 'active'],
    ['suruyor', 'active'],
    ['Devam ediyor', 'active'],
    ['KAPIDA', 'active'],
    ['In Progress', 'active'],
    ['doing', 'active'],
    ['🚧', 'active'],
    ['Başlamadı', 'pending'],
    ['BASLAMADI', 'pending'],
    ['Bekliyor', 'pending'],
    ['TODO', 'pending'],
    ['pending', 'pending'],
    ['Atlandı', 'skipped'],
    ['Skipped', 'skipped'],
    ['Engellendi', 'blocked'],
    ['BLOCKED', 'blocked'],
    // the first status word in the cell wins
    ['Sürüyor; A3.4 bitti', 'active'],
    ['Bekliyor ([kapi-A1](raporlar/kapi-A1.md) §9)', 'pending'],
    // not status words: a failed gate, a date, a word that only contains one
    ['Geçmedi', undefined],
    ['yarın', undefined],
    ['tamamen yeni', undefined],
    ['undone', undefined],
    ['', undefined],
  ];
  it.each(cases)('%s', (text, expected) => {
    expect(readStatus(text)).toBe(expected);
  });
});

describe('[BRM-PLAN] ids, weights and titles', () => {
  it('reads an id prefix; a bare number counts only as "1." or "1)"', () => {
    expect(splitId('A3.4 Atölye')).toEqual({ id: 'A3.4', rest: 'Atölye' });
    expect(splitId('1.2 Giriş')).toEqual({ id: '1.2', rest: 'Giriş' });
    expect(splitId('T-12: Belgeler')).toEqual({ id: 'T-12', rest: 'Belgeler' });
    expect(splitId('DK1 · Doğrulama')).toEqual({ id: 'DK1', rest: 'Doğrulama' });
    expect(splitId('3) Son kontrol')).toEqual({ id: '3', rest: 'Son kontrol' });
    expect(splitId('2026 yol haritası')).toEqual({ rest: '2026 yol haritası' });
    expect(splitId('Giriş sayfası')).toEqual({ rest: 'Giriş sayfası' });
    expect(splitId('Phase2 build')).toEqual({ rest: 'Phase2 build' });
  });

  it('a step without an id gets one from its title, the same however it is cased', () => {
    const id = titleId('Giriş sayfası');
    expect(id).toMatch(/^#[0-9a-z]+$/);
    expect(titleId('  GİRİŞ   sayfası ')).toBe(id);
    expect(titleId('Çıkış sayfası')).not.toBe(id);
  });

  it('reads weight hints and takes them out of the title', () => {
    expect(readWeight('Büyük iş [3]')).toEqual({ weight: 3, rest: 'Büyük iş  ' });
    expect(readWeight('İş (büyük)').weight).toBe(3);
    expect(readWeight('İş (Orta)').weight).toBe(2);
    expect(readWeight('İş (L)').weight).toBe(3);
    expect(readWeight('İş [S]').weight).toBe(1);
    expect(readWeight('İş (XL)').weight).toBe(5);
    expect(readWeight('Job (large)').weight).toBe(3);
    expect(readWeight('İş [2,5]').weight).toBe(2.5);
    // not hints: zero, a reference in parentheses, nothing at all
    expect(readWeight('İş [0]')).toEqual({ weight: 1, rest: 'İş [0]' });
    expect(readWeight('İş (docs/09 §3)')).toEqual({ weight: 1, rest: 'İş (docs/09 §3)' });
    expect(readWeight('İş').weight).toBe(1);
  });
});

describe('[BRM-PLAN] checklists', () => {
  const text = [
    '# Yapılacaklar',
    '',
    '- [x] 1.1 Depo kurulumu',
    '- [ ] 1.2 Giriş sayfası [3]',
    '  - [x] Form',
    '  - [ ] Doğrulama (büyük)',
    '    - [ ] E-posta biçimi',
    '- [~] 1.3 Çıkış',
    '* [X] T-12 Belgeler',
    '1. [ ] Son kontrol',
    '',
    '```md',
    '- [ ] 9.9 Kod bloğundaki örnek bir adım değildir',
    '```',
  ].join('\r\n');

  it('every box is a step; indented boxes hang under the box above them', () => {
    const form = titleId('Form');
    const check = titleId('Doğrulama');
    expect(pick(parsePlanFile(text))).toEqual([
      { id: '1.1', title: 'Depo kurulumu', status: 'done', weight: 1, parentId: undefined },
      { id: '1.2', title: 'Giriş sayfası', status: 'pending', weight: 3, parentId: undefined },
      { id: form, title: 'Form', status: 'done', weight: 1, parentId: '1.2' },
      { id: check, title: 'Doğrulama', status: 'pending', weight: 3, parentId: '1.2' },
      { id: titleId('E-posta biçimi'), title: 'E-posta biçimi', status: 'pending', weight: 1, parentId: check },
      { id: '1.3', title: 'Çıkış', status: 'pending', weight: 1, parentId: undefined, unreadable: true },
      { id: 'T-12', title: 'Belgeler', status: 'done', weight: 1, parentId: undefined },
      { id: titleId('Son kontrol'), title: 'Son kontrol', status: 'pending', weight: 1, parentId: undefined },
    ]);
  });

  it('keeps the line of each step', () => {
    expect(parsePlanFile(text).map((s) => s.line)).toEqual([3, 4, 5, 6, 7, 8, 9, 10]);
  });

  it('two boxes with the same title get two ids', () => {
    const steps = parsePlanFile('- [ ] Gözden geçir\n- [x] Gözden geçir\n');
    expect(steps.map((s) => s.id)).toEqual([titleId('Gözden geçir'), `${titleId('Gözden geçir')}-2`]);
    expect(steps.map((s) => s.status)).toEqual(['pending', 'done']);
  });
});

describe('[BRM-PLAN] status tables', () => {
  it('reads the "Durum" column; the id may sit in its own column', () => {
    const text = [
      '| No | Adım | Durum |',
      '| --- | --- | :---: |',
      '| 1 | Hazırlık | Bitti |',
      '| 1.1 | Kurulum | GEÇTİ |',
      '| 1.2 | Giriş sayfası | in progress |',
      '| 1.3 | Çıkış | 🚧 |',
      '| 1.4 | Ödeme \\| iade | Engellendi |',
      '| 1.5 | Raporlar | atlandi |',
      '| 1.6 | Belgeler | yarın |',
      '| 1.7 | Son kontrol | |',
    ].join('\n');
    expect(pick(parsePlanFile(text))).toEqual([
      { id: '1', title: 'Hazırlık', status: 'done', weight: 1, parentId: undefined },
      { id: '1.1', title: 'Kurulum', status: 'done', weight: 1, parentId: undefined },
      { id: '1.2', title: 'Giriş sayfası', status: 'active', weight: 1, parentId: undefined },
      { id: '1.3', title: 'Çıkış', status: 'active', weight: 1, parentId: undefined },
      { id: '1.4', title: 'Ödeme | iade', status: 'blocked', weight: 1, parentId: undefined },
      { id: '1.5', title: 'Raporlar', status: 'skipped', weight: 1, parentId: undefined },
      { id: '1.6', title: 'Belgeler', status: 'pending', weight: 1, parentId: undefined, unreadable: true },
      { id: '1.7', title: 'Son kontrol', status: 'pending', weight: 1, parentId: undefined },
    ]);
  });

  it('reads "A3 Atölye | Sürüyor" rows, and a column of status words without a header', () => {
    const text = ['| İş | Hal |', '| --- | --- |', '| A3 Atölye (büyük) | Sürüyor |', '| Login | done |'].join('\n');
    expect(pick(parsePlanFile(text))).toEqual([
      { id: 'A3', title: 'Atölye', status: 'active', weight: 3, parentId: undefined },
      { id: titleId('Login'), title: 'Login', status: 'done', weight: 1, parentId: undefined },
    ]);
  });

  it('a table without a status column is not a plan', () => {
    const settings = ['| Ad | Değer |', '| --- | --- |', '| port | 8080 |', '| dil | tr |'].join('\n');
    const notes = [
      '| Tarih | Yapılan |',
      '| --- | --- |',
      '| 2026-11-20 | A2 bitti |',
      '| 2026-11-21 | Plan yazıldı |',
    ].join('\n');
    expect(parsePlanFile(settings)).toEqual([]);
    expect(parsePlanFile(notes)).toEqual([]);
    // a header and rows without the separator line are not a table
    expect(parsePlanFile('| İş | Durum |\n| A1 | Bitti |\n')).toEqual([]);
  });
});

describe('[BRM-PLAN] numbered headings and their works', () => {
  const text = [
    '## 1. Giriş',
    'Bu bölümde iş yok.',
    '### F1 · Temel',
    '- **F1.1** Depo: göçler ve şema.',
    '- **F1.2** Alım uçları (büyük).',
    '**Kapı.** Bu satır bir iş değil.',
    '### F2 · Arayüz',
    '- **F2.1** Kabuk',
    '### Notlar',
    '- **Not** bir iş değil, kalın bir sözcük',
  ].join('\n');

  it('a heading with works is the parent step; the work title ends at the first ": " or "."', () => {
    expect(pick(parsePlanFile(text))).toEqual([
      { id: 'F1', title: 'Temel', status: undefined, weight: 1, parentId: undefined },
      { id: 'F1.1', title: 'Depo', status: undefined, weight: 1, parentId: 'F1' },
      { id: 'F1.2', title: 'Alım uçları', status: undefined, weight: 3, parentId: 'F1' },
      { id: 'F2', title: 'Arayüz', status: undefined, weight: 1, parentId: undefined },
      { id: 'F2.1', title: 'Kabuk', status: undefined, weight: 1, parentId: 'F2' },
    ]);
  });
});

describe('[BRM-PLAN] plan and progress files', () => {
  const plan = parsePlanFile(
    [
      '### F1 · Temel',
      '- **F1.1** Depo',
      '- **F1.2** Alım',
      '### F2 · Arayüz',
      '- **F2.1** Kabuk',
      '- **F2.2** Ayarlar',
    ].join('\n'),
  );

  it('steps and titles come from the plan, statuses from the progress file by id', () => {
    const progress = parsePlanFile(
      [
        '| İş | Durum |',
        '| --- | --- |',
        '| F1 | Bitti |',
        '| F2.1 Kabuk | Sürüyor |',
        '| X9 Başka bir iş | Bitti |',
      ].join('\n'),
    );
    expect(mergePlan(plan, progress)).toEqual({
      steps: [
        { id: 'F1', title: 'Temel', status: 'done', weight: 1 },
        // no row of their own: they take the finished parent's status
        { id: 'F1.1', title: 'Depo', status: 'done', weight: 1, parentId: 'F1' },
        { id: 'F1.2', title: 'Alım', status: 'done', weight: 1, parentId: 'F1' },
        // no row: read from its children, one of which is under way
        { id: 'F2', title: 'Arayüz', status: 'active', weight: 1 },
        { id: 'F2.1', title: 'Kabuk', status: 'active', weight: 1, parentId: 'F2' },
        // no row and an unfinished parent: pending
        { id: 'F2.2', title: 'Ayarlar', status: 'pending', weight: 1, parentId: 'F2' },
      ],
      unreadable: [],
    });
  });

  it('a parent with no status of its own is read from its children', () => {
    const parentOf = (rows: string[]) =>
      mergePlan(plan, parsePlanFile(['| İş | Durum |', '| --- | --- |', ...rows].join('\n'))).steps.find(
        (s) => s.id === 'F2',
      )?.status;
    expect(parentOf(['| F2.1 | Bitti |', '| F2.2 | Bitti |'])).toBe('done');
    expect(parentOf(['| F2.1 | Bitti |', '| F2.2 | Atlandı |'])).toBe('done');
    expect(parentOf(['| F2.1 | Atlandı |', '| F2.2 | Atlandı |'])).toBe('skipped');
    expect(parentOf(['| F2.1 | Bitti |', '| F2.2 | Başlamadı |'])).toBe('active');
    expect(parentOf(['| F2.1 | Engellendi |', '| F2.2 | Başlamadı |'])).toBe('blocked');
    expect(parentOf(['| F2.1 | Başlamadı |'])).toBe('pending');
  });

  it('a status that cannot be read counts as pending and is reported', () => {
    const progress = parsePlanFile(['| İş | Durum |', '| --- | --- |', '| F1.1 | yarın |'].join('\n'));
    const merged = mergePlan(plan, progress);
    expect(merged.steps.find((s) => s.id === 'F1.1')?.status).toBe('pending');
    expect(merged.unreadable).toEqual(['F1.1']);
  });

  it('without a plan file the progress file is the plan', () => {
    const progress = parsePlanFile('- [x] 1. Kur\n- [ ] 2. Yaz\n');
    expect(mergePlan([], progress).steps.map((s) => [s.id, s.status])).toEqual([
      ['1', 'done'],
      ['2', 'pending'],
    ]);
  });

  it('leaf steps are the ones no other step names as its parent', () => {
    expect(leafSteps(plan).map((s) => s.id)).toEqual(['F1.1', 'F1.2', 'F2.1', 'F2.2']);
  });
});

describe('[BRM-PLAN] never throws, never runs away', () => {
  it('reads nothing from text that is not a plan', () => {
    for (const text of [
      '',
      '\n\n',
      '|',
      '| --- |',
      '- [',
      '### ',
      '- **',
      '```',
      '| a | b |\n| - | - |\n|',
      '\u0000￿',
    ]) {
      expect(() => parsePlanFile(text)).not.toThrow();
    }
    expect(parsePlanFile('Sadece bir paragraf.\nBaşka bir satır.')).toEqual([]);
  });

  it('keeps at most MAX_PLAN_STEPS steps from one file', () => {
    const many = Array.from({ length: MAX_PLAN_STEPS + 50 }, (_, i) => `- [ ] ${i + 1}. Adım`).join('\n');
    expect(parsePlanFile(many)).toHaveLength(MAX_PLAN_STEPS);
  });

  it('a line is read up to MAX_PLAN_LINE characters', () => {
    const [long] = parsePlanFile(`- [ ] L1 ${'a'.repeat(MAX_PLAN_LINE)} [3]\n`);
    // The weight hint lies past the cut: it is not read. The text is cut at 160 as always, before
    // the id is taken off: "L1 " and 156 letters and "…", so the title keeps 156 letters.
    expect(long).toMatchObject({ id: 'L1', weight: 1 });
    expect(long?.title).toBe(`${'a'.repeat(156)}…`);
  });

  it('links keep their text as before: images too, a bracket that is no link stays', () => {
    const [a] = parsePlanFile('- [ ] A1 See [the docs](https://x/y) and ![logo](a.png) [not a link] [x](unclosed\n');
    expect(a?.title).toBe('See the docs and logo [not a link] [x](unclosed');
    // An opening bracket inside the text belongs to it, as the expression read it.
    expect(parsePlanFile('- [ ] A2 [[a](b) c\n')[0]?.title).toBe('[a c');
    // A heading keeps its text without the closing hashes; one of only hashes is none.
    expect(parsePlanFile('## B1 · Kurulum ##  \n- **B1.1** Depo.\n#  ###\n').map((s) => s.title)).toEqual([
      'Kurulum',
      'Depo',
    ]);
  });

  it('a secret is filtered before the title is cut, in a plan file and in plan mode text', () => {
    // 125 characters, then a quoted secret across the 160-character cut (A4 audit, G3).
    const line = `${'a'.repeat(125)} DB_PASSWORD="Hunter2Hunter2Hunter2Hunter2Hunter2Hun"`;
    for (const steps of [parsePlanFile(`- [ ] ${line}\n`), parsePlanText(`1. ${line}\n`)]) {
      const title = steps[0]?.title ?? '';
      expect(title.startsWith(`${'a'.repeat(125)} DB_PASSWORD=`)).toBe(true);
      expect(title).not.toContain('Hunter');
      expect(title.length).toBeLessThanOrEqual(160);
    }
  });
});
