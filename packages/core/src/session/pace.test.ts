// group: BRM-TAHMIN
// A session's pace and context forecast (docs/09 §6). Every expected number is worked out by
// hand in the comment beside it.
import { describe, expect, it } from 'vitest';
import type { SeyirEvent } from '../events/schema.ts';
import { contextByTurn } from '../usage/usage.ts';
import { PACE_WINDOW_MS, sessionBurn, sessionContextForecast, steadyBurn } from './pace.ts';

const T0 = 1_795_176_000_000;
const S = 1000;
const MIN = 60 * S;
let seq = 0;

type Kind = SeyirEvent['kind'];
type Of<K extends Kind> = Extract<SeyirEvent, { kind: K }>;
type Fields<K extends Kind> = Omit<Of<K>, 'id' | 'ts' | 'sessionId' | 'agent' | 'channel' | 'kind'>;

function ev<K extends Kind>(kind: K, fields: Fields<K>, ts: number, channel: SeyirEvent['channel'] = 'hook') {
  seq += 1;
  return {
    id: `Q${String(seq).padStart(25, '0')}`,
    ts,
    sessionId: 's1',
    agent: 'claude-code',
    channel,
    kind,
    ...fields,
  } as unknown as SeyirEvent;
}

const request = (ts: number, tokens: { input: number; output: number; cacheWrite: number }, costUsd?: number) =>
  ev(
    'usage.request',
    {
      model: 'model-a',
      inputTokens: tokens.input,
      outputTokens: tokens.output,
      cacheReadTokens: 5000,
      cacheWriteTokens: tokens.cacheWrite,
      ...(costUsd === undefined ? {} : { costUsd }),
    },
    ts,
    'otel',
  );

// Started at 0 s, asked at 1 s; a request at 60 s (100 + 200 + 300 = 600 tokens, $0.06); a test
// runs 61–181 s; a request at 240 s (200 + 100 + 0 = 300 tokens, $0.03); the turn ends at 300 s.
// Every gap is two minutes or less, so the session was at work from 0 to 300 s; after the turn
// it waits for the person, which is not active time.
const work = [
  ev('session.started', { source: 'startup', cwd: '/Users/demo/shop' }, T0),
  ev('prompt.submitted', { length: 4, preview: 'test' }, T0 + 1 * S),
  request(T0 + 60 * S, { input: 100, output: 200, cacheWrite: 300 }, 0.06),
  ev('tool.started', { toolUseId: 'b1', tool: 'Bash', category: 'test', paths: [], shell: true }, T0 + 61 * S),
  ev('tool.finished', { toolUseId: 'b1', tool: 'Bash', ok: true, interrupted: false }, T0 + 181 * S),
  request(T0 + 240 * S, { input: 200, output: 100, cacheWrite: 0 }, 0.03),
  ev('turn.completed', { backgroundTasks: 0 }, T0 + 300 * S),
];

