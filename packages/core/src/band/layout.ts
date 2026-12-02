// The band above the prompt in Claude Code (docs/13 §3, decision 0029 items 19–22, 25): which parts
// the mod draws for a summary or for its own fallback line, in order, for a given width. Pure: the
// mod embeds this file, the band catalog, `format` and the brand alone, so it imports nothing else
// at run time (type imports are erased by the build).
import type { Tone } from '../api/feed.ts';
import type { BandState, BandSummary } from '../api/mod.ts';
import { brand } from '../brand.ts';
import { bandEn, bandTr } from '../i18n/band.ts';
import { format, type MessageParams } from '../i18n/format.ts';
import type { Lang } from '../i18n/index.ts';

export type BandKey = keyof typeof bandTr;

/** A band text in the given language, `{app}` and `{cli}` filled from the brand. */
export function bandText(lang: Lang, key: BandKey, params: MessageParams = {}): string {
  const catalog: Readonly<Record<BandKey, string>> = lang === 'en' ? bandEn : bandTr;
  return format(catalog[key], { app: brand.name, cli: brand.cli, ...params });
}

/** The state mark: never colour alone (docs/13 §3). */
export const BAND_MARKS: Readonly<Record<BandState, string>> = {
  working: '●',
  waiting: '◐',
  done: '✓',
  failed: '✕',
};

/** Cells of the progress bar. */
export const BAR_CELLS = 9;
const FULL = '▮';
const EMPTY = '▯';

/**
 * The bar for `done` of `total`: a cell fills only once its whole share is done, so the bar is full
 * only when the plan is. Out-of-range input is held to the ends.
 */
export function barCells(done: number, total: number, cells = BAR_CELLS): string {
  const n = Number.isFinite(cells) && cells > 0 ? Math.floor(cells) : BAR_CELLS;
  const share = Number.isFinite(done) && Number.isFinite(total) && total > 0 ? done / total : 0;
  const filled = Math.min(n, Math.max(0, Math.floor(share * n)));
  return FULL.repeat(filled) + EMPTY.repeat(n - filled);
}

/** Columns between two parts as the mod draws them. */
export const BAND_GAP = 2;

/**
 * Why the mod draws its own line: the engine did not answer usably (no answer, a server error, an
 * answer it cannot read), refused the key, or has not answered yet.
 */
export type FallbackReason = 'down' | 'refused' | 'waiting';

export type BandInput =
  | { kind: 'summary'; summary: BandSummary; pluginVersion: string }
  | { kind: 'fallback'; reason: FallbackReason; lang: Lang; toolCalls: number };

export interface BandOptions {
  /** `e.props.bodyColumns`: the cells the band's tree is laid out in. */
  columns: number;
  /** The engine's port, for the Workshop address. */
  port: number;
}

export type BandPart =
  | { kind: 'mark'; text: string; state: BandState }
  | { kind: 'sentence'; text: string; tone: Tone }
  | { kind: 'phase'; text: string }
  | { kind: 'progress'; text: string; done: number; total: number }
  | { kind: 'remaining'; text: string }
  | { kind: 'limit'; text: string; percent: number }
  | { kind: 'alerts'; text: string; count: number }
  | { kind: 'tasks'; text: string; count: number }
  | { kind: 'versions'; text: string }
  | { kind: 'link'; text: string; href: string }
  | { kind: 'reason'; text: string; reason: Exclude<FallbackReason, 'waiting'> };

export type BandPartKind = BandPart['kind'];

/** What goes first as the band narrows; the sentence and the rest stay (docs/13 §3). */
export const BAND_DROP_ORDER: readonly BandPartKind[] = ['remaining', 'progress', 'limit'];

/** The Workshop's page for the project, or its front page; no code or key in the address. */
export function workshopHref(port: number, projectId?: string): string {
  const base = `http://127.0.0.1:${port}/`;
  return projectId === undefined ? base : `${base}#/p/${encodeURIComponent(projectId)}/atolye`;
}

/** Cells a text takes: one per code point (the marks and bar cells are one cell wide). */
export function cellWidth(text: string): number {
  return [...text].length;
}

/** The columns a row of parts takes with the gaps between them. */
export function bandWidth(parts: readonly BandPart[]): number {
  if (parts.length === 0) return 0;
  return parts.reduce((sum, p) => sum + cellWidth(p.text), 0) + BAND_GAP * (parts.length - 1);
}

function summaryParts(summary: BandSummary, pluginVersion: string, port: number): BandPart[] {
  const lang = summary.lang;
  const parts: BandPart[] = [
    { kind: 'mark', text: BAND_MARKS[summary.state], state: summary.state },
    { kind: 'sentence', text: summary.sentence, tone: summary.tone },
  ];
  if (summary.phase !== undefined && summary.phase !== '') parts.push({ kind: 'phase', text: `· ${summary.phase}` });
  const progress = summary.progress;
  if (progress !== undefined) {
    parts.push({
      kind: 'progress',
      text: `${barCells(progress.done, progress.total)} ${progress.done}/${progress.total}`,
      done: progress.done,
      total: progress.total,
    });
    if (progress.remaining !== undefined && progress.remaining !== '') {
      parts.push({ kind: 'remaining', text: progress.remaining });
    }
  }
  if (summary.limit !== undefined) {
    parts.push({ kind: 'limit', text: summary.limit.text, percent: summary.limit.percent });
  }
  if (summary.alerts > 0) {
    parts.push({
      kind: 'alerts',
      text: bandText(lang, 'band.alerts', { count: summary.alerts }),
      count: summary.alerts,
    });
  }
  if (summary.tasks > 0) {
    parts.push({ kind: 'tasks', text: bandText(lang, 'band.tasks', { count: summary.tasks }), count: summary.tasks });
  }
  if (summary.version !== pluginVersion) {
    parts.push({
      kind: 'versions',
      text: bandText(lang, 'band.versions', { engine: summary.version, plugin: pluginVersion }),
    });
  }
  parts.push({ kind: 'link', text: bandText(lang, 'band.open'), href: workshopHref(port, summary.projectId) });
  return parts;
}

function fallbackParts(reason: FallbackReason, lang: Lang, toolCalls: number): BandPart[] {
  const count = Number.isFinite(toolCalls) && toolCalls > 0 ? Math.floor(toolCalls) : 0;
  const sentence =
    count === 0
      ? bandText(lang, 'band.started')
      : count === 1
        ? bandText(lang, 'band.toolCalls.one')
        : bandText(lang, 'band.toolCalls', { count });
  const parts: BandPart[] = [{ kind: 'sentence', text: sentence, tone: 'info' }];
  if (reason === 'down') parts.push({ kind: 'reason', text: bandText(lang, 'band.down'), reason });
  if (reason === 'refused') parts.push({ kind: 'reason', text: bandText(lang, 'band.refused'), reason });
  return parts;
}

/**
 * The parts of the band for `columns` cells, in drawing order. Too wide, the time left goes
 * first, then the progress bar, then the limit; the sentence is never dropped nor cut (it wraps).
 */
export function layoutBand(input: BandInput, options: BandOptions): BandPart[] {
  let parts =
    input.kind === 'summary'
      ? summaryParts(input.summary, input.pluginVersion, options.port)
      : fallbackParts(input.reason, input.lang, input.toolCalls);
  const columns = Number.isFinite(options.columns) ? options.columns : 0;
  for (const kind of BAND_DROP_ORDER) {
    if (bandWidth(parts) <= columns) break;
    parts = parts.filter((p) => p.kind !== kind);
  }
  return parts;
}
