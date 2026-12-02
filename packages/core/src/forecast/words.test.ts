// group: BRM-TAHMIN
// The forecasts in words (docs/09 §1): rounding to the minute under 10 minutes, to 5 minutes under
// 2 hours, to the quarter hour under a day and to the hour above, a range widened outwards, the
// basis, and the reason sentences of the table. Every expected sentence is worked out by hand from
// those rules.
import { describe, expect, it } from 'vitest';
import type { LimitWindow } from '../api/schemas.ts';
import { burnText, contextText, limitText, projectText, reasonText, remainingText } from './words.ts';

const T = Date.UTC(2026, 10, 21, 12, 0, 0);
const S = 1000;
const MIN = 60 * S;
const HOUR = 60 * MIN;

describe('[BRM-TAHMIN] the time left in words', () => {
  it('rounds the low end down and the high end up, each by its own step', () => {
    // 113 min is under 2 hours: down to 5 minutes, 110. 157 min is over 2 hours: up to the quarter, 165.
    const r = { low: 113 * MIN, mid: 130 * MIN, high: 157 * MIN };
    expect(remainingText(r, 'tr')).toBe('Kalan: yaklaşık 1 sa 50 dk – 2 sa 45 dk');
    expect(remainingText(r, 'en')).toBe('Left: about 1 h 50 min – 2 h 45 min');
  });

  it('a day or more is said in days and hours, rounded to the hour', () => {
    // 30 h 20 min rounds down to 30 h, a day and 6 hours; 50 h 10 min rounds up to 51 h.
    const r = { low: 30 * HOUR + 20 * MIN, mid: 40 * HOUR, high: 50 * HOUR + 10 * MIN };
    expect(remainingText(r, 'tr')).toBe('Kalan: yaklaşık 1 gün 6 sa – 2 gün 3 sa');
    expect(remainingText(r, 'en')).toBe('Left: about 1 d 6 h – 2 d 3 h');
    // Just under a day still rounds to the quarter hour: 23 h 50 min up to 24 h, said as a day.
    expect(remainingText({ low: 23 * HOUR, mid: 23 * HOUR, high: 23 * HOUR + 50 * MIN }, 'tr')).toBe(
      'Kalan: yaklaşık 23 sa – 1 gün',
    );
  });

  it('says "under a minute", starts at a minute, and gives one value for equal ends', () => {
    expect(remainingText({ low: 10 * S, mid: 20 * S, high: 50 * S }, 'tr')).toBe('Kalan: bir dakikadan az');
    expect(remainingText({ low: 10 * S, mid: 20 * S, high: 50 * S }, 'en')).toBe('Left: under a minute');
    // 90 s rounds up to 2 minutes; 20 s rounds down to nothing and starts at a minute.
    expect(remainingText({ low: 20 * S, mid: 50 * S, high: 90 * S }, 'tr')).toBe('Kalan: yaklaşık 1 dk – 2 dk');
    expect(remainingText({ low: 5 * MIN, mid: 5 * MIN, high: 5 * MIN }, 'tr')).toBe('Kalan: yaklaşık 5 dk');
    // Exactly a minute at the high end is not under a minute; the low end meets it.
    expect(remainingText({ low: 30 * S, mid: 45 * S, high: 60 * S }, 'tr')).toBe('Kalan: yaklaşık 1 dk');
  });

  it('a project forecast gives its basis; a rough one says so', () => {
    const rough = {
      ok: true as const,
      progress: 0.5,
      doneSteps: 2,
      totalSteps: 4,
      measuredSteps: 2,
      // 20 min stays 20; 32 min rounds up to 35.
      remainingActiveMs: { low: 20 * MIN, mid: 25 * MIN, high: 32 * MIN },
      confidence: 'low' as const,
    };
    expect(projectText(rough, 'tr')).toEqual({
      text: 'Kalan: yaklaşık 20 dk – 35 dk',
      basis: '(etkin çalışma; kaba tahmin, biten 2 adıma göre)',
    });
    expect(projectText({ ...rough, measuredSteps: 6, confidence: 'medium' }, 'en')).toEqual({
      text: 'Left: about 20 min – 35 min',
      basis: '(active work; from 6 finished steps)',
    });
    expect(projectText({ ok: false, reason: 'too-early' }, 'tr')).toEqual({
      text: 'En az iki adım bitince süre tahmini verebilirim',
    });
  });

  it('every reason of the table has its sentence', () => {
    expect(reasonText('no-data', 'tr')).toBe('Henüz ölçüm yok');
    expect(reasonText('too-few-samples', 'tr')).toBe('Tahmin için biraz daha çalışması gerekiyor');
    expect(reasonText('not-rising', 'tr')).toBe('Şu an kullanım artmıyor');
    expect(reasonText('no-plan', 'tr')).toBe('Plan yok. Ajandan plan çıkarmasını iste');
    expect(reasonText('too-early', 'tr')).toBe('En az iki adım bitince süre tahmini verebilirim');
    expect(reasonText('already-done', 'tr')).toBe('Planın bütün adımları tamamlandı');
    expect(reasonText('untracked', 'tr')).toBe('Bu planda hangi adımın bittiği görünmüyor; süre tahmini veremem');
    expect(reasonText('untracked', 'en')).toBe(
      'This plan does not show which steps are done, so I cannot estimate the time',
    );
  });
});

