// The session report (docs/15 §5, docs/07 §6, decision 0031 item 16): the session summary widened with its
// turns, the files it changed by layer, its test runs, its usage, what deserves a look and the findings
// it opened and closed. Made from the session's events without a model; the same input gives the same
// report. In the simple voice no command and no path is named.

import type { DiffFile } from '../api/diff.ts';
import type { Finding } from '../api/findings.ts';
import { brand } from '../brand.ts';
import type { EventOf, SeyirEvent } from '../events/schema.ts';
import { type Lang, type MessageKey, t } from '../i18n/index.ts';
import { formatUsd } from '../i18n/units.ts';
import { buildFeed } from '../narrator/feed.ts';
import { messageKey, type NarrateOptions, shellClass } from '../narrator/narrate.ts';
import { FILE_ROLES, type FileRole, roleOf } from '../narrator/roles.ts';
import { summarizeSession } from '../narrator/summary.ts';
import { orderEvents } from '../session/reduce.ts';
import type { SessionSummary } from '../session/schema.ts';
import type { UsageTotals } from '../usage/schema.ts';
import type { ReportBlock, ReportDoc } from './doc.ts';
import { findingItem, madeBlocks, more, provenanceWord, type ReportProject } from './parts.ts';
import { capitalize, clean, localClock, localStamp, relativePath, slug, voiced, wholeNumber } from './text.ts';

export interface SessionReportInput {
  lang: Lang;
  /** Commands and paths are named only when this is on (decision 0031 item 16). */
  expert: boolean;
  /** When the report is made, epoch ms. */
  now: number;
  /** Minutes east of UTC of the reader's local time. */
  tzOffsetMinutes: number;
  project: ReportProject;
  /** The agent's name as people know it. */
  agentName: string;
  session: SessionSummary;
  events: readonly SeyirEvent[];
  layerOf?: NarrateOptions['layerOf'];
  task?: NarrateOptions['task'];
  /** The session's files compared with the last commit (the diff route), when the project has a map. */
  diff?: { base: 'head' | 'none'; files: ReadonlyArray<Pick<DiffFile, 'path' | 'added' | 'removed' | 'refused'>> };
  /** The project's findings; those the session opened and closed are picked here. */
  findings?: readonly Finding[];
}

/** Findings listed per part; more are counted. */
export const REPORT_FINDINGS_SHOWN = 20;
/** Paths named per layer in the expert voice; more are counted. */
const PATHS_SHOWN = 10;
/** A check runs a moment after the files it looks at change: what it finds this long after the end is still the session's. */
const FINDING_SLACK_MS = 60_000;

const roleWord = (lang: Lang, role: FileRole) =>
  capitalize(t(lang, messageKey(`summary.role.${role}`) ?? 'summary.role.code'), lang);

/** Roles in the summary's order: code last, the rest by count, equal counts by the role list (docs/08 §2). */
function byRole<T>(groups: Map<FileRole, T[]>): Array<[FileRole, T[]]> {
  return [...groups.entries()].sort(
    ([a, x], [b, y]) =>
      Number(a === 'code') - Number(b === 'code') ||
      y.length - x.length ||
      FILE_ROLES.indexOf(a) - FILE_ROLES.indexOf(b),
  );
}

