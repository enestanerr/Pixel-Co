// Plan and progress files (docs/09 §3.2). Agents often keep their plan in the project as
// markdown: a checklist, a status table, or numbered headings with their works under them. This
// reads those into steps. It is pure and total: it never changes the file and never throws. A
// status word it does not know counts as pending, and the step is marked so the screen can say
// that its status could not be read.

import type { PlanStep } from '../events/schema.ts';
import { redactClip } from '../redact/redact.ts';

export type StepStatus = PlanStep['status'];

/** Files looked for in the project root and in `PLAN_DIRS` (docs/09 §3.2). */
export const PLAN_FILES = [
  'PLAN.md',
  'ILERLEME.md',
  'PROGRESS.md',
  'TODO.md',
  'ROADMAP.md',
  'tasks.md',
  'plan.md',
] as const;
/** Progress files: next to a plan file, steps come from the plan and statuses from here. */
export const PROGRESS_FILES = ['ILERLEME.md', 'PROGRESS.md'] as const;
/** Folders searched besides the root; `*` stands for one folder level. */
export const PLAN_DIRS = ['docs', '.kiro/specs/*', 'specs/*', 'openspec'] as const;

/** Text past this many characters is not read: a plan is never this long, a log may be. */
export const MAX_PLAN_TEXT = 512 * 1024;
/** At most this many steps are kept from one file. */
export const MAX_PLAN_STEPS = 2000;
/** A line is read up to this many characters: a step is never longer, and no line costs more. */
export const MAX_PLAN_LINE = 4096;
const MAX_TITLE = 160;

export interface ParsedStep {
  id: string;
  title: string;
  /** Absent when the format carries no status (numbered headings and their works). */
  status?: StepStatus;
  weight: number;
  parentId?: string;
  /** 1-based line of the step in the file. */
  line: number;
  /** A status was written but not understood; the step counts as pending. */
  unreadable?: true;
}

// ---------------------------------------------------------------- words

const FOLD: Readonly<Record<string, string>> = {
  ı: 'i',
  İ: 'i',
  I: 'i',
  ş: 's',
  Ş: 's',
  ç: 'c',
  Ç: 'c',
  ğ: 'g',
  Ğ: 'g',
  ö: 'o',
  Ö: 'o',
  ü: 'u',
  Ü: 'u',
  â: 'a',
  Â: 'a',
  î: 'i',
  û: 'u',
};

/** Lower case without Turkish marks, single spaces: "GEÇTİ", "Geçti" and "gecti" read the same. */
export function foldWord(text: string): string {
  return text
    .replace(/[ıİIşŞçÇğĞöÖüÜâÂîû]/g, (c) => FOLD[c] ?? c)
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim();
}

const STATUS_WORDS: ReadonlyArray<readonly [StepStatus, readonly string[]]> = [
  ['done', ['bitti', 'geçti', 'tamam', 'tamamlandı', 'done', 'completed', 'complete', '✅', '✔']],
  ['active', ['sürüyor', 'devam', 'devam ediyor', 'kapıda', 'in progress', 'doing', 'wip', '🚧']],
  ['pending', ['başlamadı', 'bekliyor', 'todo', 'to do', 'pending', 'not started']],
  ['skipped', ['atlandı', 'skipped']],
  ['blocked', ['engellendi', 'blocked']],
];

const escapeRe = (s: string): string => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

const STATUS_RES: ReadonlyArray<{ status: StepStatus; re: RegExp; length: number }> = STATUS_WORDS.flatMap(
  ([status, words]) =>
    words.map((w) => {
      const f = foldWord(w);
      return { status, re: new RegExp(`(?<![\\p{L}\\p{N}])${escapeRe(f)}(?![\\p{L}\\p{N}])`, 'u'), length: f.length };
    }),
);

/**
 * The status a cell or a phrase names, in Turkish or English, any case. When several words
 * appear ("Sürüyor; A3.4 bitti"), the first one wins. `undefined` when none is known.
 */
export function readStatus(text: string): StepStatus | undefined {
  const t = foldWord(text);
  if (!t) return undefined;
  let best: { status: StepStatus; at: number; length: number } | undefined;
  for (const w of STATUS_RES) {
    const m = w.re.exec(t);
    if (!m) continue;
    if (!best || m.index < best.at || (m.index === best.at && w.length > best.length)) {
      best = { status: w.status, at: m.index, length: w.length };
    }
  }
  return best?.status;
}

