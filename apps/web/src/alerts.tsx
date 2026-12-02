// Alerts in the interface (docs/09 §8, docs/17 §2): the attention strip above the workshop, the
// bell in the top bar and the operating system notification. Each alert's sentence comes from the
// core catalog; the rule, the level and when to notify come from the engine.
import {
  type Alert,
  type AlertNotify,
  type AlertRule,
  brand,
  budgetAlertHead,
  type Lang,
  type MessageKey,
  type ProjectList,
  type StuckKind,
  t,
} from '@seyir/core';
import { useEffect, useRef, useState } from 'react';
import { agentName } from './agents.ts';
import { allowCommand, continueBudget } from './control-data.ts';
import { dismissAlert, keys, queryClient, useAlerts } from './data.ts';
import { Glossed, useGloss } from './gloss.tsx';
import { allowanceOf, continueOf } from './guard-model.ts';
import { ago, useT, windowName } from './i18n.ts';
import { href, navigate, type Route } from './router.ts';
import { useNow } from './shell.tsx';
import { isQuiet, useUi } from './store.ts';
import { Button, ToneIcon } from './ui.tsx';

const RULE_KEY: Record<AlertRule, MessageKey> = {
  'U-01': 'ui.alert.permission',
  'U-02': 'ui.alert.turnDone',
  'U-03': 'ui.alert.failed',
  'U-04': 'ui.alert.limitNear',
  'U-05': 'ui.alert.limitFit',
  'U-06': 'ui.alert.contextFull',
  'U-07': 'ui.alert.stuck.maybe',
  'U-08': 'ui.alert.risky',
  'U-09': 'ui.alert.sensitive',
  'U-10': 'ui.alert.silent',
  'U-11': 'ui.alert.channelQuiet',
  'U-12': 'ui.alert.budget',
};

const STUCK_KEY: Record<StuckKind, MessageKey> = {
  'repeated-failure': 'ui.alert.stuck.repeatedFailure',
  'edit-loop': 'ui.alert.stuck.editLoop',
  'test-loop': 'ui.alert.stuck.testLoop',
  silent: 'ui.alert.silent',
};

const LEVELS = ['urgent', 'attention', 'info'] as const;

const CHANNEL_KEY: Record<NonNullable<Alert['channel']>, MessageKey> = {
  hook: 'ui.channel.hook',
  otel: 'ui.channel.otel',
  statusline: 'ui.channel.statusline',
  mod: 'ui.channel.mod',
  mcp: 'ui.channel.mcp',
};

// Red is for a real error alone (decision 0043): an urgent alert asks for attention, it is not one.
const LEVEL_TONE = { urgent: 'risk', attention: 'wait', info: 'info' } as const;

/** What happened: the rule's sentence, with the limit window or the sign of being stuck it names. */
function headOf(a: Alert, lang: Lang): string {
  if ((a.rule === 'U-04' || a.rule === 'U-05') && a.limit) {
    return t(lang, RULE_KEY[a.rule], { window: windowName(a.limit.kind, lang) });
  }
  if (a.rule === 'U-07' && a.stuck) return t(lang, STUCK_KEY[a.stuck.kind], { n: a.stuck.times, file: a.detail ?? '' });
  if (a.rule === 'U-12') return budgetAlertHead(a.budget, lang);
  return t(lang, RULE_KEY[a.rule]);
}

/** The alert as one sentence: what happened, and what it was about when that is known. */
export function alertText(a: Alert, lang: Lang): string {
  const head = headOf(a, lang);
  const about =
    a.rule === 'U-08' && a.subject
      ? t(lang, a.subject)
      : a.rule === 'U-09'
        ? a.detail
        : a.rule === 'U-11' && a.channel
          ? t(lang, CHANNEL_KEY[a.channel])
          : undefined;
  const text = about ? t(lang, 'ui.alert.about', { head, about }) : head;
  return a.count > 1 ? t(lang, 'ui.alert.times', { text, n: a.count }) : text;
}

/** Shows the operating system notification for a new alert, when the person allowed it. */
export function notifyAlert(a: Alert, notify: AlertNotify, lang: Lang): void {
  if (notify === 'none' || typeof Notification === 'undefined' || Notification.permission !== 'granted') return;
  const ui = useUi.getState();
  // Quiet hours hold back the notification and its sound; the strip still shows the alert.
  if (!ui.notify[a.level] || isQuiet(ui.quiet, new Date())) return;
  if (document.visibilityState === 'visible' && document.hasFocus()) return;
  const project = a.account
    ? undefined
    : queryClient.getQueryData<ProjectList>(keys.projects)?.items.find((p) => p.id === a.projectId);
  try {
    const n = new Notification(alertText(a, lang), {
      body: project ? `${brand.name} · ${project.name}` : brand.name,
      tag: a.id,
      silent: notify === 'silent' || !ui.sound[a.level],
    });
    n.onclick = () => {
      window.focus();
      // The account's alert belongs to no session: the page stays where the person left it.
      if (!a.account) navigate({ page: 'workshop', projectId: a.projectId, sessionId: a.sessionId });
      n.close();
    };
  } catch {
    // Some browsers allow notifications only from a service worker: the strip still shows it.
  }
}

