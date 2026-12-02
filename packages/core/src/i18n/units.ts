// Durations, large counts and amounts in the reader's language (docs/07 §6, docs/17 §7).
import { format, type Lang, t } from './index.ts';

const locale = (lang: Lang) => (lang === 'tr' ? 'tr-TR' : 'en-US');

/**
 * `1 sa 12 dk`, `40 sn`, `3 gün 4 sa`; `1 h 12 min`, `40 s`, `3 d 4 h`. Seconds only under a
 * minute, minutes only under a day (docs/09 §5: a week is said in days).
 */
export function formatDuration(ms: number, lang: Lang): string {
  const total = Math.max(0, Math.round(ms / 1000));
  if (total < 60) return `${total} ${t(lang, 'unit.second')}`;
  const minutes = Math.floor(total / 60);
  if (minutes < 60) return `${minutes} ${t(lang, 'unit.minute')}`;
  const hours = Math.floor(minutes / 60);
  if (hours >= 24) {
    const days = `${Math.floor(hours / 24)} ${t(lang, 'unit.day')}`;
    return hours % 24 === 0 ? days : `${days} ${hours % 24} ${t(lang, 'unit.hour')}`;
  }
  const rest = minutes % 60;
  const h = `${hours} ${t(lang, 'unit.hour')}`;
  return rest === 0 ? h : `${h} ${rest} ${t(lang, 'unit.minute')}`;
}

/** `950`, `18 bin`, `1,8 milyon`; `18 thousand`, `1.8 million`. */
export function formatCount(n: number, lang: Lang): string {
  const one = new Intl.NumberFormat(locale(lang), { maximumFractionDigits: 1 });
  if (n >= 1e9) return `${one.format(n / 1e9)} ${t(lang, 'unit.billion')}`;
  if (n >= 1e6) return `${one.format(n / 1e6)} ${t(lang, 'unit.million')}`;
  if (n >= 1e4)
    return `${new Intl.NumberFormat(locale(lang), { maximumFractionDigits: 0 }).format(n / 1e3)} ${t(lang, 'unit.thousand')}`;
  return new Intl.NumberFormat(locale(lang)).format(n);
}

/** `4,20 $` in Turkish, `$4.20` in English. */
export function formatUsd(usd: number, lang: Lang): string {
  const n = new Intl.NumberFormat(locale(lang), { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(usd);
  return lang === 'tr' ? `${n} $` : `$${n}`;
}

/** `a ve b`, `a, b ve c`; `a and b`, `a, b and c`. */
export function formatList(items: readonly string[], lang: Lang): string {
  if (items.length <= 1) return items[0] ?? '';
  const head = items.slice(0, -1).join(', ');
  return format(t(lang, 'unit.list'), { a: head, b: items[items.length - 1] ?? '' });
}
