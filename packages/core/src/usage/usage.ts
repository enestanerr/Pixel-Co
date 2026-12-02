// Usage accounting (docs/07 §4): totals from one channel only, the "total tokens" definition,
// cost from telemetry or the adapter's price table, context fill, and daily rollups.
import type { Channel, EventOf, SeyirEvent } from '../events/index.ts';
import { type Pricing, requestCost } from './price.ts';
import type { ContextFill, Provenance, TokenTotals, UsageTotals } from './schema.ts';

type UsageRequest = EventOf<'usage.request'>;

const isRequest = (e: SeyirEvent): e is UsageRequest => e.kind === 'usage.request';

/** "Total tokens" (docs/07 §4 rule 2). Cache reads are cheap and huge; they are shown apart. */
export function totalTokens(t: { input: number; output: number; cacheWrite: number }): number {
  return t.input + t.output + t.cacheWrite;
}

/** Rule 1: telemetry when present, otherwise the session log; the two are never added. */
export function countedRequests(events: readonly SeyirEvent[]): {
  channel: UsageTotals['channel'];
  requests: UsageRequest[];
} {
  const all = events.filter(isRequest);
  const otel = all.filter((e) => e.channel === 'otel');
  if (otel.length > 0) return { channel: 'otel', requests: otel };
  const log = all.filter((e) => e.channel === 'transcript');
  return log.length > 0 ? { channel: 'transcript', requests: log } : { channel: 'none', requests: [] };
}

export function sourceOf(e: UsageRequest): 'main' | 'subagent' | 'auxiliary' {
  return e.querySource ?? (e.agentId ? 'subagent' : 'main');
}

const tokensOf = (e: UsageRequest) => ({
  input: e.inputTokens,
  output: e.outputTokens,
  cacheRead: e.cacheReadTokens,
  cacheWrite: e.cacheWriteTokens,
  cacheWrite1h: e.cacheWrite1hTokens ?? 0,
});

/** Cost of one request: telemetry's own value, else the price table, else unknown. */
function costOf(
  e: UsageRequest,
  pricing: Pricing,
): { usd?: number; from: 'telemetry' | 'table' | 'none'; asOf?: string } {
  if (e.costUsd !== undefined) return { usd: e.costUsd, from: 'telemetry' };
  const price = pricing(e.model);
  if (!price) return { from: 'none' };
  return { usd: requestCost(price, tokensOf(e)), from: 'table', ...(price.asOf ? { asOf: price.asOf } : {}) };
}

function add(into: TokenTotals, t: ReturnType<typeof tokensOf>): void {
  into.input += t.input;
  into.output += t.output;
  into.cacheRead += t.cacheRead;
  into.cacheWrite += t.cacheWrite;
}

const zero = (): TokenTotals => ({ input: 0, output: 0, cacheRead: 0, cacheWrite: 0 });

export function usageTotals(events: readonly SeyirEvent[], pricing: Pricing): UsageTotals {
  const { channel, requests } = countedRequests(events);
  const totals = zero();
  const byModel: Record<string, TokenTotals> = {};
  const modelCost = new Map<string, number | undefined>();
  const bySource = { main: 0, subagent: 0, auxiliary: 0 };
  let fromTable = false;
  let missing = false;
  /** The oldest table date behind an estimated cost. */
  let pricesAsOf: string | undefined;

  for (const e of requests) {
    const t = tokensOf(e);
    add(totals, t);
    const model = byModel[e.model] ?? zero();
    add(model, t);
    byModel[e.model] = model;
    bySource[sourceOf(e)] += totalTokens(t);

    const cost = costOf(e, pricing);
    if (cost.from === 'table') fromTable = true;
    if (cost.asOf && (pricesAsOf === undefined || cost.asOf < pricesAsOf)) pricesAsOf = cost.asOf;
    const prev = modelCost.has(e.model) ? modelCost.get(e.model) : 0;
    if (cost.usd === undefined || prev === undefined) {
      missing = true;
      modelCost.set(e.model, undefined);
    } else {
      modelCost.set(e.model, prev + cost.usd);
    }
  }

  for (const [model, usd] of modelCost) {
    const row = byModel[model];
    if (row && usd !== undefined) row.costUsd = usd;
  }
  if (requests.length > 0 && !missing) {
    totals.costUsd = [...modelCost.values()].reduce<number>((n, v) => n + (v ?? 0), 0);
  }

  return {
    ...totals,
    byModel,
    bySource,
    requests: requests.length,
    provenance: channel === 'otel' ? 'measured' : channel === 'transcript' ? 'estimated' : 'unknown',
    costProvenance: requests.length === 0 || missing ? 'unknown' : fromTable ? 'estimated' : 'measured',
    channel,
    ...(pricesAsOf ? { pricesAsOf } : {}),
  };
}

/** Follows the context fill through a session's events (rule 5). */
class ContextReading {
  private snapshot: EventOf<'usage.snapshot'> | undefined;
  private window: number | undefined;
  private last: UsageRequest | undefined;

  take(e: SeyirEvent): void {
    if (e.kind === 'usage.snapshot') {
      if (e.contextWindow !== undefined) this.window = e.contextWindow;
      if (e.contextPct !== undefined || e.contextTokens !== undefined) this.snapshot = e;
    } else if (isRequest(e) && sourceOf(e) === 'main' && (this.last === undefined || e.ts >= this.last.ts)) {
      this.last = e;
    }
  }

  /** When the reading behind `fill` was taken; undefined before any. */
  takenAt(): number | undefined {
    return this.snapshot?.ts ?? this.last?.ts;
  }

