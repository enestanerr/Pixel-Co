// group: BRM-KULLANIM
// The budget brake's arithmetic (docs/15 §3, decision 0031 item 10): each of the four kinds, the
// 79/80/100 % edges, one notice per threshold and scope at each share, "continue this once" raising
// the limit by a fifth each time, a window never seen, and the local day's edge with the time zone
// offset passed in. Every expected number is worked out by hand from the thresholds and the figures.
import { describe, expect, it } from 'vitest';
import type { BudgetThreshold } from '../api/guard.ts';
import { BudgetItem, BudgetStatus } from '../api/guard.ts';
import { brand } from '../brand.ts';
import {
  BudgetAlerts,
  type BudgetFigures,
  type BudgetWindowReading,
  blocks,
  budgetAlertHead,
  budgetEntries,
  budgetReason,
  budgetStatus,
  budgetWhat,
  effectiveLimit,
  reachedShare,
  sharePct,
  windowPeriod,
} from './budget.ts';

const H = 3_600_000;
/** 2026-11-22 10:00 UTC: 13:00 in Istanbul (UTC+3, 180 minutes east). */
const NOW = Date.UTC(2026, 10, 22, 10, 0, 0);
const IST = 180;

const SESSION: BudgetThreshold = { id: 'oturum', kind: 'sessionTokens', limit: 2_000_000, action: 'stop' };
const DAY: BudgetThreshold = { id: 'gun', kind: 'dayCost', limit: 20, action: 'warn' };
const WINDOW: BudgetThreshold = { id: 'pencere', kind: 'windowPct', limit: 85, action: 'stop', window: 'five_hour' };
const PROJECT: BudgetThreshold = {
  id: 'proje',
  kind: 'projectTokens',
  limit: 30_000_000,
  action: 'warn',
  projectId: 'p1',
};

const reading = (usedPct: number, extra: Partial<BudgetWindowReading> = {}): BudgetWindowReading => ({
  usedPct,
  resetsAt: NOW + H,
  period: 1,
  ts: NOW - 60_000,
  ...extra,
});

function figures(extra: Partial<BudgetFigures> = {}): BudgetFigures {
  return {
    sessionId: 's1',
    projectId: 'p1',
    sessionTokens: 0,
    dayCost: new Map(),
    windows: new Map(),
    projectTokens: new Map(),
    raises: 0,
    now: NOW,
    offsetMinutes: IST,
    ...extra,
  };
}

const itemsOf = (ths: BudgetThreshold[], f: BudgetFigures) => budgetEntries(ths, f).map((e) => e.item);
const only = (th: BudgetThreshold, f: BudgetFigures) => {
  const [item] = itemsOf([th], f);
  if (item === undefined) throw new Error('no item');
  return item;
};

