// group: BRM-PLAN, BRM-TAHMIN
// A project's plan from events (docs/09 §3.1, §3.3–3.4) and a session's active stretches
// (docs/09 §2). Every expected number is worked out by hand in the comment beside it.
import { describe, expect, it } from 'vitest';
import type { PlanStep, SeyirEvent } from '../events/schema.ts';
import { reduceSession, type SessionActivity, sessionActivity } from '../session/reduce.ts';
import { mergePlan, parsePlanText } from './parse.ts';
import { buildPlan } from './progress.ts';

const T0 = 1_795_176_000_000;
const S = 1000;
const MIN = 60 * S;
let seq = 0;

type Kind = SeyirEvent['kind'];
type Of<K extends Kind> = Extract<SeyirEvent, { kind: K }>;
type Fields<K extends Kind> = Omit<Of<K>, 'id' | 'ts' | 'sessionId' | 'agent' | 'channel' | 'kind'>;

function ev<K extends Kind>(kind: K, fields: Fields<K>, ts: number, channel: SeyirEvent['channel'] = 'hook') {
  seq += 1;
  return {
    id: `P${String(seq).padStart(25, '0')}`,
    ts,
    sessionId: 's1',
    agent: 'claude-code',
    channel,
    kind,
    ...fields,
  } as unknown as SeyirEvent;
}

const step = (id: string, status: PlanStep['status'], extra: Partial<PlanStep> = {}): PlanStep => ({
  id,
  title: `Step ${id}`,
  status,
  weight: 1,
  ...extra,
});
const reading = (steps: PlanStep[], ts: number, source: 'plan-file' | 'mcp' | 'plan-mode' = 'plan-file') =>
  ev('plan.reported', { source, steps }, ts, 'fs');
const busy = (spans: Array<[number, number]>, tokens: Array<[number, number]> = []): SessionActivity => ({
  spans,
  tokens,
});

describe('[BRM-PLAN] a checklist: a step marked done was at hand since the last change', () => {
  // Read at T0: a, b, c open. At 10 min a is ticked; at 25 min b and c are ticked together.
  const events = [
    reading([step('a', 'pending'), step('b', 'pending'), step('c', 'pending')], T0),
    reading([step('a', 'done'), step('b', 'pending'), step('c', 'pending')], T0 + 10 * MIN),
    reading([step('a', 'done'), step('b', 'done'), step('c', 'done')], T0 + 25 * MIN),
  ];
  // Active 0–10 min and 12–30 min; requests of 100 tokens at 1 min, 50 at 11 min, 300 at 20 min.
  const activity = busy(
    [
      [T0, T0 + 10 * MIN],
      [T0 + 12 * MIN, T0 + 30 * MIN],
    ],
    [
      [T0 + 1 * MIN, 100],
      [T0 + 11 * MIN, 50],
      [T0 + 20 * MIN, 300],
    ],
  );
  const plan = buildPlan(events, [activity], T0 + 30 * MIN);

  it('a: 0–10 min, all of it active, the first request', () => {
    expect(plan?.steps[0]).toMatchObject({ id: 'a', status: 'done', activeMs: 10 * MIN, tokens: 100 });
    expect(plan?.steps[0]?.startedAt).toBe(T0);
    expect(plan?.steps[0]?.doneAt).toBe(T0 + 10 * MIN);
  });

  it('b and c share 10–25 min: 13 active minutes and 350 tokens, half each', () => {
    // active inside 10–25: 12–25 = 13 min → 6.5 min = 390 000 ms each; tokens 50 + 300 = 350 → 175
    expect(plan?.steps[1]).toMatchObject({ id: 'b', status: 'done', activeMs: 390_000, tokens: 175 });
    expect(plan?.steps[2]).toMatchObject({ id: 'c', status: 'done', activeMs: 390_000, tokens: 175 });
  });

  it('names the source, follows states, and dates the last change', () => {
    expect(plan).toMatchObject({ source: 'plan-file', others: [], tracked: true, updatedAt: T0 + 25 * MIN });
  });

  it('a step added later counts from when it was added, not from the last tick', () => {
    // a ticked at 10 min; c appears at 20 min and is ticked at 25 min: c gets 20–25 min, not
    // 10–25. Active all along, so 5 minutes; b was never at hand and has no time.
    const added = [
      reading([step('a', 'pending'), step('b', 'pending')], T0),
      reading([step('a', 'done'), step('b', 'pending')], T0 + 10 * MIN),
      reading([step('a', 'done'), step('b', 'pending'), step('c', 'pending')], T0 + 20 * MIN),
      reading([step('a', 'done'), step('b', 'pending'), step('c', 'done')], T0 + 25 * MIN),
    ];
    const p = buildPlan(added, [busy([[T0, T0 + 30 * MIN]])], T0 + 30 * MIN);
    expect(p?.steps.map((s) => [s.id, s.status, s.activeMs])).toEqual([
      ['a', 'done', 10 * MIN],
      ['b', 'pending', undefined],
      ['c', 'done', 5 * MIN],
    ]);
    expect(p?.steps[2]).toMatchObject({ startedAt: T0 + 20 * MIN, doneAt: T0 + 25 * MIN });
  });
});

