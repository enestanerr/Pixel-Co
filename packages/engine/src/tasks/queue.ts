// The task queue (docs/12 §5, decision 0028 items 11–13). The person queues work for the agent of a project: a
// text of their own, or a task drafted from findings. A task leaves the queue once, by one route: the
// agent pulls it with `next_task`, or the person sends it themselves (the VS Code link, a copy); a sent
// task is closed to every other route. It is done when the agent reports its id as a finished step,
// or when every finding it was drafted from was resolved by a later scan. Nothing here sends anything
// to the agent: the queue only keeps the tasks and says when one changed.
import {
  type Clock,
  type Finding,
  type IdSource,
  type Lang,
  QUEUED_TASK_TEXT_MAX,
  QUEUED_TASKS_OPEN_MAX,
  type QueuedTask,
  type QueuedTaskBody,
  type QueuedTaskRoute,
  redactClip,
  withoutControls,
} from '@seyir/core';
import { taskText } from '../findings/task.ts';
import type { QueuedTaskRow, Store } from '../store/store.ts';
import { agentTaskText } from './agent-text.ts';

/** Tasks that left the queue stay listed this long after their last change. */
export const TASK_LIST_DAYS_MS = 7 * 24 * 60 * 60 * 1000;

export type TaskListener = (task: QueuedTask) => void;

/**
 * Why a change asked for could not be made: no such task (or project, or finding), the queue is full,
 * the task is no longer `queued`, or the person's text holds nothing once its control characters are out.
 */
export type TaskRefusal = 'not-found' | 'finding-not-found' | 'queue-full' | 'not-queued' | 'empty';
export type TaskChange = { ok: true; task: QueuedTask } | { ok: false; why: TaskRefusal };

export interface TaskQueueOptions {
  store: Store;
  clock: Clock;
  ids: IdSource;
  onError?: (err: unknown) => void;
}

/** The last time a task changed. */
const changedAt = (t: QueuedTask): number => Math.max(t.createdAt, t.sent?.at ?? 0, t.doneAt ?? 0, t.cancelledAt ?? 0);

export class TaskQueue {
  private readonly store: Store;
  private readonly clock: Clock;
  private readonly ids: IdSource;
  private readonly onError: (err: unknown) => void;
  private readonly listeners = new Set<TaskListener>();

  constructor(opts: TaskQueueOptions) {
    this.store = opts.store;
    this.clock = opts.clock;
    this.ids = opts.ids;
    this.onError = opts.onError ?? (() => {});
  }

  /** Hears every task added or changed: the stream's `task.updated`. */
  subscribe(listener: TaskListener): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  /** Newest first: the waiting ones always, the others while their last change is under 7 days old. */
  list(projectId: string): QueuedTask[] {
    const since = this.clock.now() - TASK_LIST_DAYS_MS;
    return this.store
      .queuedTasks(projectId)
      .map((r) => r.task)
      .filter((t) => t.state === 'queued' || changedAt(t) >= since);
  }

  get(id: string): QueuedTaskRow | undefined {
    return this.store.queuedTask(id);
  }

  /** The tasks waiting in the project, oldest first. */
  waiting(projectId: string): QueuedTaskRow[] {
    return this.store
      .queuedTasks(projectId)
      .filter((r) => r.task.state === 'queued')
      .reverse();
  }

  /** A sent task of the project with this id, if there is one. */
  sentIn(projectId: string, id: string): QueuedTask | undefined {
    const row = this.store.queuedTask(id);
    return row && row.task.projectId === projectId && row.task.state === 'sent' ? row.task : undefined;
  }

