// Price arithmetic (docs/07 §5). Each agent adapter owns its price table (docs/16 §2); core
// only matches a model id to a row and prices one request.

/** USD per million tokens. */
export interface TokenPrices {
  input: number;
  cacheWrite5m: number;
  cacheWrite1h: number;
  cacheRead: number;
  output: number;
}

export interface ModelPrice {
  /** Display name of the table row. */
  label: string;
  prices: TokenPrices;
  /** Tiered models: these prices apply when the prompt (input + cache read + cache write) is above the limit. */
  above?: { promptTokens: number; prices: TokenPrices };
  /** Context window in tokens, when the id tells it. */
  contextWindow?: number;
  /** The day the table was read from the price page (YYYY-MM-DD); shown next to estimated costs. */
  asOf?: string;
}

/** Looks up a model id; `undefined` means "price unknown", never zero. */
export type Pricing = (model: string) => ModelPrice | undefined;

/** A price table that knows nothing: every cost stays unknown. */
export const noPricing: Pricing = () => undefined;

/** The longest matching prefix wins, so `x-4-1` and `x-4` never mix (docs/07 §5). */
export function matchPrefix<T extends { prefix: string }>(rows: readonly T[], id: string): T | undefined {
  let best: T | undefined;
  for (const row of rows) {
    if (id.startsWith(row.prefix) && (best === undefined || row.prefix.length > best.prefix.length)) best = row;
  }
  return best;
}

export interface RequestTokens {
  input: number;
  output: number;
  cacheRead: number;
  cacheWrite: number;
  /** Of `cacheWrite`, the tokens kept for an hour; never more than `cacheWrite`. */
  cacheWrite1h?: number;
}

/**
 * List-price cost of one request in USD. Cache writes use the 5-minute price unless the channel
 * tells which were kept for an hour (docs/07 §5).
 */
export function requestCost(price: ModelPrice, t: RequestTokens): number {
  const prompt = t.input + t.cacheRead + t.cacheWrite;
  const p = price.above && prompt > price.above.promptTokens ? price.above.prices : price.prices;
  const hour = Math.min(Math.max(t.cacheWrite1h ?? 0, 0), t.cacheWrite);
  return (
    (t.input * p.input +
      (t.cacheWrite - hour) * p.cacheWrite5m +
      hour * p.cacheWrite1h +
      t.cacheRead * p.cacheRead +
      t.output * p.output) /
    1_000_000
  );
}
