// Shared parts of the security checks (A7.3, docs/11 §3.1, decision 0025): how a finding is built,
// which files a check reads, the lines of a file read by position. Every excerpt that reaches a
// finding goes through `excerpt` (controls dropped, the secret filter, 160 characters).
import {
  type Confidence,
  type Effort,
  type Evidence,
  type FindingCore,
  fileRole,
  findingId,
  isSensitivePath,
  redactClip,
  type SecurityRule,
  type Severity,
  withoutControls,
} from '@seyir/core';
import { excerpt } from '../detectors/app/common.ts';
import type { Finding, ScanContext } from '../detectors/detector.ts';
import { LANGUAGES } from '../scan/languages.ts';
import { baseOf } from '../scan/manifests.ts';

/** Characters of one line a check looks at (the hostile-input rule). */
export const MAX_LINE = 4096;
/** What the core's secret filter writes in place of a value; a check writes the same over a secret it found. */
export const SECRET_MASK = '«gizli»';
/** Lines of one file a line scan looks at. */
export const MAX_LINES = 200_000;
/** Findings one check gives from one file. */
export const MAX_PER_FILE = 50;

/** The languages the language-bound checks read (decision 0025: Python and JS/TS only). */
export const CODE_LANGS = new Set(['python', 'javascript', 'typescript']);

/** Checks that read code and so run for Python and JS/TS only (docs/11 §3.1). */
export const LANGUAGE_BOUND: readonly SecurityRule[] = [
  'G-04',
  'G-05',
  'G-07',
  'G-08',
  'G-09',
  'G-10',
  'G-11',
  'G-12',
  'G-13',
  'G-15',
  'G-16',
  'G-17',
  'G-18',
  'G-19',
];

/** The frameworks whose endpoints D-19 traces: the endpoint checks run when one is there. */
export const WEB_FRAMEWORKS = ['fastapi', 'flask', 'django', 'express', 'hono', 'fastify', 'nestjs', 'next'];
export const hasWeb = (ctx: ScanContext): boolean =>
  ctx.stacks.some((s) => s.kind === 'framework' && WEB_FRAMEWORKS.includes(s.name));

export const isCodeLang = (lang: string): boolean => CODE_LANGS.has(lang);
export const codeFiles = (ctx: ScanContext): string[] =>
  ctx.files.filter((f) => CODE_LANGS.has(f.lang) && !isSensitivePath(f.rel)).map((f) => f.rel);

const TEST_PARTS = new Set([
  'test',
  'tests',
  '__tests__',
  'spec',
  'specs',
  'fixture',
  'fixtures',
  '__fixtures__',
  'example',
  'examples',
  'sample',
  'samples',
  'mock',
  'mocks',
  '__mocks__',
  'demo',
  'demos',
  'testdata',
  'e2e',
]);

const DOC_PARTS = new Set(['doc', 'docs', 'documentation']);

/** A file under a documentation folder: what it shows is an example of use (G-01). */
export const isDocsPath = (rel: string): boolean =>
  rel
    .toLowerCase()
    .split('/')
    .slice(0, -1)
    .some((p) => DOC_PARTS.has(p));

/** A test, an example or a fixture: a finding there is `unsure` (decision 0025). */
export function isTestPath(rel: string): boolean {
  if (fileRole(rel) === 'test') return true;
  const parts = rel.toLowerCase().split('/');
  if (parts.slice(0, -1).some((p) => TEST_PARTS.has(p))) return true;
  const name = parts.at(-1) ?? '';
  return ['.example.', '.sample.', '.test.', '.spec.', '.fixture.', '.mock.'].some((w) => name.includes(w));
}

/** Lock files: their hashes are not secrets, and nobody writes code there. */
const LOCKS = new Set([
  'package-lock.json',
  'npm-shrinkwrap.json',
  'yarn.lock',
  'pnpm-lock.yaml',
  'bun.lock',
  'poetry.lock',
  'pdm.lock',
  'uv.lock',
  'pipfile.lock',
  'cargo.lock',
  'composer.lock',
  'gemfile.lock',
  'go.sum',
]);
export const isLock = (rel: string): boolean => LOCKS.has(baseOf(rel).toLowerCase());

/** The code languages the map counts but does not read (docs/10 §10), schema languages left out. */
export function unreadLanguages(ctx: ScanContext): Map<string, number> {
  const out = new Map<string, number>();
  for (const f of ctx.files) {
    const info = LANGUAGES[f.lang];
    if (!info?.code || info.support === 'full' || f.lang === 'sql' || f.lang === 'prisma') continue;
    out.set(f.lang, (out.get(f.lang) ?? 0) + 1);
  }
  return out;
}

/** One line of a file: its number and its first `MAX_LINE` characters. */
export interface Line {
  n: number;
  text: string;
}

