// group: BRM-KULLANIM
// Usage accounting (docs/07 §4). A made-up two-model price table keeps core free of agent
// names; every expected number is worked out by hand next to its case.
import { describe, expect, it } from 'vitest';
import type { SeyirEvent } from '../events/index.ts';
import { type ModelPrice, matchPrefix, noPricing, type Pricing } from './price.ts';
import { contextFill, dayOf, totalTokens, usageRollup, usageTotals } from './usage.ts';

const T0 = Date.UTC(2026, 10, 20, 10, 0, 0);
const A: ModelPrice = {
  label: 'A',
  prices: { input: 1, cacheWrite5m: 2, cacheWrite1h: 3, cacheRead: 0.5, output: 4 },
  contextWindow: 10_000,
};
const pricing: Pricing = (m) => (m === 'model-a' ? A : undefined);

let n = 0;
type Req = Partial<Extract<SeyirEvent, { kind: 'usage.request' }>>;
const req = (over: Req): SeyirEvent => ({
  id: `E${++n}`,
  ts: T0,
  sessionId: 's1',
  agent: 'claude-code',
  channel: 'otel',
  kind: 'usage.request',
  model: 'model-a',
  inputTokens: 0,
  outputTokens: 0,
  cacheReadTokens: 0,
  cacheWriteTokens: 0,
  ...over,
});
const snap = (over: Partial<Extract<SeyirEvent, { kind: 'usage.snapshot' }>>): SeyirEvent => ({
  id: `E${++n}`,
  ts: T0,
  sessionId: 's1',
  agent: 'claude-code',
  channel: 'statusline',
  kind: 'usage.snapshot',
  rateLimits: [],
  ...over,
});

// r1 main with its own cost, r2 inside a subagent without a cost, r3 a session-log copy.
const r1 = req({
  ts: T0 + 1000,
  inputTokens: 100,
  outputTokens: 50,
  cacheReadTokens: 1000,
  cacheWriteTokens: 200,
  costUsd: 0.01,
  querySource: 'main',
});
const r2 = req({ ts: T0 + 2000, inputTokens: 10, outputTokens: 5, agentId: 'sub1' });
const r3 = req({ ts: T0 + 3000, channel: 'transcript', inputTokens: 999, outputTokens: 999 });

