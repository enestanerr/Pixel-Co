// The day report (docs/15 §5, decision 0031 item 16): the sessions of one local calendar day, the usage of
// that day by project, the plan steps finished that day and how the scorecard changed. Made from the
// store's rows without a model; the caller gives the day's bounds in its time zone. A day on which more than one
// agent worked adds the usage by agent, each agent a row and the total over them (docs/16 §6); the agents'
// names come from the caller, as this package names no agent.

import { SCORE_CATEGORIES, type ScorePoint } from '../api/findings.ts';
import type { ProjectPlanReport } from '../api/plan.ts';
import { brand } from '../brand.ts';
import { AgentKind } from '../events/schema.ts';
import { type Lang, t } from '../i18n/index.ts';
import { formatDuration, formatUsd } from '../i18n/units.ts';
import type { SessionSummary } from '../session/schema.ts';
import type { ReportBlock, ReportDoc } from './doc.ts';
import { madeBlocks, type ReportProject } from './parts.ts';
import { clean, localClock, localStamp, voiced, wholeNumber } from './text.ts';

/** One usage rollup row of the day (the store's `usage_rollup`), with the session's project. */
export interface DayUsageRow {
  sessionId: string;
  projectId: string;
  inputTokens: number;
  outputTokens: number;
  cacheReadTokens: number;
  cacheCreationTokens: number;
  /** Undefined when a model's price is unknown. */
  costUsd?: number;
  /** The session's agent; rows without one are left out of the usage by agent. */
  agent?: AgentKind;
}

export interface DayReportInput {
  lang: Lang;
  expert: boolean;
  now: number;
  tzOffsetMinutes: number;
  /** `YYYY-MM-DD`, local. */
  day: string;
  /** The day's bounds, epoch ms: from its first moment, until the next day's. */
  from: number;
  to: number;
  /** The sessions that worked that day. */
  sessions: ReadonlyArray<{ summary: SessionSummary }>;
  /** Their projects, with each one's plan and scorecard points when known. */
  projects: ReadonlyArray<ReportProject & { plan?: ProjectPlanReport; scores?: readonly ScorePoint[] }>;
  usage: readonly DayUsageRow[];
  /** An agent's name as its maker writes it; the agent's kind when left out. */
  agentName?: (agent: AgentKind) => string;
}

interface Sum {
  tokens: number;
  cost: number | undefined;
  rows: number;
}

function add(sum: Sum, r: DayUsageRow): Sum {
  return {
    tokens: sum.tokens + r.inputTokens + r.outputTokens + r.cacheCreationTokens,
    cost: sum.cost === undefined || r.costUsd === undefined ? undefined : sum.cost + r.costUsd,
    rows: sum.rows + 1,
  };
}

const EMPTY: Sum = { tokens: 0, cost: 0, rows: 0 };

function costCell(sum: Sum, lang: Lang): string {
  if (sum.rows === 0) return '—';
  return sum.cost === undefined ? t(lang, 'report.costUnknown') : formatUsd(sum.cost, lang);
}

const byText = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0);

