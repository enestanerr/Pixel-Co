// A finding as the page shows it (docs/11 §2 and §5, decision 0025): its severity in a word and a
// shape, its sentence and why it matters (from catalogs other parts of the product fill; a sentence
// not there yet shows the rule id), its evidence, how it stands, and what can be done with it: a task
// text to copy or have written into an agent's prompt box, closing it with a reason, opening it
// again. The page sends nothing anywhere and starts no agent. Text from the project (paths, excerpts,
// values a sentence names) is only ever rendered as text.
import {
  DISMISS_REASON_MAX,
  type Evidence,
  type Finding,
  isSensitivePath,
  QUEUED_TASKS_OPEN_MAX,
  TASK_TEXT_MAX,
  type TaskTarget,
} from '@seyir/core';
import { type ReactNode, useEffect, useId, useState } from 'react';
import { agentName } from './agents.ts';
import { ApiError } from './api.ts';
import { dismissFinding, markSent, queueTask, reopenFinding, useFindings, useTaskDraft } from './data.ts';
import { catalogText, promptLink } from './findings-model.ts';
import { Glossed, useGloss } from './gloss.tsx';
import { stamp, useT } from './i18n.ts';
import { Chip, useMap, useNum, Where } from './map/common.tsx';
import { Viewer } from './map/dialog.tsx';
import { href, useRoute } from './router.ts';
import { useUi } from './store.ts';
import { Button, ToneIcon } from './ui.tsx';

/** A finding's sentence and why it matters, in the page's language. */
export function useFindingText(): { title: (f: Finding) => string; why: (f: Finding) => string } {
  const lang = useUi((s) => s.lang);
  return {
    title: (f) => catalogText(lang, f.title, f.params, f.rule),
    why: (f) => catalogText(lang, f.why, f.params, ''),
  };
}

/** Opens a finding's evidence line in the code viewer; a sensitive file is never asked for. */
export type ShowEvidence = (path: string, line: number, sensitive: boolean) => void;

export const showOf = (open: ShowEvidence) => (e: Evidence) => open(e.path, e.line, isSensitivePath(e.path));

/** Severity in a word, with the shape of its tone; a safeguard says it is one. */
export function SeverityChip({ finding, testId }: { finding: Finding; testId: string }) {
  const t = useT();
  if (finding.kind === 'safeguard') {
    return (
      <Chip tone="good" testId={testId}>
        {t('ui.fkind.safeguard')}
      </Chip>
    );
  }
  const s = finding.severity;
  const tone = s === 'critical' || s === 'high' ? 'risk' : s === 'medium' ? 'wait' : undefined;
  return (
    <Chip tone={tone} testId={testId}>
      {t(`ui.sev.${s}`)}
    </Chip>
  );
}

/** How a finding stands, in words: open, "sent, still open", closed, closed by you. */
export function stateKey(f: Finding) {
  if (f.state === 'open') return f.sent ? ('ui.finding.state.sent' as const) : ('ui.finding.state.open' as const);
  return f.state === 'resolved' ? ('ui.finding.state.resolved' as const) : ('ui.finding.state.dismissed' as const);
}

/** Evidence lines shown before "and N more". */
const EVIDENCE_SHOWN = 3;

/** Each evidence line: where it is (a button that opens the file there) and the filtered excerpt. */
export function EvidenceList({
  finding,
  onShow,
  prefix,
  all = false,
}: {
  finding: Finding;
  onShow: (e: Evidence) => void;
  prefix: string;
  /** Every line, not the first three. */
  all?: boolean;
}) {
  const t = useT();
  const num = useNum();
  if (finding.evidence.length === 0) {
    return (
      <p className="text-[12px] text-muted" data-testid={`${prefix}-no-evidence`}>
        {t('ui.finding.noEvidence')}
      </p>
    );
  }
  const shown = all ? finding.evidence : finding.evidence.slice(0, EVIDENCE_SHOWN);
  const more = finding.evidence.length - shown.length;
  return (
    <div className="flex flex-col gap-1">
      <ul className="flex flex-col gap-1.5" data-testid={`${prefix}-evidence`}>
        {shown.map((e) => (
          <li key={`${e.path}:${e.line}`} className="text-[12px]" data-testid={`${prefix}-evidence-item`}>
            <button
              type="button"
              onClick={() => onShow(e)}
              className="rounded px-0.5 text-left underline decoration-line underline-offset-2 hover:decoration-ink"
              data-testid={`${prefix}-evidence-open`}
            >
              <Where path={e.path} line={e.line} />
            </button>
            {e.excerpt !== '' && (
              <code
                className="code-text mt-0.5 block rounded border border-line bg-panel-2 px-2 py-1"
                data-testid={`${prefix}-excerpt`}
              >
                {e.excerpt}
              </code>
            )}
          </li>
        ))}
      </ul>
      {more > 0 && (
        <p className="text-[12px] text-muted" data-testid={`${prefix}-evidence-more`}>
          {t('ui.finding.moreEvidence', { count: num(more) })}
        </p>
      )}
    </div>
  );
}