describe('[BRM-KULLANIM] the four kinds', () => {
  it('session tokens: the session total over the limit, scoped to the session', () => {
    const item = only(SESSION, figures({ sessionTokens: 1_000_000 }));
    expect(item).toEqual({
      thresholdId: 'oturum',
      kind: 'sessionTokens',
      action: 'stop',
      limit: 2_000_000,
      effectiveLimit: 2_000_000,
      used: 1_000_000,
      pct: 50,
      sessionId: 's1',
      known: true,
    });
    expect(BudgetItem.safeParse(item).success).toBe(true);
  });

  it("today's amount: the local day's list-price total, the day named", () => {
    const dayCost = new Map([
      ['2026-11-21', 100],
      ['2026-11-22', 5],
    ]);
    expect(only(DAY, figures({ dayCost }))).toEqual({
      thresholdId: 'gun',
      kind: 'dayCost',
      action: 'warn',
      limit: 20,
      effectiveLimit: 20,
      used: 5,
      pct: 25,
      day: '2026-11-22',
      known: true,
    });
  });

  it('a limit window: the newest reading of the window the threshold names', () => {
    const windows = new Map([
      ['five_hour', reading(42.5)],
      ['seven_day', reading(90)],
    ]);
    // 42.5 of 85 is a half.
    expect(only(WINDOW, figures({ windows }))).toMatchObject({ used: 42.5, pct: 50, known: true });
    // No window named: the 5-hour one.
    const unnamed: BudgetThreshold = { id: 'pencere', kind: 'windowPct', limit: 85, action: 'stop' };
    expect(only(unnamed, figures({ windows }))).toMatchObject({ used: 42.5, pct: 50 });
    expect(only({ ...WINDOW, window: 'seven_day' }, figures({ windows }))).toMatchObject({ used: 90, pct: 105 });
  });

  it("a project's tokens: its own project, never another one's", () => {
    const projectTokens = new Map([
      ['p1', 3_000_000],
      ['p2', 29_000_000],
    ]);
    expect(only(PROJECT, figures({ projectTokens }))).toMatchObject({ used: 3_000_000, pct: 10, projectId: 'p1' });
    // A threshold without a project counts the session's.
    const own: BudgetThreshold = { id: 'bu-proje', kind: 'projectTokens', limit: 30_000_000, action: 'warn' };
    expect(only(own, figures({ projectId: 'p2', projectTokens }))).toMatchObject({ used: 29_000_000, pct: 96 });
    // A session of p2 is not measured against p1's threshold.
    expect(itemsOf([PROJECT], figures({ projectId: 'p2', projectTokens }))).toEqual([]);
    // A project never counted has used nothing.
    expect(only(own, figures({ projectId: 'p3', projectTokens }))).toMatchObject({ used: 0, pct: 0, known: true });
  });

  it('without a session or project, every threshold is listed; what has no figure is unknown', () => {
    const status = budgetStatus(
      [SESSION, DAY, WINDOW, PROJECT, { id: 'bu-proje', kind: 'projectTokens', limit: 5, action: 'stop' }],
      figures({
        sessionId: undefined,
        projectId: undefined,
        sessionTokens: undefined,
        projectTokens: new Map([['p1', 6_000_000]]),
      }),
    );
    expect(status.items.map((i) => [i.thresholdId, i.known, i.pct])).toEqual([
      ['oturum', false, 0],
      ['gun', true, 0],
      ['pencere', false, 0],
      ['proje', true, 20],
      ['bu-proje', false, 0],
    ]);
    expect(status.blocking).toBe(false);
    expect(BudgetStatus.safeParse(status).success).toBe(true);
  });
});

describe('[BRM-KULLANIM] the 79, 80 and 100 % edges', () => {
  it.each([
    [1_580_000, 79],
    [1_599_999, 79],
    [1_600_000, 80],
    [1_999_999, 99],
    [2_000_000, 100],
    [2_500_000, 125],
  ])('%i of 2 million tokens is %i %%', (used, pct) => {
    expect(only(SESSION, figures({ sessionTokens: used })).pct).toBe(pct);
  });

  it('a share is rounded down as shown, without float noise', () => {
    // 0.29 × 100 is 28.999999999999996 in floating point; the share shown is 29.
    expect(sharePct(0.29, 1)).toBe(29);
    expect(sharePct(16, 20)).toBe(80);
    expect(sharePct(15.99, 20)).toBe(79);
    expect(sharePct(0, 20)).toBe(0);
    expect(sharePct(5, 0)).toBe(0);
  });

  it('a window at 67.99 % of an 85 % threshold is at 79 %, at 68 % it is at 80 %, at 85 % used up', () => {
    const at = (usedPct: number) => only(WINDOW, figures({ windows: new Map([['five_hour', reading(usedPct)]]) }));
    expect(at(67.99).pct).toBe(79);
    expect(at(68).pct).toBe(80);
    expect(at(85).pct).toBe(100);
  });

  it('only a known `stop` threshold at 100 % or more blocks', () => {
    const stop = (used: number) => budgetStatus([SESSION], figures({ sessionTokens: used })).blocking;
    expect(stop(1_999_999)).toBe(false);
    expect(stop(2_000_000)).toBe(true);
    // A `warn` threshold used up warns, never stops.
    const warn = budgetStatus([{ ...SESSION, action: 'warn' }], figures({ sessionTokens: 3_000_000 }));
    expect(warn.blocking).toBe(false);
    // A session nobody has measured is not stopped.
    expect(budgetStatus([SESSION], figures({ sessionTokens: undefined })).blocking).toBe(false);
  });

  it('the notice shares: 80 from 80 % on, 100 from 100 % on', () => {
    expect([0, 79, 80, 99, 100, 250].map(reachedShare)).toEqual([undefined, undefined, 80, 80, 100, 100]);
  });
});

