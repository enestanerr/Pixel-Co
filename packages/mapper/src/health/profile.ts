// The `KR` detector (docs/11 §4, decision 0025): what the scorecard's criteria read from the files,
// into `map.profile` under `kr.*` keys. `detect` reads the few files whose text a criterion needs
// (the root README, the instruction files, the manifests, the tool configs, `.gitignore`); every
// other fact is a file name, taken from `ctx.files` in `finalize`. Values are plain JSON and
// bounded; every excerpt is filtered and clipped. The text of a sensitive file is never read, and a
// `.env` file is named, never opened. Each reader goes over a line once, looks at its first 4096
// characters and uses no pattern that backtracks: the project may be hostile.
import { brand, type Evidence, redact, redactClip, withoutControls } from '@seyir/core';
import ignore from 'ignore';
import type { Detector, Finding, ParsedFile, ScanContext } from '../detectors/detector.ts';
import { joinRel } from '../graph/resolve.ts';
import { baseOf, dirOf, readJsonc } from '../scan/manifests.ts';

export const KR_ID = 'KR';

/** Only this much of a line is looked at. */
const MAX_LINE = 4096;
/** A README is read up to this many lines. */
const MAX_LINES = 20_000;
const MAX_HEADINGS = 100;
const MAX_BLOCKS = 50;
const MAX_PARAGRAPHS = 10;
/** Names written like variables kept from a README (KR-B2). */
const MAX_NAMES = 1000;
/** Places kept per list: a criterion shows at most 10 evidence lines. */
const MAX_PLACES = 10;
/** The purpose paragraph is looked for in the first lines (KR-B1). */
const PURPOSE_LINES = 30;
/** A `.gitignore` is read up to here, as the walk reads it. */
const MAX_IGNORE_CHARS = 256 * 1024;

/** Where a fact was seen; for a file known by its name alone, line 1 and no excerpt. */
export type Place = Evidence;

export interface ReadmeFacts {
  path: string;
  /** Headings in order: Markdown `#` and underlined ones, HTML `<h1>`…`<h6>`, reStructuredText titles. */
  headings: Array<{ line: number; text: string }>;
  /** The first non-blank line of each code block (fenced, or a reStructuredText literal block). */
  blocks: Array<{ line: number; text: string }>;
  /** Paragraphs that start in the first 30 lines and are no heading, badge, picture, table or code. */
  paragraphs: Array<{ line: number; chars: number; text: string }>;
  /** The first line of a code block that draws a folder tree (`├──`, `└──`). */
  tree?: { line: number; text: string };
  /** Names written like environment variables (`DATABASE_URL`). */
  names: string[];
}

export interface ToolPlace extends Place {
  /** `biome`, `ruff`, `prettier`, `black`, `dprint`, `eslint`, `oxlint`, `flake8`, `pylint`. */
  tool: string;
}

export interface TypeFacts {
  /** The project holds JavaScript or TypeScript code. */
  js: boolean;
  /** The configs that switch the type check on: a strict `tsconfig.json` or `checkJs`. */
  checked: Place[];
  /** The folders of JS/TS code no such config covers, by a file of theirs; the first ten. */
  unchecked: Place[];
  uncheckedTotal: number;
  /** The project holds Python code. */
  py: boolean;
  /** mypy or pyright configs. */
  pyConfig: Place[];
}

export interface GitignoreFacts {
  path: string;
  nodeModules: boolean;
  /** `.venv/` or `venv/`. */
  venv: boolean;
  pycache: boolean;
  env: boolean;
}

export interface LockFacts {
  /** Folders with an npm or Python manifest, each ecosystem counted apart. */
  judged: number;
  /** The manifests (or the unpinned requirement) of those without a lock; the first ten. */
  unlocked: Place[];
  unlockedTotal: number;
}

/** What `map.profile` holds under each key. */
export interface KrProfile {
  'kr.readme': ReadmeFacts | null;
  'kr.locks': LockFacts;
  'kr.examples': Place[];
  'kr.pins': Place[];
  'kr.format': ToolPlace[];
  'kr.lint': ToolPlace[];
  'kr.coverage': Place[];
  'kr.types': TypeFacts;
  'kr.gitignore': GitignoreFacts | null;
  'kr.agents': Place[];
  'kr.contract': Place | null;
  'kr.history': Place[];
  'kr.envFiles': Place[];
  'kr.architecture': Place[];
  'kr.build': Place[];
}

/** What `detect` learned from one file, on its way to `finalize`. */
type FileData =
  | { kind: 'readme'; facts: ReadmeFacts }
  | { kind: 'agent'; marker?: Place }
  | { kind: 'gitignore'; facts: GitignoreFacts }
  | { kind: 'requirements'; requirements: number; unpinned?: Place }
  | {
      kind: 'tsconfig';
      strict?: boolean;
      strictLine?: number;
      checkJs?: boolean;
      checkJsLine?: number;
      extends: string[];
    }
  | {
      kind: 'config';
      pins: Place[];
      coverage: Place[];
      format: ToolPlace[];
      lint: ToolPlace[];
      types: Place[];
      build: Place[];
    };

const FILE_KEY = 'kr:file';

const excerptOf = (s: string): string => redactClip(withoutControls(s).trim(), 160);
const capped = (s: string): string => (s.length > MAX_LINE ? s.slice(0, MAX_LINE) : s);
const place = (path: string, line = 1, excerpt = ''): Place => ({ path, line, excerpt });
const byText = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0);