// ---------------------------------------------------------------- ids, weights, titles

const ID = /^(?:[A-Za-z]{1,4}-?\d+(?:\.\d+)*|\d+(?:\.\d+)*)$/;
const LEADING_ID = /^\**\s*([A-Za-z]{1,4}-?\d+(?:\.\d+)*|\d+(?:\.\d+)*)\s*\**(?=$|[\s.):·—–-])/;

/** "A3.4 Atölye" → A3.4 and "Atölye". A bare number counts only when "1." or "1)" follows it. */
export function splitId(text: string): { id?: string; rest: string } {
  const t = text.trim();
  const m = LEADING_ID.exec(t);
  if (!m?.[1]) return { rest: t };
  const after = t.slice(m[0].length);
  if (/^\d+$/.test(m[1]) && !/^[.):]/.test(after)) return { rest: t };
  return { id: m[1], rest: after.replace(/^[\s.):·—–-]+/, '').trim() };
}

const SIZE: Readonly<Record<string, number>> = {
  s: 1,
  m: 2,
  l: 3,
  xl: 5,
  kucuk: 1,
  orta: 2,
  buyuk: 3,
  small: 1,
  medium: 2,
  large: 3,
};
const NUMBER_HINT = /\[\s*(\d{1,3}(?:[.,]\d+)?)\s*\]/;
const SIZE_HINT = /[[(]\s*(xl|s|m|l|küçük|kucuk|orta|büyük|buyuk|small|medium|large)\s*[\])]/iu;

/** "(büyük)", "[3]", "(L)" set a step's weight; the hint leaves the title. Default 1. */
export function readWeight(text: string): { weight: number; rest: string } {
  const n = NUMBER_HINT.exec(text);
  if (n?.[1]) {
    const w = Number(n[1].replace(',', '.'));
    if (w > 0 && w <= 100) return { weight: w, rest: text.replace(n[0], ' ') };
  }
  const s = SIZE_HINT.exec(text);
  const size = s?.[1] ? SIZE[foldWord(s[1])] : undefined;
  if (s && size) return { weight: size, rest: text.replace(s[0], ' ') };
  return { weight: 1, rest: text };
}

/**
 * `[text](url)` and `![text](url)` keep their text, as `/!?\[([^\]]*)\]\([^)]*\)/g` would. One
 * pass that remembers the next `]` and `)`: a line full of brackets costs its length, where the
 * expression cost its square (decision 0020).
 */
function unlink(s: string): string {
  let out = '';
  let from = 0;
  let close = -1;
  let paren = -1;
  let i = s.indexOf('[');
  while (i >= 0) {
    // The first `]` after the `[`; one found for an earlier `[` still is, if it lies past this one.
    if (close <= i) close = s.indexOf(']', i + 1);
    if (close < 0) break;
    if (s[close + 1] === '(') {
      if (paren < close + 2) paren = s.indexOf(')', close + 2);
      // No `)` left: no later link can close either.
      if (paren < 0) break;
      const bang = i > from && s[i - 1] === '!';
      out += s.slice(from, bang ? i - 1 : i) + s.slice(i + 1, close);
      from = paren + 1;
      i = s.indexOf('[', from);
      continue;
    }
    i = s.indexOf('[', i + 1);
  }
  return out + s.slice(from);
}

/**
 * A title as shown: links, bold and code marks out, spaces single, secrets filtered and only
 * then cut, so a cut cannot leave the start of a secret in the open (decision 0020).
 */
