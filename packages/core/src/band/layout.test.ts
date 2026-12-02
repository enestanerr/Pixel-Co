// group: BRM-MOD
// The band's layout (docs/13 §3, decision 0029 items 19–22, 25): the parts kept at each width, both
// languages, the mod's own line without the engine, and the summary's schema. Widths below are
// counted by hand from the sample texts: one cell per character, two between parts.
import { describe, expect, it } from 'vitest';
import { BandSummary } from '../api/mod.ts';
import { brand } from '../brand.ts';
import { type BandInput, bandText, bandWidth, barCells, layoutBand, workshopHref } from './index.ts';

const PORT = 47318;

const trSummary: BandSummary = {
  version: '0.0.0',
  lang: 'tr',
  known: true,
  state: 'working',
  sentence: 'Testleri çalıştırıyor',
  tone: 'work',
  phase: 'Sınıyor',
  progress: { done: 5, total: 14, remaining: 'kalan ~1 sa 50 dk' },
  limit: { percent: 62, text: 'sınır %62 → ~40 dk' },
  alerts: 1,
  urgent: false,
  tasks: 0,
  projectId: 'p1',
};

const tr = { kind: 'summary' as const, summary: trSummary, pluginVersion: '0.0.0' };
const kinds = (input: BandInput, columns: number) => layoutBand(input, { columns, port: PORT }).map((p) => p.kind);

// The Turkish row by hand: 1 + 21 + 9 + 14 + 17 + 18 + 3 + 6 = 89 cells and 7 gaps of 2 = 103.
// Without the time left (17 + 2): 84; without the bar too (14 + 2): 68; without the limit (18 + 2): 48.
describe('[BRM-MOD] band layout per width', () => {
  it('draws every part, in order, when the row fits (103 columns)', () => {
    const parts = layoutBand(tr, { columns: 103, port: PORT });
    expect(parts.map((p) => p.text)).toEqual([
      '●',
      'Testleri çalıştırıyor',
      '· Sınıyor',
      '▮▮▮▯▯▯▯▯▯ 5/14',
      'kalan ~1 sa 50 dk',
      'sınır %62 → ~40 dk',
      '⚠ 1',
      'Atölye',
    ]);
    expect(bandWidth(parts)).toBe(103);
    expect(parts.at(-1)).toEqual({ kind: 'link', text: 'Atölye', href: 'http://127.0.0.1:47318/#/p/p1/atolye' });
  });

  it('drops the time left first (102, kept down to 84)', () => {
    const want = ['mark', 'sentence', 'phase', 'progress', 'limit', 'alerts', 'link'];
    expect(kinds(tr, 102)).toEqual(want);
    expect(kinds(tr, 84)).toEqual(want);
  });

  it('then the progress bar (83, kept down to 68)', () => {
    const want = ['mark', 'sentence', 'phase', 'limit', 'alerts', 'link'];
    expect(kinds(tr, 83)).toEqual(want);
    expect(kinds(tr, 68)).toEqual(want);
  });

  it('then the limit, last; the sentence stays whole however narrow (67, 20, 0)', () => {
    const want = ['mark', 'sentence', 'phase', 'alerts', 'link'];
    expect(kinds(tr, 67)).toEqual(want);
    for (const columns of [20, 0, Number.NaN]) {
      const parts = layoutBand(tr, { columns, port: PORT });
      expect(parts.map((p) => p.kind)).toEqual(want);
      expect(parts.find((p) => p.kind === 'sentence')?.text).toBe('Testleri çalıştırıyor');
    }
  });

  it('shows the waiting tasks and the version difference, and the front page without a project', () => {
    const summary: BandSummary = { ...trSummary, version: '0.0.1', tasks: 2, projectId: undefined };
    const parts = layoutBand({ kind: 'summary', summary, pluginVersion: '0.0.0' }, { columns: 500, port: PORT });
    expect(parts.find((p) => p.kind === 'tasks')?.text).toBe('Bekleyen görev: 2');
    expect(parts.find((p) => p.kind === 'versions')?.text).toBe(
      `${brand.name} sürümleri farklı: motor 0.0.1, eklenti 0.0.0; ${brand.name} güncellenmeli`,
    );
    expect(parts.find((p) => p.kind === 'link')).toMatchObject({ href: 'http://127.0.0.1:47318/' });
  });

  it('marks each state with its own sign and leaves out what the summary does not have', () => {
    const marks = (['working', 'waiting', 'done', 'failed'] as const).map(
      (state) => layoutBand({ ...tr, summary: { ...trSummary, state } }, { columns: 500, port: PORT })[0]?.text,
    );
    expect(marks).toEqual(['●', '◐', '✓', '✕']);
    const bare: BandSummary = { ...trSummary, phase: undefined, progress: undefined, limit: undefined, alerts: 0 };
    expect(kinds({ ...tr, summary: bare }, 500)).toEqual(['mark', 'sentence', 'link']);
  });
});

