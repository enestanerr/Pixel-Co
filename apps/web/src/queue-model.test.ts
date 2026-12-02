// group: ENT-AKIS
// What the task queue and the agent's questions work out before they are drawn (docs/12 §3 and §5,
// decision 0028): a changed task replaces its row or comes first, the queue waits oldest first and
// lists the rest by their last change, a question's outcome replaces its card but never adds one the
// page did not show, a closed card leaves the list, and a waiting question whose time is up counts as
// expired. Every expected value is worked out by hand from the inputs here.
import type { AgentQuestion, QueuedTask } from '@seyir/core';
import { describe, expect, it } from 'vitest';
import { mergeQuestion, mergeTask, questionState, queueParts, withoutQuestion } from './queue-model.ts';

const task = (over: Partial<QueuedTask> & Pick<QueuedTask, 'id' | 'createdAt'>): QueuedTask => ({
  projectId: 'p1',
  text: `task ${over.id}`,
  origin: 'manual',
  state: 'queued',
  ...over,
});

const question = (over: Partial<AgentQuestion> & Pick<AgentQuestion, 'id' | 'askedAt'>): AgentQuestion => ({
  projectId: 'p1',
  text: `question ${over.id}`,
  state: 'waiting',
  expiresAt: over.askedAt + 600_000,
  ...over,
});

describe('[ENT-AKIS] task queue and questions on the page', () => {
  it('puts a changed task in its own place and a new one first', () => {
    const a = task({ id: 'a', createdAt: 10 });
    const b = task({ id: 'b', createdAt: 20 });
    const list = { items: [b, a] };
    const sentA = task({ id: 'a', createdAt: 10, state: 'sent', sent: { at: 30, via: 'agent' } });
    expect(mergeTask(list, sentA).items.map((t) => [t.id, t.state])).toEqual([
      ['b', 'queued'],
      ['a', 'sent'],
    ]);
    const c = task({ id: 'c', createdAt: 40 });
    expect(mergeTask(list, c).items.map((t) => t.id)).toEqual(['c', 'b', 'a']);
    // The list given is not changed.
    expect(list.items.map((t) => t.id)).toEqual(['b', 'a']);
  });

  it('lists waiting tasks oldest first and the others by their last change, newest first', () => {
    const items = [
      task({ id: 'w2', createdAt: 300 }),
      task({ id: 'w1', createdAt: 100 }),
      // Created first, sent at 500: its last change is 500.
      task({ id: 's', createdAt: 50, state: 'sent', sent: { at: 500, via: 'clipboard' } }),
      // Sent at 400, done at 700: 700.
      task({ id: 'd', createdAt: 60, state: 'done', sent: { at: 400, via: 'agent' }, doneAt: 700 }),
      // Taken back at 200: 200.
      task({ id: 'x', createdAt: 150, state: 'cancelled', cancelledAt: 200 }),
    ];
    const parts = queueParts(items);
    expect(parts.waiting.map((t) => t.id)).toEqual(['w1', 'w2']);
    expect(parts.past.map((t) => t.id)).toEqual(['d', 's', 'x']);
  });

  it('adds a waiting question in the order it was asked and replaces one it holds', () => {
    const q1 = question({ id: 'q1', askedAt: 1_000 });
    const q3 = question({ id: 'q3', askedAt: 3_000 });
    const list = { items: [q1, q3] };
    const q2 = question({ id: 'q2', askedAt: 2_000 });
    expect(mergeQuestion(list, q2).items.map((q) => q.id)).toEqual(['q1', 'q2', 'q3']);
    const answered = question({ id: 'q1', askedAt: 1_000, state: 'answered', answer: 'yes', answeredAt: 1_500 });
    const after = mergeQuestion(list, answered);
    expect(after.items.map((q) => [q.id, q.state])).toEqual([
      ['q1', 'answered'],
      ['q3', 'waiting'],
    ]);
  });

  it('does not add the outcome of a question the page never showed', () => {
    const list = { items: [question({ id: 'q1', askedAt: 1_000 })] };
    const expired = question({ id: 'q9', askedAt: 500, state: 'expired' });
    expect(mergeQuestion(list, expired)).toBe(list);
  });

  it('drops a closed card and leaves the others', () => {
    const list = { items: [question({ id: 'q1', askedAt: 1 }), question({ id: 'q2', askedAt: 2 })] };
    expect(withoutQuestion(list, 'q1').items.map((q) => q.id)).toEqual(['q2']);
    expect(withoutQuestion(list, 'nope').items.map((q) => q.id)).toEqual(['q1', 'q2']);
  });

  it('counts a waiting question as expired from the moment its time is up', () => {
    const q = question({ id: 'q1', askedAt: 1_000, expiresAt: 61_000 });
    expect(questionState(q, 60_999)).toBe('waiting');
    expect(questionState(q, 61_000)).toBe('expired');
    const answered = { ...q, state: 'answered' as const, answer: 'ok', answeredAt: 2_000 };
    expect(questionState(answered, 90_000)).toBe('answered');
  });
});
