// group: ENT-DEPO
// Checkpoints the engine takes by itself (decision 0031 item 13): while `checkpoints.auto` is on, one when
// a plan step becomes done and one when a session heard live ends, by `auto`, labelled from the catalog;
// a second request for the same project within 60 s of the first goes into the first; steps done before
// the run or while the setting was off, history brought in and the demo do not count. The plans and the
// tracker are small stand-ins that say what the services would; every label is worked out by hand from
// the catalog (`checkpoints.label.*`).
import {
  type Checkpoint,
  FixedClock,
  type PlanReportStep,
  type ProjectPlanReport,
  SeqSource,
  type SessionSummary,
} from '@seyir/core';
import { describe, expect, it } from 'vitest';
import { MemoryStore } from '../src/store/memory-store.ts';
import { AUTO_MERGE_MS, AutoCheckpoints } from '../src/tasks/auto-checkpoints.ts';
import { CheckpointBook } from '../src/tasks/checkpoints.ts';

const T0 = 1_795_176_000_000;

function rig(opts: { on?: boolean; lang?: 'tr' | 'en' } = {}) {
  const clock = new FixedClock(T0);
  const store = new MemoryStore();
  const book = new CheckpointBook({ store, clock, ids: new SeqSource('A') });
  const kept: Checkpoint[] = [];
  book.subscribe((row) => kept.push(row));
  const steps = new Map<string, PlanReportStep[]>();
  const planListeners = new Set<(projectId: string) => void>();
  const summaryListeners = new Set<(s: SessionSummary) => void>();
  const state = { on: opts.on ?? true };
  const auto = new AutoCheckpoints({
    book,
    clock,
    on: () => state.on,
    plans: {
      report: (id: string): ProjectPlanReport => {
        const list = steps.get(id) ?? [];
        return {
          projectId: id,
          ...(list.length > 0
            ? { plan: { source: 'mcp', others: [], steps: list, tracked: true, updatedAt: T0 } }
            : {}),
          forecast: { ok: false, reason: 'no-plan' },
          at: clock.now(),
        };
      },
      subscribe: (l) => {
        planListeners.add(l);
        return () => planListeners.delete(l);
      },
    },
    lang: () => opts.lang ?? 'en',
    skip: (id) => id.startsWith('demo-'),
  });
  auto.follow({
    subscribe: (l) => {
      summaryListeners.add(l);
      return () => summaryListeners.delete(l);
    },
  });
  auto.attach();
  /** The project's plan now: titles with a state, the done ones done now. */
  const plan = (projectId: string, list: Array<[string, string, PlanReportStep['status'], number?]>): void => {
    steps.set(
      projectId,
      list.map(([id, title, status, doneAt]) => ({
        id,
        title,
        status,
        weight: 1,
        ...(status === 'done' ? { doneAt: doneAt ?? clock.now() } : {}),
      })),
    );
    for (const l of planListeners) l(projectId);
  };
  const summary = (id: string, projectId: string, live: boolean, ended: boolean): void => {
    const s = {
      id,
      projectId,
      state: ended ? 'ended' : 'working',
      startedAt: T0 - 1000,
      lastEventAt: clock.now(),
      ...(ended ? { endedAt: clock.now() } : {}),
      connection: { hook: live, otel: false, statusline: false, mod: false, mcp: false },
    } as unknown as SessionSummary;
    for (const l of summaryListeners) l(s);
  };
  const autos = (projectId: string) => store.checkpoints(projectId).filter((c) => c.by === 'auto');
  return { clock, store, state, plan, summary, autos, kept };
}

