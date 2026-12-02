// Pieces every report shares: who made it and when, "and N more", a number's provenance, a finding in a
// line. A finding's sentence comes from the findings catalogs with its values; in the simple voice a path
// among them is named by its file name only and every other value loses the words that name a path.

import type { Finding } from '../api/findings.ts';
import { brand } from '../brand.ts';
import { catalogs, format, type Lang, type MessageKey, type MessageParams, t } from '../i18n/index.ts';
import type { Provenance } from '../usage/schema.ts';
import type { ReportBlock } from './doc.ts';
import { clean, fileName, localStamp, plainWords, zoneName } from './text.ts';

/** The project a report is about, as the store keeps it. */
export interface ReportProject {
  id: string;
  /** The folder's name. */
  name: string;
  /** The folder; named in the expert voice only. */
  root?: string;
}

/** "Made by …, no model was used", the time zone, and which voice the report is in. */
export function madeBlocks(input: {
  lang: Lang;
  expert: boolean;
  now: number;
  tzOffsetMinutes: number;
}): ReportBlock[] {
  const { lang } = input;
  return [
    {
      kind: 'paragraph',
      note: true,
      text: [
        t(lang, 'report.made', { app: brand.name, at: localStamp(input.now, input.tzOffsetMinutes) }),
        t(lang, 'report.zone', { zone: zoneName(input.tzOffsetMinutes) }),
        t(lang, input.expert ? 'report.voice.expert' : 'report.voice.simple'),
      ].join(' '),
    },
  ];
}

export function more(lang: Lang, n: number): string {
  return t(lang, 'report.more', { n });
}

export function provenanceWord(p: Provenance, lang: Lang): string {
  return t(lang, p === 'measured' ? 'common.measured' : p === 'estimated' ? 'common.estimated' : 'common.unknown');
}

/** A sentence of a catalog other parts fill: the fallback (the rule id) when the key is not there. */
function catalogSentence(lang: Lang, key: string, params: MessageParams, fallback: string): string {
  const catalog: Readonly<Record<string, string>> = catalogs[lang];
  const template = Object.hasOwn(catalog, key) ? catalog[key] : undefined;
  return template === undefined || template === '' ? fallback : format(template, { app: brand.name, ...params });
}

/** The finding's values in the voice asked for. */
function findingParams(f: Finding, expert: boolean): MessageParams {
  const out: Record<string, string | number> = {};
  for (const [k, v] of Object.entries(f.params ?? {})) {
    if (typeof v === 'number') out[k] = v;
    else out[k] = expert ? clean(v) : k === 'path' ? fileName(v) : plainWords(v);
  }
  return out;
}

const levelKey = (f: Finding): MessageKey => (f.kind === 'safeguard' ? 'ui.fkind.safeguard' : `ui.sev.${f.severity}`);

/** "A secrets file is tracked in the repository: .env (high)"; in the expert voice where it was seen. */
export function findingItem(f: Finding, lang: Lang, expert: boolean): string {
  const title = catalogSentence(lang, f.title, findingParams(f, expert), f.rule);
  const text = t(lang, 'report.finding', { title, level: t(lang, levelKey(f)) });
  const first = f.evidence[0];
  return expert && first ? t(lang, 'report.finding.where', { text, where: `${first.path}:${first.line}` }) : text;
}
