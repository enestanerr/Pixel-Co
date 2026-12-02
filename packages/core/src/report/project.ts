// The project status report (docs/15 §5, decision 0031 item 16): the plan and how far it got, the
// forecast, the scorecard, the open gaps and the screenshots of the last checkpoint that has them. One
// HTML file with its images inside; made from the store's rows without a model.

import { type Finding, SCORE_CATEGORIES, type Scorecard } from '../api/findings.ts';
import type { ProjectPlanReport } from '../api/plan.ts';
import type { Checkpoint } from '../api/tasks.ts';
import { brand } from '../brand.ts';
import { projectText } from '../forecast/words.ts';
import { type Lang, type MessageKey, t } from '../i18n/index.ts';
import { formatDuration, formatList } from '../i18n/units.ts';
import { SEVERITIES } from '../map-model/model.ts';
import { isPng, type ReportBlock, type ReportDoc } from './doc.ts';
import { findingItem, madeBlocks, more, type ReportProject } from './parts.ts';
import { localStamp, plainWords, slug, voiced } from './text.ts';

export interface ProjectReportInput {
  lang: Lang;
  expert: boolean;
  now: number;
  tzOffsetMinutes: number;
  project: ReportProject;
  plan?: ProjectPlanReport;
  scorecard?: Scorecard;
  findings: readonly Finding[];
  /** Whether the project was ever checked; before that no finding means nothing. */
  checked: boolean;
  /** The last checkpoint that has screenshots, with at most `REPORT_SHOTS_MAX` of them read. */
  checkpoint?: {
    checkpoint: Pick<Checkpoint, 'label' | 'ts'>;
    shots: ReadonlyArray<{ page: string; width: number; png: Uint8Array }>;
  };
}

/** Plan steps listed; more are counted. */
const STEPS_SHOWN = 200;
/** Open findings listed; more are counted. */
const GAPS_SHOWN = 30;

const SOURCE_KEY: Readonly<Record<string, MessageKey>> = {
  mcp: 'ui.progress.source.mcp',
  'plan-file': 'ui.progress.source.planFile',
  'plan-mode': 'ui.progress.source.planMode',
  tasks: 'ui.progress.source.tasks',
};

const byText = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0);

function planSection(input: ProjectReportInput): ReportBlock[] {
  const { lang, expert } = input;
  const blocks: ReportBlock[] = [{ kind: 'heading', level: 2, text: t(lang, 'report.section.plan') }];
  const plan = input.plan?.plan;
  if (!plan) return [...blocks, { kind: 'paragraph', text: t(lang, 'ui.forecast.noPlan') }];
  const source = SOURCE_KEY[plan.source];
  if (source) blocks.push({ kind: 'paragraph', text: t(lang, 'ui.progress.from', { source: t(lang, source) }) });
  const parents = new Set(plan.steps.flatMap((s) => (s.parentId === undefined ? [] : [s.parentId])));
  const leaves = plan.steps.filter((s) => !parents.has(s.id));
  const progress = input.plan?.progress;
  if (!plan.tracked) blocks.push({ kind: 'paragraph', text: t(lang, 'ui.forecast.untracked') });
  else if (progress !== undefined) {
    blocks.push({
      kind: 'paragraph',
      text: t(lang, 'ui.progress.steps', {
        done: leaves.filter((s) => s.status === 'done').length,
        total: leaves.length,
        pct: Math.round(progress * 100),
      }),
    });
  }
  const shown = plan.steps.slice(0, STEPS_SHOWN);
  const rows = shown.map((s) => [
    voiced(s.title, expert),
    plan.tracked ? t(lang, `ui.step.${s.status}`) : '—',
    s.activeMs === undefined ? '—' : formatDuration(s.activeMs, lang),
  ]);
  if (plan.steps.length > shown.length) rows.push([more(lang, plan.steps.length - shown.length), '', '']);
  blocks.push({
    kind: 'table',
    head: [t(lang, 'report.col.step'), t(lang, 'report.col.status'), t(lang, 'report.col.time')],
    rows,
    right: [2],
  });
  return blocks;
}

function forecastSection(input: ProjectReportInput): ReportBlock[] {
  const { lang } = input;
  const blocks: ReportBlock[] = [{ kind: 'heading', level: 2, text: t(lang, 'report.section.forecast') }];
  const forecast = input.plan?.forecast ?? { ok: false as const, reason: 'no-plan' as const };
  const worded = projectText(forecast, lang);
  blocks.push({ kind: 'paragraph', text: worded.basis ? `${worded.text} ${worded.basis}` : worded.text });
  if (forecast.ok) blocks.push({ kind: 'paragraph', note: true, text: t(lang, 'report.forecast.note') });
  return blocks;
}

