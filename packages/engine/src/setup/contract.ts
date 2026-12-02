// The traceability contract (docs/12 §6): a short section in the project's instruction file that
// asks the agent to report its plan through the MCP tools. It is the one thing the product writes
// into a project folder, and only through the setup flow: the difference is shown, a backup goes
// to the engine home, and the section sits between markers so it comes out in one step.
//
// Pure: texts go in, texts come out. Bytes outside the markers are never changed. Adding appends
// `<eol><section><eol>` to the file; removing takes exactly that back, so add then remove gives the
// original bytes. The section is in the instruction file's language (decision 0028).
import { brand, type Lang, type MessageKey, t } from '@seyir/core';

export const CONTRACT_BEGIN = `<!-- ${brand.cli}:begin -->`;
export const CONTRACT_END = `<!-- ${brand.cli}:end -->`;

/** Instruction files in the order the contract looks for them; the first is created when none is there. */
export const INSTRUCTION_FILES = ['CLAUDE.md', 'AGENTS.md'] as const;
export type InstructionFile = (typeof INSTRUCTION_FILES)[number];

/** Plan and progress files at the root that the section names (docs/12 §6, docs/09 §3.2). */
export const CONTRACT_PLAN_FILES = ['PLAN.md', 'ILERLEME.md', 'PROGRESS.md'] as const;

/** How Claude Code names the tools of our server: `mcp__<server>__<tool>` (docs/06 §6). */
export function claudeToolPrefix(): string {
  return `mcp__${brand.mcpServerName}__`;
}

const STEPS: readonly MessageKey[] = [
  'contract.step1',
  'contract.step2',
  'contract.step3',
  'contract.step4',
  'contract.step5',
];

/** The section between and including its markers, lines joined with `eol`. */
export function contractSection(
  lang: Lang,
  opts: { prefix: string; planFiles?: readonly string[]; eol?: string },
): string {
  const p = { app: brand.name, prefix: opts.prefix };
  const plans = opts.planFiles ?? [];
  const planLine =
    plans.length === 0
      ? []
      : [
          t(lang, plans.length === 1 ? 'contract.planFile' : 'contract.planFiles', {
            ...p,
            files: plans.map((f) => `\`${f}\``).join(', '),
          }),
          '',
        ];
  return [
    CONTRACT_BEGIN,
    t(lang, 'contract.heading', p),
    '',
    t(lang, 'contract.intro', p),
    '',
    ...STEPS.map((k) => t(lang, k, p)),
    '',
    ...planLine,
    t(lang, 'contract.closing', p),
    CONTRACT_END,
  ].join(opts.eol ?? '\n');
}

// --- markers -----------------------------------------------------------------------------------

type Found =
  | { kind: 'none' /** The text ends inside a code block that is never closed. */; openFence: boolean }
  | { kind: 'one'; start: number; end: number }
  | { kind: 'broken' };

