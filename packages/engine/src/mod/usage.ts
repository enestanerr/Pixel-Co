// What the mod measured (`$.session.usage()`, decision 0029 item 18) as a `usage.snapshot` event of
// the `mod` channel: the same fields the status line gives, so the tracker, the limit samples and the
// forecasts take it the same way. A window whose reset time cannot be read keeps its share.
import type { Draft, ModUsage } from '@seyir/core';

/** An ISO 8601 date and time, as Claude Code writes `resetsAt`; anything else is not read. */
const ISO_TIME = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(?::\d{2}(?:\.\d{1,9})?)?(?:Z|[+-]\d{2}:?\d{2})$/;

/** Epoch milliseconds of an ISO 8601 time; undefined when it is not one. */
export function isoToEpoch(value: string | undefined): number | undefined {
  if (value === undefined || !ISO_TIME.test(value)) return undefined;
  const ms = Date.parse(value);
  return Number.isFinite(ms) && ms >= 0 ? Math.round(ms) : undefined;
}

export function modUsageDraft(sessionId: string, usage: ModUsage): Draft {
  const { context } = usage;
  return {
    sessionId,
    agent: 'claude-code',
    channel: 'mod',
    kind: 'usage.snapshot',
    rateLimits: usage.rateLimits.map((w) => {
      const resetsAt = isoToEpoch(w.resetsAt);
      return { kind: w.kind, usedPct: w.percentUsed, ...(resetsAt !== undefined ? { resetsAt } : {}) };
    }),
    ...(context.tokens !== undefined ? { contextTokens: context.tokens } : {}),
    contextWindow: context.window,
    ...(context.percent !== undefined ? { contextPct: context.percent } : {}),
    ...(usage.cost ? { costUsd: usage.cost.usd } : {}),
  };
}