describe('[BRM-KULLANIM] totals', () => {
  it('total tokens are input + output + cache write; cache reads stay apart', () => {
    expect(totalTokens({ input: 10, output: 20, cacheWrite: 5 })).toBe(35);
  });

  it('counts telemetry only when it exists and never adds the session log to it', () => {
    const t = usageTotals([r1, r2, r3], pricing);
    expect(t).toMatchObject({
      input: 110,
      output: 55,
      cacheRead: 1000,
      cacheWrite: 200,
      requests: 2,
      channel: 'otel',
      provenance: 'measured',
      // main: 100 + 50 + 200 = 350 · subagent: 10 + 5 + 0 = 15
      bySource: { main: 350, subagent: 15, auxiliary: 0 },
    });
    // r1 brings 0.01 from telemetry; r2 from the table: (10 × 1 + 5 × 4) / 1e6 = 0.00003
    expect(t.costUsd).toBeCloseTo(0.01003, 12);
    expect(t.costProvenance).toBe('estimated');
    expect(t.byModel['model-a']).toMatchObject({ input: 110, output: 55, cacheRead: 1000, cacheWrite: 200 });
  });

  it('uses the session log when there is no telemetry, and an unknown price stays unknown', () => {
    const a = req({ channel: 'transcript', inputTokens: 1, outputTokens: 2, cacheReadTokens: 3, cacheWriteTokens: 4 });
    const b = req({
      channel: 'transcript',
      model: 'model-b',
      inputTokens: 5,
      outputTokens: 6,
      querySource: 'auxiliary',
    });
    const t = usageTotals([a, b], pricing);
    expect(t).toMatchObject({ channel: 'transcript', provenance: 'estimated', costProvenance: 'unknown', requests: 2 });
    expect(t.costUsd).toBeUndefined();
    // model-a: (1 × 1 + 4 × 2 + 3 × 0.5 + 2 × 4) / 1e6 = 18.5 / 1e6
    expect(t.byModel['model-a']?.costUsd).toBeCloseTo(0.0000185, 12);
    expect(t.byModel['model-b']).toEqual({ input: 5, output: 6, cacheRead: 0, cacheWrite: 0 });
    // main: 1 + 2 + 4 = 7 · auxiliary: 5 + 6 = 11
    expect(t.bySource).toEqual({ main: 7, subagent: 0, auxiliary: 11 });
  });

  it('cache writes kept for an hour cost the hour price; without the split all are 5-minute writes', () => {
    // 200 written, 50 of them for an hour: (150 × 2 + 50 × 3) / 1e6 = 450 / 1e6
    const split = req({ channel: 'transcript', cacheWriteTokens: 200, cacheWrite1hTokens: 50 });
    expect(usageTotals([split], pricing).costUsd).toBeCloseTo(0.00045, 12);
    // No split given: 200 × 2 / 1e6 = 400 / 1e6
    const plain = req({ channel: 'transcript', cacheWriteTokens: 200 });
    expect(usageTotals([plain], pricing).costUsd).toBeCloseTo(0.0004, 12);
    // A split larger than the writes counts as all of them for an hour: 200 × 3 / 1e6 = 600 / 1e6
    const over = req({ channel: 'transcript', cacheWriteTokens: 200, cacheWrite1hTokens: 500 });
    expect(usageTotals([over], pricing).costUsd).toBeCloseTo(0.0006, 12);
    // The token totals do not change: the hour-long writes are part of the cache writes.
    expect(usageTotals([split], pricing)).toMatchObject({ cacheWrite: 200, input: 0, output: 0 });
  });

  it('every cost from telemetry is measured; no requests means no cost at all', () => {
    expect(usageTotals([r1], noPricing)).toMatchObject({ costUsd: 0.01, costProvenance: 'measured' });
    const none = usageTotals([snap({ costUsd: 3 })], pricing);
    expect(none).toMatchObject({
      requests: 0,
      channel: 'none',
      provenance: 'unknown',
      costProvenance: 'unknown',
      input: 0,
    });
    expect(none.costUsd).toBeUndefined();
  });

  it('an estimate carries the date of the price table behind it, the oldest when two differ', () => {
    const dated: Pricing = (m) =>
      m === 'model-a' ? { ...A, asOf: '2026-11-20' } : m === 'model-b' ? { ...A, asOf: '2026-09-01' } : undefined;
    const a = req({ channel: 'transcript', inputTokens: 1 });
    const b = req({ channel: 'transcript', model: 'model-b', inputTokens: 1 });
    expect(usageTotals([a], dated).pricesAsOf).toBe('2026-11-20');
    expect(usageTotals([a, b], dated).pricesAsOf).toBe('2026-09-01');
    // telemetry brought its own cost: no table was used, so no date
    expect(usageTotals([r1], dated)).not.toHaveProperty('pricesAsOf');
    // a table without a date says nothing
    expect(usageTotals([a], pricing)).not.toHaveProperty('pricesAsOf');
  });
});

describe('[BRM-KULLANIM] context', () => {
  it('takes the status line measurement when there is one', () => {
    const s = snap({ ts: T0 + 500, contextTokens: 84_000, contextWindow: 200_000, contextPct: 42 });
    expect(contextFill([s, r1], pricing)).toEqual({ tokens: 84_000, window: 200_000, pct: 42, provenance: 'measured' });
  });

  it('otherwise estimates from the last main request: input + cache read + cache write', () => {
    // r1: 100 + 1000 + 200 = 1300 tokens; window 10,000 from the price table → 13 %
    expect(contextFill([r1, r2], pricing)).toEqual({ tokens: 1300, window: 10_000, pct: 13, provenance: 'estimated' });
    // a window measured earlier wins over the table: 1300 / 200,000 = 0.65 %
    const w = snap({ ts: T0, contextWindow: 200_000 });
    expect(contextFill([w, r1], pricing)).toEqual({
      tokens: 1300,
      window: 200_000,
      pct: 0.65,
      provenance: 'estimated',
    });
  });

  it('gives no percentage without a window, and nothing without data', () => {
    const b = req({ model: 'model-b', inputTokens: 7 });
    expect(contextFill([b], pricing)).toEqual({ tokens: 7, provenance: 'estimated' });
    expect(contextFill([r2], pricing)).toBeUndefined();
    expect(contextFill([], pricing)).toBeUndefined();
  });
});

