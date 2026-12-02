// group: BRM-KULLANIM
// Price rows from the engine's settings file (docs/07 §5). A made-up table keeps core free of
// model names; every expected row is written out by hand.
import { describe, expect, it } from 'vitest';
import { matchPrefix } from './price.ts';
import { PriceOverrides, type PriceRow, withPriceOverrides } from './price-config.ts';

const p = (input: number) => ({
  input,
  cacheWrite5m: input * 2,
  cacheWrite1h: input * 3,
  cacheRead: input / 2,
  output: input * 4,
});
const A: PriceRow = { prefix: 'model-a', label: 'Model A', prices: p(1) };
const A1: PriceRow = {
  prefix: 'model-a-1',
  label: 'Model A.1',
  prices: p(10),
  above: { promptTokens: 100, prices: p(20) },
};
const TABLE = [A, A1];

describe('[BRM-KULLANIM] price rows from the settings file', () => {
  it('reads a whole block; a bad date, a negative or missing price, or an upper-case prefix is refused', () => {
    const ok = { asOf: '2026-12-01', models: { 'model-a': p(2) } };
    expect(PriceOverrides.safeParse(ok).success).toBe(true);
    for (const bad of [
      { ...ok, asOf: '2026-13-01' },
      { ...ok, asOf: '1 Dec 2026' },
      { asOf: '2026-12-01', models: { 'model-a': { ...p(2), input: -1 } } },
      { asOf: '2026-12-01', models: { 'model-a': { input: 1, output: 4 } } },
      { asOf: '2026-12-01', models: { 'Model-A': p(2) } },
      { asOf: '2026-12-01' },
      { models: { 'model-a': p(2) } },
    ]) {
      expect(PriceOverrides.safeParse(bad).success).toBe(false);
    }
  });

  it('without rows the table stays as it is, each row dated', () => {
    expect(withPriceOverrides(TABLE, '2026-11-20', undefined)).toEqual([
      { prefix: 'model-a', label: 'Model A', prices: p(1), asOf: '2026-11-20' },
      {
        prefix: 'model-a-1',
        label: 'Model A.1',
        prices: p(10),
        above: { promptTokens: 100, prices: p(20) },
        asOf: '2026-11-20',
      },
    ]);
  });

  it('a row replaces the one of its prefix whole and keeps its label; a new prefix adds a row', () => {
    const merged = withPriceOverrides(TABLE, '2026-11-20', {
      asOf: '2026-12-01',
      models: { 'model-a-1': p(5), 'model-b': { ...p(7), label: 'Model B' }, 'model-c': p(9) },
    });
    expect(merged).toEqual([
      { prefix: 'model-a', label: 'Model A', prices: p(1), asOf: '2026-11-20' },
      // Replaced whole: the tier of the old row is gone.
      { prefix: 'model-a-1', label: 'Model A.1', prices: p(5), asOf: '2026-12-01' },
      { prefix: 'model-b', label: 'Model B', prices: p(7), asOf: '2026-12-01' },
      // No label given and no row to take one from: the prefix names it.
      { prefix: 'model-c', label: 'model-c', prices: p(9), asOf: '2026-12-01' },
    ]);
  });

  it('the longest prefix still wins: a row for a short prefix does not take over a longer one', () => {
    const merged = withPriceOverrides(TABLE, '2026-11-20', { asOf: '2026-12-01', models: { 'model-a': p(3) } });
    expect(matchPrefix(merged, 'model-a-1-20261101')?.prices.input).toBe(10);
    expect(matchPrefix(merged, 'model-a-20261101')?.prices.input).toBe(3);
  });

  it('a row can bring its own tier', () => {
    const merged = withPriceOverrides(TABLE, '2026-11-20', {
      asOf: '2026-12-01',
      models: { 'model-b': { ...p(1), above: { promptTokens: 50, ...p(2) } } },
    });
    expect(merged.find((r) => r.prefix === 'model-b')?.above).toEqual({ promptTokens: 50, prices: p(2) });
  });
});