/** The lines of a text, `\r` dropped, the first `max` of them. */
function linesOf(text: string, max = Number.POSITIVE_INFINITY): string[] {
  const out: string[] = [];
  let start = 0;
  while (start <= text.length && out.length < max) {
    const end = text.indexOf('\n', start);
    const raw = end < 0 ? text.slice(start) : text.slice(start, end);
    out.push(raw.endsWith('\r') ? raw.slice(0, -1) : raw);
    if (end < 0) break;
    start = end + 1;
  }
  return out;
}

// --- Which files ---------------------------------------------------------------------------------

const README = /^readme(\.(md|rst|txt))?$/i;
const isReadme = (rel: string): boolean => dirOf(rel) === '' && README.test(rel);
const isRootAgent = (rel: string): boolean => rel === 'CLAUDE.md' || rel === 'AGENTS.md';
const isRequirements = (name: string): boolean => /^requirements[^/]*\.txt$/.test(name);
const isTsconfig = (name: string): boolean => /^(tsconfig|jsconfig)[^/]*\.json$/.test(name);
const isTestConfig = (name: string): boolean => /^(vitest|vite|jest)\.config\.[cm]?[jt]s$/.test(name);
const isMake = (name: string): boolean => name === 'Makefile' || name === 'makefile' || name === 'GNUmakefile';
const INI_NAMES = new Set(['setup.cfg', 'tox.ini', 'pytest.ini']);

function wanted(rel: string): boolean {
  const name = baseOf(rel);
  return (
    isReadme(rel) ||
    isRootAgent(rel) ||
    rel === '.gitignore' ||
    name === 'package.json' ||
    name === 'pyproject.toml' ||
    INI_NAMES.has(name) ||
    isTsconfig(name) ||
    isRequirements(name) ||
    isTestConfig(name) ||
    isMake(name)
  );
}

// --- README --------------------------------------------------------------------------------------

/** A code fence: its character, its length and what follows it. */
function fenceOf(l: string): { char: string; len: number; rest: string } | undefined {
  let i = 0;
  while (i < l.length && i < 16 && (l[i] === ' ' || l[i] === '\t')) i++;
  const c = l[i];
  if (c !== '`' && c !== '~') return undefined;
  let n = 0;
  while (l[i + n] === c) n++;
  if (n < 3) return undefined;
  const rest = l.slice(i + n);
  if (c === '`' && rest.includes('`')) return undefined;
  return { char: c, len: n, rest };
}

/** The text of a Markdown `#` heading, or undefined. */
function atxHeading(l: string): string | undefined {
  let i = 0;
  while (i < 3 && l[i] === ' ') i++;
  let n = 0;
  while (n < 7 && l[i + n] === '#') n++;
  if (n < 1 || n > 6) return undefined;
  const rest = l.slice(i + n);
  if (rest !== '' && rest[0] !== ' ' && rest[0] !== '\t') return undefined;
  let t = rest.trim();
  let end = t.length;
  while (end > 0 && t[end - 1] === '#') end--;
  if (end < t.length && (end === 0 || t[end - 1] === ' ' || t[end - 1] === '\t')) t = t.slice(0, end).trim();
  return t;
}

/** `<h1 …>` to `<h6 …>` at the start of a line. */
function htmlHeading(l: string): boolean {
  const t = l.trimStart().slice(0, 4).toLowerCase();
  return (
    t.length === 4 &&
    t[0] === '<' &&
    t[1] === 'h' &&
    t[2] !== undefined &&
    t[2] >= '1' &&
    t[2] <= '6' &&
    (t[3] === '>' || t[3] === ' ')
  );
}

const RST_ADORNMENT = new Set(['=', '-', '~', '^', '"', "'", '#', '*', '+', '_', ':', '.', '`']);

/** A line under a title: one character repeated (`===`, `---`; reStructuredText allows more). */
function isUnderline(l: string, rst: boolean): boolean {
  const t = l.trim();
  if (t.length < 2) return false;
  const c = t[0] ?? '';
  if (rst ? !RST_ADORNMENT.has(c) : c !== '=' && c !== '-') return false;
  for (let i = 1; i < t.length; i++) if (t[i] !== c) return false;
  return true;
}

/** `***`, `___`, `- - -`: a rule across the page. */
function isRule(l: string): boolean {
  const t = l.trim();
  if (t.length < 3) return false;
  const c = t[0];
  if (c !== '*' && c !== '_' && c !== '-') return false;
  let marks = 0;
  for (const ch of t) {
    if (ch === c) marks++;
    else if (ch !== ' ' && ch !== '\t') return false;
  }
  return marks >= 3;
}

/**
 * The text a reader sees on a Markdown line: a picture (`![…](…)`) and an HTML tag drop out, a
 * link keeps its label, runs of spaces become one. A badge line is empty. One pass; each closing
 * character is searched for forward only, so a line of unclosed brackets costs one scan.
 */