describe('[BRM-MOD] band in English', () => {
  const en: BandInput = {
    kind: 'summary',
    pluginVersion: '0.0.0',
    summary: {
      ...trSummary,
      lang: 'en',
      sentence: 'Running the tests',
      phase: 'Testing',
      progress: { done: 5, total: 14, remaining: '~1 h 50 min left' },
      limit: { percent: 62, text: 'limit 62% → ~40 min' },
      alerts: 2,
      tasks: 1,
    },
  };

  // 1 + 17 + 9 + 14 + 16 + 19 + 3 + 16 + 8 = 103 cells and 8 gaps of 2 = 119.
  it('uses the English labels and the same drop order (119 fits, 118 drops the time left)', () => {
    const parts = layoutBand(en, { columns: 119, port: PORT });
    expect(parts.map((p) => p.text)).toEqual([
      '●',
      'Running the tests',
      '· Testing',
      '▮▮▮▯▯▯▯▯▯ 5/14',
      '~1 h 50 min left',
      'limit 62% → ~40 min',
      '⚠ 2',
      'Tasks waiting: 1',
      'Workshop',
    ]);
    expect(bandWidth(parts)).toBe(119);
    expect(kinds(en, 118)).toEqual(['mark', 'sentence', 'phase', 'progress', 'limit', 'alerts', 'tasks', 'link']);
  });
});

describe('[BRM-MOD] the line drawn without the engine', () => {
  const line = (input: BandInput) => layoutBand(input, { columns: 5, port: PORT }).map((p) => p.text);

  it('says the engine is not answering and how to start it, with the tool calls counted so far', () => {
    expect(line({ kind: 'fallback', reason: 'down', lang: 'tr', toolCalls: 3 })).toEqual([
      'Ajan 3 kez araç kullandı',
      `${brand.name} cevap vermiyor; kapalıysa aç: uygulama ya da \`${brand.cli} start\``,
    ]);
    expect(line({ kind: 'fallback', reason: 'down', lang: 'en', toolCalls: 0 })).toEqual([
      'Session open',
      `${brand.name} is not answering; if it is closed, open it: the app, or \`${brand.cli} start\``,
    ]);
  });

  it('says the key was not accepted, and how to set it up again', () => {
    expect(line({ kind: 'fallback', reason: 'refused', lang: 'en', toolCalls: 12 })).toEqual([
      'The agent used a tool 12 times',
      `${brand.name} did not accept the key; set it up again: level 3 on the Connection page, or \`${brand.cli} setup --level 3\``,
    ]);
    expect(line({ kind: 'fallback', reason: 'refused', lang: 'tr', toolCalls: 0 })[1]).toBe(
      `${brand.name} anahtarı tanımadı; yeniden kur: Bağlantı sayfasında 3. seviye ya da \`${brand.cli} setup --level 3\``,
    );
  });

  it('before the first answer, shows only the count, one call in its own words', () => {
    expect(line({ kind: 'fallback', reason: 'waiting', lang: 'tr', toolCalls: 0 })).toEqual(['Oturum açık']);
    expect(line({ kind: 'fallback', reason: 'waiting', lang: 'tr', toolCalls: 1 })).toEqual([
      'Ajan 1 kez araç kullandı',
    ]);
    expect(line({ kind: 'fallback', reason: 'waiting', lang: 'en', toolCalls: 1 })).toEqual([
      'The agent used a tool once',
    ]);
    expect(line({ kind: 'fallback', reason: 'waiting', lang: 'en', toolCalls: 2 })).toEqual([
      'The agent used a tool 2 times',
    ]);
    expect(line({ kind: 'fallback', reason: 'waiting', lang: 'en', toolCalls: -4 })).toEqual(['Session open']);
  });
});