type ActionState = 'idle' | 'asking' | 'sending' | 'done' | 'failed';

/**
 * The one thing an alert lets the person do besides dismissing it (decision 0031 items 3 and 10): a
 * risky command allowed for its session (U-08), a budget stop passed this once (U-12). Both ask
 * first in plain words and say how it went.
 */
function useAlertAction(a: Alert) {
  const t = useT();
  const [state, setState] = useState<ActionState>('idle');
  const allow = allowanceOf(a);
  const go = continueOf(a);
  const kind = allow ? 'allow' : go ? 'continue' : undefined;
  const run = () => {
    setState('sending');
    const sent = allow ? allowCommand(allow) : go ? continueBudget(go.sessionId).then(() => undefined) : undefined;
    sent?.then(
      () => setState('done'),
      () => setState('failed'),
    );
  };
  const button =
    kind === undefined || state !== 'idle' ? null : (
      <Button onClick={() => setState('asking')} testId={kind === 'allow' ? 'alert-allow-U-08' : 'alert-continue-U-12'}>
        {t(kind === 'allow' ? 'ui.guard.allow' : 'ui.budget.continue')}
      </Button>
    );
  const ns = kind === 'allow' ? 'ui.guard.allow' : 'ui.budget.continue';
  const panel =
    kind === undefined || state === 'idle' ? null : (
      <div
        className="flex basis-full flex-col gap-1.5 pb-1 text-[13px]"
        data-testid={`alert-${kind}-panel`}
        data-state={state}
      >
        {(state === 'asking' || state === 'sending') && (
          <>
            <p data-testid={`alert-${kind}-question`}>{t(`${ns}.confirm`, { agent: agentName('claude-code') })}</p>
            <div className="flex flex-wrap gap-2">
              <Button kind="primary" onClick={run} disabled={state === 'sending'} testId={`alert-${kind}-confirm`}>
                {state === 'sending' ? t(`${ns}.sending`) : t(`${ns}.yes`)}
              </Button>
              <Button
                kind="quiet"
                onClick={() => setState('idle')}
                disabled={state === 'sending'}
                testId={`alert-${kind}-cancel`}
              >
                {t(`${ns}.cancel`)}
              </Button>
            </div>
          </>
        )}
        {state === 'done' && (
          <p className="flex items-start gap-2 text-good" role="status" data-testid={`alert-${kind}-done`}>
            <ToneIcon tone="good" className="mt-[3px]" />
            <span>{t(`${ns}.done`)}</span>
          </p>
        )}
        {state === 'failed' && (
          <p className="flex flex-wrap items-center gap-2 text-bad" role="alert" data-testid={`alert-${kind}-failed`}>
            <span>{t(`${ns}.failed`)}</span>
            <Button kind="quiet" onClick={() => setState('asking')} testId={`alert-${kind}-retry`}>
              {t('ui.setup.retry')}
            </Button>
          </p>
        )}
      </div>
    );
  return { button, panel };
}

