// A project's plan from its sessions' events, and what each step cost (docs/09 §3.1, §3.3–3.4).
// The sources come as events:
// - a plan file: the engine reads it and reports each reading that differs as `plan.reported`;
// - plan mode: its accepted plan, as `plan.reported`;
// - the agent's own report (MCP, A8): `plan.reported` and `plan.step`;
// - the to-do list: `task.created` and `task.completed`.
// The highest source that has steps is the plan; the others are only named. A step's time and
// tokens are the work seen while it was at hand, shared evenly when several were. Pure; never
// throws.
import type { PlanStep, SeyirEvent } from '../events/schema.ts';
import type { SessionActivity } from '../session/reduce.ts';
import { deriveStatus, type StepStatus } from './parse.ts';

/** Highest first (docs/09 §3.1). */
export const PLAN_SOURCES = ['mcp', 'plan-file', 'plan-mode', 'tasks'] as const;
export type PlanSource = (typeof PLAN_SOURCES)[number];

/** The event kinds a plan is built from. */
export const PLAN_KINDS = ['plan.reported', 'plan.step', 'task.created', 'task.completed'] as const;

export interface PlanStepView {
  id: string;
  title: string;
  status: StepStatus;
  weight: number;
  parentId?: string;
  /** Active working time put on the step; absent when none of its work was seen. */
  activeMs?: number;
  /** Tokens put on the step: input, output and cache writes. */
  tokens?: number;
  /** First seen at work, and seen finished. */
  startedAt?: number;
  doneAt?: number;
}

export interface ProjectPlan {
  source: PlanSource;
  /** Lower sources that have a plan too: named for comparison only (docs/09 §3.1). */
  others: PlanSource[];
  steps: PlanStepView[];
  /** Step states are followed over time. Plan mode only lists its steps (docs/09 §3.3). */
  tracked: boolean;
  /** When the plan or a step's state last changed. */
  updatedAt: number;
}

interface Step {
  title: string;
  weight: number;
  parentId?: string;
  status: StepStatus;
  /** When the step first appeared: its work cannot start before. */
  seenAt: number;
}

class Source {
  steps = new Map<string, Step>();
  order: string[] = [];
  updatedAt = 0;
  /**
   * When a step's state last changed. A step marked done without being marked at work (a
   * checklist has no "in progress") is taken to have been at hand since then.
   */
  lastChange: number | undefined;
  /** Steps at work now, and since when. */
  readonly open = new Map<string, number>();
  /** Closed stretches of work per step. */
  readonly spans = new Map<string, Array<[number, number]>>();
  readonly startedAt = new Map<string, number>();
  readonly doneAt = new Map<string, number>();

  addSpan(id: string, from: number, to: number): void {
    if (to <= from) return;
    const list = this.spans.get(id) ?? [];
    list.push([from, to]);
    this.spans.set(id, list);
    if (!this.startedAt.has(id) || from < (this.startedAt.get(id) ?? from)) this.startedAt.set(id, from);
  }

  start(id: string, ts: number): void {
    if (this.open.has(id)) return;
    this.open.set(id, ts);
    if (!this.startedAt.has(id)) this.startedAt.set(id, ts);
  }

  stop(id: string, ts: number): void {
    const since = this.open.get(id);
    if (since === undefined) return;
    this.open.delete(id);
    this.addSpan(id, since, ts);
  }

  /** A leaf step's state changed at `ts`. */
  move(id: string, from: StepStatus, to: StepStatus, ts: number, seenAt: number): void {
    if (from === 'active') this.stop(id, ts);
    if (to === 'active') this.start(id, ts);
    if (to === 'done') {
      if (from !== 'active' && !this.spans.has(id)) {
        this.addSpan(id, Math.max(this.lastChange ?? seenAt, seenAt), ts);
      }
      this.doneAt.set(id, ts);
    } else {
      this.doneAt.delete(id);
    }
  }

