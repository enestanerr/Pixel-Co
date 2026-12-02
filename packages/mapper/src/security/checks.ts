// The per-file checks that read code (docs/11 §3.1): G-05 SQL built from values, G-07 a secret's name
// with a client prefix, G-08 CORS open to every site, G-09 the debugger on, G-10 code or commands
// run from values, G-11 HTML written from values, G-13 token signing secrets, G-18 certificates not
// checked and cookies without their flags, G-19 the model layer. Each takes its part of the shared
// walk (`code-scan.ts`); G-07 and G-11 also read Vue, Svelte, Astro and template files as text,
// and G-07 the names of `.env` files. Safeguards count once per file.
import type { Effort, SecurityRule } from '@seyir/core';
import { excerpt, Lines } from '../detectors/app/common.ts';
import type { Detector, Finding, ParsedFile, ScanContext } from '../detectors/detector.ts';
import { type CodeHit, clientSecret, codeScan } from './code-scan.ts';
import {
  CODE_LANGS,
  codeFiles,
  isCodeLang,
  issue,
  isTestPath,
  linesOf,
  MAX_PER_FILE,
  maskSpans,
  occurrences,
} from './common.ts';

/** The work a fix takes, by rule. */
export const EFFORT: Readonly<Partial<Record<SecurityRule, Effort>>> = {
  'G-05': 'medium',
  'G-07': 'small',
  'G-08': 'small',
  'G-09': 'small',
  'G-10': 'medium',
  'G-11': 'small',
  'G-13': 'small',
  'G-18': 'small',
  'G-19': 'medium',
};

const hasCode = (ctx: ScanContext): boolean => ctx.files.some((f) => CODE_LANGS.has(f.lang));

/** Findings from a file's hits of one rule: each risk where it is, the first safeguard of the file. */
export function findingsOf(file: ParsedFile, rule: SecurityRule, hits: readonly CodeHit[]): Finding[] {
  const mine = hits.filter((h) => h.rule === rule);
  if (mine.length === 0) return [];
  const lines = new Lines(file.text);
  const test = isTestPath(file.rel);
  const occ = occurrences();
  const out: Finding[] = [];
  let guarded = false;
  for (const h of [...mine].sort((a, b) => a.line - b.line)) {
    if (h.kind === 'safeguard') {
      if (guarded) continue;
      guarded = true;
    }
    // A written-out secret is masked where it stands before the line is filtered and clipped: the
    // core's filter does not know a positional argument (`jwt.encode(p, "…")`) or PyJWT's `key="…"`.
    const ev = h.secret
      ? { path: file.rel, line: h.line, excerpt: excerpt(maskSpans(lines.at(h.line), h.line, h.secret)) }
      : lines.evidence(file.rel, h.line);
    const confidence = h.kind === 'safeguard' ? 'certain' : test ? 'unsure' : (h.confidence ?? 'likely');
    out.push(
      issue({
        rule,
        kind: h.kind,
        ...(h.severity ? { severity: h.severity } : {}),
        confidence,
        evidence: [ev],
        effort: EFFORT[rule] ?? 'small',
        occurrence: occ(ev.path, ev.excerpt),
      }),
    );
  }
  return out;
}

const codeHits = (file: ParsedFile): CodeHit[] => (isCodeLang(file.lang) && file.root ? codeScan(file).hits : []);

/** A check that reads only the shared walk of code files. */
function codeCheck(rule: SecurityRule, title: string): Detector {
  return {
    id: rule,
    title,
    applies: hasCode,
    files: codeFiles,
    detect: (file) => findingsOf(file, rule, codeHits(file)),
  };
}

// --- G-07: also Vue, Svelte, Astro and HTML text, and the names of `.env` files -----------------

const TEXT_ENV = new Set(['vue', 'svelte', 'astro', 'html']);
const ENV_OBJECTS = ['import.meta.env.', 'process.env.'];

const isNameChar = (c: number): boolean =>
  (c >= 48 && c <= 57) || (c >= 65 && c <= 90) || (c >= 97 && c <= 122) || c === 95;

/** The variable names read on a line as `import.meta.env.X` or `process.env.X`, by position. */
export function envNamesOn(line: string): string[] {
  const out: string[] = [];
  for (const obj of ENV_OBJECTS) {
    let from = 0;
    for (let i = 0; i < 64; i++) {
      const at = line.indexOf(obj, from);
      if (at < 0) break;
      let end = at + obj.length;
      while (end < line.length && end - at < 200 && isNameChar(line.charCodeAt(end))) end++;
      if (end > at + obj.length) out.push(line.slice(at + obj.length, end));
      from = end;
    }
  }
  return out;
}