describe('[BRM-PLAN] a status table: the step at work is timed while it is', () => {
  // x at work from T0, done at 5 min; y at work from 5 min, still at 9 min. Active all along.
  const events = [
    reading([step('x', 'active'), step('y', 'pending')], T0),
    reading([step('x', 'done'), step('y', 'active')], T0 + 5 * MIN),
  ];
  const plan = buildPlan(events, [busy([[T0, T0 + 9 * MIN]])], T0 + 9 * MIN);

  it('x: 5 min; y: 4 min so far and not done', () => {
    expect(plan?.steps[0]).toMatchObject({ id: 'x', status: 'done', activeMs: 5 * MIN });
    expect(plan?.steps[1]).toMatchObject({ id: 'y', status: 'active', activeMs: 4 * MIN, startedAt: T0 + 5 * MIN });
    expect(plan?.steps[1]?.doneAt).toBeUndefined();
  });

  it('idle time is not put on a step: only the active stretches count', () => {
    // active 0–2 and 6–7 min: x gets 2 min, y gets 1 min
    const sparse = busy([
      [T0, T0 + 2 * MIN],
      [T0 + 6 * MIN, T0 + 7 * MIN],
    ]);
    const p = buildPlan(events, [sparse], T0 + 9 * MIN);
    expect(p?.steps.map((s) => s.activeMs)).toEqual([2 * MIN, 1 * MIN]);
  });

  it('two sessions at once: their active time adds up', () => {
    // a second session active 1–3 min: x gets 5 + 2 = 7 min
    const p = buildPlan(events, [busy([[T0, T0 + 9 * MIN]]), busy([[T0 + 1 * MIN, T0 + 3 * MIN]])], T0 + 9 * MIN);
    expect(p?.steps[0]?.activeMs).toBe(7 * MIN);
  });
});

