// group: BRM-KULLANIM
// Claude price table (docs/07 §5). Expected numbers are typed from the docs/07 table, which
// was read from the official price page; costs are worked out by hand below each case.
import { requestCost } from '@seyir/core';
import { describe, expect, it } from 'vitest';
import {
  CLAUDE_PRICES,
  CLAUDE_PRICES_DATE,
  CLAUDE_PRICES_SOURCE,
  claudeCodePricing,
  claudeCodePricingWith,
} from './prices.ts';

describe('[BRM-KULLANIM] Claude price table', () => {
  it('has one row per model in the docs/07 table with its five prices', () => {
    const rows = Object.fromEntries(
      CLAUDE_PRICES.map((r) => [
        r.label,
        [r.prices.input, r.prices.cacheWrite5m, r.prices.cacheWrite1h, r.prices.cacheRead, r.prices.output],
      ]),
    );
    expect(rows).toEqual({
      'Claude Fable 5.2': [8, 10, 16, 0.2, 40],
      'Claude Mythos 5.2': [8, 10, 16, 0.2, 40],
      'Claude Fable 5.1': [10, 12.5, 20, 0.25, 50],
      'Claude Mythos 5.1': [10, 12.5, 20, 0.25, 50],
      'Claude Fable 5': [10, 12.5, 20, 1, 50],
      'Claude Mythos 5': [10, 12.5, 20, 1, 50],
      'Claude Opus 5.5': [4, 5, 8, 0.2, 20],
      'Claude Opus 5': [5, 6.25, 10, 0.5, 25],
      'Claude Opus 4.8': [5, 6.25, 10, 0.5, 25],
      'Claude Opus 4.7': [5, 6.25, 10, 0.5, 25],
      'Claude Opus 4.6': [5, 6.25, 10, 0.5, 25],
      'Claude Opus 4.5': [5, 6.25, 10, 0.5, 25],
      'Claude Opus 4.1': [15, 18.75, 30, 1.5, 75],
      'Claude Opus 4': [15, 18.75, 30, 1.5, 75],
      'Claude Sonnet 5.5': [2, 2.5, 4, 0.1, 10],
      'Claude Sonnet 5': [2, 2.5, 4, 0.2, 10],
      'Claude Sonnet 4.6': [3, 3.75, 6, 0.3, 15],
      'Claude Sonnet 4.5': [3, 3.75, 6, 0.3, 15],
      'Claude Sonnet 4': [3, 3.75, 6, 0.3, 15],
      'Claude Haiku 5.5': [0.1, 0.125, 0.2, 0.01, 0.5],
      'Claude Haiku 4.5': [1, 1.25, 2, 0.1, 5],
    });
    expect(claudeCodePricing('claude-haiku-5-5')?.above).toEqual({
      promptTokens: 100_000,
      prices: { input: 0.5, cacheWrite5m: 0.625, cacheWrite1h: 1, cacheRead: 0.05, output: 2.5 },
    });
  });

  it('every price says the day it was read and the page it came from (R-18)', () => {
    expect(CLAUDE_PRICES_DATE).toBe('2026-11-20');
    expect(CLAUDE_PRICES_SOURCE).toBe('https://platform.claude.com/docs/en/about-claude/pricing');
    expect(claudeCodePricing('claude-opus-5-5')?.asOf).toBe('2026-11-20');
    expect(claudeCodePricing('claude-sonnet-5-5[1m]')).toMatchObject({ asOf: '2026-11-20', contextWindow: 1_000_000 });
  });

  it('matches the longest prefix, so 4-1 and 4 do not mix', () => {
    const label = (id: string) => claudeCodePricing(id)?.label;
    expect(label('claude-opus-4-1-20250805')).toBe('Claude Opus 4.1');
    expect(label('claude-opus-4-20250514')).toBe('Claude Opus 4');
    expect(label('claude-opus-4-5-20251101')).toBe('Claude Opus 4.5');
    expect(label('claude-opus-5-5')).toBe('Claude Opus 5.5');
    expect(label('claude-opus-5')).toBe('Claude Opus 5');
    expect(label('claude-fable-5-2')).toBe('Claude Fable 5.2');
    expect(label('claude-sonnet-4-20250514')).toBe('Claude Sonnet 4');
  });

  it('reads cloud ids and the 1M suffix; an unknown model has no price, not zero', () => {
    expect(claudeCodePricing('us.anthropic.claude-sonnet-4-5-20250929-v1:0')?.label).toBe('Claude Sonnet 4.5');
    expect(claudeCodePricing('claude-opus-4-5@20251101')?.label).toBe('Claude Opus 4.5');
    expect(claudeCodePricing('claude-opus-5-5[1m]')).toMatchObject({
      label: 'Claude Opus 5.5',
      contextWindow: 1_000_000,
    });
    expect(claudeCodePricing('claude-opus-5-5')?.contextWindow).toBeUndefined();
    expect(claudeCodePricing('claude-instant-1')).toBeUndefined();
    expect(claudeCodePricing('gpt-5')).toBeUndefined();
    expect(claudeCodePricing('')).toBeUndefined();
  });

  it('rows from the settings file replace a row or add one; the longest prefix still wins (docs/07 §5)', () => {
    const one = { input: 1, cacheWrite5m: 1, cacheWrite1h: 1, cacheRead: 1, output: 1 };
    const pricing = claudeCodePricingWith({
      asOf: '2026-12-01',
      models: { 'claude-opus-4': one, 'claude-opus-9-1': { ...one, label: 'Claude Opus 9.1' } },
    });
    // Replaced: the label stays, the prices and the date are the person's.
    expect(pricing('claude-opus-4-20250514')).toEqual({ label: 'Claude Opus 4', prices: one, asOf: '2026-12-01' });
    // Opus 4.1 has a longer row of its own and keeps it.
    expect(pricing('claude-opus-4-1-20250805')).toMatchObject({
      label: 'Claude Opus 4.1',
      prices: { input: 15 },
      asOf: '2026-11-20',
    });
    // A model the table does not know, read the same way as the others (cloud id, 1M suffix).
    expect(claudeCodePricing('claude-opus-9-1')).toBeUndefined();
    expect(pricing('us.anthropic.claude-opus-9-1-v1:0[1m]')).toEqual({
      label: 'Claude Opus 9.1',
      prices: one,
      asOf: '2026-12-01',
      contextWindow: 1_000_000,
    });
    // Rows not named stay as they are; without rows it is the table itself.
    expect(pricing('claude-sonnet-5-5')).toEqual(claudeCodePricing('claude-sonnet-5-5'));
    expect(claudeCodePricingWith(undefined)).toBe(claudeCodePricing);
  });

  it('prices a request; Haiku 5.5 switches rows above 100,000 prompt tokens', () => {
    const opus = claudeCodePricing('claude-opus-5-5');
    const haiku = claudeCodePricing('claude-haiku-5-5');
    if (!opus || !haiku) throw new Error('missing row');
    // 1000 × 4 + 2000 × 5 + 100000 × 0.2 + 500 × 20 = 4000 + 10000 + 20000 + 10000 = 44000 µ$ → 0.044 $
    expect(requestCost(opus, { input: 1000, cacheWrite: 2000, cacheRead: 100_000, output: 500 })).toBeCloseTo(
      0.044,
      10,
    );
    // prompt 100,000 exactly: lower row. 100000 × 0.1 + 1000 × 0.5 = 10000 + 500 → 0.0105 $
    expect(requestCost(haiku, { input: 100_000, cacheWrite: 0, cacheRead: 0, output: 1000 })).toBeCloseTo(0.0105, 10);
    // prompt 100,001 (cache reads count): upper row. 1 × 0.5 + 100000 × 0.05 + 1000 × 2.5 = 0.5 + 5000 + 2500 → 0.0075005 $
    expect(requestCost(haiku, { input: 1, cacheWrite: 0, cacheRead: 100_000, output: 1000 })).toBeCloseTo(
      0.0075005,
      10,
    );
    // 2000 cache writes, 500 of them for an hour: 1500 × 5 + 500 × 8 = 7500 + 4000 = 11500 µ$ → 0.0115 $
    expect(requestCost(opus, { input: 0, cacheWrite: 2000, cacheWrite1h: 500, cacheRead: 0, output: 0 })).toBeCloseTo(
      0.0115,
      10,
    );
  });
});