function filesSection(input: SessionReportInput, starts: readonly EventOf<'tool.started'>[]): ReportBlock[] {
  const { lang, expert } = input;
  const blocks: ReportBlock[] = [{ kind: 'heading', level: 2, text: t(lang, 'report.section.files') }];
  // The files the summary counts: every path an edit or a create named.
  const roles = new Map<string, FileRole>();
  for (const e of starts) {
    if (e.category !== 'edit' && e.category !== 'create') continue;
    for (const p of e.paths) if (!roles.has(p)) roles.set(p, roleOf(p, input.layerOf?.(p)));
  }
  if (roles.size === 0) return [...blocks, { kind: 'paragraph', text: t(lang, 'report.files.none') }];
  const groups = new Map<FileRole, string[]>();
  for (const [p, role] of roles) groups.set(role, [...(groups.get(role) ?? []), p]);
  // Lines added and removed, from the diff against the last commit, by the same roles.
  const diff = input.diff?.base === 'head' ? input.diff : undefined;
  const lines = new Map<FileRole, { added: number; removed: number }>();
  for (const f of diff?.files ?? []) {
    if (f.refused !== undefined) continue;
    const role = roleOf(f.path, input.layerOf?.(f.path));
    const l = lines.get(role) ?? { added: 0, removed: 0 };
    l.added += f.added;
    l.removed += f.removed;
    lines.set(role, l);
  }
  const head = [t(lang, 'report.files.layer'), t(lang, 'report.files.count')];
  if (diff) head.push(t(lang, 'report.files.added'), t(lang, 'report.files.removed'));
  if (expert) head.push(t(lang, 'report.files.paths'));
  const rows = byRole(groups).map(([role, paths]) => {
    const row = [roleWord(lang, role), wholeNumber(paths.length, lang)];
    if (diff) {
      const l = lines.get(role);
      row.push(wholeNumber(l?.added ?? 0, lang), wholeNumber(l?.removed ?? 0, lang));
    }
    if (expert) {
      const shown = paths.slice(0, PATHS_SHOWN).map((p) => relativePath(p, input.session.cwd || undefined));
      const rest = paths.length - shown.length;
      row.push(rest > 0 ? `${shown.join(', ')} ${more(lang, rest)}` : shown.join(', '));
    }
    return row;
  });
  blocks.push({ kind: 'table', head, rows, right: diff ? [1, 2, 3] : [1] });
  if (diff) blocks.push({ kind: 'paragraph', note: true, text: t(lang, 'report.files.base') });
  return blocks;
}

function testsSection(input: SessionReportInput, ordered: readonly SeyirEvent[]): ReportBlock[] {
  const { lang, expert } = input;
  const blocks: ReportBlock[] = [{ kind: 'heading', level: 2, text: t(lang, 'report.section.tests') }];
  const finished = new Map<string, EventOf<'tool.finished'>>();
  for (const e of ordered) if (e.kind === 'tool.finished') finished.set(e.toolUseId, e);
  const opts = input.task ? { task: input.task } : {};
  const runs = ordered.filter(
    (e): e is EventOf<'tool.started'> => e.kind === 'tool.started' && shellClass(e, opts)?.key === 'cmd.test',
  );
  if (runs.length === 0) return [...blocks, { kind: 'paragraph', text: t(lang, 'report.tests.none') }];
  const head = [
    t(lang, 'report.tests.at'),
    t(lang, 'report.tests.passed'),
    t(lang, 'report.tests.failed'),
    t(lang, 'report.tests.total'),
    t(lang, 'report.tests.result'),
  ];
  if (expert) head.push(t(lang, 'report.tests.command'));
  const rows = runs.map((e) => {
    const end = finished.get(e.toolUseId);
    const counts = end?.testSummary;
    const result: MessageKey =
      end === undefined
        ? 'summary.tests.unknown'
        : (counts?.failed ?? 0) > 0 || !end.ok
          ? 'summary.tests.failed'
          : 'summary.tests.ok';
    const n = (v: number | undefined) => (v === undefined ? '—' : wholeNumber(v, lang));
    const row = [
      localClock(e.ts, input.tzOffsetMinutes),
      n(counts?.passed),
      n(counts?.failed),
      n(counts?.total),
      t(lang, result),
    ];
    if (expert) row.push(clean(e.target ?? ''));
    return row;
  });
  blocks.push({ kind: 'table', head, rows, right: [1, 2, 3] });
  return blocks;
}

/** Cost as the reports say it: list price, from the price table when it did not come with the requests. */
export function costText(costUsd: number | undefined, provenance: UsageTotals['costProvenance'], lang: Lang): string {
  if (costUsd === undefined) return t(lang, 'report.costUnknown');
  const cost = formatUsd(costUsd, lang);
  return provenance === 'estimated' ? t(lang, 'report.costTable', { cost }) : cost;
}

