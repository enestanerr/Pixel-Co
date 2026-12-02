// The agent's questions (docs/12 §3 `ask_user`, decision 0028 item 15). A question is kept in memory only:
// the workshop shows it (the `question` stream message, `GET /projects/:id/questions`) and the person
// answers it there. The tool waits at most 50 seconds per call; asked again with the same text in the
// same project while the question waits, it takes up the same question, so a long wait is a row of
// calls and never a second question. Ten minutes after it was asked an unanswered question expires.
// An answer or the expiry is kept for the session that asked until the agent has read it once (an
// answer at most until the question's ten minutes are up), and forgotten five minutes after it came
// in at the latest: an old answer never answers a question asked later or by another session.
import {
  type AgentQuestion,
  ANSWER_TEXT_MAX,
  type Clock,
  type IdSource,
  QUESTION_WAIT_MS,
  redactClip,
  withoutControls,
} from '@seyir/core';
import { systemTimers, type Timers } from '../timers.ts';

export type QuestionListener = (question: AgentQuestion) => void;

export interface QuestionBookOptions {
  clock: Clock;
  ids: IdSource;
  timers?: Timers;
  /** How long a question waits for the person before it expires (10 minutes). */
  expireMs?: number;
  onError?: (err: unknown) => void;
}

export interface AskInput {
  projectId: string;
  sessionId?: string;
  text: string;
  options?: readonly string[];
}

/** No such question; it is not waiting any more; the answer holds nothing once its control characters are out. */
export type AnswerRefusal = 'not-found' | 'not-waiting' | 'empty';
export type AnswerChange = { ok: true; question: AgentQuestion } | { ok: false; why: AnswerRefusal };

/** Questions kept at most: past it the oldest that are no longer waiting go first. */
const MAX_KEPT = 500;

/** How long an answer or an expiry the agent has not read is kept after it came in. */
export const SETTLED_KEEP_MS = 5 * 60_000;

/** A question the agent has not read the outcome of yet; once it has, the entry goes. */
interface Entry {
  question: AgentQuestion;
  expiry: unknown;
  /** Forgets the outcome `SETTLED_KEEP_MS` after it came in. */
  forget: unknown;
  waiters: Set<() => void>;
}

export class QuestionBook {
  private readonly clock: Clock;
  private readonly ids: IdSource;
  private readonly timers: Timers;
  private readonly expireMs: number;
  private readonly onError: (err: unknown) => void;
  private readonly entries = new Map<string, Entry>();
  private readonly listeners = new Set<QuestionListener>();
  private closed = false;

  constructor(opts: QuestionBookOptions) {
    this.clock = opts.clock;
    this.ids = opts.ids;
    this.timers = opts.timers ?? systemTimers;
    this.expireMs = opts.expireMs ?? QUESTION_WAIT_MS;
    this.onError = opts.onError ?? (() => {});
  }

  /** Hears a question asked, answered or expired: the stream's `question`. */
  subscribe(listener: QuestionListener): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  /**
   * The question in the project with this text whose outcome this session has not read yet (an
   * answer while the question's ten minutes last, an expiry while it is kept), else the one that is
   * still waiting; a new one otherwise. An answer never goes to another session or a later question.
   */
  ask(input: AskInput): AgentQuestion {
    const now = this.clock.now();
    let waiting: AgentQuestion | undefined;
    for (const { question: q } of this.entries.values()) {
      if (q.projectId !== input.projectId || q.text !== input.text) continue;
      if (q.state === 'waiting') waiting ??= q;
      else if (input.sessionId !== undefined && q.sessionId === input.sessionId) {
        if (q.state === 'expired' || now < q.expiresAt) return q;
      }
    }
    if (waiting) return waiting;
    const question: AgentQuestion = {
      id: this.ids.next(),
      projectId: input.projectId,
      ...(input.sessionId === undefined ? {} : { sessionId: input.sessionId }),
      text: input.text,
      ...(input.options && input.options.length > 0 ? { options: [...input.options] } : {}),
      state: 'waiting',
      askedAt: now,
      expiresAt: now + this.expireMs,
    };
    const entry: Entry = { question, expiry: undefined, forget: undefined, waiters: new Set() };
    if (!this.closed) entry.expiry = this.timers.set(() => this.expire(question.id), this.expireMs);
    this.entries.set(question.id, entry);
    this.prune();
    this.tell(question);
    return question;
  }

