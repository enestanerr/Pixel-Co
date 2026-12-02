// The band's summary and the pane's rows for one session (docs/13 §3–§5, decision 0029 item 19),
// built from what the engine already works out for the workshop: the Now card, the plan and its
// forecast, the limit windows, the open alerts and the task queue. Every text is ready to draw, in
// the language and voice asked for; the mod draws data, never code.
import {
  type Alert,
  type BandState,
  type BandSummary,
  brand,
  type Clock,
  formatCount,
  formatDuration,
  formatUsd,
  type Lang,
  type LimitWindow,
  leafSteps,
  MOD_PANE_LINES,
  type ModPane,
  type ModTickBody,
  type ModTickReply,
  type NowCard,
  type ProjectPlanReport,
  type SessionState,
  type SessionSummary,
  type Tone,
  t,
  type Voice,
  withoutControls,
  withoutInvisibles,
} from '@seyir/core';
import type { QueuedTaskRow } from '../store/store.ts';
import { ALERT_TONE, alertText, windowName } from './alert-text.ts';

export interface BandSources {
  clock: Clock;
  /** The engine's version, which the mod compares with its own (docs/13 §8). */
  version: string;
  summary(sessionId: string): SessionSummary | undefined;
  now(sessionId: string, lang: Lang, voice: Voice): NowCard | undefined;
  /** The session's narration lines, oldest first. */
  lines(sessionId: string, lang: Lang, voice: Voice): Array<{ text: string; tone: Tone }>;
  /** The project a folder belongs to, when the engine knows that project. */
  projectOf(cwd: string): string | undefined;
  plan?(projectId: string): ProjectPlanReport;
  limits?(): LimitWindow[];
  alerts?(projectId: string | undefined): Alert[];
  /** The project's waiting tasks, oldest first. */
  tasks?(projectId: string): QueuedTaskRow[];
}

const STATE: Record<SessionState, BandState> = {
  working: 'working',
  background: 'working',
  compacting: 'working',
  'waiting-permission': 'waiting',
  'waiting-user': 'waiting',
  silent: 'waiting',
  ended: 'done',
  failed: 'failed',
};

/** Fuel rows at most, and the windows among them. */
const FUEL_ROWS = 10;
const PANE_ALERTS = 20;
const PANE_STEPS = 60;
const PANE_TASKS = 50;
const PROMPT_MAX = 8000;

/**
 * A text as the band and the pane may draw it (TH-07): a step title, a task, a file name or a window's
 * kind comes from the agent, the project or the tick itself, and the mod draws it in the person's
 * terminal. The characters a terminal or a text direction obeys (an escape that clears a line or
 * writes to the clipboard, a bidirectional override) are dropped, and so are those that show nothing.
 */
function drawable(text: string): string {
  return withoutInvisibles(withoutControls(text));
}

/** At most `max` characters of the drawable text, the cut marked; a text that is only spaces is none. */
export function clip(text: string, max: number): string {
  const s = drawable(text).trim();
  return s.length <= max ? s : `${s.slice(0, max - 1).trimEnd()}…`;
}

/** One line: line breaks, tabs and runs of space become one space. */
function oneLine(text: string, max: number): string {
  return clip(drawable(text).replace(/\s+/g, ' '), max);
}

/** A text that keeps its lines (the prompt a task sends): a carriage return ends a line too. */
function multiLine(text: string, max: number): string {
  return clip(drawable(text).replace(/\r\n?/g, '\n'), max);
}

const pct = (n: number) => Math.round(n);

/** A window still running: one past its reset time shows a share from before the reset. */
function live(w: LimitWindow, now: number): boolean {
  return w.resetsAt === undefined || w.resetsAt > now;
}

/** When the window runs out at this pace, if that is before (or not known to be after) its reset. */
function runsOutAt(w: LimitWindow): number | undefined {
  return w.forecast.ok && w.forecast.verdict !== 'after-reset' ? w.forecast.hitsAt : undefined;
}

/** The window that runs out first; with none running out, the fullest. */
export function nearestWindow(windows: readonly LimitWindow[], now: number): LimitWindow | undefined {
  const open = windows.filter((w) => live(w, now));
  const running = open.filter((w) => runsOutAt(w) !== undefined);
  if (running.length > 0) return running.reduce((a, b) => ((runsOutAt(b) ?? 0) < (runsOutAt(a) ?? 0) ? b : a));
  return open.reduce<LimitWindow | undefined>((a, b) => (a === undefined || b.usedPct > a.usedPct ? b : a), undefined);
}