/** When it was first seen, sent, closed, and by which session or with which reason. */
function StateLines({ finding, projectId, prefix }: { finding: Finding; projectId: string; prefix: string }) {
  const t = useT();
  const lang = useUi((s) => s.lang);
  const voice = useUi((s) => s.voice);
  const lines: ReactNode[] = [];
  if (voice === 'expert') {
    lines.push(
      <li key="first" data-testid={`${prefix}-first-seen`}>
        {t('ui.finding.firstSeen', { when: stamp(finding.firstSeen, lang) })}
      </li>,
    );
  }
  if (finding.state === 'open' && finding.sent) {
    lines.push(
      <li key="sent" data-testid={`${prefix}-sent-at`}>
        {t('ui.finding.sentAt', { when: stamp(finding.sent.at, lang) })}
      </li>,
    );
  }
  if (finding.state === 'resolved' && finding.resolved) {
    const session = finding.resolved.sessionId;
    lines.push(
      <li key="resolved" data-testid={`${prefix}-resolved-at`}>
        {t('ui.finding.resolvedAt', { when: stamp(finding.resolved.at, lang) })}{' '}
        {session ? (
          <a
            href={href({ page: 'history', projectId, sessionId: session })}
            className="underline decoration-line underline-offset-2 hover:decoration-ink [overflow-wrap:anywhere]"
            data-testid={`${prefix}-resolved-session`}
          >
            {t('ui.finding.resolvedBy', { session: session.slice(0, 8) })}
          </a>
        ) : (
          <span data-testid={`${prefix}-resolved-unknown`}>{t('ui.finding.resolvedByUnknown')}</span>
        )}
      </li>,
    );
  }
  if (finding.state === 'dismissed' && finding.dismissed) {
    lines.push(
      <li key="dismissed" className="[overflow-wrap:anywhere]" data-testid={`${prefix}-dismissed-at`}>
        {t('ui.finding.dismissedAt', { when: stamp(finding.dismissed.at, lang), reason: finding.dismissed.reason })}
      </li>,
    );
  }
  if (lines.length === 0) return null;
  return <ul className="flex flex-col gap-0.5 text-[12px] text-muted">{lines}</ul>;
}

/** Closing a finding: a reason is required (decision 0025). */
function DismissForm({
  finding,
  projectId,
  prefix,
  onDone,
}: {
  finding: Finding;
  projectId: string;
  prefix: string;
  onDone: () => void;
}) {
  const t = useT();
  const id = useId();
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  const ready = reason.trim().length > 0 && !busy;
  const submit = () => {
    if (!ready) return;
    setBusy(true);
    setFailed(false);
    dismissFinding(projectId, finding.id, reason.trim())
      .then(onDone)
      .catch(() => setFailed(true))
      .finally(() => setBusy(false));
  };
  return (
    <div
      className="flex w-full flex-col gap-1.5 rounded-md border border-line bg-panel-2 p-2"
      data-testid={`${prefix}-dismiss-form`}
    >
      <label htmlFor={id} className="text-[12px] text-muted">
        {t('ui.finding.dismissWhy')}
      </label>
      <textarea
        id={id}
        value={reason}
        maxLength={DISMISS_REASON_MAX}
        rows={2}
        onChange={(e) => setReason(e.target.value)}
        className="w-full rounded-md border border-line bg-panel px-2 py-1 text-[13px]"
        aria-label={t('ui.finding.dismissReason')}
        data-testid={`${prefix}-dismiss-reason`}
      />
      <div className="flex flex-wrap items-center gap-2">
        <Button kind="danger" onClick={submit} disabled={!ready} testId={`${prefix}-dismiss-confirm`}>
          {t('ui.finding.dismissConfirm')}
        </Button>
        <Button kind="quiet" onClick={onDone} testId={`${prefix}-dismiss-cancel`}>
          {t('ui.finding.cancel')}
        </Button>
      </div>
      {failed && (
        <p className="text-bad" role="alert" data-testid={`${prefix}-dismiss-failed`}>
          {t('ui.finding.dismissFailed')}
        </p>
      )}
    </div>
  );
}