  /** A whole reading of the plan: states are compared with the previous reading. */
  read(steps: readonly PlanStep[], ts: number): void {
    const parents = new Set(steps.flatMap((s) => (s.parentId ? [s.parentId] : [])));
    const next = new Map<string, Step>();
    const before = this.order;
    const previous = this.steps;
    let changed = false;
    for (const s of steps) {
      if (next.has(s.id)) continue;
      const prev = this.steps.get(s.id);
      const seenAt = prev?.seenAt ?? ts;
      next.set(s.id, {
        title: s.title,
        weight: s.weight,
        status: s.status,
        seenAt,
        ...(s.parentId ? { parentId: s.parentId } : {}),
      });
      if (parents.has(s.id)) continue;
      if (prev && prev.status !== s.status) {
        this.move(s.id, prev.status, s.status, ts, seenAt);
        changed = true;
      } else if (!prev && s.status === 'active') {
        this.start(s.id, ts);
      }
    }
    // A step that left the plan, or became a parent, is no longer at work.
    for (const id of this.open.keys()) if (!next.has(id) || parents.has(id)) this.stop(id, ts);
    this.steps = next;
    this.order = [...next.keys()];
    if (changed || this.lastChange === undefined) this.lastChange = ts;
    // The same plan read again (a restart, another session's start) is not a change.
    const same =
      before.length === this.order.length &&
      this.order.every((id, i) => {
        const p = previous.get(id);
        const s = next.get(id);
        return (
          before[i] === id &&
          p !== undefined &&
          s !== undefined &&
          p.title === s.title &&
          p.weight === s.weight &&
          p.parentId === s.parentId &&
          p.status === s.status
        );
      });
    if (!same || this.updatedAt === 0) this.updatedAt = ts;
  }

  /** One step's new state (a `plan.step` or a finished task). */
  set(id: string, status: StepStatus, ts: number): void {
    const step = this.steps.get(id);
    if (!step || step.status === status) return;
    const isParent = [...this.steps.values()].some((s) => s.parentId === id);
    if (!isParent) this.move(id, step.status, status, ts, step.seenAt);
    step.status = status;
    this.lastChange = ts;
    this.updatedAt = ts;
  }

  /** A step added on its own (a new task). */
  add(id: string, title: string, ts: number): void {
    if (this.steps.has(id)) return;
    this.steps.set(id, { title, weight: 1, status: 'pending', seenAt: ts });
    this.order.push(id);
    if (this.lastChange === undefined) this.lastChange = ts;
    this.updatedAt = ts;
  }
}

/** Sum of `spans` inside `[from, to)`, reading from index `at` on; returns the sum and where to go on. */
function covered(spans: ReadonlyArray<readonly [number, number]>, at: number, from: number, to: number) {
  let i = at;
  while (i < spans.length && (spans[i]?.[1] ?? 0) <= from) i++;
  let sum = 0;
  let j = i;
  while (j < spans.length) {
    const [s, e] = spans[j] ?? [0, 0];
    if (s >= to) break;
    sum += Math.min(e, to) - Math.max(s, from);
    if (e > to) break;
    j++;
  }
  return { sum, next: j };
}

/**
 * The work of each step: the time line is cut where any step starts or stops; each piece's
 * active time and tokens, from every session, go evenly to the steps at work in it.
 */
function measure(
  intervals: ReadonlyArray<{ id: string; from: number; to: number }>,
  activity: readonly SessionActivity[],
): Map<string, { ms: number; tokens: number }> {
  const out = new Map<string, { ms: number; tokens: number }>();
  const cuts = [...new Set(intervals.flatMap((i) => [i.from, i.to]))].sort((a, b) => a - b);
  if (cuts.length < 2) return out;
  const spanAt = activity.map(() => 0);
  const tokenAt = activity.map(() => 0);
  for (let k = 0; k + 1 < cuts.length; k++) {
    const from = cuts[k] ?? 0;
    const to = cuts[k + 1] ?? 0;
    const atWork = [...new Set(intervals.filter((i) => i.from <= from && i.to >= to).map((i) => i.id))];
    let ms = 0;
    let tokens = 0;
    for (const [n, a] of activity.entries()) {
      const c = covered(a.spans, spanAt[n] ?? 0, from, to);
      spanAt[n] = c.next;
      ms += c.sum;
      let t = tokenAt[n] ?? 0;
      while (t < a.tokens.length && (a.tokens[t]?.[0] ?? 0) < from) t++;
      while (t < a.tokens.length && (a.tokens[t]?.[0] ?? 0) < to) {
        tokens += a.tokens[t]?.[1] ?? 0;
        t++;
      }
      tokenAt[n] = t;
    }
    if (atWork.length === 0) continue;
    for (const id of atWork) {
      const got = out.get(id) ?? { ms: 0, tokens: 0 };
      got.ms += ms / atWork.length;
      got.tokens += tokens / atWork.length;
      out.set(id, got);
    }
  }
  return out;
}

/**
 * The project's plan at `now` from the plan events of its sessions (any order) and each
 * session's activity. Undefined when no source has a step.
 */
