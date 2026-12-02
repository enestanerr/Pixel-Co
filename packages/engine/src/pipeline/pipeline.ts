// Event pipeline (docs/05 §6):
//   receiver → draft (adapter) → secret filter → schema → id and time → dedupe → store → publish
// Receivers only enqueue and answer at once (İ-06); the rest runs on the next turn of the
// event loop in batches. A draft that fails the schema is dropped and counted.
import { type Clock, type Draft, type IdSource, redactDeep, SeyirEvent } from '@seyir/core';
import type { AppendOutcome, Store } from '../store/store.ts';

export interface Incoming {
  draft: Draft;
  /** Source timestamp (epoch ms) when the channel carries one; otherwise the receive time. */
  ts?: number;
}

export interface Published {
  event: SeyirEvent;
  outcome: Exclude<AppendOutcome, 'duplicate'>;
}

export type Listener = (published: Published) => void;

export interface PipelineStats {
  received: number;
  inserted: number;
  merged: number;
  duplicates: number;
  invalid: number;
  /** tool.started events folded into their tool.finished because the queue was full. */
  compacted: number;
  /** Events dropped because the queue stayed full after compaction. */
  dropped: number;
  redactions: number;
  storeErrors: number;
  listenerErrors: number;
}

export interface PipelineOptions {
  store: Store;
  clock: Clock;
  ids: IdSource;
  /** Queue length that triggers compaction (docs/05 §6). */
  maxQueue?: number;
  batchSize?: number;
  /** Runs a drain step later; defaults to setImmediate. Tests pass their own. */
  schedule?: (run: () => void) => void;
  onError?: (err: unknown) => void;
}

interface Queued {
  draft: Draft;
  ts: number;
}

/** The only kinds dropped when folding is not enough; usage, turn and permission never are (docs/05 §6). */
const DROPPABLE = /^(tool\.(started|finished)|notification|file\.changed)$/;
const PENDING_ID = 'pending';

export class Pipeline {
  private readonly store: Store;
  private readonly clock: Clock;
  private readonly ids: IdSource;
  private readonly maxQueue: number;
  private readonly batchSize: number;
  private readonly schedule: (run: () => void) => void;
  private readonly onError: (err: unknown) => void;
  private queue: Queued[] = [];
  private scheduled = false;
  private readonly listeners = new Set<Listener>();
  private waiters: Array<() => void> = [];
  private readonly counts: PipelineStats = {
    received: 0,
    inserted: 0,
    merged: 0,
    duplicates: 0,
    invalid: 0,
    compacted: 0,
    dropped: 0,
    redactions: 0,
    storeErrors: 0,
    listenerErrors: 0,
  };

  constructor(options: PipelineOptions) {
    this.store = options.store;
    this.clock = options.clock;
    this.ids = options.ids;
    this.maxQueue = options.maxQueue ?? 10_000;
    this.batchSize = options.batchSize ?? 500;
    this.schedule = options.schedule ?? ((run) => setImmediate(run));
    this.onError = options.onError ?? (() => {});
  }

  submit(items: Incoming | readonly Incoming[]): void {
    const now = this.clock.now();
    const list: readonly Incoming[] = Array.isArray(items) ? items : [items as Incoming];
    for (const item of list) {
      const ts = item.ts !== undefined && Number.isFinite(item.ts) ? Math.floor(item.ts) : now;
      this.queue.push({ draft: item.draft, ts });
      this.counts.received++;
    }
    if (this.queue.length > this.maxQueue) this.compact();
    this.kick();
  }

  subscribe(listener: Listener): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  stats(): PipelineStats {
    return { ...this.counts };
  }

  size(): number {
    return this.queue.length;
  }

  /** Processes everything queued now (tests, shutdown). */
  drain(): void {
    while (this.queue.length > 0) this.process(this.queue.splice(0, this.batchSize));
    this.settle();
  }

  /** Resolves once the queue is empty and no step is pending. */
  idle(): Promise<void> {
    if (this.queue.length === 0 && !this.scheduled) return Promise.resolve();
    return new Promise((resolve) => this.waiters.push(resolve));
  }

  private kick(): void {
    if (this.scheduled || this.queue.length === 0) return;
    this.scheduled = true;
    this.schedule(() => {
      this.scheduled = false;
      this.process(this.queue.splice(0, this.batchSize));
      if (this.queue.length > 0) this.kick();
      else this.settle();
    });
  }

  private settle(): void {
    if (this.queue.length > 0 || this.scheduled) return;
    const waiters = this.waiters;
    this.waiters = [];
    for (const w of waiters) w();
  }

  private process(batch: readonly Queued[]): void {
    const events: SeyirEvent[] = [];
    for (const q of batch) {
      const { value, hits } = redactDeep(q.draft);
      this.counts.redactions += hits.length;
      const parsed = SeyirEvent.safeParse({ ...value, id: PENDING_ID, ts: q.ts });
      if (!parsed.success) {
        this.counts.invalid++;
        continue;
      }
      events.push({ ...parsed.data, id: this.ids.next() });
    }
    if (events.length === 0) return;
    let results: ReturnType<Store['appendMany']>;
    try {
      results = this.store.appendMany(events);
    } catch (err) {
      this.counts.storeErrors++;
      this.onError(err);
      return;
    }
    for (const r of results) {
      if (r.outcome === 'duplicate') {
        this.counts.duplicates++;
        continue;
      }
      if (r.outcome === 'inserted') this.counts.inserted++;
      else this.counts.merged++;
      this.publish({ event: r.event, outcome: r.outcome });
    }
  }

  private publish(p: Published): void {
    for (const l of this.listeners) {
      try {
        l(p);
      } catch (err) {
        this.counts.listenerErrors++;
        this.onError(err);
      }
    }
  }

  /**
   * Over the limit (docs/05 §6): first the oldest tool.started events whose tool.finished is
   * also waiting are folded into it (the finished event keeps the pair's duration), down to
   * 90% of the limit. If the queue is still over the limit, the oldest events of kinds that
   * may be lost (tool calls, notifications, file changes) are dropped; usage.*, turn.*,
   * permission.*, sessions and prompts are never touched.
   */
  private compact(): void {
    const finishedAt = new Map<string, number>();
    this.queue.forEach((q, i) => {
      if (q.draft.kind === 'tool.finished') finishedAt.set(`${q.draft.sessionId}|${q.draft.toolUseId}`, i);
    });
    const remove = new Set<number>();
    const target = Math.floor(this.maxQueue * 0.9);
    for (let i = 0; i < this.queue.length && this.queue.length - remove.size > target; i++) {
      const started = this.queue[i];
      if (started?.draft.kind !== 'tool.started') continue;
      const j = finishedAt.get(`${started.draft.sessionId}|${started.draft.toolUseId}`);
      const finished = j === undefined ? undefined : this.queue[j];
      if (j === undefined || j < i || finished?.draft.kind !== 'tool.finished') continue;
      if (finished.draft.durationMs === undefined) {
        finished.draft = { ...finished.draft, durationMs: Math.max(0, finished.ts - started.ts) };
      }
      remove.add(i);
      this.counts.compacted++;
    }
    for (let i = 0; i < this.queue.length && this.queue.length - remove.size > this.maxQueue; i++) {
      const q = this.queue[i];
      if (!q || remove.has(i) || !DROPPABLE.test(q.draft.kind)) continue;
      remove.add(i);
      this.counts.dropped++;
    }
    if (remove.size > 0) this.queue = this.queue.filter((_, i) => !remove.has(i));
  }
}
