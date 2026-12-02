// The task queue on the health page (docs/12 §5, docs/17 §4, decision 0028): the project's tasks
// in the order the agent takes them, then the ones that left the queue with the route they took; a
// task written by hand; taking a waiting task back; copying it, which counts as sending it. A task
// goes once and by one route, so a sent one offers nothing more. The page says when no session of
// the project is open (the task waits until the agent asks) and that the agent takes a task with
// its own tool only at level 2. A task's text is shown as text, whole.
import { QUEUED_TASK_TEXT_MAX, QUEUED_TASKS_OPEN_MAX, type QueuedTask } from '@seyir/core';
import { type ReactNode, useEffect, useId, useState } from 'react';
import { ApiError } from './api.ts';
import { cancelTask, markTaskSent, queueTask, useProjects, useSetup, useTasks } from './data.ts';
import { GlossedText } from './gloss.tsx';
import { stamp, useT } from './i18n.ts';
import { Chip, useNum } from './map/common.tsx';
import { queueParts } from './queue-model.ts';
import { href } from './router.ts';
import { useUi } from './store.ts';
import { Button, Card, Empty, ScrollBox, ToneIcon } from './ui.tsx';

const STATE_TONE = { queued: 'wait', sent: undefined, done: 'good', cancelled: undefined } as const;

/** Where the queue stands for this project: an open session, and the level the agent pulls at. */
function QueueNotes({ projectId }: { projectId: string }) {
  const t = useT();
  const project = useProjects().data?.items.find((p) => p.id === projectId);
  const setup = useSetup().data;
  const agent = setup?.agents.find((a) => a.agent === 'claude-code') ?? setup?.agents[0];
  const pulls = (agent?.level ?? 0) >= 2;
  return (
    <ul className="flex flex-col gap-1 text-[13px]" data-testid="queue-notes">
      {project && project.openSessions === 0 && (
        <li className="flex items-start gap-2" data-testid="queue-no-session">
          <ToneIcon tone="wait" className="mt-[3px]" />
          <span>{t('ui.queue.noSession')}</span>
        </li>
      )}
      {agent && (
        <li className="flex items-start gap-2" data-testid={pulls ? 'queue-level2' : 'queue-need-level2'}>
          <ToneIcon tone={pulls ? 'info' : 'wait'} className="mt-[3px]" />
          <span>
            <GlossedText text={t(pulls ? 'ui.queue.level2' : 'ui.queue.needLevel2')} />
            {!pulls && (
              <>
                {' '}
                <a
                  href={href({ page: 'connection', projectId })}
                  className="text-work underline"
                  data-testid="queue-to-connection"
                >
                  {t('ui.queue.toConnection')}
                </a>
              </>
            )}
          </span>
        </li>
      )}
    </ul>
  );
}

/** A task the person writes: at most QUEUED_TASK_TEXT_MAX characters, counted as they type. */
function WriteTask({ projectId }: { projectId: string }) {
  const t = useT();
  const num = useNum();
  const id = useId();
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState<'idle' | 'added' | 'full' | 'failed'>('idle');
  useEffect(() => {
    if (status !== 'added') return;
    const wait = setTimeout(() => setStatus('idle'), 4000);
    return () => clearTimeout(wait);
  }, [status]);
  const long = text.length > QUEUED_TASK_TEXT_MAX;
  const ready = text.trim() !== '' && !long && !busy;
  const add = () => {
    if (!ready) return;
    setBusy(true);
    setStatus('idle');
    queueTask(projectId, { text: text.trim() })
      .then(() => {
        setText('');
        setStatus('added');
      })
      .catch((err: unknown) => setStatus(err instanceof ApiError && err.detail === 'queue-full' ? 'full' : 'failed'))
      .finally(() => setBusy(false));
  };
  return (
    <div className="flex flex-col gap-1.5" data-testid="queue-write">
      <label htmlFor={id} className="text-[12px] font-medium text-muted">
        {t('ui.queue.write')}
      </label>
      <textarea
        id={id}
        value={text}
        rows={3}
        onChange={(e) => setText(e.target.value)}
        aria-describedby={`${id}-count`}
        aria-invalid={long || undefined}
        className="w-full rounded-md border border-line bg-panel-2 px-2 py-1.5 text-[13px]"
        data-testid="queue-text"
      />
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
        <Button kind="primary" onClick={add} disabled={!ready} testId="queue-add">
          {busy ? t('ui.queue.adding') : t('ui.queue.add')}
        </Button>
        <span
          id={`${id}-count`}
          className={`num text-[12px] ${long ? 'text-wait' : 'text-muted'}`}
          data-testid="queue-counter"
        >
          {t('ui.queue.counter', { count: num(text.length), max: num(QUEUED_TASK_TEXT_MAX) })}
        </span>
        <span
          className={`text-[12px] ${status === 'added' ? 'text-good' : 'text-wait'}`}
          role="status"
          data-testid="queue-status"
        >
          {status === 'added'
            ? t('ui.queue.added')
            : status === 'full'
              ? t('ui.queue.full', { count: num(QUEUED_TASKS_OPEN_MAX) })
              : status === 'failed'
                ? t('ui.queue.addFailed')
                : ''}
        </span>
      </div>
      {long && (
        <p className="text-[12px] text-wait" data-testid="queue-too-long">
          {t('ui.queue.tooLong', { max: num(QUEUED_TASK_TEXT_MAX) })}
        </p>
      )}
    </div>
  );
}