export function buildPlan(
  events: readonly SeyirEvent[],
  activity: readonly SessionActivity[],
  now: number,
): ProjectPlan | undefined {
  const sources = new Map<PlanSource, Source>(PLAN_SOURCES.map((s) => [s, new Source()]));
  const of = (s: PlanSource) => sources.get(s) as Source;
  // A to-do list belongs to its session: its ids start again in the next one.
  const lists = new Map<string, Source>();
  const listOf = (sessionId: string): Source => {
    const known = lists.get(sessionId);
    if (known) return known;
    const made = new Source();
    lists.set(sessionId, made);
    return made;
  };
  const ordered = [...events].sort((a, b) => a.ts - b.ts || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
  for (const e of ordered) {
    switch (e.kind) {
      case 'plan.reported':
        of(e.source).read(e.steps, e.ts);
        break;
      case 'plan.step': {
        // The agent's report first, then the plan file (docs/05 §2).
        const src = (['mcp', 'plan-file'] as const).map(of).find((s) => s.steps.has(e.stepId));
        src?.set(e.stepId, e.status, e.ts);
        break;
      }
      case 'task.created':
        listOf(e.sessionId).add(e.taskId, e.subject, e.ts);
        break;
      case 'task.completed': {
        const list = listOf(e.sessionId);
        list.add(e.taskId, e.subject, e.ts);
        list.set(e.taskId, 'done', e.ts);
        break;
      }
      default:
        break;
    }
  }
  // The list changed last is the project's to-do list.
  const latest = [...lists.values()].filter((l) => l.steps.size > 0).sort((a, b) => b.updatedAt - a.updatedAt)[0];
  if (latest) sources.set('tasks', latest);

  const present = PLAN_SOURCES.filter((s) => of(s).steps.size > 0);
  const chosen = present[0];
  if (!chosen) return undefined;
  const src = of(chosen);

  const children = new Map<string, string[]>();
  for (const [id, s] of src.steps) {
    if (!s.parentId || !src.steps.has(s.parentId)) continue;
    children.set(s.parentId, [...(children.get(s.parentId) ?? []), id]);
  }
  const status = new Map<string, StepStatus>();
  const statusOf = (id: string, depth: number): StepStatus => {
    const known = status.get(id);
    if (known) return known;
    const kids = children.get(id) ?? [];
    const own = src.steps.get(id)?.status ?? 'pending';
    const s = kids.length > 0 && depth < 32 ? deriveStatus(kids.map((k) => statusOf(k, depth + 1))) : own;
    status.set(id, s);
    return s;
  };

  const intervals = [
    ...[...src.spans].flatMap(([id, list]) => list.map(([from, to]) => ({ id, from, to }))),
    ...[...src.open].map(([id, from]) => ({ id, from, to: Math.max(from, now) })),
  ].filter((i) => !children.has(i.id) && i.to > i.from);
  const work = measure(intervals, activity);
  const measuredIds = new Set(intervals.map((i) => i.id));

  const sumKids = (id: string, pick: 'ms' | 'tokens', depth: number): number | undefined => {
    const kids = children.get(id);
    if (!kids || depth >= 32) return measuredIds.has(id) ? (work.get(id)?.[pick] ?? 0) : undefined;
    const parts = kids.map((k) => sumKids(k, pick, depth + 1)).filter((v): v is number => v !== undefined);
    return parts.length > 0 ? parts.reduce((a, b) => a + b, 0) : undefined;
  };

  const steps: PlanStepView[] = src.order.flatMap((id) => {
    const s = src.steps.get(id);
    if (!s) return [];
    const ms = sumKids(id, 'ms', 0);
    const tokens = sumKids(id, 'tokens', 0);
    const startedAt = src.startedAt.get(id);
    const doneAt = src.doneAt.get(id);
    const st = statusOf(id, 0);
    return [
      {
        id,
        title: s.title,
        status: st,
        weight: s.weight,
        ...(s.parentId && src.steps.has(s.parentId) ? { parentId: s.parentId } : {}),
        ...(ms === undefined ? {} : { activeMs: Math.round(ms) }),
        ...(tokens === undefined ? {} : { tokens: Math.round(tokens) }),
        ...(startedAt === undefined ? {} : { startedAt }),
        ...(doneAt === undefined || st !== 'done' ? {} : { doneAt }),
      },
    ];
  });

  return {
    source: chosen,
    others: present.slice(1),
    steps,
    tracked: chosen !== 'plan-mode',
    updatedAt: src.updatedAt,
  };
}
