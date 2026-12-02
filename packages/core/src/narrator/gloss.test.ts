// group: BRM-DIL
// Glossary marks for the simple voice (docs/03 §3, docs/08 §6): which words of a sentence are
// marked, that a word is marked only at its first use in a block, and that the look-alike words
// are left alone. Expected splits are written by hand.
import { describe, expect, it } from 'vitest';
import { glossaryTr } from '../i18n/glossary.ts';
import { t } from '../i18n/index.ts';
import { glossTexts } from './gloss.ts';

describe('[BRM-DIL] glossary marks', () => {
  it('marks the technical word in a sentence, with its suffix', () => {
    expect(glossTexts(['Testleri çalıştırıyor'], 'tr')).toEqual([
      [{ text: 'Testleri', key: 'glossary.test' }, ' çalıştırıyor'],
    ]);
    expect(glossTexts(['Veritabanı değişikliği hazırlıyor'], 'tr')).toEqual([
      [{ text: 'Veritabanı', key: 'glossary.database' }, ' değişikliği hazırlıyor'],
    ]);
    expect(glossTexts(['İznini bekliyor'], 'tr')).toEqual([
      [{ text: 'İznini', key: 'glossary.permission' }, ' bekliyor'],
    ]);
    expect(glossTexts(['Formatting the code'], 'en')).toEqual([
      [{ text: 'Formatting', key: 'glossary.formatter' }, ' the code'],
    ]);
  });

  it('marks a word once per block, at its first use', () => {
    expect(glossTexts(['Testleri çalıştırıyor', '2 test başarısız oldu (5 geçti)'], 'tr')).toEqual([
      [{ text: 'Testleri', key: 'glossary.test' }, ' çalıştırıyor'],
      ['2 test başarısız oldu (5 geçti)'],
    ]);
  });

  it('leaves look-alike words and plain sentences alone', () => {
    expect(glossTexts(['Dalga geçmiyor, turuncu boyuyor'], 'tr')).toEqual([['Dalga geçmiyor, turuncu boyuyor']]);
    expect(glossTexts(['Kodu okuyor'], 'tr')).toEqual([['Kodu okuyor']]);
    expect(glossTexts([''], 'tr')).toEqual([['']]);
  });

  it('a short word with its own endings: "dala" is a branch, "turu" a turn', () => {
    expect(glossTexts(['Başka bir dala geçiyor'], 'tr')).toEqual([
      ['Başka bir ', { text: 'dala', key: 'glossary.branch' }, ' geçiyor'],
    ]);
    expect(glossTexts(['Bu turu bitirdi, sıra sende'], 'tr')).toEqual([
      ['Bu ', { text: 'turu', key: 'glossary.turn' }, ' bitirdi, sıra sende'],
    ]);
  });

  it('a session token is not the model token: the longer form wins where it starts', () => {
    expect(glossTexts(['Oturum belirteci imza sırrı kodda'], 'tr')).toEqual([
      [{ text: 'Oturum belirteci', key: 'glossary.sessionToken' }, ' imza sırrı kodda'],
    ]);
    expect(glossTexts(['12 belirteç harcadı'], 'tr')).toEqual([
      ['12 ', { text: 'belirteç', key: 'glossary.token' }, ' harcadı'],
    ]);
    expect(glossTexts(['The session token signing key is in the code'], 'en')).toEqual([
      ['The ', { text: 'session token', key: 'glossary.sessionToken' }, ' signing key is in the code'],
    ]);
    expect(glossTexts(['It used 12 tokens'], 'en')).toEqual([
      ['It used 12 ', { text: 'tokens', key: 'glossary.token' }],
    ]);
  });

  it('the security words: system prompt, source map, middleware, root user, image, container, row security', () => {
    expect(glossTexts(['Kullanıcı girdisi sistem istemine karışıyor'], 'tr')).toEqual([
      ['Kullanıcı girdisi ', { text: 'sistem istemine', key: 'glossary.systemPrompt' }, ' karışıyor'],
    ]);
    expect(glossTexts(['Hata ayıklama ya da kaynak haritası açık'], 'tr')).toEqual([
      ['Hata ayıklama ya da ', { text: 'kaynak haritası', key: 'glossary.sourceMap' }, ' açık'],
    ]);
    expect(glossTexts(['Bir kitaplık ya da ara katman var'], 'tr')).toEqual([
      ['Bir kitaplık ya da ', { text: 'ara katman', key: 'glossary.middleware' }, ' var'],
    ]);
    expect(glossTexts(['Konteyner kök kullanıcıyla çalışıyor', 'Sır imajda kalır'], 'tr')).toEqual([
      [
        { text: 'Konteyner', key: 'glossary.container' },
        ' ',
        { text: 'kök kullanıcıyla', key: 'glossary.rootUser' },
        ' çalışıyor',
      ],
      ['Sır ', { text: 'imajda', key: 'glossary.image' }, ' kalır'],
    ]);
    expect(glossTexts(['Konteyner kök olmayan kullanıcıyla'], 'tr')).toEqual([
      [
        { text: 'Konteyner', key: 'glossary.container' },
        ' ',
        { text: 'kök olmayan kullanıcıyla', key: 'glossary.rootUser' },
      ],
    ]);
    expect(glossTexts(['Bu tabloda satır güvenliği kapalı'], 'tr')).toEqual([
      [
        'Bu ',
        { text: 'tabloda', key: 'glossary.table' },
        ' ',
        { text: 'satır güvenliği', key: 'glossary.rowSecurity' },
        ' kapalı',
      ],
    ]);
    expect(glossTexts(['Tür denetimi kapalı'], 'tr')).toEqual([
      [{ text: 'Tür denetimi', key: 'glossary.typecheck' }, ' kapalı'],
    ]);
    // A file type check is not type checking.
    expect(glossTexts(['boyut ya da dosya türü denetimi yok'], 'tr')).toEqual([
      ['boyut ya da dosya türü denetimi yok'],
    ]);
    expect(
      glossTexts(['The secret stays in the container image; the container runs as a non-root user'], 'en'),
    ).toEqual([
      [
        'The ',
        { text: 'secret', key: 'glossary.secret' },
        ' stays in the ',
        { text: 'container image', key: 'glossary.image' },
        '; the ',
        { text: 'container', key: 'glossary.container' },
        ' runs as a ',
        { text: 'non-root user', key: 'glossary.rootUser' },
      ],
    ]);
    expect(glossTexts(['Row level security is on; a middleware limits requests'], 'en')).toEqual([
      [
        { text: 'Row level security', key: 'glossary.rowSecurity' },
        ' is on; a ',
        { text: 'middleware', key: 'glossary.middleware' },
        ' limits requests',
      ],
    ]);
    expect(glossTexts(['The system prompt is fixed; a source map shows the code'], 'en')).toEqual([
      [
        'The ',
        { text: 'system prompt', key: 'glossary.systemPrompt' },
        ' is fixed; a ',
        { text: 'source map', key: 'glossary.sourceMap' },
        ' shows the code',
      ],
    ]);
  });

  it('every marked key has its sentence in both languages', () => {
    for (const lang of ['tr', 'en'] as const) {
      for (const key of Object.keys(glossaryTr) as Array<keyof typeof glossaryTr>) {
        const text = t(lang, key);
        expect(text.length, key).toBeGreaterThan(0);
        expect(text.length, key).toBeLessThanOrEqual(160);
      }
    }
  });
});