describe('[BRM-TAHMIN] the pace: tokens per active minute over the last ten minutes (docs/09 §6)', () => {
  it('ten minutes after the start: both requests over the five active minutes', () => {
    // 900 tokens / 5 min = 180 a minute; $0.09 over 1/12 hour = $1.08 an hour. Cache reads are
    // left out of the total (docs/07 §4).
    const burn = sessionBurn(work, T0 + 10 * MIN);
    expect(burn).toMatchObject({ ok: true, tokensPerMin: 180, activeMs: 300 * S, requests: 2, windowMs: 10 * MIN });
    expect(burn.ok && burn.usdPerHour).toBeCloseTo(1.08, 10);
  });

  it('twelve minutes after: the window starts at 2 min, so one request over three active minutes', () => {
    // Window (120 s, 720 s]: the request at 240 s, 300 tokens; active 120–300 s = 3 min.
    // 300 / 3 = 100 a minute; $0.03 over 0.05 hour = $0.60 an hour.
    const burn = sessionBurn(work, T0 + 12 * MIN);
    expect(burn).toMatchObject({ ok: true, tokensPerMin: 100, activeMs: 180 * S, requests: 1 });
    expect(burn.ok && burn.usdPerHour).toBeCloseTo(0.6, 10);
  });

  it('nothing spent in the window: not rising; never a request: no data', () => {
    expect(sessionBurn(work, T0 + 20 * MIN)).toEqual({ ok: false, reason: 'not-rising' });
    expect(sessionBurn(work.slice(0, 2), T0 + 5 * MIN)).toEqual({ ok: false, reason: 'no-data' });
  });

  it('a price that is not known leaves the dollars out, the tokens stay', () => {
    const unpriced = work.map((e) => (e.kind === 'usage.request' ? { ...e, costUsd: undefined } : e));
    const burn = sessionBurn(unpriced, T0 + 10 * MIN);
    expect(burn).toMatchObject({ ok: true, tokensPerMin: 180 });
    expect(burn).not.toHaveProperty('usdPerHour');
  });

  it('reads ten minutes', () => {
    expect(PACE_WINDOW_MS).toBe(10 * MIN);
  });

  it('worked out again, it stays unless it moved by a tenth or its pricing changed (docs/09 §1.5)', () => {
    const shown = {
      ok: true as const,
      tokensPerMin: 180,
      usdPerHour: 1.08,
      activeMs: 300 * S,
      requests: 2,
      windowMs: 10 * MIN,
    };
    // The window ten seconds on: 900 tokens over 290 s, 186.2 a minute, 3.4% more: it stays.
    // 198 a minute is a tenth more: it moves.
    expect(steadyBurn(shown, { ...shown, tokensPerMin: 900 / (290 / 60), activeMs: 290 * S })).toBe(true);
    expect(steadyBurn(shown, { ...shown, tokensPerMin: 198 })).toBe(false);
    const { usdPerHour: _usd, ...unpriced } = shown;
    expect(steadyBurn(shown, unpriced)).toBe(false);
    expect(steadyBurn({ ok: false, reason: 'not-rising' }, { ok: false, reason: 'not-rising' })).toBe(true);
    expect(steadyBurn({ ok: false, reason: 'not-rising' }, shown)).toBe(false);
  });
});

const snapshot = (pct: number, ts: number) =>
  ev('usage.snapshot', { contextPct: pct, rateLimits: [] }, ts, 'statusline');
const turnAt = (pct: number, ts: number) => [snapshot(pct, ts), ev('turn.completed', { backgroundTasks: 0 }, ts + S)];

describe('[BRM-TAHMIN] context: turns left until the conversation is summarized (docs/09 §6)', () => {
  it('the fill at the end of each turn, and the median growth per turn', () => {
    // Turns end at 20, 24, 29, 33, 38 %. Growth 4, 5, 4, 5 → sorted 4, 4, 5, 5.
    // Median (position 1.5) 4.5 · upper quartile (2.25) 5 · lower quartile (0.75) 4.
    // Room up to the assumed 90 %: 52. Turns: low ⌊52 / 5⌋ = 10, mid round(52 / 4.5 = 11.56) = 12,
    // high ⌈52 / 4⌉ = 13.
    const events = [20, 24, 29, 33, 38].flatMap((pct, i) => turnAt(pct, T0 + i * MIN));
    expect(contextByTurn(events, () => undefined)).toEqual([20, 24, 29, 33, 38]);
    expect(sessionContextForecast(events)).toEqual({
      ok: true,
      perTurnPct: 4.5,
      turnsLeft: { low: 10, mid: 12, high: 13 },
      approximate: true,
      samples: 4,
    });
  });

  it('starts again after a summary, and a turn with only the old fill adds nothing', () => {
    // 50, 60, 70 %; summarized at 3 min; a turn ends before any new reading (left out); then 20
    // and 25 %. Two turns are one change: too few.
    const events = [
      ...turnAt(50, T0),
      ...turnAt(60, T0 + MIN),
      ...turnAt(70, T0 + 2 * MIN),
      ev('compact.finished', { trigger: 'auto' }, T0 + 3 * MIN),
      ev('turn.completed', { backgroundTasks: 0 }, T0 + 3 * MIN + S),
      ...turnAt(20, T0 + 4 * MIN),
      ...turnAt(25, T0 + 5 * MIN),
    ];
    expect(contextByTurn(events, () => undefined)).toEqual([20, 25]);
    expect(sessionContextForecast(events)).toEqual({ ok: false, reason: 'too-few-samples' });
  });

  it('events out of order are put in time order first', () => {
    const events = [20, 24, 29, 33, 38].flatMap((pct, i) => turnAt(pct, T0 + i * MIN)).reverse();
    expect(sessionContextForecast(events)).toMatchObject({ ok: true, perTurnPct: 4.5 });
  });

  it('no fill known: no data', () => {
    expect(sessionContextForecast(work.filter((e) => e.kind !== 'usage.request'))).toEqual({
      ok: false,
      reason: 'no-data',
    });
  });
});