describe('[BRM-KULLANIM] daily rollup', () => {
  const late = req({ ts: Date.UTC(2026, 10, 20, 23, 30), inputTokens: 1, outputTokens: 1, costUsd: 0.5 });
  const next = req({ ts: Date.UTC(2026, 10, 21, 0, 30), inputTokens: 2, outputTokens: 2, costUsd: 0.25 });
  const unknown = req({ ts: Date.UTC(2026, 10, 21, 1, 0), model: 'model-b', inputTokens: 3 });

  it('splits by model and local day from the same channel as the totals', () => {
    expect(usageRollup([late, next, unknown, r3], pricing)).toEqual([
      row('model-a', '2026-11-20', 1, 1, 0.5),
      row('model-a', '2026-11-21', 2, 2, 0.25),
      {
        model: 'model-b',
        day: '2026-11-21',
        inputTokens: 3,
        outputTokens: 0,
        cacheReadTokens: 0,
        cacheCreationTokens: 0,
        sourceChannel: 'otel',
        costProvenance: 'unknown',
      },
    ]);
    // three hours ahead of UTC both model-a requests fall on the 21st: 0.5 + 0.25
    expect(usageRollup([late, next], pricing, 180)).toEqual([row('model-a', '2026-11-21', 3, 3, 0.75)]);
    expect(usageRollup([snap({})], pricing)).toEqual([]);
  });

  it('a cost worked out from the price table makes its row estimated, even next to a measured one', () => {
    // 1 000 000 input tokens at 1 $/M from the table: 1 $; with the measured 0.5 $ in the same row.
    const priced = req({ ts: Date.UTC(2026, 10, 20, 22, 0), inputTokens: 1_000_000 });
    expect(usageRollup([late, priced], pricing)).toEqual([
      { ...row('model-a', '2026-11-20', 1_000_001, 1, 1.5), costProvenance: 'estimated' },
    ]);
  });
});

function row(model: string, day: string, input: number, output: number, costUsd: number) {
  return {
    model,
    day,
    inputTokens: input,
    outputTokens: output,
    cacheReadTokens: 0,
    cacheCreationTokens: 0,
    costUsd,
    sourceChannel: 'otel',
    costProvenance: 'measured',
  };
}

describe('[BRM-KULLANIM] calendar day without Date', () => {
  it('matches the calendar, including leap days, offsets and times before 1970', () => {
    expect(dayOf(0)).toBe('1970-01-01');
    expect(dayOf(-1)).toBe('1969-12-31');
    expect(dayOf(Date.UTC(2028, 1, 29, 12))).toBe('2028-02-29');
    expect(dayOf(Date.UTC(2000, 0, 1))).toBe('2000-01-01');
    expect(dayOf(Date.UTC(2100, 2, 1))).toBe('2100-03-01');
    expect(dayOf(Date.UTC(2026, 10, 20, 22, 0), 180)).toBe('2026-11-21');
    expect(dayOf(Date.UTC(2026, 10, 20, 2, 0), -300)).toBe('2026-11-19');
  });

  it('matchPrefix takes the longest prefix', () => {
    const rows = [{ prefix: 'x-4' }, { prefix: 'x-4-1' }, { prefix: 'y' }];
    expect(matchPrefix(rows, 'x-4-1-2025')).toEqual({ prefix: 'x-4-1' });
    expect(matchPrefix(rows, 'x-4-2025')).toEqual({ prefix: 'x-4' });
    expect(matchPrefix(rows, 'z')).toBeUndefined();
  });
});