function clean(text: string): string {
  const t = unlink(text)
    .replace(/\*\*|__|`/g, '')
    .replace(/\s+/g, ' ')
    .trim();
  return redactClip(t, MAX_TITLE);
}

/** A work line is long: its title is the part before the first ": " or the first sentence. */
function workTitle(text: string): string {
  const t = text.replace(/^[\s:.·—–-]+/, '');
  const colon = t.indexOf(': ');
  const sentence = t.search(/\.(\s|$)/);
  const cut = [colon, sentence].filter((i) => i > 0).sort((a, b) => a - b)[0];
  return cut === undefined ? t : t.slice(0, cut);
}

/** A stable id for a step that has none, from its title (FNV-1a over the folded title). */
export function titleId(title: string): string {
  let h = 0x811c9dc5;
  const s = foldWord(title);
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return `#${h.toString(36)}`;
}

// ---------------------------------------------------------------- formats

// Every expression below runs in time linear in the line (decision 0020): checklists and items
// are matched on the line without its trailing spaces, `.` matches every character (`s`), and a
// heading is taken apart by hand, since `(.+?)\s*#*\s*$` backtracks cubically.
const FENCE = /^\s*(```|~~~)/;
const HEADING_MARK = /^#{1,6}\s+/;
const CHECK = /^([ \t]*)(?:[-*+]|\d{1,3}[.)])\s+\[(.)\]\s+(\S.*)$/s;
const WORK = /^\s*[-*+]\s+\*\*([^*]+?)\*\*(.*)$/s;
const STATUS_HEADERS = new Set(['durum', 'durumu', 'status', 'state']);

const isSpace = (c: string | undefined): boolean => c !== undefined && /\s/.test(c);

/** A heading's text: after one to six `#` and a space, without a closing run of `#` and spaces. */
function headingText(line: string): string | undefined {
  const mark = HEADING_MARK.exec(line);
  if (!mark) return undefined;
  const start = mark[0].length;
  let end = line.length;
  while (end > start && isSpace(line[end - 1])) end--;
  while (end > start && line[end - 1] === '#') end--;
  while (end > start && isSpace(line[end - 1])) end--;
  return end > start ? line.slice(start, end) : undefined;
}

/** The lines of a plan, each cut to `MAX_PLAN_LINE`. */
const linesOf = (text: string): string[] =>
  text
    .slice(0, MAX_PLAN_TEXT)
    .split(/\r?\n/)
    .map((l) => (l.length > MAX_PLAN_LINE ? l.slice(0, MAX_PLAN_LINE) : l));

const width = (indent: string): number => indent.replace(/\t/g, '    ').length;

function cells(line: string): string[] | undefined {
  const t = line.trim();
  if (!t.startsWith('|')) return undefined;
  const body = t.replace(/^\|/, '').replace(/(?<!\\)\|$/, '');
  // `\|` is a bar inside a cell.
  const out: string[] = [];
  let cell = '';
  for (let i = 0; i < body.length; i++) {
    const ch = body[i];
    if (ch === '\\' && body[i + 1] === '|') {
      cell += '|';
      i++;
    } else if (ch === '|') {
      out.push(cell.trim());
      cell = '';
    } else {
      cell += ch;
    }
  }
  out.push(cell.trim());
  return out;
}

const isSeparator = (row: readonly string[]): boolean => row.length > 0 && row.every((c) => /^:?-+:?$/.test(c));

class Collector {
  readonly steps: ParsedStep[] = [];
  private readonly ids = new Map<string, ParsedStep>();

  /** Adds a step; an id seen before keeps its first place and title but takes a missing status. */
  add(step: ParsedStep, at = this.steps.length): ParsedStep | undefined {
    const seen = this.ids.get(step.id);
    if (seen) {
      if (seen.status === undefined && step.status !== undefined) {
        seen.status = step.status;
        if (step.unreadable) seen.unreadable = true;
      }
      return seen;
    }
    if (this.steps.length >= MAX_PLAN_STEPS) return undefined;
    this.ids.set(step.id, step);
    this.steps.splice(at, 0, step);
    return step;
  }

  /** A title-based id made unique within the file. */
  uniqueTitleId(title: string): string {
    const base = titleId(title);
    let id = base;
    for (let n = 2; this.ids.has(id); n++) id = `${base}-${n}`;
    return id;
  }
}

function statusOf(raw: string): Pick<ParsedStep, 'status' | 'unreadable'> {
  const status = readStatus(raw);
  if (status) return { status };
  return raw.trim() ? { status: 'pending', unreadable: true } : { status: 'pending' };
}

function tableSteps(rows: readonly string[][], firstLine: number, out: Collector): void {
  const [header, , ...body] = rows;
  if (!header || body.length === 0) return;
  let col = header.findIndex((h) => STATUS_HEADERS.has(foldWord(clean(h))));
  if (col < 0 && body.length >= 2) {
    for (let c = 0; c < header.length && col < 0; c++) {
      if (body.every((r) => !r[c] || readStatus(r[c] ?? '') !== undefined) && body.some((r) => r[c])) col = c;
    }
  }
  if (col < 0) return;
  body.forEach((row, i) => {
    const rest = row.filter((_, c) => c !== col);
    const first = rest[0] ?? '';
    if (!clean(first)) return;
    const { weight, rest: unweighted } = readWeight(first);
    const cell = clean(unweighted);
    // A cell holding only an id ("1", "A3") names the step; its title is in the next column.
    const split = ID.test(cell) ? { id: cell, rest: '' } : splitId(cell);
    const title = clean(split.id && !split.rest ? (rest[1] ?? '') : split.rest) || split.id || '';
    if (!title) return;
    out.add({
      id: split.id ?? out.uniqueTitleId(title),
      title,
      weight,
      line: firstLine + 2 + i,
      ...statusOf(row[col] ?? ''),
    });
  });
}

/**
 * Reads the steps of one markdown file, in file order (a heading before its works). Three
 * formats, which may mix in one file: checklists (`- [x] A1.3 …`, indented lines are sub-steps),
 * status tables (a "Durum"/"Status" column, or a column of status words), and numbered headings
 * with bold-id works (`### A3 · Atölye` and `- **A3.1** …`; the heading is the parent step).
 */
export function parsePlanFile(text: string): ParsedStep[] {
  const lines = linesOf(text);
  const out = new Collector();
  const stack: Array<{ indent: number; id: string }> = [];
  let fenced = false;
  let section: { id?: string; title: string; line: number; at: number; works: number } | undefined;
  let table: { rows: string[][]; line: number } | undefined;

  const closeTable = () => {
    if (table && table.rows.length >= 2 && isSeparator(table.rows[1] ?? [])) tableSteps(table.rows, table.line, out);
    table = undefined;
  };
  const sectionId = (s: NonNullable<typeof section>): string => {
    if (!s.id) s.id = out.uniqueTitleId(s.title);
    return s.id;
  };

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i] ?? '';
    const n = i + 1;
    if (FENCE.test(line)) {
      closeTable();
      fenced = !fenced;
      continue;
    }
    if (fenced) continue;

    const row = cells(line);
    if (row) {
      if (!table) table = { rows: [], line: n };
      table.rows.push(row);
      continue;
    }
    closeTable();

    const heading = headingText(line);
    if (heading) {
      stack.length = 0;
      const title = clean(heading);
      const split = splitId(title);
      section = {
        ...(split.id ? { id: split.id } : {}),
        title: split.rest || title,
        line: n,
        at: out.steps.length,
        works: 0,
      };
      continue;
    }

    const check = CHECK.exec(line.trimEnd());
    if (check?.[3] !== undefined) {
      const indent = width(check[1] ?? '');
      const mark = check[2] ?? ' ';
      const { weight, rest } = readWeight(check[3]);
      const split = splitId(clean(rest));
      const title = split.rest || split.id || '';
      if (!title) continue;
      while (stack.length > 0 && (stack[stack.length - 1]?.indent ?? 0) >= indent) stack.pop();
      const parentId = stack[stack.length - 1]?.id;
      const status: Pick<ParsedStep, 'status' | 'unreadable'> =
        mark === 'x' || mark === 'X'
          ? { status: 'done' }
          : mark === ' '
            ? { status: 'pending' }
            : { status: 'pending', unreadable: true };
      const step = out.add({
        id: split.id ?? out.uniqueTitleId(title),
        title,
        weight,
        line: n,
        ...(parentId ? { parentId } : {}),
        ...status,
      });
      if (step) stack.push({ indent, id: step.id });
      continue;
    }

    const work = WORK.exec(line);
    const workId = work?.[1]?.trim().replace(/[.:]$/, '');
    if (work && workId && ID.test(workId) && section) {
      const { weight, rest } = readWeight(work[2] ?? '');
      const title = clean(workTitle(rest)) || workId;
      if (section.works === 0) {
        out.add({ id: sectionId(section), title: section.title, weight: 1, line: section.line }, section.at);
      }
      section.works++;
      out.add({ id: workId, title, weight, line: n, parentId: sectionId(section) });
    }
  }
  closeTable();
  return out.steps;
}