function visibleText(l: string): string {
  const next = new Map<string, number>();
  const find = (ch: string, from: number): number => {
    const had = next.get(ch);
    if (had !== undefined && (had < 0 || had >= from)) return had;
    const at = l.indexOf(ch, from);
    next.set(ch, at);
    return at;
  };
  let out = '';
  let space = false;
  let i = 0;
  while (i < l.length) {
    const c = l[i] ?? '';
    if (c === '!' && l[i + 1] === '[') {
      const close = find(']', i + 2);
      if (close >= 0) {
        i = close + 1;
        if (l[i] === '(') {
          const end = find(')', i + 1);
          i = end < 0 ? l.length : end + 1;
        }
        continue;
      }
    }
    if (c === ']' && l[i + 1] === '(') {
      const end = find(')', i + 2);
      if (end >= 0) {
        i = end + 1;
        continue;
      }
    }
    if (c === '<') {
      const end = find('>', i + 1);
      if (end >= 0) {
        i = end + 1;
        continue;
      }
    }
    i++;
    if (c === '[' || c === ']') continue;
    if (c === ' ' || c === '\t') {
      space = out.length > 0;
      continue;
    }
    if (space) out += ' ';
    space = false;
    out += c;
  }
  return out;
}

/** Whether a name looks like an environment variable: capitals, digits (four at most) and `_`. */
function envLike(token: string): boolean {
  if (token.length < 2 || token.length > 64) return false;
  const first = token[0] ?? '';
  if (!((first >= 'A' && first <= 'Z') || first === '_')) return false;
  let upper = 0;
  let digits = 0;
  for (const ch of token) {
    if (ch >= 'A' && ch <= 'Z') upper++;
    else if (ch >= '0' && ch <= '9') digits++;
    else if (ch !== '_') return false;
  }
  return upper > 0 && digits <= 4;
}

/** Adds the names written like variables on one line to `names`, up to the cap. */
function collectNames(l: string, names: Set<string>): void {
  let start = -1;
  for (let i = 0; i <= l.length; i++) {
    const c = l[i] ?? ' ';
    const word = (c >= 'A' && c <= 'Z') || (c >= 'a' && c <= 'z') || (c >= '0' && c <= '9') || c === '_';
    if (word) {
      if (start < 0) start = i;
      continue;
    }
    if (start >= 0 && i - start <= 64) {
      const token = l.slice(start, i);
      if (names.size < MAX_NAMES && envLike(token)) names.add(token);
    }
    start = -1;
  }
}

/** The structure of a README (KR-C1, KR-B1, KR-B2, KR-B3). */
export function readmeFacts(path: string, text: string): ReadmeFacts {
  const rst = path.toLowerCase().endsWith('.rst');
  const lines = linesOf(text, MAX_LINES).map(capped);
  const headings: ReadmeFacts['headings'] = [];
  const blocks: ReadmeFacts['blocks'] = [];
  const paragraphs: ReadmeFacts['paragraphs'] = [];
  const names = new Set<string>();
  let tree: ReadmeFacts['tree'];
  let fence: { char: string; len: number } | undefined;
  /** In a reStructuredText literal block or directive: waiting for its first line, or in it. */
  let literal: 'pending' | 'in' | undefined;
  /** That block is code (`::`, `.. code-block::`), not an image's or a note's body. */
  let literalCode = false;
  let blockFirst = false;
  let para: { line: number; chars: number; text: string } | undefined;
  const endPara = () => {
    if (para && paragraphs.length < MAX_PARAGRAPHS) paragraphs.push(para);
    para = undefined;
  };
  /** A line of text: it starts a paragraph or goes on with one; a badge or a picture ends it. */
  const prose = (line: number, raw: string, trimmed: string) => {
    let q = 0;
    while (q < trimmed.length && (trimmed[q] === '>' || trimmed[q] === ' ' || trimmed[q] === '\t')) q++;
    const visible = visibleText(q > 0 ? trimmed.slice(q) : trimmed);
    if (visible === '') {
      endPara();
      return;
    }
    if (para) para.chars += 1 + visible.length;
    else para = { line, chars: visible.length, text: excerptOf(raw) };
  };
  const heading = (line: number, raw: string) => {
    if (headings.length < MAX_HEADINGS) headings.push({ line, text: excerptOf(visibleText(raw)) });
  };
  const inBlock = (line: number, raw: string) => {
    if (blockFirst && raw.trim() !== '') {
      if (blocks.length < MAX_BLOCKS) blocks.push({ line, text: excerptOf(raw) });
      blockFirst = false;
    }
    if (!tree && (raw.includes('├──') || raw.includes('└──'))) tree = { line, text: excerptOf(raw) };
  };
  for (let i = 0; i < lines.length; i++) {
    const raw = lines[i] ?? '';
    const line = i + 1;
    const early = i < PURPOSE_LINES;
    collectNames(raw, names);
    if (fence) {
      const f = fenceOf(raw);
      if (f && f.char === fence.char && f.len >= fence.len && f.rest.trim() === '') fence = undefined;
      else inBlock(line, raw);
      continue;
    }
    if (literal) {
      const indented = raw.startsWith(' ') || raw.startsWith('\t');
      if (raw.trim() === '' || indented) {
        // A directive's options (`:linenos:`) come before its body.
        if (literal === 'pending' && indented && raw.trim().startsWith(':')) continue;
        if (indented) literal = 'in';
        if (literalCode) inBlock(line, raw);
        continue;
      }
      literal = undefined;
      blockFirst = false;
    }
    const f = fenceOf(raw);
    if (f) {
      endPara();
      fence = { char: f.char, len: f.len };
      blockFirst = true;
      continue;
    }
    const trimmed = raw.trim();
    if (trimmed === '') {
      endPara();
      continue;
    }
    if (rst && trimmed.startsWith('..')) {
      // A directive or a comment; only a code directive's body is a code block.
      endPara();
      literal = 'pending';
      literalCode = /^\.\.[ \t]{1,8}(code-block|code|sourcecode)::/.test(trimmed);
      blockFirst = literalCode;
      continue;
    }
    if (rst && trimmed.endsWith('::')) {
      // `Run it::` ends a paragraph and opens a literal block.
      if (early) prose(line, raw, trimmed);
      endPara();
      literal = 'pending';
      literalCode = true;
      blockFirst = true;
      continue;
    }
    const atx = rst ? undefined : atxHeading(raw);
    const nextLine = lines[i + 1] ?? '';
    const underlined = !isUnderline(raw, rst) && isUnderline(nextLine, rst) && fenceOf(nextLine) === undefined;
    if (atx !== undefined || htmlHeading(raw) || underlined) {
      endPara();
      heading(line, atx ?? raw);
      if (underlined) {
        i++;
        collectNames(nextLine, names);
      }
      continue;
    }
    if (isUnderline(raw, rst) || isRule(raw) || trimmed.startsWith('|')) {
      endPara();
      continue;
    }
    if (!early) {
      endPara();
      continue;
    }
    if (!para && (raw.startsWith('    ') || raw.startsWith('\t'))) continue; // an indented code block
    prose(line, raw, trimmed);
  }
  endPara();
  // A name that a secret rule matches is dropped: an access key written in capitals is no variable.
  const kept = [...names].filter((n) => redact(n).hits.length === 0).sort(byText);
  return { path, headings, blocks, paragraphs, ...(tree ? { tree } : {}), names: kept };
}