describe('[BRM-KULLANIM] one notice per threshold and scope at each share', () => {
  const at = { sessionId: 's1', projectId: 'p1', now: NOW };
  const run = (book: BudgetAlerts, used: number, extra: Partial<BudgetFigures> = {}, who = at) =>
    book.update([SESSION, DAY], budgetEntries([SESSION, DAY], figures({ sessionTokens: used, ...extra })), who);

  it('climbing from 50 % to 120 % notices twice: once at 80 %, once at 100 %', () => {
    const book = new BudgetAlerts();
    const notices = [1_000_000, 1_580_000, 1_600_000, 1_700_000, 1_999_999, 2_000_000, 2_400_000].map(
      (used) => run(book, used).length,
    );
    expect(notices).toEqual([0, 0, 1, 0, 0, 1, 0]);
    const [alert] = book.list();
    expect(alert).toMatchObject({
      id: 's1:U-12:oturum:1',
      rule: 'U-12',
      level: 'attention',
      sessionId: 's1',
      projectId: 'p1',
      count: 1,
      detail: 'oturum',
    });
    expect(book.list()).toHaveLength(1);
  });

  it('the 100 % notice raises the open 80 % alert again, loud', () => {
    const book = new BudgetAlerts();
    const [first] = run(book, 1_600_000);
    const [second] = run(book, 2_000_000, {}, { ...at, now: NOW + 1000 });
    expect(first?.type === 'raised' && first.notify).toBe('loud');
    expect(second?.type === 'raised' && second.notify).toBe('loud');
    expect(second?.alert.id).toBe(first?.alert.id);
    expect(second?.alert.raisedAt).toBe(NOW + 1000);
  });

  it('the alert says what it is about: the kind, the action and the share, 80 first and then 100', () => {
    const book = new BudgetAlerts();
    const [first] = run(book, 1_600_000);
    expect(first?.alert.budget).toEqual({ kind: 'sessionTokens', action: 'stop', share: 80 });
    const [second] = run(book, 2_000_000);
    expect(second?.alert.budget).toEqual({ kind: 'sessionTokens', action: 'stop', share: 100 });
    // A window threshold names its window; a warn threshold says it only warns. 90 of 85 is 105 %, 20 of 20 is 100 %.
    const ths = [WINDOW, DAY];
    const f = figures({ windows: new Map([['five_hour', reading(90)]]), dayCost: new Map([['2026-11-22', 20]]) });
    expect(new BudgetAlerts().update(ths, budgetEntries(ths, f), at).map((c) => c.alert.budget)).toEqual([
      { kind: 'windowPct', action: 'stop', share: 100, window: 'five_hour' },
      { kind: 'dayCost', action: 'warn', share: 100 },
    ]);
  });

  it('a share jumped over is not said apart, and is not said later', () => {
    const book = new BudgetAlerts();
    expect(run(book, 2_000_000)).toHaveLength(1);
    expect(run(book, 1_600_000)).toHaveLength(0);
    expect(run(book, 2_100_000)).toHaveLength(0);
  });

  it('a dismissed 80 % alert stays quiet; 100 % opens a new one', () => {
    const book = new BudgetAlerts();
    const [first] = run(book, 1_700_000);
    expect(book.dismiss(first?.alert.id ?? '')?.type).toBe('cleared');
    expect(run(book, 1_800_000)).toHaveLength(0);
    const [second] = run(book, 2_000_000);
    expect(second?.alert.id).toBe('s1:U-12:oturum:2');
  });

  it("today's amount is one scope for every session: the second session to reach 80 % hears nothing", () => {
    const book = new BudgetAlerts();
    const cost = (usd: number) => ({ dayCost: new Map([['2026-11-22', usd]]) });
    expect(run(book, 0, cost(16)).map((c) => c.alert.detail)).toEqual(['gun']);
    expect(run(book, 0, { ...cost(17), sessionId: 's2' }, { ...at, sessionId: 's2' })).toHaveLength(0);
    // Each session's own tokens are a scope of their own.
    expect(run(book, 1_600_000, { sessionId: 's2' }, { ...at, sessionId: 's2' }).map((c) => c.alert.id)).toEqual([
      's2:U-12:oturum:2',
    ]);
  });

  it('a new day, a new window period and another project are new scopes', () => {
    const book = new BudgetAlerts();
    const ths = [DAY, WINDOW, PROJECT];
    const notice = (f: Partial<BudgetFigures>) => book.update(ths, budgetEntries(ths, figures(f)), at).length;
    const day = (d: string, usd: number) => new Map([[d, usd]]);
    expect(notice({ dayCost: day('2026-11-22', 16) })).toBe(1);
    expect(notice({ dayCost: day('2026-11-23', 16), now: NOW + 24 * H })).toBe(1);
    const win = (period: number) => new Map([['five_hour', reading(70, { period })]]);
    expect(notice({ windows: win(1) })).toBe(1);
    expect(notice({ windows: win(1) })).toBe(0);
    expect(notice({ windows: win(2) })).toBe(1);
    expect(notice({ projectTokens: new Map([['p1', 24_000_000]]) })).toBe(1);
    expect(notice({ projectTokens: new Map([['p1', 25_000_000]]) })).toBe(0);
  });

  it('an unknown figure notices nothing', () => {
    const book = new BudgetAlerts();
    const entries = budgetEntries([SESSION, WINDOW], figures({ sessionTokens: undefined }));
    expect(book.update([SESSION, WINDOW], entries, at)).toEqual([]);
  });

  it("the session's end closes its alerts; a changed threshold closes its own and is said again", () => {
    const book = new BudgetAlerts();
    run(book, 1_600_000, { dayCost: new Map([['2026-11-22', 16]]) });
    expect(book.list().map((a) => a.detail)).toEqual(['oturum', 'gun']);
    const changed = { ...DAY, limit: 40 };
    expect(book.settle([SESSION, changed]).map((c) => [c.type, c.alert.detail])).toEqual([['cleared', 'gun']]);
    // 32 of 40 is 80 %: the new threshold speaks again.
    const entries = budgetEntries(
      [SESSION, changed],
      figures({ sessionTokens: 1_600_000, dayCost: new Map([['2026-11-22', 32]]) }),
    );
    expect(book.update([SESSION, changed], entries, at).map((c) => c.alert.detail)).toEqual(['gun']);
    expect(book.sessionEnded('s1').map((c) => c.type)).toEqual(['cleared', 'cleared']);
    expect(book.list()).toEqual([]);
  });
});

