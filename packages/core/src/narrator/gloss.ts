// Glossary marks for the simple voice (docs/03 §3, docs/08 §6): a technical word in a sentence is
// underlined and explained in one sentence. Here the sentence is split into plain text and marked
// words; the interface draws them. Only the first use of a word in a block is marked, so a long
// feed does not fill with underlines and stops for the keyboard.

import type { glossaryTr } from '../i18n/glossary.ts';
import type { Lang } from '../i18n/index.ts';

export type GlossaryKey = keyof typeof glossaryTr;

export type GlossSegment = string | { text: string; key: GlossaryKey };

/**
 * How each term appears in a sentence. Turkish adds suffixes to a word, so most forms are a stem
 * followed by letters (a capital İ is spelled out: case folding
 * does not reach it); short or common stems ("dal", "tur") list their endings instead, so that
 * "dalga" or "turuncu" are not marked. Longer forms come first: "bağımlılık açığı" before
 * "bağımlılık".
 */
const FORMS: Readonly<Record<Lang, ReadonlyArray<readonly [string, GlossaryKey]>>> = {
  tr: [
    ['bağımlılık açı\\p{L}*', 'glossary.vulnerability'],
    ['bağımlılı\\p{L}*', 'glossary.dependency'],
    ['kütüphane\\p{L}*', 'glossary.library'],
    ['göç(?:ü|ler\\p{L}*)?', 'glossary.migration'],
    ['tablo\\p{L}*', 'glossary.table'],
    ['uç nokta\\p{L}*', 'glossary.endpoint'],
    ['API', 'glossary.api'],
    ['sunucu\\p{L}*', 'glossary.server'],
    ['[iİ]stemci\\p{L}*', 'glossary.client'],
    ['derl[ei]\\p{L}*', 'glossary.build'],
    ['test\\p{L}*', 'glossary.test'],
    ['commit\\p{L}*', 'glossary.commit'],
    ['dal(?:ı|a|da|dan|lar|ları|lara)?', 'glossary.branch'],
    ['depo(?:yu|ya|da|dan|su|lar|ları)?', 'glossary.repository'],
    ['ortam değişken\\p{L}*', 'glossary.envVar'],
    // A sign-in token is not the model's token: the longer form comes first and wins.
    ['oturum belirte[çc]\\p{L}*', 'glossary.sessionToken'],
    ['belirte[çc]\\p{L}*', 'glossary.token'],
    ['bağlam\\p{L}*', 'glossary.contextWindow'],
    ['önbellek\\p{L}*', 'glossary.cache'],
    ['(?:alt|yardımcı) ajan\\p{L}*', 'glossary.subagent'],
    ['kanca\\p{L}*', 'glossary.hook'],
    ['MCP', 'glossary.mcp'],
    ['kimlik doğrula\\p{L}*', 'glossary.authentication'],
    ['yetkilendir\\p{L}*', 'glossary.authorization'],
    ['CORS', 'glossary.cors'],
    ['satır güvenli\\p{L}*', 'glossary.rowSecurity'],
    ['gizli ayar\\p{L}*', 'glossary.secret'],
    ['biçimlendir\\p{L}*', 'glossary.formatter'],
    ['tür denetim\\p{L}*', 'glossary.typecheck'],
    ['sistem istem\\p{L}*', 'glossary.systemPrompt'],
    ['kaynak harita\\p{L}*', 'glossary.sourceMap'],
    ['ara katman\\p{L}*', 'glossary.middleware'],
    ['kök (?:olmayan )?kullanıcı\\p{L}*', 'glossary.rootUser'],
    ['[iİ]maj\\p{L}*', 'glossary.image'],
    ['konteyner\\p{L}*', 'glossary.container'],
    ['denetleyici\\p{L}*', 'glossary.linter'],
    ['ön yüz\\p{L}*', 'glossary.frontend'],
    ['arka yüz\\p{L}*', 'glossary.backend'],
    ['veritaban\\p{L}*', 'glossary.database'],
    ['şema\\p{L}*', 'glossary.schema'],
    ['yayına al\\p{L}*', 'glossary.deploy'],
    ['sürekli tümleştirme\\p{L}*', 'glossary.ci'],
    ['özetl\\p{L}*', 'glossary.compaction'],
    ['kullanım sınır\\p{L}*', 'glossary.rateLimit'],
    ['[iİ]zn\\p{L}*|[iİ]zin\\p{L}*', 'glossary.permission'],
    ['port(?:u|a|ta|tan|lar|ları)?', 'glossary.port'],
    ['yerel adres\\p{L}*', 'glossary.localhost'],
    ['kullanım ölçüm\\p{L}*|telemetri\\p{L}*', 'glossary.telemetry'],
    ['çıkış kod\\p{L}*', 'glossary.exitCode'],
    ['betik\\p{L}*|betiğ\\p{L}*', 'glossary.script'],
    ['durum satır\\p{L}*', 'glossary.statusLine'],
    ['tur(?:u|a|da|dan|un|lar|ları)?', 'glossary.turn'],
  ],
  en: [
    ['dependency vulnerabilit\\p{L}*|vulnerabilit\\p{L}*', 'glossary.vulnerability'],
    ['dependenc\\p{L}*', 'glossary.dependency'],
    ['librar(?:y|ies)', 'glossary.library'],
    ['migrations?', 'glossary.migration'],
    ['tables?', 'glossary.table'],
    ['endpoints?', 'glossary.endpoint'],
    ['API', 'glossary.api'],
    ['server\\p{L}*', 'glossary.server'],
    ['clients?', 'glossary.client'],
    ['build(?:s|ing)?', 'glossary.build'],
    ['tests?', 'glossary.test'],
    ['commit(?:s|ting|ted)?', 'glossary.commit'],
    ['branch(?:es)?', 'glossary.branch'],
    ['repositor(?:y|ies)', 'glossary.repository'],
    ['environment variables?', 'glossary.envVar'],
    ['session tokens?', 'glossary.sessionToken'],
    ['tokens?', 'glossary.token'],
    ['context(?: window)?', 'glossary.contextWindow'],
    ['cache[sd]?', 'glossary.cache'],
    ['(?:sub|helper )agents?', 'glossary.subagent'],
    ['hooks?', 'glossary.hook'],
    ['MCP', 'glossary.mcp'],
    ['row(?:[- ]level)? security', 'glossary.rowSecurity'],
    ['authenticat\\p{L}*|sign-in', 'glossary.authentication'],
    ['authori[sz]ation', 'glossary.authorization'],
    ['CORS', 'glossary.cors'],
    ['secrets?', 'glossary.secret'],
    ['formatt(?:er|ing)', 'glossary.formatter'],
    ['type check\\p{L}*', 'glossary.typecheck'],
    ['system prompts?', 'glossary.systemPrompt'],
    ['source maps?', 'glossary.sourceMap'],
    ['middlewares?', 'glossary.middleware'],
    ['(?:non-)?root users?', 'glossary.rootUser'],
    ['container images?', 'glossary.image'],
    ['containers?', 'glossary.container'],
    ['linters?', 'glossary.linter'],
    ['front ?end', 'glossary.frontend'],
    ['back ?end', 'glossary.backend'],
    ['databases?', 'glossary.database'],
    ['schemas?', 'glossary.schema'],
    ['deploy\\p{L}*', 'glossary.deploy'],
    ['continuous integration', 'glossary.ci'],
    ['compact(?:ing|ion|ed)', 'glossary.compaction'],
    ['usage limits?', 'glossary.rateLimit'],
    ['permissions?', 'glossary.permission'],
    ['ports?', 'glossary.port'],
    ['local address(?:es)?|localhost', 'glossary.localhost'],
    ['usage data|telemetry', 'glossary.telemetry'],
    ['exit codes?', 'glossary.exitCode'],
    ['scripts?', 'glossary.script'],
    ['status line', 'glossary.statusLine'],
    ['turns?', 'glossary.turn'],
  ],
};