const clientSecrets: Detector = {
  id: 'G-07',
  title: 'Secrets sent to the browser',
  applies: (ctx) => ctx.files.some((f) => CODE_LANGS.has(f.lang) || TEXT_ENV.has(f.lang) || f.lang === 'env'),
  files: (ctx) =>
    ctx.files.filter((f) => CODE_LANGS.has(f.lang) || TEXT_ENV.has(f.lang) || f.lang === 'env').map((f) => f.rel),
  detect(file) {
    if (file.lang === 'env') {
      // Names only: what follows `=` never reached this detector.
      const occ = occurrences();
      const out: Finding[] = [];
      for (const n of (file.names ?? []).slice(0, 500)) {
        if (!clientSecret(n.name) || out.length >= MAX_PER_FILE) continue;
        const ev = { path: file.rel, line: n.line, excerpt: excerpt(n.name) };
        out.push(
          issue({
            rule: 'G-07',
            kind: 'risk',
            severity: 'critical',
            confidence: 'likely',
            evidence: [ev],
            effort: 'small',
            occurrence: occ(ev.path, ev.excerpt),
          }),
        );
      }
      return out;
    }
    if (TEXT_ENV.has(file.lang)) {
      const hits: CodeHit[] = [];
      for (const { n, text } of linesOf(file.text)) {
        if (hits.length >= MAX_PER_FILE) break;
        if (envNamesOn(text).some(clientSecret))
          hits.push({ rule: 'G-07', kind: 'risk', line: n, severity: 'critical', confidence: 'likely' });
      }
      return findingsOf(file, 'G-07', hits);
    }
    return findingsOf(file, 'G-07', codeHits(file));
  },
};

// --- G-11: also templates ------------------------------------------------------------------------

const TEMPLATE_ENDS = [
  '.ejs',
  '.hbs',
  '.handlebars',
  '.jinja',
  '.jinja2',
  '.j2',
  '.njk',
  '.twig',
  '.liquid',
  '.mustache',
];
const isTemplate = (f: { rel: string; lang: string }): boolean =>
  f.lang === 'html' ||
  f.lang === 'vue' ||
  f.lang === 'svelte' ||
  TEMPLATE_ENDS.some((e) => f.rel.toLowerCase().endsWith(e));

/** Template markers that write a value as HTML without escaping it. */
const RAW_MARKERS = ['v-html=', '{@html', '<%-', '{{{', '[innerhtml]=', 'autoescape false', 'autoescape off'];

/** `|safe` or `| safe` followed by the end of the word: Jinja's and Django's "do not escape". */
function safeFilter(low: string): boolean {
  let from = 0;
  for (let i = 0; i < 64; i++) {
    const bar = low.indexOf('|', from);
    if (bar < 0) return false;
    let j = bar + 1;
    while (j < low.length && j - bar < 16 && low.charCodeAt(j) === 32) j++;
    if (low.startsWith('safe', j) && !isNameChar(low.charCodeAt(j + 4))) return true;
    from = bar + 1;
  }
  return false;
}

/** Whether one line of a template writes a value unescaped. */
export const rawHtmlOn = (line: string): boolean => {
  const low = line.toLowerCase();
  return RAW_MARKERS.some((m) => low.includes(m)) || safeFilter(low);
};

const unsafeHtml: Detector = {
  id: 'G-11',
  title: 'HTML written from values',
  applies: (ctx) => ctx.files.some((f) => CODE_LANGS.has(f.lang) || isTemplate(f)),
  files: (ctx) => ctx.files.filter((f) => CODE_LANGS.has(f.lang) || isTemplate(f)).map((f) => f.rel),
  detect(file) {
    if (isCodeLang(file.lang)) return findingsOf(file, 'G-11', codeHits(file));
    const hits: CodeHit[] = [];
    for (const { n, text } of linesOf(file.text)) {
      if (hits.length >= MAX_PER_FILE) break;
      if (rawHtmlOn(text)) hits.push({ rule: 'G-11', kind: 'risk', line: n, severity: 'medium', confidence: 'likely' });
    }
    return findingsOf(file, 'G-11', hits);
  },
};

export const CODE_CHECKS: readonly Detector[] = [
  codeCheck('G-05', 'SQL built from values'),
  clientSecrets,
  codeCheck('G-08', 'CORS open to every site'),
  codeCheck('G-09', 'Debug mode'),
  codeCheck('G-10', 'Code or commands run from values'),
  unsafeHtml,
  codeCheck('G-13', 'Token signing secret'),
  codeCheck('G-18', 'Certificates and cookies'),
  codeCheck('G-19', 'The model layer'),
];