export function dayReport(input: DayReportInput): ReportDoc {
  const { lang, expert } = input;
  const off = input.tzOffsetMinutes;
  const title = t(lang, 'report.day.title', { day: input.day });
  const names = new Map(input.projects.map((p) => [p.id, p.name]));
  const nameOf = (id: string) => names.get(id) ?? id;
  const blocks: ReportBlock[] = [{ kind: 'heading', level: 1, text: title }, ...madeBlocks(input)];

  // Sessions, the earliest first.
  const bySession = new Map<string, Sum>();
  for (const r of input.usage) bySession.set(r.sessionId, add(bySession.get(r.sessionId) ?? EMPTY, r));
  blocks.push({ kind: 'heading', level: 2, text: t(lang, 'report.section.sessions') });
  const sessions = [...input.sessions].sort(
    (a, b) => a.summary.startedAt - b.summary.startedAt || byText(a.summary.id, b.summary.id),
  );
  if (sessions.length === 0) {
    blocks.push({ kind: 'paragraph', text: t(lang, 'report.day.none') });
  } else {
    const head = [
      t(lang, 'report.col.start'),
      t(lang, 'report.col.project'),
      t(lang, 'report.col.active'),
      t(lang, 'report.col.turns'),
      t(lang, 'report.col.tokens'),
      t(lang, 'report.col.cost'),
    ];
    if (expert) head.push(t(lang, 'report.col.session'));
    const rows = sessions.map(({ summary: s }) => {
      const sum = bySession.get(s.id) ?? EMPTY;
      // A session begun the day before says its date.
      const start = s.startedAt < input.from ? localStamp(s.startedAt, off) : localClock(s.startedAt, off);
      const row = [
        start,
        nameOf(s.projectId),
        formatDuration(s.activeMs, lang),
        wholeNumber(s.turns, lang),
        wholeNumber(sum.tokens, lang),
        costCell(sum, lang),
      ];
      if (expert) row.push(clean(s.id));
      return row;
    });
    blocks.push({ kind: 'table', head, rows, right: [2, 3, 4, 5] });
    blocks.push({ kind: 'paragraph', note: true, text: t(lang, 'report.day.tokensNote') });
  }

  // Usage by project, the most first, and the day's total.
  blocks.push({ kind: 'heading', level: 2, text: t(lang, 'report.section.byProject') });
  const byProject = new Map<string, { sum: Sum; sessions: Set<string> }>();
  for (const r of input.usage) {
    const p = byProject.get(r.projectId) ?? { sum: EMPTY, sessions: new Set<string>() };
    p.sum = add(p.sum, r);
    p.sessions.add(r.sessionId);
    byProject.set(r.projectId, p);
  }
  if (byProject.size === 0) {
    blocks.push({ kind: 'paragraph', text: t(lang, 'report.usage.noneDay') });
  } else {
    const list = [...byProject.entries()].sort(
      ([a, x], [b, y]) => y.sum.tokens - x.sum.tokens || byText(nameOf(a), nameOf(b)) || byText(a, b),
    );
    let total = EMPTY;
    for (const r of input.usage) total = add(total, r);
    const rows = list.map(([id, p]) => [
      nameOf(id),
      wholeNumber(p.sessions.size, lang),
      wholeNumber(p.sum.tokens, lang),
      costCell(p.sum, lang),
    ]);
    rows.push([
      t(lang, 'report.total'),
      wholeNumber(new Set(input.usage.map((r) => r.sessionId)).size, lang),
      wholeNumber(total.tokens, lang),
      costCell(total, lang),
    ]);
    blocks.push({
      kind: 'table',
      head: [
        t(lang, 'report.col.project'),
        t(lang, 'report.col.sessions'),
        t(lang, 'report.col.tokens'),
        t(lang, 'report.col.cost'),
      ],
      rows,
      right: [1, 2, 3],
    });
  }

  // Usage by agent, when more than one worked that day: each its own row, in the order of the agent kinds.
  const byAgent = new Map<AgentKind, { sum: Sum; sessions: Set<string> }>();
  for (const r of input.usage) {
    if (r.agent === undefined) continue;
    const a = byAgent.get(r.agent) ?? { sum: EMPTY, sessions: new Set<string>() };
    a.sum = add(a.sum, r);
    a.sessions.add(r.sessionId);
    byAgent.set(r.agent, a);
  }
  if (byAgent.size > 1) {
    const name = input.agentName ?? ((a: AgentKind) => a);
    const counted = input.usage.filter((r) => r.agent !== undefined);
    let total = EMPTY;
    for (const r of counted) total = add(total, r);
    const rows = AgentKind.options.flatMap((agent) => {
      const a = byAgent.get(agent);
      return a
        ? [
            [
              clean(name(agent)),
              wholeNumber(a.sessions.size, lang),
              wholeNumber(a.sum.tokens, lang),
              costCell(a.sum, lang),
            ],
          ]
        : [];
    });
    rows.push([
      t(lang, 'report.total'),
      wholeNumber(new Set(counted.map((r) => r.sessionId)).size, lang),
      wholeNumber(total.tokens, lang),
      costCell(total, lang),
    ]);
    blocks.push({ kind: 'heading', level: 2, text: t(lang, 'report.section.byAgent') });
    blocks.push({
      kind: 'table',
      head: [
        t(lang, 'report.col.agent'),
        t(lang, 'report.col.sessions'),
        t(lang, 'report.col.tokens'),
        t(lang, 'report.col.cost'),
      ],
      rows,
      right: [1, 2, 3],
    });
  }

  // Plan steps finished that day, in the order they were finished.
  blocks.push({ kind: 'heading', level: 2, text: t(lang, 'report.section.stepsDone') });
  const done = input.projects.flatMap((p) =>
    (p.plan?.plan?.steps ?? []).flatMap((s) =>
      s.status === 'done' && s.doneAt !== undefined && s.doneAt >= input.from && s.doneAt < input.to
        ? [{ project: p.name, title: s.title, at: s.doneAt }]
        : [],
    ),
  );
  done.sort((a, b) => a.at - b.at || byText(a.project, b.project) || byText(a.title, b.title));
  blocks.push(
    done.length === 0
      ? { kind: 'paragraph', text: t(lang, 'report.steps.none') }
      : {
          kind: 'list',
          items: done.map((d) =>
            t(lang, 'report.step.done', {
              project: d.project,
              title: voiced(d.title, expert),
              at: localClock(d.at, off),
            }),
          ),
        },
  );

  // How each project's scorecard moved: the last point before the day against the last one of the day.
  blocks.push({ kind: 'heading', level: 2, text: t(lang, 'report.section.scoreChange') });
  const changes: string[] = [];
  const score = (v: number | null | undefined) => (v === null || v === undefined ? t(lang, 'report.na') : String(v));
  for (const p of [...input.projects].sort((a, b) => byText(a.name, b.name) || byText(a.id, b.id))) {
    const points = [...(p.scores ?? [])].sort((a, b) => a.at - b.at);
    const inDay = points.filter((x) => x.at >= input.from && x.at < input.to);
    const after = inDay[inDay.length - 1];
    const before = [...points].reverse().find((x) => x.at < input.from) ?? inDay[0];
    if (!after || !before || after === before) continue;
    SCORE_CATEGORIES.forEach((c, i) => {
      const from = before.scores[i];
      const to = after.scores[i];
      if (from === to) return;
      changes.push(
        t(lang, 'report.score.change', {
          project: p.name,
          category: t(lang, `score.cat.${c}`),
          from: score(from),
          to: score(to),
        }),
      );
    });
  }
  blocks.push(
    changes.length === 0 ? { kind: 'paragraph', text: t(lang, 'report.score.none') } : { kind: 'list', items: changes },
  );

  return { kind: 'day', lang, title, fileBase: `${brand.cli}-day-${input.day}`, blocks };
}
