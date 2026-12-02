// The session summary (docs/07 §6): counts and file roles turned into a few sentences, without
// a model. Every sentence is a catalog template; the "attention" part names what deserves a look.

import type { SessionReport } from '../api/feed.ts';
import type { EventOf, SeyirEvent } from '../events/schema.ts';
import { type Lang, type MessageKey, type MessageParams, t } from '../i18n/index.ts';
import { formatCount, formatDuration, formatList, formatUsd } from '../i18n/units.ts';
import { isSensitivePath } from '../redact/redact.ts';
import { orderEvents } from '../session/reduce.ts';
import type { SessionSummary } from '../session/schema.ts';
import { messageKey, type NarrateOptions, shellClass } from './narrate.ts';
import { baseName, FILE_ROLES, type FileRole, roleOf } from './roles.ts';

/** A counted sentence: the `.one` form of the template when the count is one. */
function counted(lang: Lang, key: MessageKey, n: number, params: MessageParams = {}): string {
  const one = n === 1 ? messageKey(`${key}.one`) : undefined;
  return t(lang, one ?? key, { ...params, n });
}

/** Kinds that do not end a wait: they arrive during it. */
const QUIET = new Set<SeyirEvent['kind']>(['notification', 'usage.request', 'usage.snapshot']);

export function summarizeSession(
  events: readonly SeyirEvent[],
  session: SessionSummary,
  opts: Pick<NarrateOptions, 'lang' | 'task' | 'voice' | 'layerOf'>,
): SessionReport {
  const { lang } = opts;
  const expert = opts.voice === 'expert';
  const ordered = orderEvents(events);
  const header = counted(lang, 'summary.header', session.turns, {
    active: formatDuration(session.activeMs, lang),
    turns: session.turns,
  });
  const starts = ordered.filter((e): e is EventOf<'tool.started'> => e.kind === 'tool.started');
  if (starts.length === 0 && session.turns === 0) return { header, lines: [t(lang, 'summary.empty')] };

  const finished = new Map<string, EventOf<'tool.finished'>>();
  for (const e of ordered) if (e.kind === 'tool.finished') finished.set(e.toolUseId, e);
  const lines: string[] = [];

  // Changed files, by role: the map's layer first, when there is a map.
  const changed = new Map<string, FileRole>();
  for (const e of starts) {
    if (e.category !== 'edit' && e.category !== 'create') continue;
    for (const p of e.paths) if (!changed.has(p)) changed.set(p, roleOf(p, opts.layerOf?.(p)));
  }
  if (changed.size > 0) {
    const byRole = new Map<FileRole, number>();
    for (const role of changed.values()) byRole.set(role, (byRole.get(role) ?? 0) + 1);
    const parts = [...byRole.entries()]
      .sort(
        ([a, x], [b, y]) =>
          Number(a === 'code') - Number(b === 'code') || y - x || FILE_ROLES.indexOf(a) - FILE_ROLES.indexOf(b),
      )
      .map(([role, n]) =>
        t(lang, 'summary.files.part', { n, role: t(lang, messageKey(`summary.role.${role}`) ?? 'summary.role.code') }),
      );
    lines.push(counted(lang, 'summary.files', changed.size, { parts: parts.join(', ') }));
  }

  // Commands: test runs, installs, commits, risky ones.
  const classes = starts.flatMap((e) => {
    const c = shellClass(e, opts);
    return c ? [{ e, c }] : [];
  });
  const tests = classes.filter(({ c }) => c.key === 'cmd.test');
  const lastTest = tests[tests.length - 1];
  if (lastTest) {
    const end = finished.get(lastTest.e.toolUseId);
    const result =
      end === undefined
        ? 'summary.tests.unknown'
        : (end.testSummary?.failed ?? 0) > 0 || !end.ok
          ? 'summary.tests.failed'
          : 'summary.tests.ok';
    lines.push(counted(lang, 'summary.tests', tests.length, { result: t(lang, result) }));
  }
  const packages = [...new Set(classes.flatMap(({ c }) => (c.key === 'cmd.install' ? (c.packages ?? []) : [])))];
  if (packages.length > 0)
    lines.push(counted(lang, 'summary.installs', packages.length, { names: packages.join(', ') }));
  const commits = classes.filter(({ e, c }) => c.key === 'cmd.git-commit' && finished.get(e.toolUseId)?.ok !== false);
  if (commits.length > 0) lines.push(counted(lang, 'summary.commits', commits.length));

  // Tokens and cost.
  const u = session.usage;
  if (u.requests > 0) {
    const tokens = formatCount(u.input + u.output + u.cacheWrite, lang);
    // "Not counting cache reads" says something only to someone who knows what a cache read is.
    lines.push(
      u.costUsd === undefined
        ? t(lang, expert ? 'summary.tokens.nocost.expert' : 'summary.tokens.nocost', { tokens })
        : t(lang, expert ? 'summary.tokens.expert' : 'summary.tokens', { tokens, cost: formatUsd(u.costUsd, lang) }),
    );
  }

  // Waits for permission: from the request to the next event that is not part of the wait.
  const asks = ordered.filter((e) => e.kind === 'permission.requested');
  if (asks.length > 0) {
    let waited = 0;
    for (const ask of asks) {
      const next = ordered.find((e) => e.ts > ask.ts && !QUIET.has(e.kind) && e.kind !== 'permission.requested');
      if (next) waited += next.ts - ask.ts;
    }
    lines.push(counted(lang, 'summary.waits', asks.length, { duration: formatDuration(waited, lang) }));
  }

  // Attention.
  const items: string[] = [];
  const sensitive = [...changed.keys()].filter(isSensitivePath).map(baseName);
  if (sensitive.length > 0) {
    items.push(t(lang, 'summary.attention.sensitive', { file: formatList([...new Set(sensitive)].slice(0, 3), lang) }));
  }
  const risky = classes.filter(({ c }) => c.risky).length;
  if (risky > 0) items.push(counted(lang, 'summary.attention.risky', risky));
  // A failed command that was not started again later. A lookup that finds nothing (`grep`, `ls`)
  // is not a failure worth a look.
  const unanswered = classes.filter(({ e, c }, i) => {
    if (c.category === 'search' || c.category === 'read') return false;
    const end = finished.get(e.toolUseId);
    if (!end || end.ok || end.interrupted) return false;
    return !classes.slice(i + 1).some((later) => later.e.target === e.target);
  }).length;
  if (unanswered > 0) items.push(counted(lang, 'summary.attention.unanswered', unanswered));
  // The last turn stopped with an error: once the session has ended its state says `ended`,
  // so the events tell.
  const lastTurnEnd = [...ordered].reverse().find((e) => e.kind === 'turn.completed' || e.kind === 'turn.failed');
  if (session.state === 'failed' || lastTurnEnd?.kind === 'turn.failed') {
    items.push(t(lang, 'summary.attention.failedTurn'));
  }

  return {
    header,
    lines,
    ...(items.length > 0 ? { attention: t(lang, 'summary.attention', { items: items.join('; ') }) } : {}),
  };
}