// --- The other files -----------------------------------------------------------------------------

/** The first line (1-based) whose looked-at part holds one of `needles`, or 0. */
function lineWith(lines: readonly string[], ...needles: string[]): number {
  for (let i = 0; i < lines.length; i++) {
    const l = capped(lines[i] ?? '');
    if (needles.some((n) => l.includes(n))) return i + 1;
  }
  return 0;
}

const at = (rel: string, lines: readonly string[], line: number): Place =>
  place(rel, line, excerptOf(capped(lines[line - 1] ?? '')));

function emptyConfig(): Extract<FileData, { kind: 'config' }> {
  return { kind: 'config', pins: [], coverage: [], format: [], lint: [], types: [], build: [] };
}

/** `package.json`: version pins, coverage in a script, a Prettier or ESLint section. */
function packageFacts(file: ParsedFile): FileData {
  const out = emptyConfig();
  let json: unknown;
  try {
    json = JSON.parse(file.text);
  } catch {
    return out;
  }
  if (!json || typeof json !== 'object' || Array.isArray(json)) return out;
  const pkg = json as Record<string, unknown>;
  const lines = linesOf(file.text);
  const key = (name: string): Place => {
    const line = lineWith(lines, `"${name}"`);
    return line > 0 ? at(file.rel, lines, line) : place(file.rel);
  };
  const engines = pkg.engines;
  if (engines && typeof engines === 'object' && !Array.isArray(engines) && Object.keys(engines).length > 0)
    out.pins.push(key('engines'));
  if (typeof pkg.packageManager === 'string' && pkg.packageManager.trim() !== '') out.pins.push(key('packageManager'));
  if (pkg.volta && typeof pkg.volta === 'object' && !Array.isArray(pkg.volta)) out.pins.push(key('volta'));
  if (pkg.prettier !== undefined) out.format.push({ ...key('prettier'), tool: 'prettier' });
  if (pkg.eslintConfig !== undefined) out.lint.push({ ...key('eslintConfig'), tool: 'eslint' });
  const scripts = pkg.scripts;
  if (scripts && typeof scripts === 'object' && !Array.isArray(scripts)) {
    const covered = Object.values(scripts).some(
      (s) => typeof s === 'string' && (s.includes('--coverage') || s.includes('--cov')),
    );
    if (covered) {
      const line = lineWith(lines, '--coverage', '--cov');
      out.coverage.push(line > 0 ? at(file.rel, lines, line) : place(file.rel));
    }
  }
  const jest = pkg.jest;
  if (jest && typeof jest === 'object' && !Array.isArray(jest) && 'collectCoverage' in jest)
    out.coverage.push(key('collectCoverage'));
  return out;
}

/** A TOML or INI section header's name, lower-cased: `[tool.ruff.lint]` → `tool.ruff.lint`. */
function sectionOf(trimmed: string): string | undefined {
  if (!trimmed.startsWith('[')) return undefined;
  const end = trimmed.indexOf(']');
  if (end < 0) return undefined;
  return trimmed
    .slice(trimmed.startsWith('[[') ? 2 : 1, end)
    .trim()
    .toLowerCase();
}