describe('[BRM-KULLANIM] "continue this once"', () => {
  it.each([
    [0, 2_000_000],
    [1, 2_400_000],
    [2, 2_800_000],
    [3, 3_200_000],
  ])('after %i raises the 2 million limit is %i', (raises, limit) => {
    expect(effectiveLimit(2_000_000, raises)).toBe(limit);
  });

  it('a raised session is measured against its raised limit, the first limit kept beside it', () => {
    const at = (raises: number, used: number) => only(SESSION, figures({ sessionTokens: used, raises }));
    expect(at(0, 2_000_000)).toMatchObject({ limit: 2_000_000, effectiveLimit: 2_000_000, pct: 100 });
    // 2 of 2.4 million is 83.3 %: going on, under the stop.
    expect(at(1, 2_000_000)).toMatchObject({ limit: 2_000_000, effectiveLimit: 2_400_000, pct: 83 });
    expect(blocks(at(1, 2_000_000))).toBe(false);
    expect(blocks(at(1, 2_400_000))).toBe(true);
    // 2.4 of 2.8 million is 85.7 %, of 3.2 million 75 %.
    expect(at(2, 2_400_000).pct).toBe(85);
    expect(at(3, 2_400_000).pct).toBe(75);
  });

  it('the raises apply to every threshold the session is measured against', () => {
    // Three raises take $20 to $32 and 85 % to 136 %.
    const f = figures({
      raises: 3,
      dayCost: new Map([['2026-11-22', 32]]),
      windows: new Map([['five_hour', reading(100)]]),
    });
    expect(only(DAY, f)).toMatchObject({ effectiveLimit: 32, pct: 100 });
    expect(only(WINDOW, f)).toMatchObject({ effectiveLimit: 136, pct: 73 });
  });

  it('a count that is not a whole number of raises raises nothing', () => {
    expect(effectiveLimit(20, -1)).toBe(20);
    expect(effectiveLimit(20, 1.5)).toBe(20);
    expect(effectiveLimit(20, Number.NaN)).toBe(20);
  });
});