function scorecardSection(input: ProjectReportInput): ReportBlock[] {
  const { lang } = input;
  const blocks: ReportBlock[] = [{ kind: 'heading', level: 2, text: t(lang, 'report.section.scorecard') }];
  const card = input.scorecard;
  if (!card) return [...blocks, { kind: 'paragraph', text: t(lang, 'report.score.empty') }];
  const rows = SCORE_CATEGORIES.map((id) => {
    const score = card.categories.find((c) => c.id === id)?.score;
    return [t(lang, `score.cat.${id}`), score === null || score === undefined ? t(lang, 'report.na') : String(score)];
  });
  blocks.push({
    kind: 'table',
    head: [t(lang, 'report.col.category'), t(lang, 'report.col.score')],
    rows,
    right: [1],
  });
  if (card.weakest.length > 0) {
    const list = formatList(
      card.weakest.map((c) => t(lang, `score.cat.${c}`)),
      lang,
    );
    blocks.push({ kind: 'paragraph', text: t(lang, 'report.score.weakest', { list }) });
  }
  return blocks;
}

function gapsSection(input: ProjectReportInput): ReportBlock[] {
  const { lang, expert } = input;
  const blocks: ReportBlock[] = [{ kind: 'heading', level: 2, text: t(lang, 'report.section.gaps') }];
  if (!input.checked) return [...blocks, { kind: 'paragraph', text: t(lang, 'report.gaps.unchecked') }];
  const open = input.findings
    .filter((f) => f.state === 'open' && f.kind !== 'safeguard')
    .sort(
      (a, b) =>
        SEVERITIES.indexOf(a.severity) - SEVERITIES.indexOf(b.severity) || byText(a.rule, b.rule) || byText(a.id, b.id),
    );
  if (open.length === 0) return [...blocks, { kind: 'paragraph', text: t(lang, 'report.gaps.none') }];
  const items = open.slice(0, GAPS_SHOWN).map((f) => findingItem(f, lang, expert));
  if (open.length > GAPS_SHOWN) items.push(more(lang, open.length - GAPS_SHOWN));
  return [...blocks, { kind: 'list', items }];
}

function shotsSection(input: ProjectReportInput): ReportBlock[] {
  const { lang, expert } = input;
  const blocks: ReportBlock[] = [{ kind: 'heading', level: 2, text: t(lang, 'report.section.shots') }];
  const cp = input.checkpoint;
  // Bytes that are not a PNG file are never shown, not even by their caption.
  const shots = cp?.shots.filter((s) => isPng(s.png)) ?? [];
  if (!cp || shots.length === 0) return [...blocks, { kind: 'paragraph', text: t(lang, 'report.shots.none') }];
  blocks.push({
    kind: 'paragraph',
    text: t(lang, 'report.shots.checkpoint', {
      label: voiced(cp.checkpoint.label, expert),
      at: localStamp(cp.checkpoint.ts, input.tzOffsetMinutes),
    }),
  });
  shots.forEach((s, i) => {
    blocks.push({
      kind: 'image',
      png: s.png,
      width: s.width,
      caption: expert
        ? t(lang, 'report.shots.caption', { page: voiced(s.page, true), width: s.width })
        : t(lang, 'report.shots.captionSimple', { n: i + 1, width: s.width }),
    });
  });
  return blocks;
}

export function projectReport(input: ProjectReportInput): ReportDoc {
  const { lang, expert } = input;
  const title = t(lang, 'report.project.title', { project: input.project.name });
  const blocks: ReportBlock[] = [{ kind: 'heading', level: 1, text: title }];
  if (expert && input.project.root) {
    blocks.push({ kind: 'paragraph', text: t(lang, 'report.session.folder', { folder: input.project.root }) });
  }
  blocks.push(...madeBlocks(input));
  blocks.push(...planSection(input), ...forecastSection(input), ...scorecardSection(input));
  blocks.push(...gapsSection(input), ...shotsSection(input));
  const name = slug(plainWords(input.project.name)) || 'project';
  return {
    kind: 'project',
    lang,
    title,
    fileBase: `${brand.cli}-project-${name}-${localStamp(input.now, input.tzOffsetMinutes).slice(0, 10)}`,
    blocks,
  };
}
