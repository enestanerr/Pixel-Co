// group: BRM-OLAY, BRM-SIR
// Event pipeline (docs/05 §6): filter, schema, id and time, dedupe, store, publish; the
// receiver never waits; an over-full queue folds tool pairs and never drops usage.
import { type Draft, FixedClock, SeqSource } from '@seyir/core';
import { describe, expect, it } from 'vitest';
import { MemoryStore } from '../store/memory-store.ts';
import { Pipeline, type PipelineOptions, type Published } from './pipeline.ts';

const T0 = 1_795_176_000_000;
const who = { sessionId: 's1', agent: 'claude-code', channel: 'hook' } as const;

const started = (toolUseId: string, extra: Partial<Record<string, unknown>> = {}): Draft =>
  ({ ...who, kind: 'tool.started', toolUseId, tool: 'Bash', category: 'run', paths: [], ...extra }) as Draft;
const finished = (toolUseId: string, extra: Partial<Record<string, unknown>> = {}): Draft =>
  ({ ...who, kind: 'tool.finished', toolUseId, tool: 'Bash', ok: true, ...extra }) as Draft;
const usage = (requestId: string): Draft => ({
  ...who,
  channel: 'otel',
  kind: 'usage.request',
  requestId,
  model: 'm',
  inputTokens: 1,
  outputTokens: 1,
  cacheReadTokens: 0,
  cacheWriteTokens: 0,
});
const turn = (): Draft => ({ ...who, kind: 'turn.completed', backgroundTasks: 0 });
const note = (): Draft => ({ ...who, kind: 'notification', type: 'idle_prompt', message: 'waiting' });

function setup(options: Partial<PipelineOptions> = {}) {
  const store = new MemoryStore();
  const clock = new FixedClock(T0);
  const tasks: Array<() => void> = [];
  const pipeline = new Pipeline({
    store,
    clock,
    ids: new SeqSource('E'),
    schedule: (run) => tasks.push(run),
    ...options,
  });
  const published: Published[] = [];
  pipeline.subscribe((p) => published.push(p));
  const runAll = () => {
    let steps = 0;
    while (tasks.length > 0) {
      tasks.shift()?.();
      steps++;
    }
    return steps;
  };
  return { store, clock, pipeline, published, runAll, tasks };
}

describe('[BRM-OLAY] pipeline', () => {
  it('the receiver only enqueues; processing happens on a later step', () => {
    const { store, pipeline, runAll } = setup();
    pipeline.submit({ draft: started('t1') });
    expect(store.countEvents()).toBe(0);
    expect(pipeline.size()).toBe(1);
    runAll();
    expect(store.countEvents()).toBe(1);
  });

  it('stamps the engine id and the receive time unless the source carries a time', () => {
    const { store, clock, pipeline, runAll } = setup();
    pipeline.submit({ draft: started('t1') });
    clock.advance(500);
    pipeline.submit({ draft: started('t2'), ts: T0 - 1000.7 });
    clock.advance(500);
    runAll();
    expect(store.events().map((e) => [e.id, e.ts])).toEqual([
      ['E0000000000000000000000002', T0 - 1001],
      ['E0000000000000000000000001', T0],
    ]);
  });

  it('drops and counts drafts that fail the schema without using an id', () => {
    const { store, pipeline, runAll } = setup();
    pipeline.submit([
      { draft: { ...started('t1'), category: 'compile' } as unknown as Draft },
      { draft: started('') },
      { draft: started('t3') },
    ]);
    runAll();
    expect(store.events().map((e) => e.id)).toEqual(['E0000000000000000000000001']);
    expect(pipeline.stats()).toMatchObject({ received: 3, invalid: 2, inserted: 1 });
  });

  it('a duplicate from a lower channel fills gaps and is published as merged; an empty one is not published', () => {
    const { store, pipeline, published, runAll } = setup();
    pipeline.submit({ draft: finished('t1') });
    pipeline.submit({ draft: { ...finished('t1', { durationMs: 40 }), channel: 'transcript' } as Draft });
    pipeline.submit({ draft: { ...finished('t1', { durationMs: 99 }), channel: 'otel' } as Draft });
    runAll();
    expect(published.map((p) => p.outcome)).toEqual(['inserted', 'merged']);
    expect(store.events()).toEqual([expect.objectContaining({ channel: 'hook', durationMs: 40 })]);
    expect(pipeline.stats()).toMatchObject({ inserted: 1, merged: 1, duplicates: 1 });
  });

  it('works through a long queue in batches and resolves idle() at the end', async () => {
    const { store, pipeline, runAll } = setup({ batchSize: 2 });
    pipeline.submit([1, 2, 3, 4, 5].map((n) => ({ draft: started(`t${n}`) })));
    let done = false;
    const idle = pipeline.idle().then(() => {
      done = true;
    });
    expect(runAll()).toBe(3);
    await idle;
    expect(done).toBe(true);
    expect(store.countEvents()).toBe(5);
    await pipeline.idle();
  });

  it('a failing listener or store is counted and does not stop the pipeline', () => {
    const errors: unknown[] = [];
    const { store, pipeline, runAll } = setup({ onError: (e) => errors.push(e) });
    pipeline.subscribe(() => {
      throw new Error('listener broke');
    });
    pipeline.submit({ draft: started('t1') });
    runAll();
    const appendMany = store.appendMany.bind(store);
    store.appendMany = () => {
      throw new Error('disk full');
    };
    pipeline.submit({ draft: started('t2') });
    runAll();
    store.appendMany = appendMany;
    pipeline.submit({ draft: started('t3') });
    runAll();
    expect(store.events().map((e) => e.kind === 'tool.started' && e.toolUseId)).toEqual(['t1', 't3']);
    expect(pipeline.stats()).toMatchObject({ listenerErrors: 2, storeErrors: 1 });
    expect(errors).toHaveLength(3);
  });

  it('drain() processes everything synchronously', () => {
    const { store, pipeline } = setup();
    pipeline.submit([{ draft: started('t1') }, { draft: finished('t1') }]);
    pipeline.drain();
    expect(store.countEvents()).toBe(2);
    expect(pipeline.size()).toBe(0);
  });
});