function bandLimit(w: LimitWindow, now: number, lang: Lang): BandSummary['limit'] {
  const percent = pct(w.usedPct);
  const at = runsOutAt(w);
  const text =
    at !== undefined
      ? t(lang, 'band.limitRunsOut', { percent, time: formatDuration(Math.max(0, at - now), lang) })
      : t(lang, 'band.limit', { percent });
  return { percent: Math.max(0, w.usedPct), text: oneLine(text, 80) };
}

function progressOf(report: ProjectPlanReport | undefined, lang: Lang): BandSummary['progress'] {
  if (!report?.plan) return undefined;
  const leaves = leafSteps(report.plan.steps);
  if (leaves.length === 0) return undefined;
  const f = report.forecast;
  return {
    done: leaves.filter((s) => s.status === 'done').length,
    total: leaves.length,
    ...(f.ok
      ? { remaining: oneLine(t(lang, 'band.remaining', { time: formatDuration(f.remainingActiveMs.mid, lang) }), 80) }
      : {}),
  };
}

interface Context {
  body: ModTickBody;
  lang: Lang;
  voice: Voice;
  summary: SessionSummary | undefined;
  projectId: string | undefined;
  report: ProjectPlanReport | undefined;
  windows: LimitWindow[];
  alerts: Alert[];
  tasks: QueuedTaskRow[];
  now: number;
}

function fuel(src: Context): ModPane['fuel'] {
  const { lang, summary, body } = src;
  const rows: ModPane['fuel'] = [];
  const measured = body.usage?.context;
  const context = measured
    ? { tokens: measured.tokens, window: measured.window, pct: measured.percent }
    : summary?.context;
  if (context) {
    const used = context.tokens;
    const window = context.window;
    const share = context.pct ?? (used !== undefined && window ? (used / window) * 100 : undefined);
    const text =
      share !== undefined && used !== undefined && window
        ? t(lang, 'mod.fuel.context', {
            percent: pct(share),
            used: formatCount(used, lang),
            window: formatCount(window, lang),
          })
        : share !== undefined
          ? t(lang, 'mod.fuel.contextPct', { percent: pct(share) })
          : used !== undefined && window
            ? t(lang, 'mod.fuel.contextTokens', { used: formatCount(used, lang), window: formatCount(window, lang) })
            : undefined;
    if (text) {
      rows.push({
        label: oneLine(t(lang, 'band.fuel.context'), 80),
        ...(share !== undefined ? { percent: Math.max(0, share) } : {}),
        text: oneLine(text, 120),
      });
    }
  }
  const cost = summary?.usage.costUsd ?? body.usage?.cost?.usd;
  if (cost !== undefined) {
    rows.push({ label: oneLine(t(lang, 'band.fuel.cost'), 80), text: oneLine(formatUsd(cost, lang), 120) });
  }
  for (const w of src.windows) {
    if (rows.length >= FUEL_ROWS) break;
    const percent = pct(w.usedPct);
    const at = runsOutAt(w);
    const text =
      at !== undefined
        ? t(lang, 'mod.fuel.limitRunsOut', { percent, time: formatDuration(Math.max(0, at - src.now), lang) })
        : w.resetsAt !== undefined
          ? t(lang, 'mod.fuel.limitReset', { percent, time: formatDuration(w.resetsAt - src.now, lang) })
          : t(lang, 'mod.fuel.limit', { percent });
    rows.push({
      label: oneLine(windowName(w.kind, lang), 80),
      percent: Math.max(0, w.usedPct),
      text: oneLine(text, 120),
    });
  }
  return rows;
}