describe('[ENT-DEPO] the engine takes checkpoints by itself while the setting is on', () => {
  it('a step done: one checkpoint by auto; another within 60 s merges into it; at 60 s a new one', () => {
    const r = rig();
    r.plan('P1', [
      ['s1', 'Write the tests', 'active'],
      ['s2', 'Ship it', 'pending'],
    ]);
    expect(r.autos('P1')).toEqual([]);
    r.clock.advance(1000);
    r.plan('P1', [
      ['s1', 'Write the tests', 'done'],
      ['s2', 'Ship it', 'active'],
    ]);
    const [first] = r.autos('P1');
    expect(first).toMatchObject({ by: 'auto', label: 'Plan step done: Write the tests', ts: T0 + 1000 });
    expect(r.kept).toHaveLength(1);

    // 30 s later the next step is done: the same checkpoint names both.
    r.clock.advance(30_000);
    r.plan('P1', [
      ['s1', 'Write the tests', 'done', T0 + 1000],
      ['s2', 'Ship it', 'done'],
    ]);
    expect(r.autos('P1')).toEqual([{ ...first, label: '2 plan steps done: Write the tests, Ship it' }]);
    expect(r.kept).toHaveLength(1);

    // A session heard live ends 29.999 s later, still within 60 s of the first: merged too.
    r.summary('S1', 'P1', true, false);
    r.clock.advance(AUTO_MERGE_MS - 30_000 - 1);
    r.summary('S1', 'P1', true, true);
    expect(r.autos('P1')).toEqual([{ ...first, label: '2 plan steps done: Write the tests, Ship it · Session ended' }]);

    // 60 s after the first: a new checkpoint, with the session that ended.
    r.clock.advance(1);
    r.summary('S2', 'P1', true, false);
    r.summary('S2', 'P1', true, true);
    const list = r.autos('P1');
    expect(list).toHaveLength(2);
    expect(list[0]).toMatchObject({
      by: 'auto',
      label: 'Session ended',
      sessionId: 'S2',
      ts: T0 + 1000 + AUTO_MERGE_MS,
    });
    expect(r.kept).toHaveLength(2);
  });

  it('another project is its own; the same plan heard again takes nothing; the label is in the engine’s language', () => {
    const r = rig({ lang: 'tr' });
    r.plan('P1', [['s1', 'Testleri yaz', 'done']]);
    r.plan('P2', [['s1', 'Yayınla', 'done']]);
    r.plan('P1', [['s1', 'Testleri yaz', 'done', T0]]);
    expect(r.autos('P1').map((c) => c.label)).toEqual(['Plan adımı bitti: Testleri yaz']);
    expect(r.autos('P2').map((c) => c.label)).toEqual(['Plan adımı bitti: Yayınla']);
    r.summary('S1', 'P1', true, false);
    r.clock.advance(AUTO_MERGE_MS);
    r.summary('S1', 'P1', true, true);
    // The same end heard twice is taken once.
    r.summary('S1', 'P1', true, true);
    expect(r.autos('P1').map((c) => c.label)).toEqual(['Oturum bitti', 'Plan adımı bitti: Testleri yaz']);
  });

  it('off, before the run, history brought in and the demo: nothing is taken', () => {
    const r = rig({ on: false });
    r.plan('P1', [['s1', 'Old step', 'done']]);
    r.summary('S1', 'P1', true, false);
    r.summary('S1', 'P1', true, true);
    expect(r.store.checkpoints('P1')).toEqual([]);

    // Turned on now: a step done while it was off does not count; one done from now on does.
    r.clock.advance(5000);
    r.state.on = true;
    r.plan('P1', [
      ['s1', 'Old step', 'done', T0],
      ['s2', 'Done before the run', 'done', T0 - 60_000],
    ]);
    expect(r.store.checkpoints('P1')).toEqual([]);
    // A session never heard live (imported) and the demo's: their ends take nothing.
    r.summary('S-imported', 'P1', false, true);
    r.summary('demo-1', 'P1', true, false);
    r.summary('demo-1', 'P1', true, true);
    expect(r.store.checkpoints('P1')).toEqual([]);
    r.plan('P1', [
      ['s1', 'Old step', 'done', T0],
      ['s2', 'Done before the run', 'done', T0 - 60_000],
      ['s3', 'New step', 'done'],
    ]);
    expect(r.autos('P1').map((c) => c.label)).toEqual(['Plan step done: New step']);
  });

  it('a step title is filtered and clipped; a step reopened and done again counts again', () => {
    const r = rig();
    const long = `Fix\u0007 the ${'very '.repeat(30)}long step`;
    r.plan('P1', [['s1', long, 'done']]);
    const [cp] = r.autos('P1');
    // The bell goes; 167 characters are cut to 79 and an ellipsis: 'Fix the ' and 71 of the rest.
    expect(cp?.label).toBe(`Plan step done: Fix the ${'very '.repeat(14)}v…`);
    r.clock.advance(AUTO_MERGE_MS);
    r.plan('P1', [['s1', 'Again', 'active']]);
    r.plan('P1', [['s1', 'Again', 'done']]);
    expect(r.autos('P1').map((c) => c.label)[0]).toBe('Plan step done: Again');
  });
});