describe('[BRM-KULLANIM] a limit window not yet seen', () => {
  it('a window never seen is unknown: nothing raised, nothing stopped', () => {
    const f = figures({ windows: new Map([['seven_day', reading(99)]]) });
    expect(only(WINDOW, f)).toMatchObject({ used: 0, pct: 0, known: false });
    expect(budgetStatus([WINDOW], f).blocking).toBe(false);
    const book = new BudgetAlerts();
    expect(book.update([WINDOW], budgetEntries([WINDOW], f), { sessionId: 's1', projectId: 'p1', now: NOW })).toEqual(
      [],
    );
  });

  it('a reading whose window has reset since says nothing of the new window', () => {
    const stale = figures({ windows: new Map([['five_hour', reading(99, { resetsAt: NOW })]]) });
    expect(only(WINDOW, stale)).toMatchObject({ known: false, pct: 0 });
    const live = figures({ windows: new Map([['five_hour', reading(99, { resetsAt: NOW + 1 })]]) });
    expect(only(WINDOW, live)).toMatchObject({ known: true, pct: 116 });
    // A reading with no reset time stays the window's.
    const open = figures({ windows: new Map([['five_hour', { usedPct: 85, period: 1, ts: NOW }]]) });
    expect(blocks(only(WINDOW, open))).toBe(true);
  });

  it('a reset starts the next period: the time passed, the share fell, or the reset moved', () => {
    const last = reading(60, { resetsAt: NOW, period: 4 });
    expect(windowPeriod(undefined, { usedPct: 60, ts: NOW })).toBe(1);
    expect(windowPeriod(last, { usedPct: 61, resetsAt: NOW, ts: NOW - 1 })).toBe(4);
    expect(windowPeriod(last, { usedPct: 61, resetsAt: NOW + 5 * H, ts: NOW })).toBe(5);
    // A fall of one point is noise; of more, a reset.
    expect(windowPeriod(last, { usedPct: 59, resetsAt: NOW, ts: NOW - 1 })).toBe(4);
    expect(windowPeriod(last, { usedPct: 58.9, resetsAt: NOW, ts: NOW - 1 })).toBe(5);
    // A reset time that moves by more than a minute is a new window.
    expect(windowPeriod(last, { usedPct: 60, resetsAt: NOW + 30_000, ts: NOW - 1 })).toBe(4);
    expect(windowPeriod(last, { usedPct: 60, resetsAt: NOW + 61_000, ts: NOW - 1 })).toBe(5);
  });
});

describe('[BRM-KULLANIM] the local day', () => {
  const dayCost = new Map([
    ['2026-11-21', 19],
    ['2026-11-22', 2],
  ]);

  it('east of UTC: in Istanbul the 22nd begins at 21:00 UTC on the 21st', () => {
    const before = only(DAY, figures({ dayCost, now: Date.UTC(2026, 10, 21, 20, 59, 59, 999) }));
    const after = only(DAY, figures({ dayCost, now: Date.UTC(2026, 10, 21, 21, 0, 0) }));
    expect([before.day, before.used, before.pct]).toEqual(['2026-11-21', 19, 95]);
    expect([after.day, after.used, after.pct]).toEqual(['2026-11-22', 2, 10]);
  });

  it('west of UTC: in New York (UTC-5) the 22nd begins at 05:00 UTC on the 22nd', () => {
    const at = (now: number) => only(DAY, figures({ dayCost, now, offsetMinutes: -300 })).day;
    expect(at(Date.UTC(2026, 10, 22, 4, 59, 59, 999))).toBe('2026-11-21');
    expect(at(Date.UTC(2026, 10, 22, 5, 0, 0))).toBe('2026-11-22');
  });

  it('the same moment is another day at another offset', () => {
    const now = Date.UTC(2026, 10, 21, 22, 30, 0);
    expect(only(DAY, figures({ dayCost, now, offsetMinutes: 0 })).day).toBe('2026-11-21');
    expect(only(DAY, figures({ dayCost, now, offsetMinutes: IST })).day).toBe('2026-11-22');
  });
});