  fill(pricing: Pricing): ContextFill | undefined {
    const { snapshot, window, last } = this;
    if (snapshot) {
      const w = snapshot.contextWindow ?? window;
      const pct =
        snapshot.contextPct ??
        (snapshot.contextTokens !== undefined && w ? (snapshot.contextTokens / w) * 100 : undefined);
      return {
        ...(snapshot.contextTokens === undefined ? {} : { tokens: snapshot.contextTokens }),
        ...(w === undefined ? {} : { window: w }),
        ...(pct === undefined ? {} : { pct }),
        provenance: 'measured',
      };
    }
    if (!last) return undefined;
    const tokens = last.inputTokens + last.cacheReadTokens + last.cacheWriteTokens;
    const w = window ?? pricing(last.model)?.contextWindow;
    return {
      tokens,
      ...(w === undefined ? {} : { window: w, pct: (tokens / w) * 100 }),
      provenance: 'estimated',
    };
  }
}

/**
 * Rule 5: the latest status line measurement when there is one; otherwise the last main
 * request's prompt (input + cache read + cache write) over a known window. No window, no
 * percentage.
 */
export function contextFill(events: readonly SeyirEvent[], pricing: Pricing): ContextFill | undefined {
  const reading = new ContextReading();
  for (const e of events) reading.take(e);
  return reading.fill(pricing);
}

/**
 * The context percentage at the end of each turn since the conversation was last summarized,
 * oldest first: the input of `forecastContext` (docs/09 §6). Events in time order. A turn that
 * ends before a reading newer than the summary adds nothing, so the old fill does not count.
 */
export function contextByTurn(events: readonly SeyirEvent[], pricing: Pricing): number[] {
  const reading = new ContextReading();
  let pcts: number[] = [];
  let summarizedAt = Number.NEGATIVE_INFINITY;
  for (const e of events) {
    reading.take(e);
    if (e.kind === 'compact.finished') {
      pcts = [];
      summarizedAt = e.ts;
    } else if (e.kind === 'turn.completed' && (reading.takenAt() ?? summarizedAt) > summarizedAt) {
      const pct = reading.fill(pricing)?.pct;
      if (pct !== undefined) pcts.push(pct);
    }
  }
  return pcts;
}

export interface RollupRow {
  model: string;
  /** `YYYY-MM-DD` in the user's time zone. */
  day: string;
  inputTokens: number;
  outputTokens: number;
  cacheReadTokens: number;
  cacheCreationTokens: number;
  costUsd?: number;
  sourceChannel: Channel;
  /** measured: every cost came with its request · estimated: some from the price table (İ-05). */
  costProvenance: Provenance;
}

/** Rule 4: per model and day, from the same single channel as the session totals. */
export function usageRollup(events: readonly SeyirEvent[], pricing: Pricing, offsetMinutes = 0): RollupRow[] {
  const { channel, requests } = countedRequests(events);
  if (channel === 'none') return [];
  const rows = new Map<string, RollupRow & { unknownCost: boolean; fromTable: boolean }>();
  for (const e of requests) {
    const day = dayOf(e.ts, offsetMinutes);
    const key = `${e.model}\u0000${day}`;
    const row = rows.get(key) ?? {
      model: e.model,
      day,
      inputTokens: 0,
      outputTokens: 0,
      cacheReadTokens: 0,
      cacheCreationTokens: 0,
      costUsd: 0,
      sourceChannel: channel,
      costProvenance: 'unknown' as Provenance,
      unknownCost: false,
      fromTable: false,
    };
    row.inputTokens += e.inputTokens;
    row.outputTokens += e.outputTokens;
    row.cacheReadTokens += e.cacheReadTokens;
    row.cacheCreationTokens += e.cacheWriteTokens;
    const cost = costOf(e, pricing);
    if (cost.from === 'table') row.fromTable = true;
    if (cost.usd === undefined) row.unknownCost = true;
    else row.costUsd = (row.costUsd ?? 0) + cost.usd;
    rows.set(key, row);
  }
  return [...rows.values()]
    .map(
      ({ unknownCost, fromTable, costUsd, ...row }): RollupRow =>
        unknownCost || costUsd === undefined
          ? { ...row, costProvenance: 'unknown' }
          : { ...row, costUsd, costProvenance: fromTable ? 'estimated' : 'measured' },
    )
    .sort((a, b) => (a.day === b.day ? a.model.localeCompare(b.model) : a.day < b.day ? -1 : 1));
}

const pad = (n: number) => String(n).padStart(2, '0');

/** Calendar day of an epoch-ms time at a fixed offset from UTC, without the `Date` object. */
export function dayOf(ts: number, offsetMinutes = 0): string {
  // Days to civil date (H. Hinnant, "chrono-Compatible Low-Level Date Algorithms").
  const z = Math.floor((ts + offsetMinutes * 60_000) / 86_400_000) + 719_468;
  const era = Math.floor(z / 146_097);
  const doe = z - era * 146_097;
  const yoe = Math.floor((doe - Math.floor(doe / 1460) + Math.floor(doe / 36_524) - Math.floor(doe / 146_096)) / 365);
  const doy = doe - (365 * yoe + Math.floor(yoe / 4) - Math.floor(yoe / 100));
  const mp = Math.floor((5 * doy + 2) / 153);
  const d = doy - Math.floor((153 * mp + 2) / 5) + 1;
  const m = mp < 10 ? mp + 3 : mp - 9;
  const y = yoe + era * 400 + (m <= 2 ? 1 : 0);
  return `${y}-${pad(m)}-${pad(d)}`;
}
