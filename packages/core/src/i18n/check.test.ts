// group: BRM-DIL
import { describe, expect, it } from 'vitest';
import { checkCatalogs, defaultCatalogRules } from './check.ts';
import { catalogs, format, langFromLocale, placeholders, t } from './index.ts';

describe('[BRM-DIL] message catalogs', () => {
  it('the product catalogs have no issues', () => {
    expect(checkCatalogs(catalogs)).toEqual([]);
  });

  it('no sentence in any catalog calls anything safe (docs/11 §1)', () => {
    // A cookie flag and a loader are named by their own words; that is not a claim.
    const names = /httpOnly(?:,| ve| and(?: the)?) secure|\w+\.safe_\w+/g;
    const claim = /(?<!\p{L})(?:güvenli|güvende|safe|safely|secure|secured)(?!\p{L})/iu;
    const found: string[] = [];
    for (const [lang, catalog] of Object.entries(catalogs)) {
      for (const [key, text] of Object.entries(catalog as Readonly<Record<string, string>>)) {
        if (claim.test(text.replace(names, ''))) found.push(`${lang}:${key}`);
      }
    }
    expect(found).toEqual([]);
    // The rule catches the claim wherever it stands, not only in the security sentences.
    const sample = 'Git kaydı yok: {app} bu depoyu okumayı güvenli bulmadı.';
    expect(claim.test(sample.replace(names, ''))).toBe(true);
    expect(claim.test('It did not find it safe to read.'.replace(names, ''))).toBe(true);
  });

  it('a key missing from the second language is reported', () => {
    const issues = checkCatalogs({ tr: { 'a.b': 'bir', 'a.c': 'iki' }, en: { 'a.b': 'one' } });
    expect(issues).toEqual([{ key: 'a.c', lang: 'en', problem: 'missing' }]);
  });

  it('an extra key in the second language is reported', () => {
    const issues = checkCatalogs({ tr: { 'a.b': 'bir' }, en: { 'a.b': 'one', 'a.z': 'zed' } });
    expect(issues).toEqual([{ key: 'a.z', lang: 'en', problem: 'extra' }]);
  });

  it('different placeholders are reported', () => {
    const issues = checkCatalogs({ tr: { k: '{n} dosya' }, en: { k: '{count} files' } });
    expect(issues.map((i) => i.problem)).toEqual(['placeholders']);
  });

  it('the same placeholders in another order are accepted', () => {
    expect(checkCatalogs({ tr: { k: '{a} ve {b}' }, en: { k: '{b} and {a}' } })).toEqual([]);
  });

  it('empty and padded texts are reported', () => {
    const issues = checkCatalogs({ tr: { a: 'x', b: 'y' }, en: { a: '', b: ' y' } });
    expect(issues.map((i) => `${i.key}:${i.problem}`)).toEqual(['a:empty', 'b:whitespace']);
  });

  it('a narrator line longer than 60 visible characters is reported', () => {
    const long = 'a'.repeat(61);
    const issues = checkCatalogs({ tr: { 'narrator.x': long }, en: { 'narrator.x': 'short' } });
    expect(issues).toEqual([{ key: 'narrator.x', lang: 'tr', problem: 'too-long', detail: '61 > 60' }]);
  });

  it('placeholders do not count toward the length limit', () => {
    const text = `${'a'.repeat(60)}{file}`;
    expect(checkCatalogs({ tr: { 'narrator.x': text }, en: { 'narrator.x': text } })).toEqual([]);
  });

  it('a literal product name in a catalog is reported', () => {
    const pattern = defaultCatalogRules.forbidden[0]?.pattern;
    expect(pattern).toBeDefined();
    const name = pattern?.source ?? '';
    const issues = checkCatalogs({ tr: { k: `${name} açık` }, en: { k: 'it is on' } });
    expect(issues.map((i) => `${i.lang}:${i.problem}`)).toEqual(['tr:forbidden']);
  });

  it('format fills placeholders and leaves unknown ones visible', () => {
    expect(format('{a} + {b}', { a: 1 })).toBe('1 + {b}');
  });

  it('placeholders are unique and sorted', () => {
    expect(placeholders('{z} {a} {z}')).toEqual(['a', 'z']);
  });

  it('t picks the catalog by language', () => {
    expect(t('tr', 'common.unknown')).toBe('Bilinmiyor');
    expect(t('en', 'common.unknown')).toBe('Unknown');
  });

  it('a Turkish locale selects Turkish and anything else English', () => {
    expect(langFromLocale('tr-TR')).toBe('tr');
    expect(langFromLocale('TR_tr.UTF-8')).toBe('tr');
    expect(langFromLocale('en-US')).toBe('en');
    expect(langFromLocale('de-DE')).toBe('en');
    expect(langFromLocale(undefined)).toBe('en');
  });
});