describe('[BRM-KULLANIM] the reason the prompt hook gives', () => {
  it('names the threshold, the amount against the limit and what to do, in Turkish', () => {
    const item = only(SESSION, figures({ sessionTokens: 2_100_000 }));
    expect(budgetReason(SESSION, item, 'tr')).toBe(
      `${brand.name}: bütçe eşiği doldu (bu oturumun belirteci: 2,1 milyon / 2 milyon). Bu istek ajana gitmedi. Sürdürmek için Atölye'nin dikkat şeridinde «Bu kez devam» de ya da sınırı yükselt; sonra isteği yeniden gönder.`,
    );
  });

  it("in English, with today's estimated amount in dollars against the raised limit", () => {
    const stop: BudgetThreshold = { ...DAY, action: 'stop' };
    const item = only(stop, figures({ raises: 1, dayCost: new Map([['2026-11-22', 24.5]]) }));
    expect(budgetReason(stop, item, 'en')).toBe(
      `${brand.name}: the budget threshold is reached ($24.50 of $24.00, today's estimated amount at list price). This request did not reach the agent. To go on, choose “Continue this once” in the Workshop's attention strip or raise the limit, then send the request again.`,
    );
  });

  it('names what a threshold counts as a phrase inside a sentence', () => {
    expect(budgetWhat('sessionTokens', undefined, 'tr')).toBe('bu oturumun belirteci');
    expect(budgetWhat('dayCost', undefined, 'en')).toBe("today's estimated amount at list price");
    expect(budgetWhat('windowPct', undefined, 'tr')).toBe('5 saatlik sınır');
    expect(budgetWhat('windowPct', 'seven_day', 'en')).toBe('the weekly limit');
    // A window says nothing of a kind that has none.
    expect(budgetWhat('projectTokens', 'seven_day', 'en')).toBe("this project's tokens");
  });

  it('a window by its name and its share', () => {
    const item = only(WINDOW, figures({ windows: new Map([['five_hour', reading(91.7)]]) }));
    expect(budgetReason(WINDOW, item, 'tr')).toContain('(5 saatlik sınır: %91 / %85)');
    expect(budgetReason({ ...WINDOW, window: 'seven_day' }, item, 'en')).toContain('(91% of 85%, the weekly limit)');
  });
});

describe('[BRM-KULLANIM] the head of the budget alert', () => {
  it('says 80%, reached, or reached on a stop threshold, with what the threshold counts', () => {
    expect(budgetAlertHead({ kind: 'sessionTokens', action: 'stop', share: 80 }, 'en')).toBe(
      "80% of a budget threshold is used (this session's tokens)",
    );
    expect(budgetAlertHead({ kind: 'dayCost', action: 'warn', share: 100 }, 'tr')).toBe(
      'Bütçe eşiği doldu (bugünkü tahmini tutar, liste fiyatıyla)',
    );
    expect(budgetAlertHead({ kind: 'windowPct', action: 'stop', share: 100, window: 'seven_day' }, 'en')).toBe(
      'A stop threshold is reached (the weekly limit); if the guard hook is on, the next request stops',
    );
    expect(budgetAlertHead({ kind: 'projectTokens', action: 'stop', share: 100 }, 'tr')).toBe(
      'Durdurma eşiği doldu (bu projenin belirteci); koruma kancası kuruluysa sonraki istek durur',
    );
  });

  it('keeps the general sentence for an alert that does not say what it is about', () => {
    expect(budgetAlertHead(undefined, 'tr')).toBe('Koyduğun bütçe eşiğine yaklaştı ya da eşiği aştı');
    expect(budgetAlertHead(undefined, 'en')).toBe('Close to or past the budget you set');
  });
});