describe('[BRM-PLAN] sources and their order (docs/09 §3.1)', () => {
  it("the agent's own report outranks the plan file, which is only named", () => {
    const events = [
      reading([step('f1', 'pending'), step('f2', 'pending'), step('f3', 'pending')], T0),
      reading([step('m1', 'active'), step('m2', 'pending')], T0 + 1 * MIN, 'mcp'),
      ev('plan.step', { stepId: 'm1', status: 'done' }, T0 + 4 * MIN, 'mcp'),
      ev('plan.step', { stepId: 'm2', status: 'active' }, T0 + 4 * MIN, 'mcp'),
    ];
    const plan = buildPlan(events, [busy([[T0, T0 + 6 * MIN]])], T0 + 6 * MIN);
    expect(plan?.source).toBe('mcp');
    expect(plan?.others).toEqual(['plan-file']);
    // m1 at work 1–4 min, m2 from 4 min to now (6 min)
    expect(plan?.steps.map((s) => [s.id, s.status, s.activeMs])).toEqual([
      ['m1', 'done', 3 * MIN],
      ['m2', 'active', 2 * MIN],
    ]);
  });

  it('plan mode lists its steps without following them', () => {
    const events = [reading([step('p1', 'pending'), step('p2', 'pending')], T0, 'plan-mode')];
    const plan = buildPlan(events, [busy([[T0, T0 + 5 * MIN]])], T0 + 5 * MIN);
    expect(plan).toMatchObject({ source: 'plan-mode', tracked: false });
    expect(plan?.steps.every((s) => s.activeMs === undefined)).toBe(true);
  });

  it('the to-do list: each task runs from the previous one done (or its creation) to its own', () => {
    const events = [
      ev('task.created', { taskId: 't1', subject: 'Add the table' }, T0),
      ev('task.created', { taskId: 't2', subject: 'Add the endpoint' }, T0),
      ev('task.completed', { taskId: 't1', subject: 'Add the table' }, T0 + 4 * MIN),
      ev('task.completed', { taskId: 't2', subject: 'Add the endpoint' }, T0 + 10 * MIN),
    ];
    const plan = buildPlan(events, [busy([[T0, T0 + 10 * MIN]])], T0 + 10 * MIN);
    expect(plan?.source).toBe('tasks');
    expect(plan?.steps.map((s) => [s.title, s.status, s.activeMs])).toEqual([
      ['Add the table', 'done', 4 * MIN],
      ['Add the endpoint', 'done', 6 * MIN],
    ]);
  });

  it('a to-do list is its session’s: the list changed last is the plan', () => {
    const events = [
      ev('task.created', { taskId: '1', subject: 'Old one' }, T0),
      ev('task.completed', { taskId: '1', subject: 'Old one' }, T0 + 2 * MIN),
      { ...ev('task.created', { taskId: '1', subject: 'New one' }, T0 + 5 * MIN), sessionId: 's2' } as SeyirEvent,
    ];
    const plan = buildPlan(events, [], T0 + 6 * MIN);
    expect(plan?.steps.map((s) => [s.title, s.status])).toEqual([['New one', 'pending']]);
  });

  it('the same plan read again changes nothing, not even its date', () => {
    const steps = [step('a', 'done'), step('b', 'pending')];
    const plan = buildPlan([reading(steps, T0), reading(steps, T0 + 9 * MIN)], [], T0 + 10 * MIN);
    expect(plan?.updatedAt).toBe(T0);
  });

  it('the plan file outranks the to-do list', () => {
    const events = [
      ev('task.created', { taskId: 't1', subject: 'One' }, T0),
      reading([step('f1', 'pending')], T0 + 1 * MIN),
    ];
    expect(buildPlan(events, [], T0 + 2 * MIN)).toMatchObject({ source: 'plan-file', others: ['tasks'] });
  });

  it('no steps anywhere: no plan', () => {
    expect(buildPlan([], [], T0)).toBeUndefined();
    expect(buildPlan([reading([], T0)], [], T0)).toBeUndefined();
  });
});

describe('[BRM-PLAN] parents follow their children', () => {
  // P has P.1 (done at 3 min, at hand since T0) and P.2 (at work since 3 min); now 5 min.
  const events = [
    reading(
      [step('P', 'pending'), step('P.1', 'pending', { parentId: 'P' }), step('P.2', 'pending', { parentId: 'P' })],
      T0,
    ),
    reading(
      [step('P', 'active'), step('P.1', 'done', { parentId: 'P' }), step('P.2', 'active', { parentId: 'P' })],
      T0 + 3 * MIN,
    ),
  ];
  const plan = buildPlan(events, [busy([[T0, T0 + 5 * MIN]])], T0 + 5 * MIN);

  it("a parent's state is read from its children, its time is theirs added", () => {
    expect(plan?.steps.map((s) => [s.id, s.status, s.activeMs])).toEqual([
      ['P', 'active', 5 * MIN],
      ['P.1', 'done', 3 * MIN],
      ['P.2', 'active', 2 * MIN],
    ]);
  });

  it('a step that leaves the plan stops at work', () => {
    const gone = [...events, reading([step('P.1', 'done')], T0 + 4 * MIN)];
    const p = buildPlan(gone, [busy([[T0, T0 + 5 * MIN]])], T0 + 5 * MIN);
    // P.2 was at work 3–4 min and then left: P.1 keeps its 3 minutes
    expect(p?.steps.map((s) => [s.id, s.activeMs])).toEqual([['P.1', 3 * MIN]]);
  });
});