/** Each line of `text` in order, read by position; stops after `MAX_LINES`. */
export function* linesOf(text: string): Generator<Line> {
  let start = 0;
  for (let n = 1; n <= MAX_LINES && start <= text.length; n++) {
    const nl = text.indexOf('\n', start);
    const end = nl < 0 ? text.length : nl;
    let line = text.slice(start, Math.min(end, start + MAX_LINE));
    if (line.endsWith('\r')) line = line.slice(0, -1);
    yield { n, text: line };
    if (nl < 0) return;
    start = nl + 1;
  }
}

/** Line `n` of `text` (1-based), cut to `MAX_LINE`; `''` past the end. */
export function lineAt(text: string, n: number): string {
  let start = 0;
  for (let i = 1; i < n; i++) {
    const nl = text.indexOf('\n', start);
    if (nl < 0) return '';
    start = nl + 1;
  }
  const nl = text.indexOf('\n', start);
  const line = text.slice(start, Math.min(nl < 0 ? text.length : nl, start + MAX_LINE));
  return line.endsWith('\r') ? line.slice(0, -1) : line;
}

/** Where a written-out secret stands: its 1-based line and 0-based columns; `to` past the line's end for a value that goes on. */
export interface SecretSpan {
  line: number;
  from: number;
  to: number;
}

/** Spans of one line looked at; a hit carries one or two. */
const MAX_SPANS = 16;

/**
 * `text`, line `line` of its file, with every secret span on that line written over with the mask:
 * what the core's filter would not know to hide (a positional argument, PyJWT's `key=`) never reaches
 * the excerpt. Spans that touch are joined first, then written from the right.
 */
export function maskSpans(text: string, line: number, spans: readonly SecretSpan[]): string {
  const mine = spans
    .slice(0, MAX_SPANS)
    .filter((s) => s.line === line && s.from >= 0 && s.from < text.length && s.to > s.from)
    .sort((a, b) => a.from - b.from);
  const joined: Array<{ from: number; to: number }> = [];
  for (const s of mine) {
    const to = Math.min(s.to, text.length);
    const last = joined.at(-1);
    if (last && s.from <= last.to) last.to = Math.max(last.to, to);
    else joined.push({ from: s.from, to });
  }
  let out = text;
  for (let i = joined.length - 1; i >= 0; i--) {
    const j = joined[i];
    if (j) out = `${out.slice(0, j.from)}${SECRET_MASK}${out.slice(j.to)}`;
  }
  return out;
}

/** A place in a file with its line's text made into an excerpt. */
export const evidenceAt = (path: string, line: number, text: string): Evidence => ({
  path,
  line,
  excerpt: excerpt(text),
});

export interface IssueInput {
  rule: SecurityRule;
  kind: 'risk' | 'safeguard';
  severity?: Severity;
  confidence: Confidence;
  evidence: Evidence[];
  nodes?: string[];
  params?: Record<string, string | number>;
  effort?: Effort;
  /** The id's place: the first evidence unless given; a string is a key used as it is. */
  at?: { path: string; excerpt: string } | string;
  occurrence?: number;
}

/** A finding of one rule in the shape build.ts gathers: catalog keys, its id from `findingId`. */
export function issue(i: IssueInput): Finding {
  const first = i.evidence[0];
  const at = i.at ?? (first ? { path: first.path, excerpt: first.excerpt } : 'project');
  const core: FindingCore = {
    id: findingId(i.rule, at, i.occurrence ?? 0),
    rule: i.rule,
    kind: i.kind,
    severity: i.kind === 'safeguard' ? 'info' : (i.severity ?? 'medium'),
    confidence: i.confidence,
    title: `finding.${i.rule}.${i.kind}.title`,
    why: `finding.${i.rule}.${i.kind}.why`,
    evidence: i.evidence.slice(0, 10),
    nodes: (i.nodes ?? []).slice(0, 50),
  };
  if (i.params) {
    // Each value filtered as an excerpt is: controls dropped, secrets hidden, 120 characters (decision 0025).
    const params: Record<string, string | number> = {};
    for (const [k, v] of Object.entries(i.params).slice(0, 8))
      params[k] = typeof v === 'string' ? redactClip(withoutControls(v), 120) : v;
    core.params = params;
  }
  if (i.kind === 'risk') core.fix = { taskTemplate: `finding.${i.rule}.task`, effort: i.effort ?? 'small' };
  return { type: 'issue', issue: core };
}

/** Occurrence numbers for findings whose id place repeats in one file (`findingId`'s third part). */
export function occurrences(): (path: string, excerpt: string) => number {
  const seen = new Map<string, number>();
  return (path, ex) => {
    const key = `${path}\u0000${ex.replace(/\s+/g, ' ').trim()}`;
    const n = seen.get(key) ?? 0;
    seen.set(key, n + 1);
    return n;
  };
}