function AlertRow({ a, current }: { a: Alert; current: string | undefined }) {
  const t = useT();
  const lang = useUi((s) => s.lang);
  const voice = useUi((s) => s.voice);
  const now = useNow(15_000);
  const [busy, setBusy] = useState(false);
  const action = useAlertAction(a);
  const age = ago(Math.max(0, now - a.since), lang);
  const text = alertText(a, lang);
  // In the simple voice a technical word ("bağlam", "test") is explained on hover (docs/03 §3).
  const [parts] = useGloss([text]) ?? [];
  return (
    <li
      className="flex flex-wrap items-center gap-x-3 gap-y-1 py-1"
      data-testid={`alert-${a.rule}`}
      data-level={a.level}
    >
      <ToneIcon tone={LEVEL_TONE[a.level]} label={t(`ui.level.${a.level}`)} />
      <span className="font-medium">{parts ? <Glossed parts={parts} /> : text}</span>
      <span className="text-muted">({age})</span>
      {voice === 'expert' &&
        a.detail &&
        (a.rule === 'U-08' || (a.rule === 'U-07' && a.stuck?.kind !== 'edit-loop')) && (
          // The whole command, wrapped where it must be: text is never cut (docs/17 §10).
          <code
            className="min-w-0 font-mono text-[12px] text-muted [overflow-wrap:anywhere]"
            data-testid="alert-detail"
          >
            {a.detail}
          </code>
        )}
      <span className="ml-auto flex flex-wrap items-center gap-2">
        {action.button}
        {a.rule === 'U-11' && (
          <a
            href={href({ page: 'connection', projectId: a.projectId })}
            className="text-work underline"
            data-testid="alert-fix-U-11"
          >
            {t('ui.alert.fix')}
          </a>
        )}
        {!a.account && a.sessionId !== current && (
          <a
            href={href({ page: 'workshop', projectId: a.projectId, sessionId: a.sessionId })}
            className="text-work underline"
            data-testid={`alert-show-${a.rule}`}
          >
            {t('ui.alert.show')}
          </a>
        )}
        <Button
          kind="quiet"
          disabled={busy}
          onClick={() => {
            setBusy(true);
            void dismissAlert(a.id)
              .catch(() => undefined)
              .finally(() => {
                setBusy(false);
                // The account's alert is in every project's list.
                void queryClient.invalidateQueries({ queryKey: a.account ? ['alerts'] : keys.alerts(a.projectId) });
              });
          }}
          testId={`alert-dismiss-${a.rule}`}
        >
          {t('ui.alert.dismiss')}
        </Button>
      </span>
      {action.panel}
    </li>
  );
}

/** The "Dikkat" strip: open alerts, most pressing first; hidden when there are none. */
export function AttentionStrip({ projectId, sessionId }: { projectId: string; sessionId: string | undefined }) {
  const t = useT();
  const alerts = useAlerts(projectId);
  const items = alerts.data?.items ?? [];
  if (items.length === 0) return null;
  const urgent = items.filter((a) => a.level === 'urgent');
  const rest = items.filter((a) => a.level !== 'urgent');
  return (
    <section aria-label={t('ui.alert.title')} className="bg-wait-bg px-4 py-2" data-testid="attention-strip">
      <h2 className="sr-only">{t('ui.alert.title')}</h2>
      <ul aria-live="assertive" aria-relevant="additions">
        {urgent.map((a) => (
          <AlertRow key={a.id} a={a} current={sessionId} />
        ))}
      </ul>
      <ul aria-live="polite" aria-relevant="additions">
        {rest.map((a) => (
          <AlertRow key={a.id} a={a} current={sessionId} />
        ))}
      </ul>
    </section>
  );
}

const TIME_INPUT = 'num rounded-md border border-line bg-panel px-1 py-0.5 text-ink disabled:opacity-50';

function QuietHoursSetting() {
  const t = useT();
  const { quiet, setQuiet } = useUi();
  return (
    <div className="flex flex-col gap-1">
      <label className="flex items-center gap-2">
        <input
          type="checkbox"
          checked={quiet.on}
          onChange={(e) => setQuiet({ on: e.target.checked })}
          data-testid="notify-quiet"
        />
        {t('ui.notify.quiet')}
      </label>
      <div className="flex flex-wrap items-center gap-3 pl-6">
        <label className="flex items-center gap-1">
          {t('ui.notify.quietFrom')}
          <input
            type="time"
            className={TIME_INPUT}
            value={quiet.from}
            disabled={!quiet.on}
            onChange={(e) => setQuiet({ from: e.target.value })}
            data-testid="notify-quiet-from"
          />
        </label>
        <label className="flex items-center gap-1">
          {t('ui.notify.quietTo')}
          <input
            type="time"
            className={TIME_INPUT}
            value={quiet.to}
            disabled={!quiet.on}
            onChange={(e) => setQuiet({ to: e.target.value })}
            data-testid="notify-quiet-to"
          />
        </label>
      </div>
      {quiet.on && <p className="pl-6 text-muted">{t('ui.notify.quietOn')}</p>}
    </div>
  );
}

