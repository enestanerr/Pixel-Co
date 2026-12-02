// Checkpoints the engine takes by itself (docs/15 §4, decision 0031 item 13): while `checkpoints.auto`
// is on, one each time a plan step becomes done and one at each session end, made by `auto` with a
// label from the catalog. A second request for the same project within 60 s of the first goes into the
// first: its label names both. Screenshots follow as for any checkpoint, only while the app runs (A10).
// A step done before this run or while the setting was off does not count, nor does the end of a
// session never heard on a live channel in this run (history brought in, a session the restart closed).
import {
  type Clock,
  type Lang,
  leafSteps,
  type ProjectPlanReport,
  redactClip,
  type SessionSummary,
  t,
  withoutControls,
} from '@seyir/core';
import type { CheckpointBook } from './checkpoints.ts';

/** How long after an automatic checkpoint the next request of its project merges into it. */
export const AUTO_MERGE_MS = 60_000;
/** Sessions and projects remembered, at most; the oldest go first. */
const KEPT_MAX = 2000;
/** A step title in a label, at most. */
const STEP_TITLE_MAX = 80;
const LABEL_MAX = 200;

export interface AutoCheckpointsOptions {
  book: Pick<CheckpointBook, 'add' | 'relabel' | 'list'>;
  clock: Clock;
  /** Whether `checkpoints.auto` is on, read at each request. */
  on: () => boolean;
  plans: { report(projectId: string): ProjectPlanReport; subscribe(listener: (projectId: string) => void): () => void };
  lang?: () => Lang | undefined;
  /** Sessions that are not the person's (the demo). */
  skip?: (sessionId: string) => boolean;
  onError?: (err: unknown) => void;
}

/** The automatic checkpoint a later request may still merge into. */
interface Open {
  id: string;
  at: number;
  steps: string[];
  ended: boolean;
}

const remember = <K, V>(map: Map<K, V>, key: K, value: V): void => {
  map.delete(key);
  map.set(key, value);
  if (map.size > KEPT_MAX) map.delete(map.keys().next().value as K);
};

export class AutoCheckpoints {
  private readonly opts: AutoCheckpointsOptions;
  private readonly onError: (err: unknown) => void;
  /** When steps start to count: this run's start, or when the setting was last turned on. */
  private since: number;
  private wasOn = false;
  /** By project: the done steps (`source|id`) seen last. */
  private readonly done = new Map<string, Set<string>>();
  /** Sessions heard on a live channel in this run, and those whose end was taken. */
  private readonly live = new Map<string, true>();
  private readonly ended = new Map<string, true>();
  private readonly open = new Map<string, Open>();

  constructor(opts: AutoCheckpointsOptions) {
    this.opts = opts;
    this.onError = opts.onError ?? (() => {});
    this.since = opts.clock.now();
  }

  /** Hears the plans from now on; returns the unsubscribe function. */
  attach(): () => void {
    return this.opts.plans.subscribe((projectId) => this.guard(() => this.onPlan(projectId)));
  }

  /** Hears the session summaries (before the tracker resumes, so a reopened live session counts too). */
  follow(tracker: { subscribe(listener: (s: SessionSummary) => void): () => void }): () => void {
    return tracker.subscribe((s) => this.guard(() => this.onSummary(s)));
  }

  private guard(fn: () => void): void {
    try {
      fn();
    } catch (err) {
      this.onError(err);
    }
  }

  /** Whether the setting is on now; turned on, steps count from this moment. */
  private isOn(): boolean {
    const on = this.opts.on();
    if (on && !this.wasOn) this.since = Math.max(this.since, this.opts.clock.now());
    this.wasOn = on;
    return on;
  }

  private onPlan(projectId: string): void {
    if (!this.isOn()) return;
    const plan = this.opts.plans.report(projectId).plan;
    if (!plan?.tracked) return;
    const before = this.done.get(projectId) ?? new Set<string>();
    const now = new Set<string>();
    const fresh: string[] = [];
    for (const s of leafSteps(plan.steps)) {
      if (s.status !== 'done') continue;
      const key = `${plan.source}|${s.id}`;
      now.add(key);
      if (before.has(key) || s.doneAt === undefined || s.doneAt < this.since) continue;
      const title = redactClip(withoutControls(s.title).trim(), STEP_TITLE_MAX);
      fresh.push(title === '' ? s.id : title);
    }
    remember(this.done, projectId, now);
    if (fresh.length > 0) this.take(projectId, { steps: fresh });
  }

  private onSummary(s: SessionSummary): void {
    if (this.opts.skip?.(s.id) || s.projectId === '') return;
    const c = s.connection;
    if (s.endedAt === undefined) {
      if (c.hook || c.otel || c.statusline || c.mod || c.mcp) remember(this.live, s.id, true);
      return;
    }
    if (!this.live.has(s.id) || this.ended.has(s.id)) return;
    remember(this.ended, s.id, true);
    if (!this.isOn()) return;
    this.take(s.projectId, { ended: true }, s.id);
  }

  private label(o: Pick<Open, 'steps' | 'ended'>): string {
    const lang = this.opts.lang?.() ?? 'en';
    const parts: string[] = [];
    const [first] = o.steps;
    if (o.steps.length === 1 && first !== undefined) parts.push(t(lang, 'checkpoints.label.step', { step: first }));
    else if (o.steps.length > 1)
      parts.push(t(lang, 'checkpoints.label.steps', { count: o.steps.length, steps: o.steps.join(', ') }));
    if (o.ended) parts.push(t(lang, 'checkpoints.label.sessionEnd'));
    return redactClip(parts.join(' · '), LABEL_MAX);
  }

  private take(projectId: string, what: { steps?: string[]; ended?: boolean }, sessionId?: string): void {
    const at = this.opts.clock.now();
    const last = this.open.get(projectId);
    if (last && at - last.at < AUTO_MERGE_MS && this.opts.book.list(projectId).some((c) => c.id === last.id)) {
      const merged: Open = {
        ...last,
        steps: [...last.steps, ...(what.steps ?? []).filter((s) => !last.steps.includes(s))],
        ended: last.ended || what.ended === true,
      };
      if (this.opts.book.relabel(last.id, this.label(merged))) {
        this.open.set(projectId, merged);
        return;
      }
    }
    const next = { steps: what.steps ?? [], ended: what.ended === true };
    const row = this.opts.book.add(projectId, this.label(next), 'auto', sessionId);
    remember(this.open, projectId, { id: row.id, at, ...next });
  }
}