const ITEM = /^([ \t]*)(?:[-*+]|\d{1,3}[.)])\s+(\S.*)$/s;

/**
 * A plan as plan mode writes it (docs/09 §3.1): any format `parsePlanFile` reads; otherwise its
 * list items, numbered or not, with an indented item as a sub-step (two levels). Plan mode writes
 * no statuses, so these steps have none.
 */
export function parsePlanText(text: string): ParsedStep[] {
  const known = parsePlanFile(text);
  if (known.length > 0) return known;
  const out = new Collector();
  const stack: Array<{ indent: number; id: string }> = [];
  let fenced = false;
  const lines = linesOf(text);
  for (const [i, line] of lines.entries()) {
    if (FENCE.test(line)) {
      fenced = !fenced;
      continue;
    }
    const m = fenced ? null : ITEM.exec(line.trimEnd());
    if (!m) continue;
    const indent = width(m[1] ?? '');
    while (stack.length > 0 && (stack.at(-1)?.indent ?? 0) >= indent) stack.pop();
    if (stack.length >= 2) continue;
    const { weight, rest } = readWeight(m[2] ?? '');
    const split = splitId(clean(rest));
    const title = clean(workTitle(split.rest)) || split.id || '';
    if (!title) continue;
    const parent = stack.at(-1);
    const step = out.add({
      id: split.id ?? out.uniqueTitleId(title),
      title,
      weight,
      line: i + 1,
      ...(parent ? { parentId: parent.id } : {}),
    });
    if (step) stack.push({ indent, id: step.id });
  }
  return out.steps;
}

