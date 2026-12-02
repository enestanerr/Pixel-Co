// G-01 · A secret written in a source file (docs/11 §3.1, decision 0025). The core's secret filter
// (`redact`) runs on each line that could hold one; every rule it hits there is a finding. A rule
// with a fixed prefix (`sk-ant-…`, `ghp_…`) is `certain`; a written-out default of an environment
// read (`env-default`) is `likely`; a rule that hides a value by its name (`password = "…"`) counts
// only when the value is a written-out literal that does not read like a placeholder, a number or a
// read from elsewhere (`max_tokens=1024`, `apiKey: process.env.X` are settings, not secrets; the
// filter still masks them), and is `likely`. Prose, markup and data files (Markdown, HTML, `.tf`,
// `.properties`, …) are read for the fixed-prefix rules only. In tests, examples, fixtures and
// documentation a finding is `unsure`. The excerpt is the filtered line. The same detector's
// `finalize` also tells the lens which language-bound checks could not look at the project's other
// languages (`security.notChecked`).
import { isSensitivePath, type NotChecked, redact } from '@seyir/core';
import { Lines } from '../detectors/app/common.ts';
import type { Detector, Finding, ParsedFile } from '../detectors/detector.ts';
import { isBinaryByName } from '../scan/languages.ts';
import { codeScan } from './code-scan.ts';
import {
  isCodeLang,
  isDocsPath,
  isLock,
  issue,
  isTestPath,
  LANGUAGE_BOUND,
  linesOf,
  MAX_PER_FILE,
  occurrences,
  SECRET_MASK,
  unreadLanguages,
} from './common.ts';

/** The filter's rules that need a fixed prefix: a hit is a real key's shape. */
const CERTAIN = new Set([
  'anthropic-key',
  'openai-key',
  'github-token',
  'aws-access-key',
  'google-api-key',
  'slack-token',
  'slack-app-token',
  'stripe-key',
  'npm-token',
  'gitlab-token',
  'huggingface-token',
  'sendgrid-key',
  'google-oauth-token',
  'digitalocean-token',
  'shopify-token',
  'jwt',
  'private-key',
  'pgp-private-key',
  'putty-key',
]);

/** Pieces a line holds before the filter can hit it; a line with none is not filtered. */
const TRIGGERS = [
  'sk-',
  'gh',
  'github_pat_',
  'akia',
  'asia',
  'aiza',
  'xox',
  'xapp-',
  'sk_',
  'rk_',
  'npm_',
  'glpat-',
  'hf_',
  'sg.',
  'ya29.',
  '_v1_',
  'shp',
  'eyj',
  '-----begin',
  'putty-user-key',
  'bearer',
  'basic',
  '://',
  'secret',
  'token',
  'pass',
  'pwd',
  'key',
  'credential',
  'mysql',
  'curl',
  'config',
  'login',
];

/** Pieces of a key with a fixed prefix: a line with none of them cannot hold one. */
const CERTAIN_TRIGGERS = [
  'sk-',
  'gh',
  'github_pat_',
  'akia',
  'asia',
  'aiza',
  'xox',
  'xapp-',
  'sk_',
  'rk_',
  'npm_',
  'glpat-',
  'hf_',
  'sg.',
  'ya29.',
  '_v1_',
  'shp',
  'eyj',
  '-----begin',
  'putty-user-key',
];

/**
 * Prose, markup and data files: a name-based rule would mostly hit an example there, so only the
 * rules with a fixed prefix (`AKIA…`, `sk-ant-…`, `ghp_…`) run on them. `.env` files are not here:
 * their values never reach a detector.
 */
const PROSE_LANGS = new Set(['markdown', 'html', 'css', 'csv', 'text', 'other']);

/**
 * Words a value written to be replaced is, or starts with before a separator (`your-api-key`,
 * `example_token`, `changeme`). A word inside a value says nothing: `supersecret123` and
 * `contest-2024` are values.
 */
const PLACEHOLDER = [
  'your',
  'example',
  'placeholder',
  'changeme',
  'change_me',
  'change-me',
  'dummy',
  'sample',
  'replace',
  'todo',
  'fixme',
  'insert',
  'redacted',
  'fake',
  'test',
  'gizli',
];
/** Words that are a placeholder only as the whole value: they name what goes there (`"password"`). */
const PLACEHOLDER_WHOLE = new Set(['secret', 'password', 'token', 'here']);
/** Marks of a value left out or hidden, wherever they stand: `sk-...`, `abc…`, `***`. */
const ELISIONS = ['***', '...', '…'];
/** What may follow a placeholder word at the start of a value. */
const SEPARATORS = '-_. :/';