/**
 * One finding: its words, its evidence, how it stands and its buttons. The health page lists these
 * (`prefix` "gap"); the map shows one in a dialog ("finding"), whose title is the finding's own.
 */
export function FindingView({
  finding,
  projectId,
  prefix,
  titled,
  onShow,
  onSend,
}: {
  finding: Finding;
  projectId: string;
  prefix: string;
  /** Writes the sentence as a heading; a dialog has it as its own title. */
  titled: boolean;
  onShow: (e: Evidence) => void;
  onSend: (ids: string[]) => void;
}) {
  const t = useT();
  const voice = useUi((s) => s.voice);
  const text = useFindingText();
  const [dismissing, setDismissing] = useState(false);
  const [reopening, setReopening] = useState(false);
  const [reopenFailed, setReopenFailed] = useState(false);
  const title = text.title(finding);
  const why = text.why(finding);
  // The simple voice marks the technical words of the sentence and of why it matters, as one block.
  const gloss = useGloss(titled ? [title, why] : [why]);
  const titleParts = titled ? gloss?.[0] : undefined;
  const whyParts = gloss?.[titled ? 1 : 0];
  const first = finding.evidence[0];
  const open = finding.state === 'open' && finding.kind !== 'safeguard';
  const reopen = () => {
    setReopening(true);
    setReopenFailed(false);
    reopenFinding(projectId, finding.id)
      .catch(() => setReopenFailed(true))
      .finally(() => setReopening(false));
  };
  return (
    <div className="flex flex-col gap-2">
      <div className="flex flex-col gap-1">
        {titled && (
          <h3 className="font-semibold [overflow-wrap:anywhere]" data-testid={`${prefix}-title`}>
            {titleParts ? <Glossed parts={titleParts} /> : title}
          </h3>
        )}
        <p className="flex flex-wrap items-center gap-1.5">
          <SeverityChip finding={finding} testId={`${prefix}-severity`} />
          {finding.fix && <Chip testId={`${prefix}-effort`}>{t(`ui.effort.${finding.fix.effort}`)}</Chip>}
          <Chip tone={finding.state === 'open' && finding.sent ? 'wait' : undefined} testId={`${prefix}-state`}>
            {t(stateKey(finding))}
          </Chip>
          {voice === 'expert' && (
            <>
              <code className="font-mono text-[11px] text-muted" data-testid={`${prefix}-rule`}>
                {finding.rule}
              </code>
              <span className="text-[11px] text-muted">{t(`ui.conf.${finding.confidence}`)}</span>
            </>
          )}
        </p>
      </div>
      {why !== '' && (
        <p className="text-[13px] [overflow-wrap:anywhere]" data-testid={`${prefix}-why`}>
          <span className="sr-only">{t('ui.finding.why')}: </span>
          {whyParts ? <Glossed parts={whyParts} /> : why}
        </p>
      )}
      <EvidenceList finding={finding} onShow={onShow} prefix={prefix} all={!titled} />
      <StateLines finding={finding} projectId={projectId} prefix={prefix} />
      <div className="flex flex-wrap items-center gap-2">
        {open && (
          <Button kind="primary" onClick={() => onSend([finding.id])} testId={`${prefix}-send`}>
            {t('ui.finding.send')}
          </Button>
        )}
        {first && (
          <Button onClick={() => onShow(first)} testId={`${prefix}-show`}>
            {t('ui.finding.showEvidence')}
          </Button>
        )}
        {open && !dismissing && (
          <Button kind="quiet" onClick={() => setDismissing(true)} testId={`${prefix}-dismiss`}>
            {t('ui.finding.dismiss')}
          </Button>
        )}
        {finding.state === 'dismissed' && (
          <Button onClick={reopen} disabled={reopening} testId={`${prefix}-reopen`}>
            {t('ui.finding.reopen')}
          </Button>
        )}
        {reopenFailed && (
          <p className="w-full text-bad" role="alert" data-testid={`${prefix}-reopen-failed`}>
            {t('ui.finding.reopenFailed')}
          </p>
        )}
      </div>
      {open && dismissing && (
        <DismissForm finding={finding} projectId={projectId} prefix={prefix} onDone={() => setDismissing(false)} />
      )}
    </div>
  );
}

/** A target's link is offered while the text fits it; one that is not an editor's link never. */
function targetLink(target: TaskTarget, text: string): { link?: string; tooLong: boolean } {
  const link = promptLink(target, text);
  if (link) return { link, tooLong: false };
  return { tooLong: promptLink({ prefix: target.prefix, maxLength: Number.POSITIVE_INFINITY }, text) !== undefined };
}