describe('[BRM-MOD] band helpers', () => {
  it('fills a bar cell only for a whole share done', () => {
    expect(barCells(0, 14)).toBe('▯▯▯▯▯▯▯▯▯');
    expect(barCells(5, 14)).toBe('▮▮▮▯▯▯▯▯▯');
    expect(barCells(13, 14)).toBe('▮▮▮▮▮▮▮▮▯');
    expect(barCells(14, 14)).toBe('▮▮▮▮▮▮▮▮▮');
    expect(barCells(20, 14)).toBe('▮▮▮▮▮▮▮▮▮');
    expect(barCells(1, 0)).toBe('▯▯▯▯▯▯▯▯▯');
    expect(barCells(62, 100, 5)).toBe('▮▮▮▯▯');
  });

  it('fills the brand into the catalog and builds the Workshop address', () => {
    expect(bandText('en', 'band.versions', { engine: '1', plugin: '2' })).toBe(
      `${brand.name} versions differ: engine 1, plugin 2; update ${brand.name}`,
    );
    // The limit's time is a forecast: it carries the estimate mark (the engine fills this key).
    expect(bandText('tr', 'band.limitRunsOut', { percent: 62, time: '40 dk' })).toBe('sınır %62 → ~40 dk');
    expect(bandText('en', 'band.limitRunsOut', { percent: 62, time: '40 min' })).toBe('limit 62% → ~40 min');
    expect(workshopHref(5000, 'a b')).toBe('http://127.0.0.1:5000/#/p/a%20b/atolye');
  });

  it('says the cost is a list-price estimate and frames a task as the user queued it', () => {
    expect(bandText('tr', 'band.fuel.cost')).toBe('Maliyet (liste fiyatıyla tahmin)');
    expect(bandText('en', 'band.fuel.cost')).toBe('Cost (list-price estimate)');
    expect(bandText('tr', 'band.taskFrom')).toBe(
      `Bu görevi ${brand.name} iletiyor; kullanıcı Atölye'deki görev kuyruğuna ekledi:`,
    );
    expect(bandText('en', 'band.taskFrom')).toBe(
      `${brand.name} passes on this task; the user added it to the task queue in the Workshop:`,
    );
  });
});

describe('[BRM-MOD] the BandSummary schema', () => {
  const minimal = {
    version: '0.0.0',
    lang: 'en',
    known: false,
    state: 'waiting',
    sentence: 'Not seen yet',
    tone: 'info',
    alerts: 0,
    urgent: false,
    tasks: 0,
  };

  it('accepts a full and a minimal summary', () => {
    expect(BandSummary.safeParse(trSummary).success).toBe(true);
    expect(BandSummary.safeParse(minimal).success).toBe(true);
  });

  it('refuses a summary that breaks a rule', () => {
    const bad: unknown[] = [
      { ...minimal, state: 'idle' },
      { ...minimal, sentence: '' },
      { ...minimal, lang: 'de' },
      { ...minimal, alerts: -1 },
      { ...minimal, alerts: 1.5 },
      { ...minimal, tone: 'loud' },
      { ...minimal, progress: { done: 1, total: 0 } },
      { ...minimal, limit: { percent: 10, text: '' } },
      { ...minimal, sentence: 'x'.repeat(401) },
      { ...minimal, urgent: undefined },
      { ...minimal, version: '' },
    ];
    expect(bad.map((v) => BandSummary.safeParse(v).success)).toEqual(bad.map(() => false));
  });
});
