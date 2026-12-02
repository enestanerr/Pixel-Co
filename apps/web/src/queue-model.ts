// What the page works out from the task queue and the agent's questions before it draws them
// (docs/12 §3 and §5, decision 0028): a changed task or question put into the list the page holds,
// the queue split into what waits (in the order the agent takes it) and what left it, and how a
// question stands at a moment. Nothing here reads the page or the clock: the time is given.
import type { AgentQuestion, AgentQuestionList, QueuedTask, QueuedTaskList } from '@seyir/core';

/** A task added or changed: in its place when the list holds it, else first (the list is newest first). */
export function mergeTask(list: QueuedTaskList, task: QueuedTask): QueuedTaskList {
  const at = list.items.findIndex((t) => t.id === task.id);
  if (at < 0) return { ...list, items: [task, ...list.items] };
  const items = [...list.items];
  items[at] = task;
  return { ...list, items };
}

export interface QueueParts {
  /** Waiting, oldest first: the order the agent takes them in (`next_task`). */
  waiting: QueuedTask[];
  /** Sent, done or taken back, newest change first. */
  past: QueuedTask[];
}

/** The last time a task changed. */
const changedAt = (t: QueuedTask): number => Math.max(t.createdAt, t.sent?.at ?? 0, t.doneAt ?? 0, t.cancelledAt ?? 0);

export function queueParts(items: readonly QueuedTask[]): QueueParts {
  const waiting = items.filter((t) => t.state === 'queued').sort((a, b) => a.createdAt - b.createdAt);
  const past = items.filter((t) => t.state !== 'queued').sort((a, b) => changedAt(b) - changedAt(a));
  return { waiting, past };
}

/**
 * A question asked, answered or run out of time: in its place when the list holds it. A new one is
 * added only while it waits (oldest first, as the engine lists them); the outcome of a question this
 * page never showed is not news to the person.
 */
export function mergeQuestion(list: AgentQuestionList, question: AgentQuestion): AgentQuestionList {
  const at = list.items.findIndex((q) => q.id === question.id);
  if (at >= 0) {
    const items = [...list.items];
    items[at] = question;
    return { ...list, items };
  }
  if (question.state !== 'waiting') return list;
  return { ...list, items: [...list.items, question].sort((a, b) => a.askedAt - b.askedAt) };
}

/** The list without one question: the person closed its card after the outcome. */
export function withoutQuestion(list: AgentQuestionList, id: string): AgentQuestionList {
  return { ...list, items: list.items.filter((q) => q.id !== id) };
}

/**
 * How a question stands at `now`: a waiting one whose time is up counts as expired before the
 * engine's message says so, so no answer is offered that would be refused.
 */
export function questionState(question: AgentQuestion, now: number): AgentQuestion['state'] {
  if (question.state === 'waiting' && now >= question.expiresAt) return 'expired';
  return question.state;
}