/**
 * The task text of up to five findings (decision 0025), as the engine drafts it: editable, copied to
 * the clipboard, or written into an agent's prompt box through the editor's own link. Either way the
 * findings are marked sent; sending the text is the person's. It can also go into the project's
 * task queue (decision 0028 item 31), which drafts the text again from the same findings for the agent to
 * take with its own tool.
 */
function TaskSender({ projectId, ids }: { projectId: string; ids: readonly string[] }) {
  const t = useT();
  const lang = useUi((s) => s.lang);
  const textId = useId();
  const draft = useTaskDraft(projectId, ids, lang);
  // The person's edit; until they change it the draft's own text is shown, and a draft read again
  // after a reconnect does not overwrite what they wrote.
  const [edited, setEdited] = useState<string | undefined>(undefined);
  const [copy, setCopy] = useState<'idle' | 'copied' | 'failed'>('idle');
  const [sentFailed, setSentFailed] = useState(false);
  const [queued, setQueued] = useState<'idle' | 'busy' | 'done' | 'full' | 'failed'>('idle');
  const onHealth = useRoute().page === 'health';
  useEffect(() => {
    if (copy !== 'copied') return;
    const wait = setTimeout(() => setCopy('idle'), 4000);
    return () => clearTimeout(wait);
  }, [copy]);

  if (draft.isError) {
    return (
      <p className="text-bad" role="alert" data-testid="task-failed">
        {t('ui.task.failed')}
      </p>
    );
  }
  const d = draft.data;
  if (!d) {
    return (
      <p className="text-muted" role="status" data-testid="task-drafting">
        {t('ui.task.drafting')}
      </p>
    );
  }
  const text = edited ?? d.text;
  const empty = text.trim() === '';
  const mark = () => {
    setSentFailed(false);
    if (d.ids.length === 0) return;
    markSent(projectId, d.ids).catch(() => setSentFailed(true));
  };
  const onCopy = () => {
    const clipboard = navigator.clipboard;
    if (!clipboard) {
      setCopy('failed');
      return;
    }
    clipboard.writeText(text).then(
      () => {
        setCopy('copied');
        mark();
      },
      () => setCopy('failed'),
    );
  };
  const links = d.targets.map((target) => ({ target, ...targetLink(target, text) }));
  const many = d.targets.length > 1;
  // The queue drafts its own text from the findings (decision 0028 item 31): an edit stays here.
  const onQueue = () => {
    if (d.ids.length === 0) return;
    setQueued('busy');
    queueTask(projectId, { findingIds: [...d.ids], lang })
      .then(() => setQueued('done'))
      .catch((err: unknown) => setQueued(err instanceof ApiError && err.detail === 'queue-full' ? 'full' : 'failed'));
  };
  return (
    <div className="flex flex-col gap-2" data-testid="task-sender">
      <label htmlFor={textId} className="text-[12px] text-muted">
        {t('ui.task.edit')}
      </label>
      <textarea
        id={textId}
        value={text}
        maxLength={TASK_TEXT_MAX}
        rows={12}
        onChange={(e) => setEdited(e.target.value)}
        className="code-text w-full rounded-md border border-line bg-panel-2 px-2 py-1.5"
        data-testid="task-text"
      />
      <p className="text-[12px] text-muted" data-testid="task-note">
        {t('ui.task.note')}
      </p>
      <div className="flex flex-wrap items-center gap-2">
        <Button kind="primary" onClick={onCopy} disabled={empty} testId="task-copy">
          {t('ui.task.copy')}
        </Button>
        {!empty &&
          links.map(
            ({ target, link }) =>
              link && (
                <a
                  key={`${target.agent}:${target.prefix}`}
                  href={link}
                  onClick={mark}
                  className="inline-flex items-center gap-1.5 rounded-md border border-line bg-panel px-2.5 py-1 text-[13px] font-medium hover:bg-panel-2"
                  data-testid="task-prompt"
                  data-agent={target.agent}
                >
                  {many ? t('ui.task.promptAgent', { agent: agentName(target.agent) }) : t('ui.task.prompt')}
                </a>
              ),
          )}
        {d.ids.length > 0 && (
          <Button onClick={onQueue} disabled={queued === 'busy' || queued === 'done'} testId="task-queue">
            {t('ui.task.queue')}
          </Button>
        )}
        <span
          className={`text-[12px] ${copy === 'failed' ? 'text-wait' : 'text-good'}`}
          role="status"
          data-testid="task-status"
        >
          {copy === 'copied' ? t('ui.progress.copied') : copy === 'failed' ? t('ui.progress.copyFailed') : ''}
        </span>
      </div>
      {d.ids.length > 0 && (
        <p
          className={`text-[12px] ${queued === 'done' ? 'text-good' : queued === 'idle' ? 'text-muted' : 'text-wait'}`}
          role="status"
          data-testid="task-queue-status"
        >
          {queued === 'done' ? (
            <>
              {t('ui.task.queued')}
              {!onHealth && (
                <>
                  {' '}
                  <a
                    href={href({ page: 'health', projectId })}
                    className="text-work underline"
                    data-testid="task-queue-open"
                  >
                    {t('ui.task.queueOpen')}
                  </a>
                </>
              )}
            </>
          ) : queued === 'full' ? (
            t('ui.queue.full', { count: QUEUED_TASKS_OPEN_MAX })
          ) : queued === 'failed' ? (
            t('ui.queue.addFailed')
          ) : edited !== undefined && edited !== d.text ? (
            t('ui.task.queueNote')
          ) : (
            ''
          )}
        </p>
      )}
      {empty && (
        <p className="text-[12px] text-wait" data-testid="task-empty">
          {t('ui.task.empty')}
        </p>
      )}
      {!empty && links.some((l) => l.tooLong) && (
        <p className="text-[12px] text-muted" data-testid="task-too-long">
          {t('ui.task.tooLong')}
        </p>
      )}
      {sentFailed && (
        <p className="text-[12px] text-wait" role="alert" data-testid="task-sent-failed">
          {t('ui.task.sentFailed')}
        </p>
      )}
    </div>
  );
}

