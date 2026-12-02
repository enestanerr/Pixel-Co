// The task queue, the agent's questions and the checkpoints (docs/12 §3 and §5, docs/18 §5–6,
// decision 0028 item 14). The person queues a task, takes it back or says they sent it themselves; answers
// the agent's question; reads the checkpoints. Nothing here sends anything to the agent: the agent
// pulls its task with `next_task` and reads its answer from `ask_user`. Every route needs the token.
import { AnswerBody, CommonQuery, QueuedTaskBody, QueuedTaskSentBody } from '@seyir/core';
import type { Context, Hono } from 'hono';
import type { Store } from '../store/store.ts';
import type { CheckpointBook } from '../tasks/checkpoints.ts';
import type { AnswerChange, QuestionBook } from '../tasks/questions.ts';
import type { TaskChange, TaskQueue } from '../tasks/queue.ts';
import { body, langOf, problem, query } from './http.ts';

export interface TaskRoutesDeps {
  store: Pick<Store, 'getProject'>;
  tasks: TaskQueue;
  questions: QuestionBook;
  checkpoints: CheckpointBook;
}

/** Bytes a task body may have: 4,000 characters of text, escaped, fit. */
const TASK_BODY_BYTES = 32 * 1024;
/** Bytes an answer or a sent mark may have. */
const SMALL_BODY_BYTES = 16 * 1024;

function taskAnswer(c: Context, change: TaskChange, status: 200 | 201 = 200): Response {
  if (change.ok) return c.json(change.task, status);
  switch (change.why) {
    case 'not-found':
      return problem(c, 'not-found');
    case 'finding-not-found':
      return problem(c, 'not-found', 'finding');
    case 'empty':
      return problem(c, 'invalid-request', 'text');
    default:
      // `queue-full`, `not-queued`.
      return problem(c, 'conflict', change.why);
  }
}

function questionAnswer(c: Context, change: AnswerChange): Response {
  if (change.ok) return c.json(change.question);
  if (change.why === 'empty') return problem(c, 'invalid-request', 'answer');
  return change.why === 'not-found' ? problem(c, 'not-found') : problem(c, 'conflict', change.why);
}

export function mountTasks(app: Hono, deps: TaskRoutesDeps): void {
  const { store, tasks, questions, checkpoints } = deps;

  /** 404 for an unknown project; undefined when the route may answer. */
  const known = (c: Context, projectId: string): Response | undefined =>
    store.getProject(projectId) ? undefined : problem(c, 'not-found');

  app.get('/api/v1/projects/:id/tasks', (c) => {
    const q = query(c, CommonQuery);
    if (!q.ok) return q.response;
    const projectId = c.req.param('id');
    return known(c, projectId) ?? c.json({ items: tasks.list(projectId) });
  });

  app.post('/api/v1/projects/:id/tasks', async (c) => {
    const req = await body(c, QueuedTaskBody, TASK_BODY_BYTES);
    if (!req.ok) return req.response;
    const projectId = c.req.param('id');
    const stop = known(c, projectId);
    if (stop) return stop;
    const lang = 'findingIds' in req.data ? (req.data.lang ?? langOf(c)) : langOf(c);
    return taskAnswer(c, tasks.add(projectId, req.data, lang), 201);
  });

  app.post('/api/v1/tasks/:id/cancel', (c) => taskAnswer(c, tasks.cancel(c.req.param('id'))));

  app.post('/api/v1/tasks/:id/sent', async (c) => {
    const req = await body(c, QueuedTaskSentBody, SMALL_BODY_BYTES);
    if (!req.ok) return req.response;
    return taskAnswer(c, tasks.markSent(c.req.param('id'), req.data.via));
  });

  app.get('/api/v1/projects/:id/questions', (c) => {
    const q = query(c, CommonQuery);
    if (!q.ok) return q.response;
    const projectId = c.req.param('id');
    return known(c, projectId) ?? c.json({ items: questions.waiting(projectId) });
  });

  app.post('/api/v1/questions/:id/answer', async (c) => {
    const req = await body(c, AnswerBody, SMALL_BODY_BYTES);
    if (!req.ok) return req.response;
    return questionAnswer(c, questions.answer(c.req.param('id'), req.data.answer));
  });

  app.get('/api/v1/projects/:id/checkpoints', (c) => {
    const q = query(c, CommonQuery);
    if (!q.ok) return q.response;
    const projectId = c.req.param('id');
    return known(c, projectId) ?? c.json({ items: checkpoints.list(projectId) });
  });
}