function usageSection(input: SessionReportInput): ReportBlock[] {
  const { lang, expert } = input;
  const u = input.session.usage;
  const blocks: ReportBlock[] = [{ kind: 'heading', level: 2, text: t(lang, 'report.section.usage') }];
  if (u.requests === 0) return [...blocks, { kind: 'paragraph', text: t(lang, 'report.usage.none') }];
  const n = (v: number) => wholeNumber(v, lang);
  const total = u.input + u.output + u.cacheWrite;
  const rows: string[][] = expert
    ? [
        [t(lang, 'report.usage.input'), n(u.input)],
        [t(lang, 'report.usage.output'), n(u.output)],
        [t(lang, 'report.usage.cacheWrite'), n(u.cacheWrite)],
        [t(lang, 'report.usage.cacheRead'), n(u.cacheRead)],
        [t(lang, 'report.usage.tokens.expert'), n(total)],
        [t(lang, 'report.usage.requests'), n(u.requests)],
      ]
    : [[t(lang, 'report.usage.tokens'), n(total)]];
  if (expert && u.bySource.subagent > 0) rows.push([t(lang, 'report.usage.subagent'), n(u.bySource.subagent)]);
  if (expert && u.bySource.auxiliary > 0) rows.push([t(lang, 'report.usage.auxiliary'), n(u.bySource.auxiliary)]);
  rows.push(
    [t(lang, 'report.usage.cost'), costText(u.costUsd, u.costProvenance, lang)],
    [t(lang, 'report.usage.source'), provenanceWord(u.provenance, lang)],
  );
  blocks.push({ kind: 'table', head: [t(lang, 'report.usage.item'), t(lang, 'report.usage.value')], rows });
  const models = Object.entries(u.byModel).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
  if (expert && models.length > 0) {
    blocks.push({
      kind: 'table',
      head: [t(lang, 'report.usage.model'), t(lang, 'report.col.tokens'), t(lang, 'report.col.cost')],
      rows: models.map(([model, m]) => [
        clean(model),
        n(m.input + m.output + m.cacheWrite),
        m.costUsd === undefined ? t(lang, 'report.costUnknown') : formatUsd(m.costUsd, lang),
      ]),
      right: [1, 2],
    });
  }
  return blocks;
}

/** The findings the session opened (first seen while it ran) and closed (resolved by it, or while it ran). */
export function sessionFindings(
  findings: readonly Finding[],
  s: Pick<SessionSummary, 'id' | 'startedAt' | 'lastEventAt' | 'endedAt'>,
): { opened: Finding[]; closed: Finding[] } {
  const from = s.startedAt;
  const to = (s.endedAt ?? s.lastEventAt) + FINDING_SLACK_MS;
  const within = (at: number) => at >= from && at <= to;
  const opened = findings.filter((f) => f.state !== 'resolved' && within(f.firstSeen));
  const closed = findings.filter(
    (f) =>
      f.state === 'resolved' &&
      f.resolved !== undefined &&
      (f.resolved.sessionId === s.id || (f.resolved.sessionId === undefined && within(f.resolved.at))),
  );
  return { opened, closed };
}

function findingsSection(input: SessionReportInput): ReportBlock[] {
  const { lang, expert } = input;
  const blocks: ReportBlock[] = [{ kind: 'heading', level: 2, text: t(lang, 'report.section.findings') }];
  const { opened, closed } = sessionFindings(input.findings ?? [], input.session);
  if (opened.length === 0 && closed.length === 0)
    return [...blocks, { kind: 'paragraph', text: t(lang, 'report.findings.none') }];
  const list = (key: MessageKey, items: readonly Finding[]) => {
    if (items.length === 0) return;
    const shown = items.slice(0, REPORT_FINDINGS_SHOWN).map((f) => findingItem(f, lang, expert));
    if (items.length > shown.length) shown.push(more(lang, items.length - shown.length));
    blocks.push({ kind: 'heading', level: 3, text: t(lang, key) }, { kind: 'list', items: shown });
  };
  list('report.findings.opened', opened);
  list('report.findings.closed', closed);
  return blocks;
}

