// Usage shapes (docs/07 §4–5) as zod schemas: the API validates against them and the
// interface's types are inferred from them, so there is one definition (docs/18 §1).
import { z } from 'zod';

/** How a number was obtained (docs/01). */
export const Provenance = z.enum(['measured', 'estimated', 'unknown']);
export type Provenance = z.infer<typeof Provenance>;

const count = z.number().int().nonnegative();

export const TokenTotals = z.object({
  input: count,
  output: count,
  cacheRead: count,
  cacheWrite: count,
  /** Undefined when any request's price is unknown; never a made-up zero. */
  costUsd: z.number().nonnegative().optional(),
});
export type TokenTotals = z.infer<typeof TokenTotals>;

export const UsageTotals = TokenTotals.extend({
  byModel: z.record(z.string(), TokenTotals),
  /** Total tokens (input + output + cache write) per source. */
  bySource: z.object({ main: count, subagent: count, auxiliary: count }),
  requests: count,
  /** measured: telemetry · estimated: session log · unknown: no data. */
  provenance: Provenance,
  /** measured: every cost came from telemetry · estimated: some from the price table · unknown: a price is missing. */
  costProvenance: Provenance,
  channel: z.enum(['otel', 'transcript', 'none']),
  /** The date of the price table behind estimated costs (docs/07 §5); the oldest when several. */
  pricesAsOf: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/)
    .optional(),
});
export type UsageTotals = z.infer<typeof UsageTotals>;

export const ContextFill = z.object({
  tokens: count.optional(),
  window: z.number().int().positive().optional(),
  pct: z.number().nonnegative().optional(),
  provenance: Provenance,
});
export type ContextFill = z.infer<typeof ContextFill>;