function NotifySettings() {
  const t = useT();
  const { notify, setNotify, sound, setSound } = useUi();
  const supported = typeof Notification !== 'undefined';
  const [permission, setPermission] = useState(supported ? Notification.permission : 'denied');
  return (
    <div className="border-t border-line pt-2" data-testid="notify-settings">
      <p className="mb-1 font-medium">{t('ui.notify.title')}</p>
      {!supported || permission === 'denied' ? (
        <p className="text-muted">{t('ui.notify.blocked')}</p>
      ) : permission === 'default' ? (
        <Button
          onClick={() => {
            void Notification.requestPermission().then(setPermission);
          }}
          testId="notify-allow"
        >
          {t('ui.notify.allow')}
        </Button>
      ) : (
        <div className="flex flex-col gap-2">
          <fieldset>
            <legend className="mb-1 text-muted">{t('ui.notify.levels')}</legend>
            <div className="flex flex-wrap gap-x-4 gap-y-1">
              {LEVELS.map((level) => (
                <label key={level} className="flex items-center gap-2">
                  <input
                    type="checkbox"
                    checked={notify[level]}
                    onChange={(e) => setNotify(level, e.target.checked)}
                    data-testid={`notify-${level}`}
                  />
                  {t(`ui.level.${level}`)}
                </label>
              ))}
            </div>
          </fieldset>
          <fieldset>
            <legend className="mb-1 text-muted">{t('ui.notify.sound')}</legend>
            <div className="flex flex-wrap gap-x-4 gap-y-1">
              {LEVELS.map((level) => (
                <label key={level} className="flex items-center gap-2">
                  <input
                    type="checkbox"
                    checked={notify[level] && sound[level]}
                    disabled={!notify[level]}
                    onChange={(e) => setSound(level, e.target.checked)}
                    data-testid={`notify-sound-${level}`}
                  />
                  {t(`ui.level.${level}`)}
                </label>
              ))}
            </div>
          </fieldset>
          <QuietHoursSetting />
        </div>
      )}
    </div>
  );
}

/** Where an alert in the bell leads: its session, or the open project for the account's. */
function alertRoute(a: Alert, projectId: string | undefined): Route {
  return a.account
    ? { page: 'workshop', projectId: projectId ?? a.projectId }
    : { page: 'workshop', projectId: a.projectId, sessionId: a.sessionId };
}

/** The bell: how many alerts are open in the project, the list, and notification settings. */
export function AlertBell({ projectId }: { projectId: string | undefined }) {
  const t = useT();
  const lang = useUi((s) => s.lang);
  const alerts = useAlerts(projectId);
  const [open, setOpen] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  const bell = useRef<HTMLButtonElement>(null);
  const items = alerts.data?.items ?? [];
  useEffect(() => {
    if (!open) return;
    const close = (e: MouseEvent | KeyboardEvent) => {
      if (e instanceof KeyboardEvent) {
        if (e.key !== 'Escape') return;
        setOpen(false);
        // Escape from inside the menu gives the focus back to the bell, not to the page.
        bell.current?.focus();
      } else if (!box.current?.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener('mousedown', close);
    document.addEventListener('keydown', close);
    return () => {
      document.removeEventListener('mousedown', close);
      document.removeEventListener('keydown', close);
    };
  }, [open]);
  return (
    <div className="relative" ref={box}>
      <button
        ref={bell}
        type="button"
        className="relative inline-flex h-8 min-w-8 items-center justify-center gap-1 rounded-md border border-line px-2 hover:bg-panel-2"
        aria-expanded={open}
        aria-label={t('ui.alert.bell', { n: items.length })}
        onClick={() => setOpen(!open)}
        data-testid="alert-bell"
      >
        <svg viewBox="0 0 16 16" className="h-4 w-4" aria-hidden="true">
          <path
            d="M8 2.2a4 4 0 0 0-4 4v2.6L2.8 11h10.4L12 8.8V6.2a4 4 0 0 0-4-4zM6.5 12.6a1.5 1.5 0 0 0 3 0"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.4"
            strokeLinejoin="round"
          />
        </svg>
        {items.length > 0 && (
          <span className="num text-[12px] font-semibold" data-testid="alert-count">
            {items.length}
          </span>
        )}
      </button>
      {open && (
        <div
          className="absolute right-0 z-30 mt-1 flex w-[22rem] max-w-[calc(100vw-2rem)] flex-col gap-2 rounded-lg border-2 border-line bg-panel p-3 shadow-lg"
          data-testid="alert-menu"
        >
          {projectId === undefined ? (
            <p className="text-muted">{t('ui.alert.pickProject')}</p>
          ) : items.length === 0 ? (
            <p className="text-muted">{t('ui.alert.none')}</p>
          ) : (
            <ul className="flex flex-col gap-1">
              {items.map((a) => (
                <li key={a.id}>
                  <a
                    className="flex items-center gap-2 hover:underline"
                    href={href(alertRoute(a, projectId))}
                    onClick={() => setOpen(false)}
                    data-testid={`alert-link-${a.rule}`}
                  >
                    <ToneIcon tone={LEVEL_TONE[a.level]} label={t(`ui.level.${a.level}`)} />
                    {alertText(a, lang)}
                  </a>
                </li>
              ))}
            </ul>
          )}
          <NotifySettings />
        </div>
      )}
    </div>
  );
}
