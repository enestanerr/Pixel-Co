// Price rows the person writes in the engine's settings file (docs/07 §5). A row replaces the
// agent's row of the same model prefix, whole, tiers included; a new prefix adds a row. The
// longest prefix still wins over the merged table, so a row for a short prefix does not take
// over the models a longer row names.
import { z } from 'zod';
import type { ModelPrice, TokenPrices } from './price.ts';

const perMillion = z.number().finite().nonnegative();
const Prices = z.object({
  input: perMillion,
  cacheWrite5m: perMillion,
  cacheWrite1h: perMillion,
  cacheRead: perMillion,
  output: perMillion,
});

export const PriceRowConfig = Prices.extend({
  label: z.string().trim().min(1).max(60).optional(),
  /** Prices for a prompt above `promptTokens` (input, cache reads and writes), as tiered rows have. */
  above: Prices.extend({ promptTokens: z.number().int().positive() }).optional(),
});

export const PriceOverrides = z.object({
  /** The day the prices were read (YYYY-MM-DD); estimates made with them carry it. */
  asOf: z.string().regex(/^\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/),
  /** Model id prefix, lower case, to USD per million tokens. */
  models: z.record(z.string().regex(/^[a-z0-9][a-z0-9._-]{0,79}$/), PriceRowConfig),
});
export type PriceOverrides = z.infer<typeof PriceOverrides>;

export type PriceRow = ModelPrice & { prefix: string };

const prices = (p: z.infer<typeof Prices>): TokenPrices => ({
  input: p.input,
  cacheWrite5m: p.cacheWrite5m,
  cacheWrite1h: p.cacheWrite1h,
  cacheRead: p.cacheRead,
  output: p.output,
});

/** The table with the person's rows put in; every row carries the day its prices were read. */
export function withPriceOverrides(
  rows: readonly PriceRow[],
  asOf: string,
  overrides: PriceOverrides | undefined,
): PriceRow[] {
  const byPrefix = new Map<string, PriceRow>(rows.map((r) => [r.prefix, { ...r, asOf: r.asOf ?? asOf }]));
  for (const [prefix, row] of Object.entries(overrides?.models ?? {})) {
    byPrefix.set(prefix, {
      prefix,
      label: row.label ?? byPrefix.get(prefix)?.label ?? prefix,
      prices: prices(row),
      ...(row.above ? { above: { promptTokens: row.above.promptTokens, prices: prices(row.above) } } : {}),
      asOf: overrides?.asOf ?? asOf,
    });
  }
  return [...byPrefix.values()];
}
