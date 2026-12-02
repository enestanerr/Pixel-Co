// group: BRM-ANLATICI
// The words of a report (docs/15 §5, decision 0031 item 16): one clean line, the simple voice without
// paths or code, local times from an offset, the reader's number grouping, file name parts. Every
// expected text is written by hand.
import { describe, expect, it } from 'vitest';
import {
  capitalize,
  clean,
  fileName,
  localClock,
  localStamp,
  plainWords,
  REPORT_TEXT_MAX,
  relativePath,
  slug,
  voiced,
  wholeNumber,
  zoneName,
} from './text.ts';

describe('[BRM-ANLATICI] the words a report shows', () => {
  it('one line without controls or invisible characters, clipped with an ellipsis', () => {
    expect(clean('a\nb\u0007c\u200bd')).toBe('a bcd');
    const long = clean('x'.repeat(REPORT_TEXT_MAX + 1));
    expect(long).toHaveLength(REPORT_TEXT_MAX);
    expect(long.endsWith('x…')).toBe(true);
  });

  it('the simple voice leaves out code spans and words that name a path', () => {
    expect(plainWords('Edited `src/app.ts` and C:\\Users\\x\\a.ts then ~/notes ok')).toBe('Edited … and … then … ok');
    expect(plainWords('run `rm -rf x')).toBe('run …');
    expect(plainWords('see a/b')).toBe('see …');
    expect(plainWords('nothing to hide')).toBe('nothing to hide');
  });

  it('the expert voice keeps them; a file name is only its last part', () => {
    expect(voiced('`x` a/b', true)).toBe('`x` a/b');
    // The code span and the path are two words: each becomes its own mark.
    expect(voiced('`x` a/b', false)).toBe('… …');
    expect(fileName('C:\\proj\\src\\App.tsx')).toBe('App.tsx');
    expect(fileName('/home/u/proj/README.md')).toBe('README.md');
  });
});

describe('[BRM-ANLATICI] local times and numbers', () => {
  it('the clock and the day at the offset, across midnight both ways', () => {
    // 21:30 UTC is 00:30 the next day three hours east.
    expect(localClock(Date.UTC(2026, 10, 22, 21, 30), 180)).toBe('00:30');
    expect(localStamp(Date.UTC(2026, 10, 22, 21, 30), 180)).toBe('2026-11-23 00:30');
    // 02:15 UTC is 21:15 the day before five hours west.
    expect(localStamp(Date.UTC(2026, 10, 22, 2, 15), -300)).toBe('2026-11-21 21:15');
  });

  it('names the offset as UTC±hh:mm', () => {
    expect(zoneName(180)).toBe('UTC+03:00');
    expect(zoneName(-330)).toBe('UTC-05:30');
    expect(zoneName(0)).toBe('UTC+00:00');
  });

  it("groups whole numbers the reader's way and capitalizes by the language", () => {
    expect(wholeNumber(8510.4, 'tr')).toBe('8.510');
    expect(wholeNumber(8510.4, 'en')).toBe('8,510');
    expect(wholeNumber(999, 'en')).toBe('999');
    expect(capitalize('istanbul', 'tr')).toBe('İstanbul');
    expect(capitalize('istanbul', 'en')).toBe('Istanbul');
    expect(capitalize('', 'tr')).toBe('');
  });
});

describe('[BRM-ANLATICI] file name parts and paths from the session folder', () => {
  it('a slug is lower-case ASCII with single dashes, Turkish letters folded', () => {
    expect(slug('Çılgın Proje: v2!')).toBe('cilgin-proje-v2');
    expect(slug('---a---')).toBe('a');
    expect(slug('abcdef', 3)).toBe('abc');
    expect(slug('ab-cd', 3)).toBe('ab');
    expect(slug('…')).toBe('');
  });

  it('a path inside the folder is shown from it; a drive letter in any case, a sibling folder not', () => {
    expect(relativePath('C:\\Proj\\src\\a.ts', 'c:\\proj\\')).toBe('src/a.ts');
    expect(relativePath('/home/u/projx/a.ts', '/home/u/proj')).toBe('/home/u/projx/a.ts');
    expect(relativePath('/Home/a', '/home')).toBe('/Home/a');
    expect(relativePath('a.ts', undefined)).toBe('a.ts');
  });
});
