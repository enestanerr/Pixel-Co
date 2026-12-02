// group: BRM-MOD
// The mod's cleaning of the engine's words (plugin/src/clean.ts, docs/20 TH-07 and TH-15): every
// control, bidi mark and invisible character goes, a line break is a space in a line and LF in a
// prompt, a tab is a space, visible text stays, and ids are left alone. Expected texts by hand.
import { describe, expect, it } from 'vitest';
import { cleanBlock, cleanLine, cleanReply } from '../../plugin/src/clean.ts';

describe('[BRM-MOD] cleaning one line', () => {
  it('takes out the escape sequences that set the clipboard or clear a row, and the bidi override', () => {
    expect(cleanLine('a\u001b]52;c;QUJD\u0007b')).toBe('a]52;c;QUJDb');
    expect(cleanLine('\u001b[2Kx')).toBe('[2Kx');
    expect(cleanLine('ab‮cd')).toBe('abcd');
  });

  it('takes out every C0 and C1 control and DEL', () => {
    const c0 = Array.from({ length: 32 }, (_, i) => String.fromCharCode(i))
      .filter((c) => !['\t', '\n', '\r'].includes(c))
      .join('');
    const c1 = Array.from({ length: 32 }, (_, i) => String.fromCharCode(0x80 + i))
      .filter((c) => c !== '\u0085')
      .join('');
    expect(cleanLine(`x${c0}\u007f${c1}y`)).toBe('xy');
  });

  it('takes out bidi marks and isolates, zero-width and other invisible characters', () => {
    expect(cleanLine('a‎‏‪‫‬‭⁦⁧⁨⁩؜b')).toBe('ab');
    expect(cleanLine('a​‌‍⁠⁡⁤﻿­͏᠎b')).toBe('ab');
    expect(cleanLine('aᅟᅠㅤﾠ឴឵b')).toBe('ab');
    expect(cleanLine('a︀️￹￻b')).toBe('ab');
    // Tag characters (invisible ASCII) and the supplementary variation selectors.
    expect(cleanLine('x\u{e0001}\u{e0041}\u{e0042}\u{e007f}\u{e0100}\u{e01ef}y')).toBe('xy');
    expect(cleanLine('a\u{1bca0}\u{1d173}b')).toBe('ab');
    // A lone surrogate draws nothing readable.
    expect(cleanLine('a\ud800b\udc00c')).toBe('abc');
  });

  it('turns every line break and a tab into one space each', () => {
    expect(cleanLine('a\nb\r\nc\rd e f\u0085g')).toBe('a b c d e f g');
    expect(cleanLine('a\tb')).toBe('a b');
    expect(cleanLine('a\r\n\r\nb')).toBe('a  b');
  });

  it('keeps visible text of any script, marks and emoji', () => {
    for (const text of ['Çalıştı ✓', 'Fix the footer · 50%', '日本語のテスト', 'مرحبا', '🎉 ● ◐ ✕ ▮▯ ⚠ → ~']) {
      expect(cleanLine(text)).toBe(text);
    }
    expect(cleanLine('')).toBe('');
  });
});

describe('[BRM-MOD] cleaning a prompt', () => {
  it('keeps its line breaks as LF and cleans the rest the same way', () => {
    expect(cleanBlock('a\nb\r\nc\rd e f\u0085g')).toBe('a\nb\nc\nd\ne\nf\ng');
    expect(cleanBlock('Görev:\r\n\r\nDüzelt\u001b[2K‮\tşunu\u0007')).toBe('Görev:\n\nDüzelt[2K şunu');
  });
});

describe('[BRM-MOD] cleaning the answer', () => {
  it('cleans each text the mod draws or submits and leaves the ids, the counts and the shape', () => {
    const reply = cleanReply({
      band: {
        version: '0.0.0​',
        lang: 'en',
        known: true,
        state: 'working',
        sentence: 'Running\u001b[2K the tests‮',
        tone: 'work',
        phase: '⁦Testing⁩',
        progress: { done: 1, total: 2, remaining: '~5 min\u0007 left' },
        limit: { percent: 40, text: 'limit 40%­' },
        alerts: 1,
        urgent: false,
        tasks: 1,
        projectId: 'p​1',
      },
      pane: {
        now: [{ text: 'Now\nline', tone: 'info', depth: 1 }],
        plan: [{ text: 'Step‮', status: 'active' }],
        fuel: [{ label: 'Context‍', percent: 25, text: '50k\tof 200k' }],
        alerts: [{ text: 'Alert\u001b]52;c;QUJD\u0007', tone: 'risk' }],
        tasks: [{ id: 't​1', text: 'Fix\nit', prompt: 'From:\r\n\r\nFix‮ it' }],
      },
    });
    expect(reply).toEqual({
      band: {
        version: '0.0.0',
        lang: 'en',
        known: true,
        state: 'working',
        sentence: 'Running[2K the tests',
        tone: 'work',
        phase: 'Testing',
        progress: { done: 1, total: 2, remaining: '~5 min left' },
        limit: { percent: 40, text: 'limit 40%' },
        alerts: 1,
        urgent: false,
        tasks: 1,
        projectId: 'p​1',
      },
      pane: {
        now: [{ text: 'Now line', tone: 'info', depth: 1 }],
        plan: [{ text: 'Step', status: 'active' }],
        fuel: [{ label: 'Context', percent: 25, text: '50k of 200k' }],
        alerts: [{ text: 'Alert]52;c;QUJD', tone: 'risk' }],
        tasks: [{ id: 't​1', text: 'Fix it', prompt: 'From:\n\nFix it' }],
      },
    });
  });

  it('adds nothing the answer did not have', () => {
    const band = {
      version: '0.0.0',
      lang: 'tr',
      known: false,
      state: 'waiting',
      sentence: 'Henüz görmedi',
      tone: 'info',
      alerts: 0,
      urgent: false,
      tasks: 0,
    } as const;
    expect(cleanReply({ band })).toEqual({ band });
    expect(Object.keys(cleanReply({ band }))).toEqual(['band']);
    expect(Object.keys(cleanReply({ band }).band).sort()).toEqual(Object.keys(band).sort());
  });
});
