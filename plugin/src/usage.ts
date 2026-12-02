// What `session.measure` hands the mod, as the tick body carries it (`ModUsage`): only figures the
// route takes. A window without a usable size sends no measurement at all; a figure out of range
// is left out, never adjusted (a number is a measurement or absent, İ-05).
import type { ModUsage } from '@seyir/core';
import type { SessionContextUsage, SessionCost, SessionRateLimit } from './host.ts';

const RATE_LIMITS_MAX = 8;
const KIND_MAX = 64;
const RESETS_AT_MAX = 64;
const PERCENT_USED_MAX = 1000;

export type Measurement = {
  context: SessionContextUsage;
  rateLimits: readonly SessionRateLimit[];
  cost?: SessionCost;
};

const isFiniteNumber = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);

export function usageBody(m: Measurement): ModUsage | undefined {
  const { context } = m;
  if (typeof context?.window !== 'number' || !Number.isSafeInteger(context.window) || context.window <= 0) {
    return undefined;
  }
  const ctx: ModUsage['context'] = { window: context.window };
  if (typeof context.tokens === 'number' && Number.isSafeInteger(context.tokens) && context.tokens >= 0) {
    ctx.tokens = context.tokens;
  }
  if (isFiniteNumber(context.percent) && context.percent >= 0 && context.percent <= 100) ctx.percent = context.percent;
  const rateLimits: ModUsage['rateLimits'] = [];
  for (const r of Array.isArray(m.rateLimits) ? m.rateLimits : []) {
    if (rateLimits.length >= RATE_LIMITS_MAX) break;
    if (typeof r?.kind !== 'string' || r.kind.length < 1 || r.kind.length > KIND_MAX) continue;
    if (!isFiniteNumber(r.percentUsed) || r.percentUsed < 0 || r.percentUsed > PERCENT_USED_MAX) continue;
    const one: ModUsage['rateLimits'][number] = { kind: r.kind, percentUsed: r.percentUsed };
    if (typeof r.resetsAt === 'string' && r.resetsAt.length <= RESETS_AT_MAX) one.resetsAt = r.resetsAt;
    rateLimits.push(one);
  }
  const usage: ModUsage = { context: ctx, rateLimits };
  if (isFiniteNumber(m.cost?.usd) && m.cost.usd >= 0) usage.cost = { usd: m.cost.usd };
  return usage;
}
