// Claude model prices (docs/07 §5), USD per million tokens. Read from the official price page
// (R-18) on 2026-11-20 and checked again in A2.2 the same day: no difference.
import {
  type ModelPrice,
  matchPrefix,
  type PriceOverrides,
  type PriceRow,
  type Pricing,
  type TokenPrices,
  withPriceOverrides,
} from '@seyir/core';

export const CLAUDE_PRICES_DATE = '2026-11-20';
/** The page the table was read from (R-18). Nothing fetches it; the prices are checked by hand. */
export const CLAUDE_PRICES_SOURCE = 'https://platform.claude.com/docs/en/about-claude/pricing';

const p = (
  input: number,
  cacheWrite5m: number,
  cacheWrite1h: number,
  cacheRead: number,
  output: number,
): TokenPrices => ({
  input,
  cacheWrite5m,
  cacheWrite1h,
  cacheRead,
  output,
});

const row = (prefix: string, label: string, prices: TokenPrices, above?: ModelPrice['above']): PriceRow => ({
  prefix,
  label,
  prices,
  ...(above ? { above } : {}),
});

export const CLAUDE_PRICES: readonly PriceRow[] = [
  row('claude-fable-5-2', 'Claude Fable 5.2', p(8, 10, 16, 0.2, 40)),
  row('claude-mythos-5-2', 'Claude Mythos 5.2', p(8, 10, 16, 0.2, 40)),
  row('claude-fable-5-1', 'Claude Fable 5.1', p(10, 12.5, 20, 0.25, 50)),
  row('claude-mythos-5-1', 'Claude Mythos 5.1', p(10, 12.5, 20, 0.25, 50)),
  row('claude-fable-5', 'Claude Fable 5', p(10, 12.5, 20, 1, 50)),
  row('claude-mythos-5', 'Claude Mythos 5', p(10, 12.5, 20, 1, 50)),
  row('claude-opus-5-5', 'Claude Opus 5.5', p(4, 5, 8, 0.2, 20)),
  row('claude-opus-5', 'Claude Opus 5', p(5, 6.25, 10, 0.5, 25)),
  row('claude-opus-4-8', 'Claude Opus 4.8', p(5, 6.25, 10, 0.5, 25)),
  row('claude-opus-4-7', 'Claude Opus 4.7', p(5, 6.25, 10, 0.5, 25)),
  row('claude-opus-4-6', 'Claude Opus 4.6', p(5, 6.25, 10, 0.5, 25)),
  row('claude-opus-4-5', 'Claude Opus 4.5', p(5, 6.25, 10, 0.5, 25)),
  row('claude-opus-4-1', 'Claude Opus 4.1', p(15, 18.75, 30, 1.5, 75)),
  row('claude-opus-4', 'Claude Opus 4', p(15, 18.75, 30, 1.5, 75)),
  row('claude-sonnet-5-5', 'Claude Sonnet 5.5', p(2, 2.5, 4, 0.1, 10)),
  row('claude-sonnet-5', 'Claude Sonnet 5', p(2, 2.5, 4, 0.2, 10)),
  row('claude-sonnet-4-6', 'Claude Sonnet 4.6', p(3, 3.75, 6, 0.3, 15)),
  row('claude-sonnet-4-5', 'Claude Sonnet 4.5', p(3, 3.75, 6, 0.3, 15)),
  row('claude-sonnet-4', 'Claude Sonnet 4', p(3, 3.75, 6, 0.3, 15)),
  row('claude-haiku-5-5', 'Claude Haiku 5.5', p(0.1, 0.125, 0.2, 0.01, 0.5), {
    promptTokens: 100_000,
    prices: p(0.5, 0.625, 1, 0.05, 2.5),
  }),
  row('claude-haiku-4-5', 'Claude Haiku 4.5', p(1, 1.25, 2, 0.1, 5)),
];

/**
 * Normalises cloud ids (`us.anthropic.claude-…-v1:0`, `claude-…@20251101`) to the part from
 * `claude-` on. A `[1m]` suffix marks the one-million-token context window.
 */
function lookup(rows: readonly PriceRow[], model: string): ModelPrice | undefined {
  const lower = model.toLowerCase();
  const at = lower.indexOf('claude-');
  if (at < 0) return undefined;
  const found = matchPrefix(rows, lower.slice(at));
  if (!found) return undefined;
  const { prefix: _prefix, ...price } = found;
  return lower.includes('[1m]') ? { ...price, contextWindow: 1_000_000 } : price;
}

const TABLE = withPriceOverrides(CLAUDE_PRICES, CLAUDE_PRICES_DATE, undefined);

export function claudeCodePricing(model: string): ModelPrice | undefined {
  return lookup(TABLE, model);
}

/** The table with the rows of the engine's settings file put in (docs/07 §5). */
export function claudeCodePricingWith(overrides: PriceOverrides | undefined): Pricing {
  if (!overrides) return claudeCodePricing;
  const rows = withPriceOverrides(CLAUDE_PRICES, CLAUDE_PRICES_DATE, overrides);
  return (model) => lookup(rows, model);
}