/** Whether a value, in lower case, is one written to be replaced: whole, by its start, or cut short. */
export function isPlaceholder(low: string): boolean {
  if (ELISIONS.some((e) => low.includes(e))) return true;
  if (low.startsWith('xxx') || PLACEHOLDER_WHOLE.has(low)) return true;
  return PLACEHOLDER.some(
    (w) => low.startsWith(w) && (low.length === w.length || SEPARATORS.includes(low.charAt(w.length))),
  );
}
const TYPE_WORDS = new Set([
  'string',
  'str',
  'number',
  'int',
  'bool',
  'boolean',
  'bytes',
  'none',
  'null',
  'undefined',
  'true',
  'false',
  'optional',
  'any',
  'postgres',
  'root',
  'admin',
  'user',
]);

const QUOTES = new Set(['"', "'", '`']);

const MASK = SECRET_MASK;

/** One value the filter took out: its text, quotes dropped, and whether it was written in quotes. */
interface Hidden {
  value: string;
  quoted: boolean;
}

const isBlank = (c: string): boolean => c === ' ' || c === '\t';

/**
 * Where `piece` ends when read in `line` from `from`, blanks in the line that the filter dropped
 * (`password = x` becomes `password=«gizli»`) skipped; -1 when it is not there.
 */
function readAcross(line: string, from: number, piece: string): number {
  let j = from;
  for (let i = 0; i < piece.length; ) {
    if (j < line.length && line.charAt(j) === piece.charAt(i)) {
      i++;
      j++;
    } else if (j < line.length && isBlank(line.charAt(j))) j++;
    else if (isBlank(piece.charAt(i))) i++;
    else return -1;
  }
  return j;
}

/** The start of the text after a value: up to 16 characters of it, blanks before it left out, before any `=`, `:` or blank. */
function headOf(piece: string): string {
  let s = 0;
  while (s < piece.length && s < 64 && isBlank(piece.charAt(s))) s++;
  let n = s;
  while (n < piece.length && n - s < 16 && !'=: \t'.includes(piece.charAt(n))) n++;
  return piece.slice(s, n);
}

/**
 * The values the filter took out of a line, one per mask: the filtered text is the line with each
 * value turned into the mask (and blanks around `=` dropped), so each piece between two masks is
 * read again in the line, and what stands after it there, up to its closing quote or the start of
 * the next piece, is the value. At most 16 masks are looked at.
 */
export function hiddenValues(before: string, after: string): Hidden[] {
  const parts = after.split(MASK, 17);
  const out: Hidden[] = [];
  let pos = 0;
  for (let i = 0; i + 1 < parts.length; i++) {
    let start = readAcross(before, pos, parts[i] ?? '');
    if (start < 0) return out;
    while (start < before.length && isBlank(before.charAt(start))) start++;
    const q = before.charAt(start);
    const next = parts[i + 1] ?? '';
    let end: number;
    let value: string;
    let quoted: boolean;
    if (QUOTES.has(q) && !(parts[i] ?? '').endsWith(q)) {
      const close = before.indexOf(q, start + 1);
      end = close < 0 ? before.length : close + 1;
      value = before.slice(start + 1, close < 0 ? before.length : close);
      quoted = true;
    } else {
      const head = headOf(next);
      const at = head === '' ? -1 : before.indexOf(head, start);
      end = i + 2 === parts.length && next === '' ? before.length : at < 0 ? before.length : at;
      while (end > start && isBlank(before.charAt(end - 1))) end--;
      value = before.slice(start, end);
      const left = before.charAt(start - 1);
      quoted = QUOTES.has(left) && before.charAt(end) === left;
    }
    out.push({ value, quoted });
    pos = end;
  }
  return out;
}

const SWITCHES = new Set(['true', 'false', 'none', 'null', 'undefined', 'yes', 'no', 'on', 'off']);

/** `"1024"`, `"0.5"`, `"3600"`, `"false"`: a setting's number or switch, not a secret. */
function isSetting(raw: string): boolean {
  const v = raw.trim();
  if (v === '' || SWITCHES.has(v.toLowerCase())) return true;
  for (let i = 0; i < v.length; i++) {
    const c = v.charCodeAt(i);
    if (!((c >= 48 && c <= 57) || c === 46 || c === 95 || c === 45)) return false;
  }
  return true;
}

/**
 * Whether a value a name-based rule hid reads like a real secret: written out in quotes (or in a
 * connection string), long enough, one word, no template, no placeholder word and not a number. A
 * value read from somewhere (`apiKey: process.env.X`, `max_tokens=1024`) is not written in quotes
 * and so is a setting: the filter may still mask it, but it is not a G-01 finding.
 */
export function looksSecret(raw: string, quoted: boolean, quotedOnly: boolean): boolean {
  const v = raw.trim();
  if (!quoted && quotedOnly) return false;
  if (v.length < 6 || v.length > 512) return false;
  for (let i = 0; i < v.length; i++) {
    const c = v.charCodeAt(i);
    if (c <= 32) return false;
  }
  const low = v.toLowerCase();
  if (isPlaceholder(low) || TYPE_WORDS.has(low)) return false;
  if (isSetting(v)) return false;
  if ('<{$%(['.includes(v.charAt(0)) || v.includes('${') || v.includes('{{')) return false;
  if (v.startsWith('/') || v.startsWith('./') || v.startsWith('http')) return false;
  // `API_KEY`, `MY_SECRET_NAME`: the name of a variable, not its value.
  let caps = true;
  for (let i = 0; i < v.length && caps; i++) {
    const c = v.charCodeAt(i);
    caps = (c >= 65 && c <= 90) || (c >= 48 && c <= 57) || c === 95;
  }
  if (caps) return false;
  return !(v.length > 1 && [...v].every((c) => c === v.charAt(0)));
}

