// The task queue, the agent's questions and checkpoints (docs/12 §3 and §5, docs/15 §4, docs/18 §5–6).
// The person queues work for the agent; the agent pulls it with `next_task`, asks with `ask_user`
// and marks moments with `checkpoint`. The engine keeps them; these are the shapes on the wire.
import { z } from 'zod';
import { LANGS } from '../i18n/index.ts';
import { TASK_FINDINGS_MAX, TASK_TEXT_MAX } from './findings.ts';

const ms = z.number().int().nonnegative();
const id = z.string().min(1).max(200);

export const QUEUED_TASK_STATES = ['queued', 'sent', 'done', 'cancelled'] as const;
export type QueuedTaskState = (typeof QUEUED_TASK_STATES)[number];

/** `manual`: the person wrote it; `finding`: drafted from findings (docs/11 §5). */
export const QUEUED_TASK_ORIGINS = ['manual', 'finding'] as const;
export type QueuedTaskOrigin = (typeof QUEUED_TASK_ORIGINS)[number];

/** How a task left the queue (docs/12 §5): the agent pulled it, the mod sent it, or the person did. */
export const QUEUED_TASK_ROUTES = ['agent', 'mod', 'vscode', 'clipboard'] as const;
export type QueuedTaskRoute = (typeof QUEUED_TASK_ROUTES)[number];

/** A task the person writes by hand (docs/12 §5). One drafted from findings may be as long as the draft. */
export const QUEUED_TASK_TEXT_MAX = 4000;
/** Tasks waiting (`queued`) in one project; past it a new one is refused. */
export const QUEUED_TASKS_OPEN_MAX = 50;

export const QueuedTask = z.object({
  id,
  projectId: id,
  text: z.string().min(1).max(TASK_TEXT_MAX),
  origin: z.enum(QUEUED_TASK_ORIGINS),
  /** The findings a `finding` task was drafted from. */
  findingIds: z.array(id).max(TASK_FINDINGS_MAX).optional(),
  state: z.enum(QUEUED_TASK_STATES),
  createdAt: ms,
  sent: z.object({ at: ms, via: z.enum(QUEUED_TASK_ROUTES), sessionId: id.optional() }).optional(),
  doneAt: ms.optional(),
  cancelledAt: ms.optional(),
});
export type QueuedTask = z.infer<typeof QueuedTask>;

/**
 * `POST /projects/:id/tasks`: either the person's own text (at most QUEUED_TASK_TEXT_MAX) or the
 * findings to draft the text from, in the language given.
 */
export const QueuedTaskBody = z.union([
  z.object({ text: z.string().trim().min(1).max(QUEUED_TASK_TEXT_MAX) }).strict(),
  z.object({ findingIds: z.array(id).min(1).max(TASK_FINDINGS_MAX), lang: z.enum(LANGS).optional() }).strict(),
]);
export type QueuedTaskBody = z.infer<typeof QueuedTaskBody>;

/**
 * `POST /tasks/:id/sent`: the person sent it themselves (VS Code link or copy), or the mod sent it
 * into the session with "Send now" (decision 0029 item 24).
 */
export const QueuedTaskSentBody = z.object({ via: z.enum(['vscode', 'clipboard', 'mod']) }).strict();
export type QueuedTaskSentBody = z.infer<typeof QueuedTaskSentBody>;

/** `GET /projects/:id/tasks`: newest first; waiting ones always, the rest of the last 7 days. */
export const QueuedTaskList = z.object({ items: z.array(QueuedTask) });
export type QueuedTaskList = z.infer<typeof QueuedTaskList>;

export const QUESTION_STATES = ['waiting', 'answered', 'expired'] as const;
export type QuestionState = (typeof QUESTION_STATES)[number];

/** How long `ask_user` waits for the person at most (docs/12 §3). */
export const QUESTION_WAIT_MS = 10 * 60_000;
export const QUESTION_TEXT_MAX = 1000;
export const QUESTION_OPTION_MAX = 200;
export const QUESTION_OPTIONS_MAX = 6;
export const ANSWER_TEXT_MAX = 2000;

/** A question the agent asked with `ask_user`. Its text came from the agent: the interface shows it as text. */
export const AgentQuestion = z.object({
  id,
  projectId: id,
  sessionId: id.optional(),
  text: z.string().min(1).max(QUESTION_TEXT_MAX),
  options: z.array(z.string().min(1).max(QUESTION_OPTION_MAX)).max(QUESTION_OPTIONS_MAX).optional(),
  state: z.enum(QUESTION_STATES),
  askedAt: ms,
  expiresAt: ms,
  answer: z.string().max(ANSWER_TEXT_MAX).optional(),
  answeredAt: ms.optional(),
});
export type AgentQuestion = z.infer<typeof AgentQuestion>;

/** `POST /questions/:id/answer`. */
export const AnswerBody = z.object({ answer: z.string().trim().min(1).max(ANSWER_TEXT_MAX) }).strict();
export type AnswerBody = z.infer<typeof AnswerBody>;

/** `GET /projects/:id/questions`: the waiting ones, oldest first. */
export const AgentQuestionList = z.object({ items: z.array(AgentQuestion) });
export type AgentQuestionList = z.infer<typeof AgentQuestionList>;

/** Parts a checkpoint may lack (docs/15 §4): A8 keeps the record and its label; A10 and A11 fill the rest. */
export const CHECKPOINT_PARTS = ['git', 'scorecard', 'map', 'shots'] as const;
export type CheckpointPart = (typeof CHECKPOINT_PARTS)[number];
export const CHECKPOINT_LABEL_MAX = 200;
/** Checkpoints kept per project and per maker (docs/15 §4, decision 0028); past it the oldest of that maker go. */
export const CHECKPOINTS_MAX = 200;

export const Checkpoint = z.object({
  id,
  projectId: id,
  ts: ms,
  label: z.string().min(1).max(CHECKPOINT_LABEL_MAX),
  /** `agent`: the `checkpoint` tool; `person`: the button (A10); `auto`: the setting (A11). */
  by: z.enum(['agent', 'person', 'auto']),
  sessionId: id.optional(),
  /** What this checkpoint does not carry; it is valid and says so (docs/15 §4). */
  missing: z.array(z.enum(CHECKPOINT_PARTS)),
});
export type Checkpoint = z.infer<typeof Checkpoint>;

/** `GET /projects/:id/checkpoints`: newest first. */
export const CheckpointList = z.object({ items: z.array(Checkpoint) });
export type CheckpointList = z.infer<typeof CheckpointList>;