/** Whether `trimmed` sets `key` (`key = …`, `key: …`). */
function setsKey(trimmed: string, key: string): boolean {
  const k = trimmed.startsWith('"') ? trimmed.slice(1) : trimmed;
  if (!k.toLowerCase().startsWith(key)) return false;
  const rest = k.slice(key.length).replace(/^"?[ \t]{0,64}/, '');
  return rest.startsWith('=') || rest.startsWith(':');
}

/** `pyproject.toml`, `setup.cfg`, `tox.ini`, `pytest.ini`: tool sections, pins, coverage, build system. */
function sectionFacts(file: ParsedFile): FileData {
  const out = emptyConfig();
  const lines = linesOf(file.text);
  const pyproject = baseOf(file.rel) === 'pyproject.toml';
  let section = '';
  const seen = new Set<string>();
  const once = (what: string, push: () => void) => {
    if (seen.has(what)) return;
    seen.add(what);
    push();
  };
  for (let i = 0; i < lines.length; i++) {
    const trimmed = capped(lines[i] ?? '').trim();
    if (trimmed === '' || trimmed.startsWith('#') || trimmed.startsWith(';')) continue;
    const here = () => at(file.rel, lines, i + 1);
    const name = sectionOf(trimmed);
    if (name !== undefined) {
      section = name;
      const under = (prefix: string) => name === prefix || name.startsWith(`${prefix}.`);
      if (pyproject) {
        if (name === 'build-system') once('build', () => out.build.push(here()));
        if (under('tool.coverage')) once('coverage', () => out.coverage.push(here()));
        if (under('tool.ruff')) {
          once('ruff', () => {
            out.format.push({ ...here(), tool: 'ruff' });
            out.lint.push({ ...here(), tool: 'ruff' });
          });
        }
        if (under('tool.black')) once('black', () => out.format.push({ ...here(), tool: 'black' }));
        if (under('tool.pylint')) once('pylint', () => out.lint.push({ ...here(), tool: 'pylint' }));
        if (under('tool.mypy') || under('tool.pyright') || under('tool.basedpyright'))
          once('types', () => out.types.push(here()));
      } else {
        if (name.startsWith('coverage:')) once('coverage', () => out.coverage.push(here()));
        if (name === 'flake8') once('flake8', () => out.lint.push({ ...here(), tool: 'flake8' }));
        if (name === 'pylint' || name.startsWith('pylint.'))
          once('pylint', () => out.lint.push({ ...here(), tool: 'pylint' }));
        if (name === 'mypy' || name.startsWith('mypy-')) once('types', () => out.types.push(here()));
      }
      continue;
    }
    if (trimmed.includes('--cov')) once('coverage', () => out.coverage.push(here()));
    if (pyproject && section === 'project' && setsKey(trimmed, 'requires-python'))
      once('pin', () => out.pins.push(here()));
    if (pyproject && section === 'tool.poetry.dependencies' && setsKey(trimmed, 'python'))
      once('pin', () => out.pins.push(here()));
  }
  return out;
}

/** A requirements file: how many requirements, and the first one not pinned with `==`. */
function requirementsFacts(file: ParsedFile): FileData {
  const lines = linesOf(file.text);
  let requirements = 0;
  for (let i = 0; i < lines.length; i++) {
    const raw = capped(lines[i] ?? '');
    // A comment after a space is dropped, as `readRequirements` does, by position.
    const hash = raw.search(/\s#/);
    let l = (hash >= 0 ? raw.slice(0, hash) : raw).trim();
    if (l.endsWith('\\')) l = l.slice(0, -1).trimEnd();
    if (l === '' || l.startsWith('#') || l.startsWith('-')) continue;
    requirements++;
    if (!l.includes('==')) return { kind: 'requirements', requirements, unpinned: at(file.rel, lines, i + 1) };
  }
  return { kind: 'requirements', requirements };
}

/** A `tsconfig.json` (or `jsconfig.json`): `strict`, `checkJs` and what it extends inside the project. */
function tsconfigFacts(file: ParsedFile): FileData {
  const json = readJsonc(file.text);
  const out: Extract<FileData, { kind: 'tsconfig' }> = { kind: 'tsconfig', extends: [] };
  if (!json || typeof json !== 'object' || Array.isArray(json)) return out;
  const c = json as Record<string, unknown>;
  const opts = c.compilerOptions;
  const lines = linesOf(file.text);
  if (opts && typeof opts === 'object' && !Array.isArray(opts)) {
    const o = opts as Record<string, unknown>;
    if (typeof o.strict === 'boolean') {
      out.strict = o.strict;
      out.strictLine = lineWith(lines, '"strict"') || 1;
    }
    if (typeof o.checkJs === 'boolean') {
      out.checkJs = o.checkJs;
      out.checkJsLine = lineWith(lines, '"checkJs"') || 1;
    }
  }
  const ext = typeof c.extends === 'string' ? [c.extends] : Array.isArray(c.extends) ? c.extends : [];
  for (const e of ext.slice(0, 16)) {
    if (typeof e !== 'string' || !e.startsWith('.')) continue;
    const target = joinRel(dirOf(file.rel), e);
    if (target !== undefined && target !== '') out.extends.push(target.endsWith('.json') ? target : `${target}.json`);
  }
  return out;
}

/**
 * The root `.gitignore`, asked as git would about the folders and the file the criteria name. A
 * rule longer than 4096 characters is left out: the matcher turns a rule into one pattern, and one
 * of 256 KiB (`*a*a…`) takes seconds to build.
 */
function gitignoreFacts(file: ParsedFile): FileData {
  const text = file.text.length > MAX_IGNORE_CHARS ? file.text.slice(0, MAX_IGNORE_CHARS) : file.text;
  const ig = ignore();
  try {
    ig.add(
      linesOf(text)
        .filter((l) => l.length <= MAX_LINE)
        .join('\n'),
    );
  } catch {
    // rules the matcher refuses ignore nothing
  }
  const asks = (p: string): boolean => {
    try {
      return ig.ignores(p);
    } catch {
      return false;
    }
  };
  return {
    kind: 'gitignore',
    facts: {
      path: file.rel,
      nodeModules: asks('node_modules/x'),
      venv: asks('.venv/x') || asks('venv/x'),
      pycache: asks('__pycache__/x'),
      env: asks('.env'),
    },
  };
}

/** The tracking contract's begin marker in a root instruction file (docs/12 §6). */
export const CONTRACT_MARKER = `<!-- ${brand.cli}:begin -->`;

function agentFacts(file: ParsedFile): FileData {
  const lines = linesOf(file.text);
  const line = lineWith(lines, CONTRACT_MARKER);
  return line > 0 ? { kind: 'agent', marker: place(file.rel, line, CONTRACT_MARKER) } : { kind: 'agent' };
}

/** The first line of a test config that sets coverage up, or of a Makefile that measures it. */
function lineFacts(file: ParsedFile, ...needles: string[]): FileData {
  const out = emptyConfig();
  const lines = linesOf(file.text);
  const line = lineWith(lines, ...needles);
  if (line > 0) out.coverage.push(at(file.rel, lines, line));
  return out;
}

function factsOf(file: ParsedFile): FileData | undefined {
  const name = baseOf(file.rel);
  if (isReadme(file.rel)) return { kind: 'readme', facts: readmeFacts(file.rel, file.text) };
  if (isRootAgent(file.rel)) return agentFacts(file);
  if (file.rel === '.gitignore') return gitignoreFacts(file);
  if (name === 'package.json') return packageFacts(file);
  if (name === 'pyproject.toml' || INI_NAMES.has(name)) return sectionFacts(file);
  if (isTsconfig(name)) return tsconfigFacts(file);
  if (isRequirements(name)) return requirementsFacts(file);
  if (isTestConfig(name)) return lineFacts(file, 'coverage');
  if (isMake(name)) return lineFacts(file, '--cov', '--coverage');
  return undefined;
}

// --- Names alone ---------------------------------------------------------------------------------

const NPM_LOCKS = ['pnpm-lock.yaml', 'package-lock.json', 'npm-shrinkwrap.json', 'yarn.lock', 'bun.lockb', 'bun.lock'];
const PY_LOCKS = ['poetry.lock', 'uv.lock', 'Pipfile.lock', 'pdm.lock'];
/** Python manifests judged by KR-C2; `setup.cfg` alone is often only tool settings. */
const PY_MANIFEST = /^(pyproject\.toml|Pipfile|setup\.py|requirements[^/]*\.txt)$/;
const EXAMPLE_ENV = /^\.env\.(example|sample|template|ornek|dist|defaults)$/i;
const PIN_FILES = new Set(['.python-version', '.nvmrc', '.node-version', '.tool-versions', 'mise.toml', 'runtime.txt']);

/** Config files known by their name, with the tool and what it does. */
function toolOfName(name: string): Array<{ tool: string; does: 'format' | 'lint' | 'types' | 'coverage' }> {
  const n = name.toLowerCase();
  if (n === 'biome.json' || n === 'biome.jsonc')
    return [
      { tool: 'biome', does: 'format' },
      { tool: 'biome', does: 'lint' },
    ];
  if (n === 'ruff.toml' || n === '.ruff.toml')
    return [
      { tool: 'ruff', does: 'format' },
      { tool: 'ruff', does: 'lint' },
    ];
  if (n === '.prettierrc' || n.startsWith('.prettierrc.') || n.startsWith('prettier.config.'))
    return [{ tool: 'prettier', does: 'format' }];
  if (n === 'dprint.json' || n === '.dprint.json' || n === 'dprint.jsonc' || n === '.dprint.jsonc')
    return [{ tool: 'dprint', does: 'format' }];
  if (n === '.eslintrc' || n.startsWith('.eslintrc.') || n.startsWith('eslint.config.'))
    return [{ tool: 'eslint', does: 'lint' }];
  if (n === '.oxlintrc.json' || n === 'oxlintrc.json') return [{ tool: 'oxlint', does: 'lint' }];
  if (n === '.flake8') return [{ tool: 'flake8', does: 'lint' }];
  if (n === '.pylintrc' || n === 'pylintrc') return [{ tool: 'pylint', does: 'lint' }];
  if (n === 'mypy.ini' || n === '.mypy.ini' || n === 'pyrightconfig.json') return [{ tool: n, does: 'types' }];
  if (n === '.coveragerc' || n === '.nycrc' || n.startsWith('.nycrc.') || n === '.c8rc' || n.startsWith('.c8rc.'))
    return [{ tool: n, does: 'coverage' }];
  return [];
}

const AGENT_FILES = new Set(['claude.md', 'agents.md', 'gemini.md', '.cursorrules', '.windsurfrules']);

function isAgentFile(rel: string): boolean {
  const lower = rel.toLowerCase();
  return (
    (dirOf(rel) === '' && AGENT_FILES.has(lower)) ||
    lower === '.github/copilot-instructions.md' ||
    lower.startsWith('.cursor/rules/')
  );
}

const DECISION_DIRS = ['docs/adr/', 'docs/decisions/', 'docs/kararlar/', 'adr/', 'decisions/'];

function isHistory(rel: string): boolean {
  const lower = rel.toLowerCase();
  if (dirOf(rel) === '' && /^(changelog|history|changes)/.test(lower)) return true;
  return lower.endsWith('.md') && DECISION_DIRS.some((d) => lower.startsWith(d));
}

function isEnvFile(rel: string): boolean {
  const lower = rel.toLowerCase();
  const name = baseOf(lower);
  if (/^\.env\.(production|development)(\.local)?$/.test(name)) return true;
  if (lower.endsWith('settings/production.py') || lower.endsWith('settings/prod.py')) return true;
  if (baseOf(dirOf(lower)) === 'config' && name.startsWith('production.')) return true;
  return name === 'docker-compose.prod.yml' || name === 'docker-compose.prod.yaml';
}

function isArchitecture(rel: string): boolean {
  const lower = rel.toLowerCase();
  return lower === 'architecture.md' || (dirOf(lower) === 'docs' && /^architecture[^/]*\.md$/.test(baseOf(lower)));
}

// --- Joining ------------------------------------------------------------------------------------

function locksOf(ctx: ScanContext, data: ReadonlyMap<string, FileData>): LockFacts {
  const names = new Set(ctx.files.map((f) => f.rel));
  const has = (dir: string, name: string) => names.has(dir === '' ? name : `${dir}/${name}`);
  const lockAbove = (dir: string, locks: readonly string[]): boolean => {
    for (let d = dir; ; d = dirOf(d)) {
      if (locks.some((l) => has(d, l))) return true;
      if (d === '') return false;
    }
  };
  const npm = new Set<string>();
  const py = new Map<string, string[]>();
  for (const { rel } of ctx.files) {
    const name = baseOf(rel);
    if (name === 'package.json') npm.add(dirOf(rel));
    else if (PY_MANIFEST.test(name)) {
      // A requirements file kept in a `requirements/` folder belongs to the project above it.
      const dir = isRequirements(name) && baseOf(dirOf(rel)) === 'requirements' ? dirOf(dirOf(rel)) : dirOf(rel);
      py.set(dir, [...(py.get(dir) ?? []), rel]);
    }
  }
  const unlocked: Place[] = [];
  for (const dir of [...npm].sort(byText)) {
    if (!lockAbove(dir, NPM_LOCKS)) unlocked.push(place(dir === '' ? 'package.json' : `${dir}/package.json`));
  }
  for (const dir of [...py.keys()].sort(byText)) {
    if (lockAbove(dir, PY_LOCKS)) continue;
    const files = (py.get(dir) ?? []).sort(byText);
    const reqs = files.flatMap((rel) => {
      const d = data.get(rel);
      return d?.kind === 'requirements' ? [d] : [];
    });
    if (reqs.some((r) => r.requirements > 0 && r.unpinned === undefined)) continue;
    unlocked.push(reqs.find((r) => r.unpinned)?.unpinned ?? place(files[0] ?? ''));
  }
  unlocked.sort((a, b) => byText(a.path, b.path));
  return { judged: npm.size + py.size, unlocked: unlocked.slice(0, MAX_PLACES), unlockedTotal: unlocked.length };
}

function typesOf(ctx: ScanContext, data: ReadonlyMap<string, FileData>, pyConfig: Place[]): TypeFacts {
  const names = new Set(ctx.files.map((f) => f.rel));
  const inDir = (dir: string, name: string) => (dir === '' ? name : `${dir}/${name}`);
  const marks = new Set<string>();
  for (const { rel } of ctx.files) {
    const name = baseOf(rel);
    if (name === 'package.json' || name === 'tsconfig.json' || name === 'jsconfig.json') marks.add(dirOf(rel));
  }
  const ts = (rel: string) => {
    const d = data.get(rel);
    return d?.kind === 'tsconfig' ? d : undefined;
  };
  /** `key` as the config sets it or, when it does not, as what it extends sets it (one step). */
  const flag = (rel: string, key: 'strict' | 'checkJs'): Place | undefined => {
    const own = ts(rel);
    if (!own) return undefined;
    const line = key === 'strict' ? own.strictLine : own.checkJsLine;
    if (own[key] !== undefined) return own[key] ? place(rel, line ?? 1, `"${key}": true`) : undefined;
    for (const target of [...own.extends].reverse()) {
      const t = ts(target);
      if (t?.[key] === undefined) continue;
      const tl = key === 'strict' ? t.strictLine : t.checkJsLine;
      return t[key] ? place(target, tl ?? 1, `"${key}": true`) : undefined;
    }
    return undefined;
  };
  const checkedIn = (dir: string): Place | undefined =>
    flag(inDir(dir, 'tsconfig.json'), 'strict') ??
    flag(inDir(dir, 'tsconfig.json'), 'checkJs') ??
    flag(inDir(dir, 'jsconfig.json'), 'checkJs');
  const owners = new Map<string, string>();
  let js = false;
  let py = false;
  for (const { rel, lang } of ctx.files) {
    if (lang === 'python') py = true;
    if (lang !== 'javascript' && lang !== 'typescript') continue;
    js = true;
    let d = dirOf(rel);
    while (d !== '' && !marks.has(d)) d = dirOf(d);
    if (!owners.has(d)) owners.set(d, rel);
  }
  const checked: Place[] = [];
  const unchecked: Place[] = [];
  const root = js ? checkedIn('') : undefined;
  if (root) checked.push(root);
  else {
    for (const [dir, first] of [...owners].sort(([a], [b]) => byText(a, b))) {
      const c = checkedIn(dir);
      if (c) checked.push(c);
      else {
        const config = ['tsconfig.json', 'jsconfig.json', 'package.json']
          .map((n) => inDir(dir, n))
          .find((p) => names.has(p));
        unchecked.push(place(config ?? first));
      }
    }
  }
  const uniq = [...new Map(checked.map((p) => [`${p.path}:${p.line}`, p])).values()];
  return {
    js,
    checked: uniq.slice(0, MAX_PLACES),
    unchecked: unchecked.slice(0, MAX_PLACES),
    uncheckedTotal: unchecked.length,
    py,
    pyConfig: pyConfig.slice(0, MAX_PLACES),
  };
}

function profileOf(all: readonly Finding[], ctx: ScanContext): KrProfile {
  const data = new Map<string, FileData>();
  for (const f of all) {
    if (f.type !== 'profile' || f.key !== FILE_KEY) continue;
    const v = f.value as { rel?: unknown; data?: unknown };
    if (typeof v?.rel === 'string' && v.data && typeof v.data === 'object') data.set(v.rel, v.data as FileData);
  }
  const files = [...ctx.files].sort((a, b) => byText(a.rel, b.rel));
  const configs = [...data.entries()]
    .sort(([a], [b]) => byText(a, b))
    .flatMap(([, d]) => (d.kind === 'config' ? [d] : []));
  const pins: Place[] = [];
  const format: ToolPlace[] = [];
  const lint: ToolPlace[] = [];
  const coverage: Place[] = [];
  const types: Place[] = [];
  const examples: Place[] = [];
  const agents: Place[] = [];
  const history: Place[] = [];
  const envFiles: Place[] = [];
  const architecture: Place[] = [];
  for (const { rel } of files) {
    const name = baseOf(rel);
    if (PIN_FILES.has(name)) pins.push(place(rel));
    if (EXAMPLE_ENV.test(name)) examples.push(place(rel));
    for (const t of toolOfName(name)) {
      if (t.does === 'format') format.push({ ...place(rel), tool: t.tool });
      else if (t.does === 'lint') lint.push({ ...place(rel), tool: t.tool });
      else if (t.does === 'types') types.push(place(rel));
      else coverage.push(place(rel));
    }
    if (isAgentFile(rel)) agents.push(place(rel));
    if (isHistory(rel)) history.push(place(rel));
    if (isEnvFile(rel)) envFiles.push(place(rel));
    if (isArchitecture(rel)) architecture.push(place(rel));
  }
  for (const c of configs) {
    pins.push(...c.pins);
    format.push(...c.format);
    lint.push(...c.lint);
    coverage.push(...c.coverage);
    types.push(...c.types);
  }
  const readmes = [...data.entries()]
    .flatMap(([rel, d]) => (d.kind === 'readme' ? [{ rel, facts: d.facts }] : []))
    .sort((a, b) => readmeRank(a.rel) - readmeRank(b.rel) || byText(a.rel, b.rel));
  const gitignore = data.get('.gitignore');
  const contract = ['CLAUDE.md', 'AGENTS.md']
    .map((rel) => data.get(rel))
    .map((d) => (d?.kind === 'agent' ? d.marker : undefined))
    .find((m) => m !== undefined);
  const top = <T>(list: T[]): T[] => list.slice(0, MAX_PLACES);
  return {
    'kr.readme': readmes[0]?.facts ?? null,
    'kr.locks': locksOf(ctx, data),
    'kr.examples': top(examples),
    'kr.pins': top(pins),
    'kr.format': top(format),
    'kr.lint': top(lint),
    'kr.coverage': top(coverage),
    'kr.types': typesOf(ctx, data, types),
    'kr.gitignore': gitignore?.kind === 'gitignore' ? gitignore.facts : null,
    'kr.agents': top(agents),
    'kr.contract': contract ?? null,
    'kr.history': top(history),
    'kr.envFiles': top(envFiles),
    'kr.architecture': top(architecture),
    'kr.build': top(configs.flatMap((c) => c.build)),
  };
}

/** `README.md` before `README.rst`, `README.txt` and `README`. */
function readmeRank(rel: string): number {
  const dot = rel.lastIndexOf('.');
  const rank = dot < 0 ? -1 : ['md', 'rst', 'txt'].indexOf(rel.slice(dot + 1).toLowerCase());
  return rank < 0 ? 3 : rank;
}

export const scorecardProfile: Detector = {
  id: KR_ID,
  title: 'Scorecard inputs',
  applies: () => true,
  files: (ctx) => ctx.files.filter((f) => wanted(f.rel)).map((f) => f.rel),
  detect(file) {
    const d = factsOf(file);
    return d ? [{ type: 'profile', key: FILE_KEY, value: { rel: file.rel, data: d } }] : [];
  },
  finalize(all, ctx) {
    const profile = profileOf(all, ctx);
    return Object.entries(profile).map(([key, value]) => ({ type: 'profile', key, value }));
  },
};