describe('[BRM-PLAN] plan mode text (parsePlanText)', () => {
  const text = [
    '# Plan',
    'Some words first.',
    '',
    '1. Add the refunds table (büyük)',
    '   - write the migration',
    '   - update the model',
    '      - a third level is left out',
    '2. Add the endpoint: POST /refunds answers 201.',
    '3. Write tests',
    '',
    '```bash',
    '1. not a step',
    '```',
  ].join('\n');
  const steps = mergePlan(parsePlanText(text)).steps;

  it('numbered items are steps, indented ones their sub-steps; a code block is not read', () => {
    expect(steps.map((s) => s.title)).toEqual([
      'Add the refunds table',
      'write the migration',
      'update the model',
      'Add the endpoint',
      'Write tests',
    ]);
    const table = steps[0]?.id;
    expect(steps.slice(1, 3).every((s) => s.parentId === table)).toBe(true);
    expect(steps[3]?.parentId).toBeUndefined();
  });

  it('a size hint weighs the step; nothing is done yet', () => {
    expect(steps[0]?.weight).toBe(3);
    expect(steps.every((s) => s.status === 'pending')).toBe(true);
  });

  it('a checklist in plan mode is read as a checklist', () => {
    const list = mergePlan(parsePlanText('- [x] A1 One\n- [ ] A2 Two')).steps;
    expect(list.map((s) => [s.id, s.status])).toEqual([
      ['A1', 'done'],
      ['A2', 'pending'],
    ]);
  });
});

describe('[BRM-TAHMIN] active stretches of a session (sessionActivity, docs/09 §2)', () => {
  // started 0 s, prompt 1 s, a command runs 2–302 s (all of it counts), turn done 303 s, the
  // person answers at 900 s (waiting does not count), turn done 905 s.
  const events = [
    ev('session.started', { source: 'startup', cwd: '/Users/demo/shop' }, T0),
    ev('prompt.submitted', { length: 4, preview: 'test' }, T0 + 1 * S),
    ev('tool.started', { toolUseId: 'b1', tool: 'Bash', category: 'test', paths: [], shell: true }, T0 + 2 * S),
    ev(
      'usage.request',
      { model: 'model-a', inputTokens: 10, outputTokens: 20, cacheReadTokens: 1000, cacheWriteTokens: 5 },
      T0 + 100 * S,
      'otel',
    ),
    ev(
      'usage.request',
      { model: 'model-a', inputTokens: 10, outputTokens: 20, cacheReadTokens: 1000, cacheWriteTokens: 5 },
      T0 + 100 * S,
      'transcript',
    ),
    ev('tool.finished', { toolUseId: 'b1', tool: 'Bash', ok: true, interrupted: false }, T0 + 302 * S),
    ev('turn.completed', { backgroundTasks: 0 }, T0 + 303 * S),
    ev('prompt.submitted', { length: 4, preview: 'more' }, T0 + 900 * S),
    ev('turn.completed', { backgroundTasks: 0 }, T0 + 905 * S),
  ];
  const now = T0 + 1000 * S;
  const a = sessionActivity(events, now);

  it('stretches join while work goes on and break where the person was asked', () => {
    expect(a.spans).toEqual([
      [T0, T0 + 303 * S],
      [T0 + 900 * S, T0 + 905 * S],
    ]);
  });

  it('adds up to the session active time', () => {
    const total = a.spans.reduce((sum, [from, to]) => sum + (to - from), 0);
    expect(total).toBe(308 * S);
    expect(reduceSession(events, now).activeMs).toBe(308 * S);
  });

  it('tokens of the counted requests only: telemetry, not the log as well (10 + 20 + 5)', () => {
    expect(a.tokens).toEqual([[T0 + 100 * S, 35]]);
  });
});