/** A fence line: up to three spaces, then three or more backticks or tildes (CommonMark). */
const FENCE_LINE = /^ {0,3}(`{3,}|~{3,})(.*)$/;

/**
 * The section's place: from the start of the line holding the begin marker to the end of the end
 * marker (before its line ending). A marker counts only as a line of its own, outside fenced code
 * blocks (a file that shows the markers as an example holds no section); trailing spaces are
 * allowed. One begin before one end is a section; anything else is broken and left alone.
 */
export function findContract(text: string): Found {
  const begins: number[] = [];
  const ends: number[] = [];
  /** The open fence's characters while inside a fenced block. */
  let fence: string | undefined;
  let at = 0;
  while (at <= text.length) {
    const nl = text.indexOf('\n', at);
    const stop = nl < 0 ? text.length : nl;
    let content = stop;
    if (content > at && text[content - 1] === '\r') content--;
    const raw = text.slice(at, content);
    const mark = FENCE_LINE.exec(raw);
    const run = mark?.[1] ?? '';
    const rest = mark?.[2] ?? '';
    if (fence !== undefined) {
      // Closed by the same character, at least as many of it, and nothing after it.
      if (mark && run[0] === fence[0] && run.length >= fence.length && rest.trim() === '') fence = undefined;
    } else if (mark && !(run[0] === '`' && rest.includes('`'))) {
      fence = run;
    } else {
      const line = raw.trimEnd();
      if (line === CONTRACT_BEGIN) begins.push(at);
      else if (line === CONTRACT_END) ends.push(at + line.length);
    }
    if (nl < 0) break;
    at = nl + 1;
  }
  if (begins.length === 0 && ends.length === 0) return { kind: 'none', openFence: fence !== undefined };
  const [start] = begins;
  const [end] = ends;
  if (begins.length !== 1 || ends.length !== 1 || start === undefined || end === undefined || start > end) {
    return { kind: 'broken' };
  }
  return { kind: 'one', start, end };
}

/** The text with the section (and nothing else) cut out, for reading the file's own language. */
function outside(text: string, found: Found): string {
  return found.kind === 'one' ? text.slice(0, found.start) + text.slice(found.end) : text;
}

// --- language ----------------------------------------------------------------------------------

/** Only this much of a file is read for its language. */
const DETECT_CHARS = 64 * 1024;
const DETECT_WORDS = 20_000;
const TR_WORDS = new Set([
  've',
  'bir',
  'bu',
  'için',
  'ile',
  'da',
  'de',
  'değil',
  'olarak',
  'yok',
  'gibi',
  'çok',
  'ama',
  'daha',
  'sonra',
  'olan',
  'veya',
  'ya',
  'kadar',
  'göre',
  'ise',
  'içinde',
  'yalnız',
  'sadece',
  'dosya',
  'proje',
  'kullan',
  'yaz',
]);
const EN_WORDS = new Set([
  'the',
  'and',
  'of',
  'to',
  'is',
  'in',
  'for',
  'with',
  'this',
  'that',
  'not',
  'be',
  'are',
  'on',
  'it',
  'as',
  'use',
  'or',
  'an',
  'by',
  'from',
  'when',
  'if',
  'you',
  'your',
  'should',
  'must',
  'run',
  'only',
  'file',
]);
/** Letters only Turkish uses among the two languages. */
const TR_LETTERS = /[ğşı]/;
const FENCE = /^\s{0,3}(```|~~~)/;
const INLINE_CODE = /`[^`\n]{0,200}`/g;
const NOT_LETTER = /[^\p{L}]+/u;

/**
 * The language of an instruction file (decision 0028): the first 64 KiB without code blocks and
 * inline code, split into words; a word from a short list of common Turkish words, or with ğ, ş or
 * ı in it, counts for Turkish, a word from a short list of common English words for English. The
 * larger count wins; a tie (an empty file, a file of code) gives undefined, and the caller uses
 * the person's language. Bounded: one pass over at most 64 KiB and 20,000 words.
 */
export function instructionLang(text: string): Lang | undefined {
  const prose: string[] = [];
  let fenced = false;
  for (const line of text.slice(0, DETECT_CHARS).split('\n')) {
    if (FENCE.test(line)) {
      fenced = !fenced;
      continue;
    }
    if (!fenced) prose.push(line.replace(INLINE_CODE, ' '));
  }
  const lowered = prose.join('\n').replaceAll('İ', 'i').replaceAll('I', 'i').toLowerCase();
  let tr = 0;
  let en = 0;
  let seen = 0;
  for (const word of lowered.split(NOT_LETTER)) {
    if (word === '') continue;
    if (++seen > DETECT_WORDS) break;
    if (TR_WORDS.has(word) || TR_LETTERS.test(word)) tr++;
    else if (EN_WORDS.has(word)) en++;
  }
  return tr > en ? 'tr' : en > tr ? 'en' : undefined;
}

// --- plans -------------------------------------------------------------------------------------

export interface ContractAdd {
  /** `fenced`: the file ends inside an unclosed code block, where an added section would not count. */
  outcome: 'create' | 'add' | 'update' | 'present' | 'broken' | 'fenced';
  /** The text to write; absent when nothing is written. */
  after?: string;
  /** The language the section is (or would be) in. */
  lang: Lang;
}

export function planContractAdd(
  text: string | undefined,
  opts: { lang: Lang; prefix: string; planFiles: readonly string[] },
): ContractAdd {
  if (text === undefined) {
    return {
      outcome: 'create',
      after: `${contractSection(opts.lang, opts)}\n`,
      lang: opts.lang,
    };
  }
  const found = findContract(text);
  const lang = instructionLang(outside(text, found)) ?? opts.lang;
  if (found.kind === 'broken') return { outcome: 'broken', lang };
  if (found.kind === 'none' && found.openFence) return { outcome: 'fenced', lang };
  const eol = text.includes('\r\n') ? '\r\n' : '\n';
  const section = contractSection(lang, { ...opts, eol });
  if (found.kind === 'none') return { outcome: 'add', after: `${text}${eol}${section}${eol}`, lang };
  const current = text.slice(found.start, found.end);
  if (current.replaceAll('\r\n', '\n') === section.replaceAll('\r\n', '\n')) return { outcome: 'present', lang };
  return { outcome: 'update', after: text.slice(0, found.start) + section + text.slice(found.end), lang };
}

export interface ContractRemoval {
  outcome: 'remove' | 'removeFile' | 'none' | 'broken';
  /** The text to write; `null` removes the file (it held nothing but the section). */
  after?: string | null;
}

/** Cuts the section and the one line ending on each side that adding put there. */
export function planContractRemoval(text: string | undefined): ContractRemoval {
  if (text === undefined) return { outcome: 'none' };
  const found = findContract(text);
  if (found.kind === 'none') return { outcome: 'none' };
  if (found.kind === 'broken') return { outcome: 'broken' };
  let before = text.slice(0, found.start);
  let after = text.slice(found.end);
  if (before.endsWith('\r\n')) before = before.slice(0, -2);
  else if (before.endsWith('\n')) before = before.slice(0, -1);
  if (after.startsWith('\r\n')) after = after.slice(2);
  else if (after.startsWith('\n')) after = after.slice(1);
  const left = before + after;
  return left === '' ? { outcome: 'removeFile', after: null } : { outcome: 'remove', after: left };
}