describe('[BRM-TAHMIN] a limit window in words', () => {
  const forecast = {
    ok: true as const,
    pctPerHour: 57,
    hitsAt: T + 40 * MIN,
    earliest: T + 31 * MIN,
    latest: T + 55 * MIN,
    verdict: 'before-reset' as const,
    shortfallMs: 40 * MIN,
    samples: 9,
    lookbackMs: 45 * MIN,
    at: T,
  };
  const reading = (extra: Partial<LimitWindow> = {}): LimitWindow => ({
    kind: 'five_hour',
    usedPct: 62,
    resetsAt: T + 80 * MIN,
    measuredAt: T,
    agent: 'claude-code',
    forecast,
    ...extra,
  });

  it('says when it runs out at this pace, as an estimate; on hover the range, widened outwards, and the readings', () => {
    // 31 min rounds down to 30; 55 min stays 55; the middle, 40 min, stays 40.
    expect(limitText(reading(), T, 'tr')).toEqual({
      text: '→ bu hızla ~40 dk sonra dolar',
      basis: 'dolma aralığı: 30 dk – 55 dk · son 45 dk içindeki 9 ölçüme göre',
      estimate: true,
      reset: false,
    });
    expect(limitText(reading(), T, 'en')).toEqual({
      text: '→ at this pace, used up in ~40 min',
      basis: 'when it runs out: 30 min – 55 min · from 9 readings in the last 45 min',
      estimate: true,
      reset: false,
    });
    const { latest: _late, ...noLatest } = forecast;
    expect(limitText(reading({ forecast: noLatest }), T, 'tr').basis).toBe(
      'en erken dolma: 30 dk · son 45 dk içindeki 9 ölçüme göre',
    );
  });

  it('a window that lasts until its reset is enough at this pace; one about to run out says so', () => {
    expect(limitText(reading({ forecast: { ...forecast, verdict: 'after-reset' } }), T, 'tr')).toMatchObject({
      text: 'bu hızla yeter',
      estimate: true,
    });
    const soon = { ...forecast, hitsAt: T + 40 * S, earliest: T + 20 * S, latest: T + 70 * S };
    expect(limitText(reading({ forecast: soon }), T, 'tr')).toEqual({
      text: '→ bu hızla bir dakika içinde dolar',
      basis: 'dolma aralığı: hemen – 2 dk · son 45 dk içindeki 9 ölçüme göre',
      estimate: true,
      reset: false,
    });
  });

  it("a week's window is said in days and hours", () => {
    // 76 h 20 min rounds to 76 h: 3 days 4 hours. 71 h 40 min rounds down to 71 h, 81 h 10 min up to 82 h.
    const week = reading({
      kind: 'seven_day',
      resetsAt: T + 5 * 24 * HOUR,
      forecast: {
        ...forecast,
        hitsAt: T + 76 * HOUR + 20 * MIN,
        earliest: T + 71 * HOUR + 40 * MIN,
        latest: T + 81 * HOUR + 10 * MIN,
        samples: 2881,
        lookbackMs: 24 * HOUR,
      },
    });
    expect(limitText(week, T, 'tr')).toEqual({
      text: '→ bu hızla ~3 gün 4 sa sonra dolar',
      basis: 'dolma aralığı: 2 gün 23 sa – 3 gün 10 sa · son 1 gün içindeki 2881 ölçüme göre',
      estimate: true,
      reset: false,
    });
    expect(limitText(week, T, 'en').text).toBe('→ at this pace, used up in ~3 d 4 h');
  });

  it('a reset window, a full one and one without a number', () => {
    expect(limitText(reading({ resetsAt: T }), T, 'tr')).toEqual({
      text: 'sıfırlandı; yeni ölçüm bekleniyor',
      reset: true,
    });
    expect(limitText(reading({ usedPct: 100 }), T, 'tr').text).toBe('doldu');
    expect(limitText(reading({ forecast: { ok: false, reason: 'too-few-samples' } }), T, 'tr')).toEqual({
      text: 'Tahmin için biraz daha çalışması gerekiyor',
      reset: false,
    });
    const week = reading({ kind: 'seven_day', forecast: { ...forecast, samples: 2881, lookbackMs: 24 * HOUR } });
    expect(limitText(week, T, 'tr').basis).toBe('dolma aralığı: 30 dk – 55 dk · son 1 gün içindeki 2881 ölçüme göre');
  });
});