  /**
   * Queues the person's text, or a task drafted from findings in `lang`. A project that has 50 tasks
   * waiting takes no more; findings that are not the project's are refused by name. The person's text
   * is kept, shown and handed to the agent filtered for secrets (İ-07), control characters out.
   */
  add(projectId: string, body: QueuedTaskBody, lang: Lang): TaskChange {
    if (!this.store.getProject(projectId)) return { ok: false, why: 'not-found' };
    if (this.waiting(projectId).length >= QUEUED_TASKS_OPEN_MAX) return { ok: false, why: 'queue-full' };
    const own = 'text' in body ? redactClip(withoutControls(body.text).trim(), QUEUED_TASK_TEXT_MAX) : undefined;
    if (own === '') return { ok: false, why: 'empty' };
    const base = { id: this.ids.next(), projectId, state: 'queued' as const, createdAt: this.clock.now() };
    let row: QueuedTaskRow;
    if ('text' in body) {
      row = { task: { ...base, text: own ?? '', origin: 'manual' } };
    } else {
      const byId = new Map(this.store.findings(projectId).map((f) => [f.id, f]));
      const ids = [...new Set(body.findingIds)];
      if (ids.some((id) => !byId.has(id))) return { ok: false, why: 'finding-not-found' };
      const list = ids.map((id) => byId.get(id) as Finding);
      row = {
        task: { ...base, text: taskText(list, lang), origin: 'finding', findingIds: ids },
        agentText: agentTaskText(list, lang),
      };
    }
    this.store.putQueuedTask(row);
    this.tell(row.task);
    return { ok: true, task: row.task };
  }

  /** The person took a waiting task back. */
  cancel(id: string): TaskChange {
    return this.move(id, (t) => ({ ...t, state: 'cancelled', cancelledAt: this.clock.now() }));
  }

  /** The person sent a waiting task themselves (the VS Code link or a copy), or the agent pulled it. */
  markSent(id: string, via: QueuedTaskRoute, sessionId?: string): TaskChange {
    return this.move(id, (t) => ({
      ...t,
      state: 'sent',
      sent: { at: this.clock.now(), via, ...(sessionId === undefined ? {} : { sessionId }) },
    }));
  }

  /** The oldest waiting task of the project, now sent to the agent of `sessionId`; undefined when none waits. */
  next(projectId: string, sessionId: string): QueuedTaskRow | undefined {
    const oldest = this.waiting(projectId)[0];
    if (!oldest) return undefined;
    const sent = this.markSent(oldest.task.id, 'agent', sessionId);
    return sent.ok ? { ...oldest, task: sent.task } : undefined;
  }

  /** The agent finished a task it was sent (`step_update` with the task's id). */
  finish(projectId: string, id: string): TaskChange {
    const row = this.store.queuedTask(id);
    if (!row || row.task.projectId !== projectId) return { ok: false, why: 'not-found' };
    if (row.task.state === 'done') return { ok: true, task: row.task };
    if (row.task.state !== 'sent') return { ok: false, why: 'not-queued' };
    const task: QueuedTask = { ...row.task, state: 'done', doneAt: this.clock.now() };
    this.store.putQueuedTask({ ...row, task });
    this.tell(task);
    return { ok: true, task };
  }

  /**
   * After a findings check of the project: a task drafted from findings, waiting or sent, is done once
   * every one of its findings is resolved. A finding the project no longer keeps is not taken as resolved.
   */
  settleFromFindings(projectId: string): void {
    try {
      const byId = new Map(this.store.findings(projectId).map((f) => [f.id, f]));
      for (const row of this.store.queuedTasks(projectId)) {
        const t = row.task;
        if (t.origin !== 'finding' || (t.state !== 'queued' && t.state !== 'sent')) continue;
        const ids = t.findingIds ?? [];
        if (ids.length === 0 || !ids.every((id) => byId.get(id)?.state === 'resolved')) continue;
        const task: QueuedTask = { ...t, state: 'done', doneAt: this.clock.now() };
        this.store.putQueuedTask({ ...row, task });
        this.tell(task);
      }
    } catch (err) {
      this.onError(err);
    }
  }

  /** A waiting task changed by `change`; any other state refuses (`409`). */
  private move(id: string, change: (t: QueuedTask) => QueuedTask): TaskChange {
    const row = this.store.queuedTask(id);
    if (!row) return { ok: false, why: 'not-found' };
    if (row.task.state !== 'queued') return { ok: false, why: 'not-queued' };
    const task = change(row.task);
    this.store.putQueuedTask({ ...row, task });
    this.tell(task);
    return { ok: true, task };
  }

  private tell(task: QueuedTask): void {
    for (const l of this.listeners) {
      try {
        l(task);
      } catch (err) {
        this.onError(err);
      }
    }
  }
}