// ---------------------------------------------------------------- plan and progress

export interface PlanResult {
  steps: PlanStep[];
  /** Steps whose written status was not understood; they count as pending. */
  unreadable: string[];
}

/** A parent's status read from its children's. */
export function deriveStatus(children: readonly StepStatus[]): StepStatus {
  if (children.every((s) => s === 'skipped')) return 'skipped';
  if (children.every((s) => s === 'done' || s === 'skipped')) return 'done';
  if (children.some((s) => s === 'active' || s === 'done')) return 'active';
  if (children.some((s) => s === 'blocked')) return 'blocked';
  return 'pending';
}

/**
 * One plan from a plan file and, when there is one, its progress file: steps and titles come
 * from the plan, statuses from the progress file matched by id; progress rows the plan does not
 * have are left out. A step with no written status takes a finished (or skipped) parent's status,
 * a parent with none is read from its children, and anything else is pending.
 */
export function mergePlan(plan: readonly ParsedStep[], progress: readonly ParsedStep[] = []): PlanResult {
  const base = plan.length > 0 ? plan : progress;
  const told = new Map<string, ParsedStep>();
  for (const s of progress) if (s.status !== undefined && !told.has(s.id)) told.set(s.id, s);

  const kids = new Map<string, string[]>();
  for (const s of base) {
    if (!s.parentId) continue;
    const list = kids.get(s.parentId) ?? [];
    list.push(s.id);
    kids.set(s.parentId, list);
  }

  const unreadable: string[] = [];
  const fixed = new Map<string, StepStatus | undefined>();
  for (const s of base) {
    const said = told.get(s.id) ?? (s.status !== undefined ? s : undefined);
    if (said?.unreadable) unreadable.push(s.id);
    const up = s.parentId ? fixed.get(s.parentId) : undefined;
    fixed.set(s.id, said?.status ?? (up === 'done' || up === 'skipped' ? up : undefined));
  }

  const final = new Map<string, StepStatus>();
  const settle = (id: string, depth: number): StepStatus => {
    const known = final.get(id);
    if (known) return known;
    const children = kids.get(id) ?? [];
    const status =
      fixed.get(id) ??
      (children.length > 0 && depth < 32 ? deriveStatus(children.map((c) => settle(c, depth + 1))) : 'pending');
    final.set(id, status);
    return status;
  };

  return {
    steps: base.map((s) => ({
      id: s.id,
      title: s.title,
      status: settle(s.id, 0),
      weight: s.weight,
      ...(s.parentId ? { parentId: s.parentId } : {}),
    })),
    unreadable,
  };
}

/** Steps nothing else names as its parent: the ones whose weights add up to the plan. */
export function leafSteps<T extends { id: string; parentId?: string }>(steps: readonly T[]): T[] {
  const parents = new Set(steps.flatMap((s) => (s.parentId ? [s.parentId] : [])));
  return steps.filter((s) => !parents.has(s.id));
}