describe('[BRM-TAHMIN] the pace and the context in words', () => {
  it('tokens per active minute, dollars per hour when priced, and the requests it stands on', () => {
    const burn = {
      ok: true as const,
      tokensPerMin: 180,
      usdPerHour: 1.08,
      activeMs: 5 * MIN,
      requests: 2,
      windowMs: 10 * MIN,
    };
    expect(burnText(burn, 'tr')).toEqual({
      text: 'dakikada 180 belirteç · saatte ~1,08 $',
      basis: 'son 10 dk içindeki 2 model çağrısına göre, etkin 5 dk',
    });
    expect(burnText(burn, 'en')).toEqual({
      text: '180 tokens a minute · ~$1.08 an hour',
      basis: 'from 2 model calls in the last 10 min, 5 min active',
    });
    // A subscriber does not pay by the hour: the dollars are what it would cost without one.
    expect(burnText(burn, 'tr', true).text).toBe('dakikada 180 belirteç · aboneliğin dışında olsaydı saatte ~1,08 $');
    expect(burnText(burn, 'en', true).text).toBe('180 tokens a minute · ~$1.08 an hour without a subscription');
    const one = { ok: true as const, tokensPerMin: 100, activeMs: 3 * MIN, requests: 1, windowMs: 10 * MIN };
    expect(burnText(one, 'en')).toEqual({
      text: '100 tokens a minute',
      basis: 'from 1 model call in the last 10 min, 3 min active',
    });
    expect(burnText(one, 'tr', true).text).toBe('dakikada 100 belirteç');
    // 18,250 a minute is said as 18 thousand.
    expect(burnText({ ...one, tokensPerMin: 18_250.4 }, 'tr').text).toBe('dakikada 18 bin belirteç');
    expect(burnText({ ok: false, reason: 'not-rising' }, 'tr')).toEqual({ text: 'Şu an kullanım artmıyor' });
  });

  it('turns left until the summary, and whether the threshold was assumed', () => {
    const ctx = {
      ok: true as const,
      perTurnPct: 4.5,
      turnsLeft: { low: 10, mid: 12, high: 13 },
      approximate: true,
      samples: 4,
    };
    expect(contextText(ctx, 'tr')).toEqual({
      text: '~12 tur sonra özet',
      basis: 'son 4 turdaki büyümeye göre; özetleme eşiği %90 sayıldı',
    });
    expect(contextText({ ...ctx, turnsLeft: { low: 1, mid: 1 }, approximate: false }, 'en')).toEqual({
      text: 'summary in ~1 turn',
      basis: 'from the growth over the last 4 turns',
    });
    expect(contextText({ ...ctx, turnsLeft: { low: 0, mid: 0 } }, 'tr')?.text).toBe('özet yakın');
    expect(contextText({ ok: false, reason: 'too-few-samples' }, 'tr')).toBeUndefined();
  });
});