function pane(src: Context, sources: BandSources, card: NowCard | undefined): ModPane {
  const { lang, voice, body } = src;
  // Every text is made drawable before it is cut or found empty: one of escapes alone is none.
  const lines = src.summary
    ? sources
        .lines(body.sessionId, lang, voice)
        .map((l) => ({ text: oneLine(l.text, 400), tone: l.tone, depth: 0 }))
        .filter((l) => l.text !== '')
        .slice(-MOD_PANE_LINES)
    : [];
  const agents = (card?.subagents ?? [])
    .filter((a) => oneLine(a.text, 400) !== '')
    .slice(0, MOD_PANE_LINES)
    .map((a) => ({
      text: oneLine(t(lang, 'mod.pane.subagent', { actor: a.actor, text: a.text }), 400),
      tone: 'work' as const,
      depth: Math.min(3, a.depth + 1),
    }));
  const steps = src.report?.plan ? leafSteps(src.report.plan.steps) : [];
  const from = t(lang, 'band.taskFrom', { app: brand.name });
  return {
    now: [...lines, ...agents],
    plan: steps
      .map((s) => ({ text: oneLine(s.title, 400), status: s.status }))
      .filter((s) => s.text !== '')
      .slice(0, PANE_STEPS),
    fuel: fuel(src),
    alerts: src.alerts
      .slice(0, PANE_ALERTS)
      .map((a) => ({ text: oneLine(alertText(a, lang), 400) || a.rule, tone: ALERT_TONE[a.level] })),
    // Oldest first, as the queue keeps them: the mod's autoDeliver sends the first one it has not sent.
    // A task of escapes alone has no line to show: it is left out, like an empty step.
    tasks: src.tasks
      .slice(0, PANE_TASKS)
      .map((row) => ({
        id: row.task.id,
        text: oneLine(row.task.text, 400),
        prompt: multiLine(`${from}\n\n${row.agentText ?? row.task.text}`, PROMPT_MAX),
      }))
      .filter((x) => x.text !== ''),
  };
}

/** The last `n` narration lines of a session's turns, oldest first, without walking the whole feed. */
export function lastLines<L>(turns: ReadonlyArray<{ lines: readonly L[] }> | undefined, n: number): L[] {
  const out: L[] = [];
  for (let i = (turns?.length ?? 0) - 1; i >= 0 && out.length < n; i--) {
    const lines = turns?.[i]?.lines ?? [];
    for (let j = lines.length - 1; j >= 0 && out.length < n; j--) {
      const line = lines[j];
      if (line !== undefined) out.push(line);
    }
  }
  return out.reverse();
}

/** The answer to one tick. */
export function bandReply(sources: BandSources, body: ModTickBody, lang: Lang, voice: Voice): ModTickReply {
  const now = sources.clock.now();
  const summary = sources.summary(body.sessionId);
  const projectId = summary?.projectId || sources.projectOf(body.cwd);
  const report = projectId !== undefined ? sources.plan?.(projectId) : undefined;
  const windows = (sources.limits?.() ?? []).filter((w) => w.agent === 'claude-code' && live(w, now));
  const open = sources.alerts?.(projectId) ?? [];
  // Without a project, only the account's alerts and this session's own.
  const alerts = projectId === undefined ? open.filter((a) => a.account || a.sessionId === body.sessionId) : open;
  const tasks = projectId !== undefined ? (sources.tasks?.(projectId) ?? []) : [];
  const card = summary ? sources.now(body.sessionId, lang, voice) : undefined;

  const sentence = summary
    ? oneLine(card?.text ?? '', 400) || t(lang, 'band.started')
    : t(lang, 'band.unknown', { app: brand.name });
  const phase = card?.phaseText ? oneLine(card.phaseText, 80) : '';
  const progress = progressOf(report, lang);
  const nearest = nearestWindow(windows, now);
  const band: BandSummary = {
    version: sources.version,
    lang,
    known: summary !== undefined,
    state: summary ? STATE[summary.state] : 'waiting',
    sentence,
    tone: summary ? (card?.tone ?? 'info') : 'info',
    ...(phase !== '' ? { phase } : {}),
    ...(progress ? { progress } : {}),
    ...(nearest ? { limit: bandLimit(nearest, now, lang) } : {}),
    alerts: alerts.length,
    urgent: alerts.some((a) => a.level === 'urgent'),
    tasks: tasks.length,
    ...(projectId ? { projectId } : {}),
  };
  if (!body.pane) return { band };
  const src: Context = { body, lang, voice, summary, projectId, report, windows, alerts, tasks, now };
  return { band, pane: pane(src, sources, card) };
}
