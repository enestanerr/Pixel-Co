// group: ENT-KURULUM
// The difference shown before a setup write (docs/06 §7.1 step 3). Expected hunks are written
// out by hand from the unified format: `@@ -start,count +start,count @@`, three context lines.
import { describe, expect, it } from 'vitest';
import { unifiedDiff } from './unified.ts';

const lines = (n: number, change: Record<number, string> = {}) =>
  `${Array.from({ length: n }, (_, k) => change[k + 1] ?? `l${k + 1}`).join('\n')}\n`;

describe('[ENT-KURULUM] unified difference', () => {
  it('nothing changes, nothing is shown; line endings alone are not a change', () => {
    expect(unifiedDiff('a\nb\n', 'a\nb\n', 'f')).toBe('');
    expect(unifiedDiff('a\r\nb\r\n', 'a\nb\n', 'f')).toBe('');
  });

  it('a new file is all additions against /dev/null', () => {
    expect(unifiedDiff(undefined, '{\n  "a": 1\n}\n', 'settings.json')).toBe(
      ['--- /dev/null', '+++ b/settings.json', '@@ -0,0 +1,3 @@', '+{', '+  "a": 1', '+}', ''].join('\n'),
    );
  });

  it('a removed file is all removals', () => {
    expect(unifiedDiff('x\ny\n', undefined, 'f')).toBe(
      ['--- a/f', '+++ /dev/null', '@@ -1,2 +0,0 @@', '-x', '-y', ''].join('\n'),
    );
  });

  it('one changed line with three lines of context on each side', () => {
    expect(unifiedDiff(lines(10), lines(10, { 5: 'L5' }), 'f')).toBe(
      ['--- a/f', '+++ b/f', '@@ -2,7 +2,7 @@', ' l2', ' l3', ' l4', '-l5', '+L5', ' l6', ' l7', ' l8', ''].join('\n'),
    );
  });

  it('changes far apart make two hunks; an addition shifts the new numbering', () => {
    const after = lines(20, { 2: 'L2', 18: 'L18' });
    expect(unifiedDiff(lines(20), after, 'f')).toBe(
      [
        '--- a/f',
        '+++ b/f',
        '@@ -1,5 +1,5 @@',
        ' l1',
        '-l2',
        '+L2',
        ' l3',
        ' l4',
        ' l5',
        '@@ -15,6 +15,6 @@',
        ' l15',
        ' l16',
        ' l17',
        '-l18',
        '+L18',
        ' l19',
        ' l20',
        '',
      ].join('\n'),
    );
    expect(unifiedDiff('a\nb\nc\n', 'a\nx\ny\nb\nc\n', 'f')).toBe(
      ['--- a/f', '+++ b/f', '@@ -1,3 +1,5 @@', ' a', '+x', '+y', ' b', ' c', ''].join('\n'),
    );
  });

  it('changes within six lines share one hunk', () => {
    const out = unifiedDiff(lines(12), lines(12, { 3: 'L3', 9: 'L9' }), 'f');
    expect(out.match(/^@@/gm)).toHaveLength(1);
    expect(out).toContain('@@ -1,12 +1,12 @@');
  });
});
