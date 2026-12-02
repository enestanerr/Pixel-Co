// Where files are analyzed: in this thread (tests, the command line) or in worker threads (the
// engine, so a scan never stalls the hook receiver; docs/10 §4). Both give the same answers.
import { availableParallelism } from 'node:os';
import { Worker } from 'node:worker_threads';
import type { ScanContext } from '../detectors/detector.ts';
import { type AnalyzeInput, type AnalyzeOutput, analyzeFile } from './analyze.ts';

export interface Analyzer {
  /** Registers a scan's context; files of that scan name the returned id. */
  context(ctx: ScanContext): number;
  analyze(ctx: number, input: AnalyzeInput): Promise<AnalyzeOutput>;
  close(): Promise<void>;
}

export function inThreadAnalyzer(): Analyzer {
  const contexts = new Map<number, ScanContext>();
  let next = 1;
  return {
    context(ctx) {
      const id = next++;
      contexts.set(id, ctx);
      if (contexts.size > 8) contexts.delete(id - 8);
      return id;
    },
    analyze: (ctx, input) =>
      analyzeFile(input, contexts.get(ctx) ?? { files: [], stacks: [], packageManagers: {}, projectDirs: [''] }),
    close: async () => {},
  };
}

interface Slot {
  worker: Worker;
  pending: Map<number, { rel: string; resolve: (out: AnalyzeOutput) => void }>;
  contexts: Set<number>;
}

export interface PoolOptions {
  /** Threads; the default leaves the machine's other cores to the agent and the user. */
  size?: number;
  /** Heap of each thread, in MB. */
  heapMb?: number;
}

/** A pool of analysis threads. A thread that dies fails its files (they count as unread) and is replaced. */
export function workerAnalyzer(opts: PoolOptions = {}): Analyzer {
  const size = Math.max(1, opts.size ?? Math.min(4, Math.max(1, availableParallelism() - 2)));
  const contexts = new Map<number, ScanContext>();
  const slots: Slot[] = [];
  let nextCtx = 1;
  let nextMsg = 1;
  let closed = false;

  const spawn = (): Slot => {
    const worker = new Worker(new URL('./worker.ts', import.meta.url), {
      resourceLimits: { maxOldGenerationSizeMb: opts.heapMb ?? 512 },
    });
    const slot: Slot = { worker, pending: new Map(), contexts: new Set() };
    worker.on('message', (msg: { id: number; out: AnalyzeOutput }) => {
      const p = slot.pending.get(msg.id);
      if (!p) return;
      slot.pending.delete(msg.id);
      p.resolve(msg.out);
    });
    const fail = (why: string) => {
      for (const p of slot.pending.values()) p.resolve({ rel: p.rel, error: why });
      slot.pending.clear();
      const at = slots.indexOf(slot);
      if (at >= 0) slots.splice(at, 1);
    };
    worker.on('error', (err: Error) => fail(err.message));
    worker.on('exit', (code) => fail(`analysis thread exited (${code})`));
    return slot;
  };

  const pick = (): Slot => {
    while (slots.length < size) slots.push(spawn());
    let best = slots[0] as Slot;
    for (const s of slots) if (s.pending.size < best.pending.size) best = s;
    return best;
  };

  return {
    context(ctx) {
      const id = nextCtx++;
      contexts.set(id, ctx);
      if (contexts.size > 8) contexts.delete(id - 8);
      return id;
    },
    analyze(ctxId, input) {
      if (closed) return Promise.resolve({ rel: input.rel, error: 'analyzer closed' });
      const slot = pick();
      if (!slot.contexts.has(ctxId)) {
        const ctx = contexts.get(ctxId);
        if (ctx) slot.worker.postMessage({ type: 'ctx', id: ctxId, ctx });
        slot.contexts.add(ctxId);
      }
      const id = nextMsg++;
      return new Promise((resolve) => {
        slot.pending.set(id, { rel: input.rel, resolve });
        slot.worker.postMessage({ type: 'file', id, ctx: ctxId, input });
      });
    },
    async close() {
      closed = true;
      await Promise.all(slots.splice(0).map((s) => s.worker.terminate()));
    },
  };
}