/** When a task left the queue and how; nothing more can be done with it. */
function PastLine({ task }: { task: QueuedTask }) {
  const t = useT();
  const lang = useUi((s) => s.lang);
  if (task.state === 'sent' && task.sent) {
    return (
      <p data-testid="queue-task-sent" data-via={task.sent.via}>
        {t('ui.queue.sentAt', { when: stamp(task.sent.at, lang), route: t(`ui.queue.route.${task.sent.via}`) })}
      </p>
    );
  }
  if (task.state === 'done' && task.doneAt !== undefined) {
    return <p data-testid="queue-task-done">{t('ui.queue.doneAt', { when: stamp(task.doneAt, lang) })}</p>;
  }
  if (task.state === 'cancelled' && task.cancelledAt !== undefined) {
    return (
      <p data-testid="queue-task-cancelled">{t('ui.queue.cancelledAt', { when: stamp(task.cancelledAt, lang) })}</p>
    );
  }
  return null;
}

function TaskRow({ task, place }: { task: QueuedTask; place?: number }) {
  const t = useT();
  const num = useNum();
  const lang = useUi((s) => s.lang);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<'change' | 'copy' | undefined>(undefined);
  const waiting = task.state === 'queued';
  const act = (change: () => Promise<void>) => {
    setBusy(true);
    setProblem(undefined);
    change()
      .catch(() => setProblem('change'))
      .finally(() => setBusy(false));
  };
  const copy = () => {
    const clipboard = navigator.clipboard;
    if (!clipboard) {
      setProblem('copy');
      return;
    }
    clipboard.writeText(task.text).then(
      () => act(() => markTaskSent(task.id, 'clipboard')),
      () => setProblem('copy'),
    );
  };
  return (
    <li
      className="flex flex-col gap-1.5 py-2.5"
      data-testid="queue-task"
      data-id={task.id}
      data-state={task.state}
      data-origin={task.origin}
    >
      <p className="flex flex-wrap items-center gap-1.5 text-[12px] text-muted">
        {place !== undefined && <span className="num font-semibold text-ink">{num(place)}.</span>}
        <Chip tone={STATE_TONE[task.state]} testId="queue-task-state">
          {t(`ui.queue.state.${task.state}`)}
        </Chip>
        <Chip testId="queue-task-origin">{t(`ui.queue.origin.${task.origin}`)}</Chip>
        <span>{t('ui.queue.createdAt', { when: stamp(task.createdAt, lang) })}</span>
      </p>
      <ScrollBox
        label={t('ui.queue.text')}
        className="max-h-40 overflow-auto rounded-md border border-line bg-panel-2 px-2 py-1.5"
        testId="queue-task-text"
      >
        <p className="text-[13px] whitespace-pre-wrap [overflow-wrap:anywhere]">{task.text}</p>
      </ScrollBox>
      {waiting ? (
        <div className="flex flex-wrap items-center gap-2">
          <Button onClick={copy} disabled={busy} testId="queue-task-copy">
            {t('ui.queue.copy')}
          </Button>
          <Button
            kind="quiet"
            onClick={() => act(() => cancelTask(task.id))}
            disabled={busy}
            testId="queue-task-cancel"
          >
            {t('ui.queue.cancel')}
          </Button>
        </div>
      ) : (
        <div className="text-[12px] text-muted">
          <PastLine task={task} />
        </div>
      )}
      {problem && (
        <p className="text-[12px] text-wait" role="alert" data-testid="queue-task-failed">
          {problem === 'copy' ? t('ui.progress.copyFailed') : t('ui.queue.changeFailed')}
        </p>
      )}
    </li>
  );
}

export function TaskQueueCard({ projectId }: { projectId: string }) {
  const t = useT();
  const num = useNum();
  const tasks = useTasks(projectId);
  const parts = queueParts(tasks.data?.items ?? []);
  let list: ReactNode;
  if (tasks.isError) {
    list = (
      <p className="text-bad" data-testid="queue-error">
        {t('ui.error.load')}
      </p>
    );
  } else if (!tasks.data) {
    list = <p className="text-muted">{t('ui.loading')}</p>;
  } else if (tasks.data.items.length === 0) {
    list = <Empty testId="queue-empty">{t('ui.queue.empty')}</Empty>;
  } else {
    list = (
      <>
        {parts.waiting.length > 0 && (
          <>
            <ol
              aria-label={t('ui.queue.list')}
              className="flex flex-col divide-y divide-line"
              data-testid="queue-waiting"
            >
              {parts.waiting.map((task, i) => (
                <TaskRow key={task.id} task={task} place={i + 1} />
              ))}
            </ol>
            <p className="text-[12px] text-muted" data-testid="queue-copy-note">
              {t('ui.queue.copyNote')}
            </p>
          </>
        )}
        {parts.past.length > 0 && (
          <ul className="flex flex-col divide-y divide-line border-t border-line" data-testid="queue-past">
            {parts.past.map((task) => (
              <TaskRow key={task.id} task={task} />
            ))}
          </ul>
        )}
      </>
    );
  }
  return (
    <Card
      title={t('ui.queue.title')}
      testId="queue-card"
      aside={
        parts.waiting.length > 0 && (
          <Chip tone="wait" testId="queue-waiting-count">
            {t('ui.queue.waitingCount', { count: num(parts.waiting.length) })}
          </Chip>
        )
      }
    >
      <div className="flex flex-col gap-3">
        <p className="text-[13px]">{t('ui.queue.intro')}</p>
        <QueueNotes projectId={projectId} />
        <WriteTask projectId={projectId} />
        <div className="flex flex-col gap-1">{list}</div>
      </div>
    </Card>
  );
}