/** Rules that hide a value written without quotes on purpose: a connection string, a header. */
const UNQUOTED = new Set(['url-credentials', 'url-token', 'bearer']);

/** What the filter finds on one line, and how sure it is; undefined when it finds nothing to count. */
export function secretOnLine(line: string): 'certain' | 'likely' | undefined {
  const low = line.toLowerCase();
  if (!TRIGGERS.some((t) => low.includes(t))) return undefined;
  const r = redact(line);
  if (r.hits.length === 0) return undefined;
  if (r.hits.some((h) => CERTAIN.has(h))) return 'certain';
  // `os.environ.get("SECRET_KEY", "dev")`: the filter hits only a written-out default, and that
  // default is the secret the app runs with whenever the variable is missing, however short. A
  // number or a switch as the default (`os.getenv("TOKEN_TTL", "3600")`) is a setting.
  const fallback = r.hits.includes('env-default');
  const quotedOnly = !r.hits.some((h) => UNQUOTED.has(h));
  for (const { value, quoted } of hiddenValues(line, r.text)) {
    if (value.includes('«')) continue;
    if (fallback && quoted && !isSetting(value)) return 'likely';
    if (looksSecret(value, quoted, quotedOnly)) return 'likely';
  }
  return undefined;
}

/** A key with a fixed prefix on one line (`AKIA…`, `ghp_…`): what the prose files are read for. */
export function certainOnLine(line: string): boolean {
  const low = line.toLowerCase();
  if (!CERTAIN_TRIGGERS.some((t) => low.includes(t))) return false;
  return redact(line).hits.some((h) => CERTAIN.has(h));
}

/**
 * Every text file the map holds but a key file, a lock (its hashes are not secrets), a minified
 * bundle and a `.env` file (its values never reach a detector).
 */
const scanned = (f: { rel: string; lang: string }): boolean =>
  f.lang !== 'env' && !isSensitivePath(f.rel) && !isBinaryByName(f.rel) && !isLock(f.rel) && !f.rel.includes('.min.');

function detectSecrets(file: ParsedFile): Finding[] {
  if (file.text === '') return [];
  const prose = PROSE_LANGS.has(file.lang);
  // A line G-13 counts as a signing secret is G-13's (decision 0025: one line, one finding).
  const taken = new Set(
    isCodeLang(file.lang) && file.root
      ? codeScan(file)
          .hits.filter((h) => h.rule === 'G-13' && h.kind === 'risk')
          .map((h) => h.line)
      : [],
  );
  const lines = new Lines(file.text);
  // Tests, examples, fixtures and documentation show keys more often than they leak them (decision 0025).
  const test = isTestPath(file.rel) || isDocsPath(file.rel);
  const occ = occurrences();
  const out: Finding[] = [];
  for (const { n, text } of linesOf(file.text)) {
    if (out.length >= MAX_PER_FILE) break;
    if (taken.has(n)) continue;
    const sure = prose ? (certainOnLine(text) ? 'certain' : undefined) : secretOnLine(text);
    if (!sure) continue;
    const ev = lines.evidence(file.rel, n);
    out.push(
      issue({
        rule: 'G-01',
        kind: 'risk',
        severity: 'critical',
        confidence: test ? 'unsure' : sure,
        evidence: [ev],
        effort: 'small',
        occurrence: occ(ev.path, ev.excerpt),
      }),
    );
  }
  return out;
}

/** The language-bound checks that could not read the project's other code languages (decision 0025). */
function notChecked(langs: ReadonlyMap<string, number>): NotChecked[] {
  const out: NotChecked[] = [];
  // Vue, Svelte and Astro files are read as text for G-07 and G-11.
  const textRead = new Set(['vue', 'svelte', 'astro']);
  for (const rule of LANGUAGE_BOUND) {
    for (const [lang, count] of [...langs].sort((a, b) => (a[0] < b[0] ? -1 : 1))) {
      if (textRead.has(lang) && (rule === 'G-07' || rule === 'G-11')) continue;
      out.push({ rule, why: 'language', lang, count });
    }
  }
  return out;
}

export const secretsInCode: Detector = {
  id: 'G-01',
  title: 'Secrets written in source files',
  applies: () => true,
  files: (ctx) => ctx.files.filter(scanned).map((f) => f.rel),
  detect: (file) => detectSecrets(file),
  finalize(all, ctx) {
    const out: Finding[] = all.filter((f) => f.type === 'issue');
    out.push({ type: 'profile', key: 'security.notChecked', value: notChecked(unreadLanguages(ctx)) });
    return out;
  },
};