describe('[BRM-OLAY] pipeline queue limit', () => {
  it('folds the oldest tool pairs into their finished event and keeps usage and turns', () => {
    const { store, clock, pipeline, runAll } = setup({ maxQueue: 10 });
    const drafts: Draft[] = [];
    for (let n = 1; n <= 4; n++) drafts.push(started(`t${n}`), finished(`t${n}`));
    drafts.push(usage('r1'), turn(), usage('r2'));
    for (const d of drafts) {
      pipeline.submit({ draft: d });
      clock.advance(10);
    }
    // The 11th draft passes the limit of 10; folding stops at 90%, so the two oldest
    // pairs fold and 9 drafts wait.
    expect(pipeline.size()).toBe(9);
    expect(pipeline.stats()).toMatchObject({ compacted: 2, dropped: 0 });
    runAll();
    const kinds = store.events().map((e) => e.kind);
    expect(kinds.filter((k) => k === 'usage.request')).toHaveLength(2);
    expect(kinds.filter((k) => k === 'turn.completed')).toHaveLength(1);
    expect(kinds.filter((k) => k === 'tool.finished')).toHaveLength(4);
    expect(
      store.events({ kinds: ['tool.started'] }).map((e) => (e.kind === 'tool.started' ? e.toolUseId : '')),
    ).toEqual(['t3', 't4']);
    const [t1, t2] = store.events({ kinds: ['tool.finished'] });
    expect(t1).toMatchObject({ toolUseId: 't1', durationMs: 10 });
    expect(t2).toMatchObject({ toolUseId: 't2', durationMs: 10 });
  });

  it('when folding is not enough, drops only tool calls, notifications and file changes', () => {
    const { store, pipeline, runAll } = setup({ maxQueue: 5 });
    const drafts: Draft[] = [note(), started('a'), usage('r1'), note(), turn(), usage('r2'), started('b'), usage('r3')];
    for (const d of drafts) pipeline.submit({ draft: d });
    runAll();
    const kinds = store.events().map((e) => e.kind);
    expect(kinds.filter((k) => k === 'usage.request')).toHaveLength(3);
    expect(kinds).toContain('turn.completed');
    expect(pipeline.stats().dropped).toBe(3);
    expect(store.countEvents()).toBe(5);
  });

  it('a queue of only protected kinds is never cut', () => {
    const { store, pipeline, runAll } = setup({ maxQueue: 3 });
    for (let n = 0; n < 6; n++) pipeline.submit({ draft: usage(`r${n}`) });
    runAll();
    expect(store.countEvents()).toBe(6);
    expect(pipeline.stats().dropped).toBe(0);
  });
});

describe('[BRM-SIR] pipeline secret filter', () => {
  it('filters every text field before storing and counts the hits', () => {
    const { store, pipeline, runAll } = setup();
    pipeline.submit({ draft: started('toolu_SECRET=1', { target: 'deploy --token abc123', paths: ['API_KEY=zzz'] }) });
    runAll();
    const [e] = store.events();
    expect(e).toMatchObject({
      toolUseId: 'toolu_SECRET=1',
      target: 'deploy --token «gizli»',
      paths: ['API_KEY=«gizli»'],
    });
    expect(JSON.stringify(store.events())).not.toContain('abc123');
    expect(pipeline.stats().redactions).toBe(2);
  });
});
