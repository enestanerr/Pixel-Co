// The words of a report (docs/15 §5, decision 0031 item 16): every text it shows is one line without
// control, direction or invisible characters, filtered for secrets again; in the simple voice a word
// that names a path and a code span are left out. Times are the reader's local ones, worked out from
// an offset the caller gives (core has no clock and no time zone).
import type { Lang } from '../i18n/index.ts';
import { agentWords } from '../narrator/narrate.ts';
import { baseName } from '../narrator/roles.ts';
import { dayOf } from '../usage/usage.ts';

/** Characters one text of a report keeps; longer ones are clipped. */
export const REPORT_TEXT_MAX = 2000;

/** What the simple voice shows in place of a path or a command. */
export const MASK = '…';

/** Every text a report shows: one line, no control or invisible characters, secrets hidden, clipped. */
export function clean(text: string, max = REPORT_TEXT_MAX): string {
  return agentWords(text, max);
}

/** A word that names a path: a slash or a backslash in it, or the home folder's `~`. */
const isPathWord = (w: string): boolean => w.includes('/') || w.includes('\\') || w.startsWith('~');

/**
 * Words of the agent, the person or the project in the simple voice: code spans (between backticks) and
 * words that name a path become `…`; an unclosed span hides the rest. Secrets are hidden first.
 */
export function plainWords(text: string): string {
  let out = '';
  let code = false;
  for (const ch of clean(text)) {
    if (ch === '`') {
      if (!code) out += MASK;
      code = !code;
      continue;
    }
    if (!code) out += ch;
  }
  return out
    .split(' ')
    .map((w) => (isPathWord(w) ? MASK : w))
    .join(' ')
    .trim();
}

/** Free text in the voice asked for: as it is (cleaned) for the expert, its plain words otherwise. */
export function voiced(text: string, expert: boolean): string {
  return expert ? clean(text) : plainWords(text);
}

/** A path the simple voice may name: its last segment only, and only when it is a file name. */
export function fileName(path: string): string {
  return plainWords(baseName(path));
}

const pad = (n: number): string => String(n).padStart(2, '0');
const DAY_MS = 86_400_000;

/** `15:04` at the offset (minutes east of UTC). */
export function localClock(ts: number, offsetMinutes: number): string {
  const ms = (((ts + offsetMinutes * 60_000) % DAY_MS) + DAY_MS) % DAY_MS;
  const minutes = Math.floor(ms / 60_000);
  return `${pad(Math.floor(minutes / 60))}:${pad(minutes % 60)}`;
}

/** `2026-11-20 15:04` at the offset. */
export function localStamp(ts: number, offsetMinutes: number): string {
  return `${dayOf(ts, offsetMinutes)} ${localClock(ts, offsetMinutes)}`;
}

/** `UTC+03:00`, `UTC-05:30`. */
export function zoneName(offsetMinutes: number): string {
  const sign = offsetMinutes < 0 ? '-' : '+';
  const m = Math.abs(Math.round(offsetMinutes));
  return `UTC${sign}${pad(Math.floor(m / 60))}:${pad(m % 60)}`;
}

const locale = (lang: Lang): string => (lang === 'tr' ? 'tr-TR' : 'en-US');

/** A whole number with the reader's grouping: `8.510`, `8,510`. */
export function wholeNumber(n: number, lang: Lang): string {
  return new Intl.NumberFormat(locale(lang), { maximumFractionDigits: 0 }).format(Math.round(n));
}

/** The first letter in upper case, by the reader's language (`i` → `İ` in Turkish). */
export function capitalize(text: string, lang: Lang): string {
  const first = text.charAt(0);
  return first === '' ? text : `${first.toLocaleUpperCase(locale(lang))}${text.slice(1)}`;
}

const ASCII: Readonly<Record<string, string>> = { ç: 'c', ğ: 'g', ı: 'i', ö: 'o', ş: 's', ü: 'u', â: 'a', î: 'i' };

/** A file name part: lower-case ASCII letters, digits and single dashes, at most `max`. */
export function slug(text: string, max = 40): string {
  let s = '';
  for (const ch of text.toLowerCase()) s += ASCII[ch] ?? ch;
  s = s.replace(/[^a-z0-9]+/g, '-');
  if (s.startsWith('-')) s = s.slice(1);
  if (s.length > max) s = s.slice(0, max);
  while (s.endsWith('-')) s = s.slice(0, -1);
  return s;
}

/** A path shown from the session's folder when it lies inside it (either slash, drive letters in any case). */
export function relativePath(path: string, cwd: string | undefined): string {
  if (!cwd) return path;
  const norm = (p: string) => p.replaceAll('\\', '/');
  const p = norm(path);
  let base = norm(cwd);
  while (base.length > 1 && base.endsWith('/')) base = base.slice(0, -1);
  const fold = /^[A-Za-z]:\//.test(base);
  const head = p.slice(0, base.length);
  const same = fold ? head.toLowerCase() === base.toLowerCase() : head === base;
  return same && p.charAt(base.length) === '/' ? p.slice(base.length + 1) : path;
}