/**
 * The small mark of an item with open risks (docs/11 §3.3): the tone's triangle and the count; the
 * click shows the most severe one. Nothing is drawn for an item without risks.
 */
export function RiskMark({ id, className = '' }: { id: string; className?: string }) {
  const t = useT();
  const num = useNum();
  const text = useFindingText();
  const { risksOf, openFinding } = useMap();
  const risks = risksOf(id);
  const first = risks?.[0];
  if (!risks || !first) return null;
  return (
    <button
      type="button"
      onClick={() => openFinding(first.id)}
      aria-label={t('ui.finding.mark', { count: num(risks.length), title: text.title(first) })}
      className={`inline-flex items-center gap-1 rounded px-1 text-[12px] font-medium text-wait hover:bg-wait-bg ${className}`}
      data-testid="risk-mark"
      data-risk-item={id}
      data-finding={first.id}
    >
      <ToneIcon tone="risk" />
      {t('ui.finding.markCount', { count: num(risks.length) })}
    </button>
  );
}

/**
 * The finding the address names, over the map: found among the open ones the map read, or else
 * among all of the project's (a closed one opened from the lens). One that is gone says so.
 */
export function FindingDialog({
  projectId,
  id,
  open,
  onShow,
  onClose,
}: {
  projectId: string;
  id: string;
  /** The open findings the map read, when they have come. */
  open: readonly Finding[] | undefined;
  onShow: (e: Evidence) => void;
  onClose: () => void;
}) {
  const t = useT();
  const text = useFindingText();
  const [sending, setSending] = useState<string[] | undefined>(undefined);
  const inOpen = open?.find((f) => f.id === id);
  const all = useFindings(projectId, 'all', open !== undefined && inOpen === undefined);
  const finding = inOpen ?? all.data?.items.find((f) => f.id === id);
  let body: ReactNode;
  if (finding) {
    body = (
      <FindingView
        finding={finding}
        projectId={projectId}
        prefix="finding"
        titled={false}
        onShow={onShow}
        onSend={setSending}
      />
    );
  } else if (all.isError) {
    body = (
      <p className="text-bad" data-testid="finding-error">
        {t('ui.error.load')}
      </p>
    );
  } else if (all.data) {
    body = (
      <p className="text-wait" role="status" data-testid="finding-gone">
        {t('ui.finding.gone')}
      </p>
    );
  } else {
    body = <p className="text-muted">{t('ui.loading')}</p>;
  }
  return (
    <>
      <Viewer title={finding ? text.title(finding) : t('ui.panel.findings')} onClose={onClose} testId="finding-dialog">
        {body}
      </Viewer>
      {sending && <SendDialog projectId={projectId} ids={sending} onClose={() => setSending(undefined)} />}
    </>
  );
}

/** "Ajana gönder": the task text in a dialog of its own. */
export function SendDialog({
  projectId,
  ids,
  onClose,
}: {
  projectId: string;
  ids: readonly string[];
  onClose: () => void;
}) {
  const t = useT();
  return (
    <Viewer title={t('ui.task.title')} onClose={onClose} testId="task-dialog">
      <TaskSender projectId={projectId} ids={ids} />
    </Viewer>
  );
}
