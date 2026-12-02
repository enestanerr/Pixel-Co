// An open alert as one sentence for the pane's Attention tab (docs/13 §5), with the same catalog
// keys the workshop uses (apps/web/src/alerts.tsx), so both say the same thing.
import {
  type Alert,
  type AlertRule,
  budgetAlertHead,
  type Lang,
  type MessageKey,
  type StuckKind,
  type Tone,
  t,
} from '@seyir/core';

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

const CHANNEL_KEY: Record<NonNullable<Alert['channel']>, MessageKey> = {
  hook: 'ui.channel.hook',
  otel: 'ui.channel.otel',
  statusline: 'ui.channel.statusline',
  mod: 'ui.channel.mod',
  mcp: 'ui.channel.mcp',
};

const WINDOW_KEY = new Map<string, MessageKey>([
  ['five_hour', 'ui.fuel.window.fiveHour'],
  ['seven_day', 'ui.fuel.window.week'],
  // A gateway's spending limit (decision 0029 item 5).
  ['spend_limit', 'mod.fuel.window.spendLimit'],
]);

/** A limit window's name ("5-hour limit"); a window the catalog does not know is named by its kind. */
export function windowName(kind: string, lang: Lang): string {
  const key = WINDOW_KEY.get(kind);
  return key ? t(lang, key) : t(lang, 'mod.fuel.window', { kind });
}

/** Urgent alerts in the bad colour, the ones that want a look in the waiting colour. */
export const ALERT_TONE: Record<Alert['level'], Tone> = { urgent: 'bad', attention: 'wait', info: 'info' };

function headOf(a: Alert, lang: Lang): string {
  if ((a.rule === 'U-04' || a.rule === 'U-05') && a.limit) {
    return t(lang, RULE_KEY[a.rule], { window: windowName(a.limit.kind, lang) });
  }
  if (a.rule === 'U-07' && a.stuck) return t(lang, STUCK_KEY[a.stuck.kind], { n: a.stuck.times, file: a.detail ?? '' });
  if (a.rule === 'U-12') return budgetAlertHead(a.budget, lang);
  return t(lang, RULE_KEY[a.rule]);
}

/** What happened, and what it was about when that is known. */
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
