// The interface's own labels come from the core catalogs (docs/17 §8); sentences about the agent
// come from the engine already in the user's language. Units use the core formatters.
import { brand, formatDuration, type Lang, type MessageKey, type MessageParams, t } from '@seyir/core';
import { useUi } from './store.ts';

export type Translate = (key: MessageKey, params?: MessageParams) => string;

/** True when the page runs inside the desktop app, whose preload opens `desktopBridge`. */
export function inDesktop(): boolean {
  return typeof window !== 'undefined' && 'desktopBridge' in window;
}

/**
 * Labels in the chosen language; `{app}` is the product name and `{cli}` the command name wherever
 * a label names them. `{stopped}` and `{signin}` say how to start {app} again: in the desktop app
 * by opening the app again, in a browser by the start command, since the app has no terminal to name.
 */
export function useT(): Translate {
  const lang = useUi((s) => s.lang);
  return (key, params) => t(lang, key, { ...restartHints(lang, inDesktop()), ...params });
}

/** The names every label may use, with the way back in for the app the page runs in. */
export function restartHints(lang: Lang, desktop: boolean): MessageParams {
  const names = { app: brand.name, cli: brand.cli };
  return {
    ...names,
    stopped: t(lang, desktop ? 'ui.hint.stopped.desktop' : 'ui.hint.stopped.cli', names),
    signin: t(lang, desktop ? 'ui.hint.signin.desktop' : 'ui.hint.signin.cli', names),
  };
}

/** "just now" under a minute, otherwise "3 min ago". */
export function ago(ms: number, lang: Lang): string {
  return ms < 60_000 ? t(lang, 'ui.time.justNow') : t(lang, 'ui.time.ago', { d: formatDuration(ms, lang) });
}

/** A count written out in full, grouped as the language does: "12.345" in Turkish, "12,345" in English. */
export function formatNumber(n: number, lang: Lang): string {
  return new Intl.NumberFormat(lang === 'tr' ? 'tr-TR' : 'en-GB').format(n);
}

/** A share as each language writes it: "%80" in Turkish, "80%" in English. */
export function formatPercent(n: number, lang: Lang): string {
  const v = formatNumber(n, lang);
  return lang === 'tr' ? `%${v}` : `${v}%`;
}

/** Date and time in the user's language, without seconds. */
export function stamp(ts: number, lang: Lang): string {
  return new Date(ts).toLocaleString(lang === 'tr' ? 'tr-TR' : 'en-GB', {
    day: 'numeric',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
  });
}

/** A calendar day given as YYYY-MM-DD: "20 Kasım 2026". */
export function day(iso: string, lang: Lang): string {
  return new Date(`${iso}T00:00:00Z`).toLocaleDateString(lang === 'tr' ? 'tr-TR' : 'en-GB', {
    day: 'numeric',
    month: 'long',
    year: 'numeric',
    timeZone: 'UTC',
  });
}

const WINDOW_KEYS = new Map<string, MessageKey>([
  ['five_hour', 'ui.fuel.window.fiveHour'],
  ['seven_day', 'ui.fuel.window.week'],
]);

/** A limit window's name ("5-hour limit"); a window this page does not know shows its own name. */
export function windowName(kind: string, lang: Lang): string {
  const key = WINDOW_KEYS.get(kind);
  return key ? t(lang, key) : kind;
}

/** Clock time only: "14:02". */
export function clock(ts: number, lang: Lang): string {
  return new Date(ts).toLocaleTimeString(lang === 'tr' ? 'tr-TR' : 'en-GB', { hour: '2-digit', minute: '2-digit' });
}