interface Matcher {
  re: RegExp;
  keys: GlossaryKey[];
}

function build(lang: Lang): Matcher {
  const forms = FORMS[lang];
  // One alternation with a group per term: the earliest match in the text wins, and at one
  // position the first listed form wins.
  const source = forms.map(([form]) => `(${form})`).join('|');
  return {
    re: new RegExp(`(?<![\\p{L}\\p{N}_-])(?:${source})(?![\\p{L}\\p{N}_])`, 'giu'),
    keys: forms.map(([, key]) => key),
  };
}

const matchers: Partial<Record<Lang, Matcher>> = {};

/**
 * Splits each text of a block into plain parts and marked words. A word already marked earlier in
 * the block is left plain. Texts with no marked word come back as one plain part.
 */
export function glossTexts(texts: readonly string[], lang: Lang): GlossSegment[][] {
  const m = matchers[lang] ?? build(lang);
  matchers[lang] = m;
  const seen = new Set<GlossaryKey>();
  return texts.map((text) => {
    const out: GlossSegment[] = [];
    let from = 0;
    for (const hit of text.matchAll(m.re)) {
      const group = hit.findIndex((g, i) => i > 0 && g !== undefined);
      const key = m.keys[group - 1];
      if (key === undefined || seen.has(key)) continue;
      seen.add(key);
      if (hit.index > from) out.push(text.slice(from, hit.index));
      out.push({ text: hit[0], key });
      from = hit.index + hit[0].length;
    }
    if (from < text.length || out.length === 0) out.push(text.slice(from));
    return out;
  });
}