export function sessionReport(input: SessionReportInput): ReportDoc {
  const { lang, expert, session: s } = input;
  const off = input.tzOffsetMinutes;
  const opts: NarrateOptions = {
    lang,
    voice: expert ? 'expert' : 'simple',
    ...(input.task ? { task: input.task } : {}),
    ...(input.layerOf ? { layerOf: input.layerOf } : {}),
  };
  const ordered = orderEvents(input.events);
  const starts = ordered.filter((e): e is EventOf<'tool.started'> => e.kind === 'tool.started');
  const summary = summarizeSession(ordered, s, opts);
  const title = t(lang, 'report.session.title');
  const blocks: ReportBlock[] = [{ kind: 'heading', level: 1, text: title }];

  blocks.push({
    kind: 'paragraph',
    text: [
      t(lang, 'report.session.project', { project: input.project.name }),
      t(lang, 'report.session.agent', { agent: input.agentName }),
    ].join(' · '),
  });
  blocks.push({
    kind: 'paragraph',
    text:
      s.endedAt === undefined
        ? t(lang, 'report.session.open', { start: localStamp(s.startedAt, off) })
        : t(lang, 'report.session.when', { start: localStamp(s.startedAt, off), end: localStamp(s.endedAt, off) }),
  });
  if (expert) {
    blocks.push({
      kind: 'paragraph',
      text: [
        ...(s.cwd ? [t(lang, 'report.session.folder', { folder: s.cwd })] : []),
        t(lang, 'report.session.id', { id: s.id }),
      ].join(' · '),
    });
  }
  blocks.push(...madeBlocks(input));

  blocks.push({ kind: 'heading', level: 2, text: t(lang, 'report.section.summary') });
  blocks.push({ kind: 'paragraph', text: summary.header });
  // A library's name can carry a path (`@scope/name`, an address): the simple voice leaves it out too.
  if (summary.lines.length > 0) blocks.push({ kind: 'list', items: summary.lines.map((l) => voiced(l, expert)) });

  blocks.push({ kind: 'heading', level: 2, text: t(lang, 'report.section.turns') });
  const turns = buildFeed(ordered, opts);
  if (turns.every((turn) => turn.lines.length === 0 && turn.prompt === undefined)) {
    blocks.push({ kind: 'paragraph', text: t(lang, 'report.turns.none') });
  }
  let n = 0;
  for (const turn of turns) {
    if (turn.prompt === undefined && turn.lines.length === 0) continue;
    const at = localClock(turn.at, off);
    const heading =
      turn.prompt === undefined ? t(lang, 'report.turn.start', { at }) : t(lang, 'report.turn', { n: ++n, at });
    blocks.push({ kind: 'heading', level: 3, text: heading });
    if (expert && turn.prompt !== undefined && clean(turn.prompt) !== '') {
      blocks.push({ kind: 'paragraph', text: t(lang, 'report.turn.prompt', { text: clean(turn.prompt) }) });
    }
    blocks.push(
      turn.lines.length === 0
        ? { kind: 'paragraph', text: t(lang, 'report.turn.empty') }
        : { kind: 'list', items: turn.lines.map((l) => voiced(l.text, expert)) },
    );
  }

  blocks.push(...filesSection(input, starts));
  blocks.push(...testsSection(input, ordered));
  blocks.push(...usageSection(input));

  blocks.push({ kind: 'heading', level: 2, text: t(lang, 'report.section.attention') });
  const watch: string[] = [];
  if (summary.attention) watch.push(voiced(summary.attention, expert));
  const guarded = ordered.filter((e) => e.kind === 'guard.blocked').length;
  if (guarded > 0)
    watch.push(
      guarded === 1 ? t(lang, 'report.attention.guard.one') : t(lang, 'report.attention.guard', { n: guarded }),
    );
  blocks.push(
    watch.length === 0 ? { kind: 'paragraph', text: t(lang, 'report.attention.none') } : { kind: 'list', items: watch },
  );

  blocks.push(...findingsSection(input));

  const id = slug(s.id, 12) || 'session';
  return {
    kind: 'session',
    lang,
    title: `${title} · ${input.project.name}`,
    fileBase: `${brand.cli}-session-${localStamp(s.startedAt, off).slice(0, 10)}-${id}`,
    blocks,
  };
}