  get(id: string): AgentQuestion | undefined {
    return this.entries.get(id)?.question;
  }

  /** The project's waiting questions, oldest first. */
  waiting(projectId: string): AgentQuestion[] {
    return [...this.entries.values()]
      .map((e) => e.question)
      .filter((q) => q.projectId === projectId && q.state === 'waiting')
      .sort((a, b) => a.askedAt - b.askedAt || (a.id < b.id ? -1 : 1));
  }

  /**
   * The person's answer, filtered for secrets (İ-07) and without control characters, as the workshop
   * shows it and the agent reads it; a question that is not waiting any more refuses (`409`).
   */
  answer(id: string, text: string): AnswerChange {
    const e = this.entries.get(id);
    if (!e) return { ok: false, why: 'not-found' };
    if (e.question.state !== 'waiting') return { ok: false, why: 'not-waiting' };
    const said = redactClip(withoutControls(text).trim(), ANSWER_TEXT_MAX);
    if (said === '') return { ok: false, why: 'empty' };
    this.timers.clear(e.expiry);
    e.question = { ...e.question, state: 'answered', answer: said, answeredAt: this.clock.now() };
    this.settle(e);
    return { ok: true, question: e.question };
  }

  /**
   * Resolves with the question once it is answered or expired, or as it stands after `ms`, or when
   * `signal` aborts (the agent's call went away); undefined for a question this book does not hold.
   */
  wait(id: string, ms: number, signal?: AbortSignal): Promise<AgentQuestion | undefined> {
    const e = this.entries.get(id);
    if (!e) return Promise.resolve(undefined);
    if (e.question.state !== 'waiting' || this.closed || signal?.aborted) return Promise.resolve(e.question);
    return new Promise((resolve) => {
      const done = () => {
        this.timers.clear(timer);
        e.waiters.delete(done);
        signal?.removeEventListener('abort', done);
        resolve(this.entries.get(id)?.question ?? e.question);
      };
      const timer = this.timers.set(done, ms);
      e.waiters.add(done);
      signal?.addEventListener('abort', done, { once: true });
    });
  }

  /** The agent read the answer or the expiry: the question is forgotten, the next ask is a new one. */
  delivered(id: string): void {
    const e = this.entries.get(id);
    if (e && e.question.state !== 'waiting') this.drop(e);
  }

  /** Stops every wait, expiry and forget timer (the engine stops). */
  dispose(): void {
    this.closed = true;
    for (const e of this.entries.values()) {
      this.timers.clear(e.expiry);
      this.timers.clear(e.forget);
      for (const w of [...e.waiters]) w();
    }
    this.listeners.clear();
  }

  private expire(id: string): void {
    const e = this.entries.get(id);
    if (e?.question.state !== 'waiting') return;
    e.question = { ...e.question, state: 'expired' };
    this.settle(e);
  }

  private settle(e: Entry): void {
    const id = e.question.id;
    if (!this.closed) e.forget = this.timers.set(() => this.forget(id), SETTLED_KEEP_MS);
    for (const w of [...e.waiters]) w();
    this.tell(e.question);
  }

  /** An outcome nobody read within `SETTLED_KEEP_MS` goes. */
  private forget(id: string): void {
    const e = this.entries.get(id);
    if (e && e.question.state !== 'waiting') this.drop(e);
  }

  private drop(e: Entry): void {
    this.timers.clear(e.expiry);
    this.timers.clear(e.forget);
    this.entries.delete(e.question.id);
  }

  /** Past the limit the oldest questions no longer waiting go, then the oldest waiting ones. */
  private prune(): void {
    if (this.entries.size <= MAX_KEPT) return;
    const order = [...this.entries.values()].sort(
      (a, b) =>
        Number(a.question.state === 'waiting') - Number(b.question.state === 'waiting') ||
        a.question.askedAt - b.question.askedAt,
    );
    for (const e of order.slice(0, this.entries.size - MAX_KEPT)) {
      for (const w of [...e.waiters]) w();
      this.drop(e);
    }
  }

  private tell(question: AgentQuestion): void {
    for (const l of this.listeners) {
      try {
        l(question);
      } catch (err) {
        this.onError(err);
      }
    }
  }
}
