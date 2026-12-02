import { en } from './en.ts';
import { format, type MessageParams } from './format.ts';
import { tr } from './tr.ts';

export { format, type MessageParams, placeholders } from './format.ts';

export const LANGS = ['tr', 'en'] as const;
export type Lang = (typeof LANGS)[number];
export type MessageKey = keyof typeof tr;
export type Catalog = Readonly<Record<MessageKey, string>>;

export const catalogs: Readonly<Record<Lang, Catalog>> = { tr, en };

export function t(lang: Lang, key: MessageKey, params?: MessageParams): string {
  return format(catalogs[lang][key], params);
}

export function isLang(value: unknown): value is Lang {
  return value === 'tr' || value === 'en';
}

/** Picks a catalog language from a locale string such as `tr-TR` or `en_US.UTF-8`. */
export function langFromLocale(locale: string | undefined): Lang {
  if (locale === undefined) return 'en';
  return locale.trim().toLowerCase().startsWith('tr') ? 'tr' : 'en';
}
