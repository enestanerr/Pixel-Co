// The agent's questions in the workshop (docs/12 §3 `ask_user`, decision 0028 items 15 and 32): one card for each
// question of the project, with its choices as buttons and a box for an answer of the person's own,
// the time it still waits, and then whether it was answered or ran out of time. The question and its
// choices came from the agent: they are printed as text, never read as markup or links.
import { type AgentQuestion, ANSWER_TEXT_MAX, formatDuration } from '@seyir/core';
import { useId, useState } from 'react';
import { ApiError } from './api.ts';
import { answerQuestion, forgetQuestion, useQuestions } from './data.ts';
import { clock, useT } from './i18n.ts';
import { useNum } from './map/common.tsx';
import { questionState } from './queue-model.ts';
import { useNow } from './shell.tsx';
import { useUi } from './store.ts';
import { Button, ToneIcon } from './ui.tsx';

type Problem = 'notWaiting' | 'gone' | 'failed';

const PROBLEM_KEY = {
  notWaiting: 'ui.question.notWaiting',
  gone: 'ui.question.gone',
  failed: 'ui.question.failed',
} as const;

const LOOK = {
  waiting: 'border-wait/60 bg-wait-bg',
  answered: 'border-good/40 bg-panel',
  expired: 'border-line bg-panel',
} as const;

function QuestionCard({ question }: { question: AgentQuestion }) {
  const t = useT();
  const num = useNum();
  const lang = useUi((s) => s.lang);
  const id = useId();
  const now = useNow(1000);
  const [own, setOwn] = useState('');
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<Problem | undefined>(undefined);
  const state = questionState(question, now);
  const long = own.length > ANSWER_TEXT_MAX;

  const send = (answer: string) => {
    const text = answer.trim();
    if (text === '' || text.length > ANSWER_TEXT_MAX || busy) return;
    setBusy(true);
    setProblem(undefined);
    answerQuestion(question, text)
      .catch((err: unknown) => {
        const status = err instanceof ApiError ? err.status : 0;
        setProblem(status === 409 ? 'notWaiting' : status === 404 ? 'gone' : 'failed');
      })
      .finally(() => setBusy(false));
  };
  const close = (
    <div>
      <Button kind="quiet" onClick={() => forgetQuestion(question.projectId, question.id)} testId="question-hide">
        {t('ui.question.hide')}
      </Button>
    </div>
  );

  return (
    <article
      className={`flex flex-col gap-2 rounded-lg border px-4 py-3 ${LOOK[state]}`}
      aria-labelledby={`${id}-text`}
      data-testid="question-card"
      data-id={question.id}
      data-state={state}
    >
      <p className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[12px] text-muted">
        <span className="flex items-center gap-1.5 font-pixel text-[18px] leading-6 text-ink">
          <ToneIcon tone={state === 'waiting' ? 'wait' : state === 'answered' ? 'good' : 'info'} />
          {t('ui.question.title')}
        </span>
        <span>{t('ui.question.asked', { when: clock(question.askedAt, lang) })}</span>
        {state === 'waiting' && (
          <span className="num font-medium text-wait" data-testid="question-left">
            {t('ui.question.left', { d: formatDuration(Math.max(0, question.expiresAt - now), lang) })}
          </span>
        )}
      </p>
      <p
        id={`${id}-text`}
        className="text-[17px] leading-snug font-semibold whitespace-pre-wrap [overflow-wrap:anywhere]"
        data-testid="question-text"
      >
        {question.text}
      </p>

      {state === 'waiting' && (
        <>
          {question.options && question.options.length > 0 && (
            <fieldset className="min-w-0">
              <legend className="sr-only">{t('ui.question.options')}</legend>
              <div className="flex flex-wrap gap-2">
                {question.options.map((option, i) => (
                  <button
                    // biome-ignore lint/suspicious/noArrayIndexKey: the agent's choices in their fixed order
                    key={i}
                    type="button"
                    onClick={() => send(option)}
                    disabled={busy}
                    className="rounded-md border border-line bg-panel px-3 py-1.5 text-left text-[13px] font-medium whitespace-pre-wrap [overflow-wrap:anywhere] hover:bg-panel-2 disabled:cursor-not-allowed disabled:opacity-50"
                    data-testid="question-option"
                    data-index={i}
                  >
                    {option}
                  </button>
                ))}
              </div>
            </fieldset>
          )}
          <div className="flex flex-col gap-1.5">
            <label htmlFor={`${id}-own`} className="text-[12px] text-muted">
              {t('ui.question.free')}
            </label>
            <textarea
              id={`${id}-own`}
              value={own}
              rows={2}
              onChange={(e) => setOwn(e.target.value)}
              aria-invalid={long || undefined}
              className="w-full rounded-md border border-line bg-panel px-2 py-1.5 text-[13px]"
              data-testid="question-answer"
            />
            <div className="flex flex-wrap items-center gap-2">
              <Button
                kind="primary"
                onClick={() => send(own)}
                disabled={busy || own.trim() === '' || long}
                testId="question-send"
              >
                {busy ? t('ui.question.sending') : t('ui.question.send')}
              </Button>
              {long && (
                <span className="text-[12px] text-wait" data-testid="question-too-long">
                  {t('ui.question.tooLong', { max: num(ANSWER_TEXT_MAX) })}
                </span>
              )}
            </div>
          </div>
        </>
      )}

      {state === 'answered' && (
        <div className="flex flex-col gap-1" data-testid="question-answered">
          <p className="flex items-center gap-2 font-medium text-good">
            <ToneIcon tone="good" />
            {t('ui.question.answered')}
          </p>
          {question.answer !== undefined && (
            <p className="text-[13px] whitespace-pre-wrap [overflow-wrap:anywhere]">
              <span className="text-muted">{t('ui.question.yourAnswer')}: </span>
              <span data-testid="question-answer-text">{question.answer}</span>
            </p>
          )}
          {close}
        </div>
      )}

      {state === 'expired' && (
        <div className="flex flex-col gap-1" data-testid="question-expired">
          <p className="text-muted">{t('ui.question.expired')}</p>
          {close}
        </div>
      )}

      {problem && (
        <div className="flex flex-col gap-1">
          <p className="text-[12px] text-wait" role="alert" data-testid="question-failed" data-problem={problem}>
            {t(PROBLEM_KEY[problem])}
          </p>
          {problem === 'gone' && state === 'waiting' && close}
        </div>
      )}
    </article>
  );
}

/**
 * The project's questions, oldest first. A screen reader hears how many wait when that changes;
 * the cards themselves are not a live region (their clocks tick).
 */
export function QuestionPanel({ projectId }: { projectId: string }) {
  const t = useT();
  const num = useNum();
  const questions = useQuestions(projectId);
  const items = questions.data?.items ?? [];
  const waiting = items.filter((q) => q.state === 'waiting').length;
  return (
    <>
      {/* Present before any question comes, so its arrival is read out. */}
      <p className="sr-only" role="status" data-testid="questions-status">
        {waiting === 0
          ? ''
          : waiting === 1
            ? t('ui.question.waiting.one')
            : t('ui.question.waiting.many', { count: num(waiting) })}
      </p>
      {items.length > 0 && (
        <section aria-label={t('ui.question.title')} className="flex flex-col gap-2" data-testid="questions">
          {items.map((q) => (
            <QuestionCard key={q.id} question={q} />
          ))}
        </section>
      )}
    </>
  );
}
