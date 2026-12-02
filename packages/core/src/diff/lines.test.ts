// group: ENT-API
// The bounded line diff behind the diff route (docs/18 §4). Every hunk below is worked out by hand
// from the two texts: the header numbers as `diff -u` writes them, three lines of context, changes
// closer than two contexts sharing a hunk. The limits make a middle coarse (removed and added
// whole) and cut the hunks at `maxLines`; the counts always cover the whole text. The time it
// takes on hostile texts is measured in the engine's diff tests: core tests carry no clock.
import { describe, expect, it } from 'vitest';
import { lineDiff } from './lines.ts';

const nums = (from: number, to: number, prefix = 'L') =>
  Array.from({ length: to - from + 1 }, (_, i) => `${prefix}${from + i}`);
const shown = (lines: Array<{ op: string; text: string }>) => lines.map((l) => `${l.op}${l.text}`);

describe('[ENT-API] lineDiff', () => {
  it('equal texts have no hunks', () => {
    expect(lineDiff(nums(1, 5), nums(1, 5))).toEqual({
      hunks: [],
      added: 0,
      removed: 0,
      coarse: false,
      truncated: false,
    });
    expect(lineDiff([], [])).toEqual({ hunks: [], added: 0, removed: 0, coarse: false, truncated: false });
  });

  it('one changed line: three lines of context on each side, the removal before the addition', () => {
    const a = nums(1, 10);
    const b = [...nums(1, 4), 'five', ...nums(6, 10)];
    const d = lineDiff(a, b);
    expect([d.added, d.removed, d.coarse, d.truncated]).toEqual([1, 1, false, false]);
    expect(d.hunks).toHaveLength(1);
    expect(d.hunks[0]).toMatchObject({ oldStart: 2, oldLines: 7, newStart: 2, newLines: 7 });
    expect(shown(d.hunks[0]?.lines ?? [])).toEqual([' L2', ' L3', ' L4', '-L5', '+five', ' L6', ' L7', ' L8']);
  });

  it('changes far apart get a hunk each, with the line numbers of each side', () => {
    const a = nums(1, 20);
    const b = [...a];
    b[1] = 'X2';
    b[17] = 'X18';
    const d = lineDiff(a, b);
    expect([d.added, d.removed]).toEqual([2, 2]);
    expect(d.hunks.map(({ lines, ...h }) => h)).toEqual([
      { oldStart: 1, oldLines: 5, newStart: 1, newLines: 5 },
      { oldStart: 15, oldLines: 6, newStart: 15, newLines: 6 },
    ]);
    expect(shown(d.hunks[0]?.lines ?? [])).toEqual([' L1', '-L2', '+X2', ' L3', ' L4', ' L5']);
    expect(shown(d.hunks[1]?.lines ?? [])).toEqual([' L15', ' L16', ' L17', '-L18', '+X18', ' L19', ' L20']);
  });

  it('changes closer than two contexts share one hunk', () => {
    // One line of context: lines 3 and 5 change with one unchanged line between, so one hunk.
    const a = nums(1, 8);
    const b = [...a];
    b[2] = 'X3';
    b[4] = 'X5';
    const d = lineDiff(a, b, { context: 1 });
    expect(d.hunks).toHaveLength(1);
    expect(d.hunks[0]).toMatchObject({ oldStart: 2, oldLines: 5, newStart: 2, newLines: 5 });
    expect(shown(d.hunks[0]?.lines ?? [])).toEqual([' L2', '-L3', '+X3', ' L4', '-L5', '+X5', ' L6']);
  });

  it('a line added in the middle; without context the header names the line it follows', () => {
    const a = ['a', 'b', 'c', 'd'];
    const b = ['a', 'b', 'N', 'c', 'd'];
    const d = lineDiff(a, b);
    expect(d.hunks).toEqual([
      {
        oldStart: 1,
        oldLines: 4,
        newStart: 1,
        newLines: 5,
        lines: [
          { op: ' ', text: 'a' },
          { op: ' ', text: 'b' },
          { op: '+', text: 'N' },
          { op: ' ', text: 'c' },
          { op: ' ', text: 'd' },
        ],
      },
    ]);
    expect(lineDiff(a, b, { context: 0 }).hunks).toEqual([
      { oldStart: 2, oldLines: 0, newStart: 3, newLines: 1, lines: [{ op: '+', text: 'N' }] },
    ]);
  });

  it('a new file and a deleted file', () => {
    expect(lineDiff([], ['x', 'y'])).toEqual({
      hunks: [
        {
          oldStart: 0,
          oldLines: 0,
          newStart: 1,
          newLines: 2,
          lines: [
            { op: '+', text: 'x' },
            { op: '+', text: 'y' },
          ],
        },
      ],
      added: 2,
      removed: 0,
      coarse: false,
      truncated: false,
    });
    expect(lineDiff(['x', 'y'], [])).toMatchObject({
      hunks: [{ oldStart: 1, oldLines: 2, newStart: 0, newLines: 0 }],
      added: 0,
      removed: 2,
    });
  });

  it('a middle past the edit limit is shown coarse: removed whole, then added whole', () => {
    // Three lines replaced by three others need six edits; two are allowed.
    const d = lineDiff(['k', 'a', 'b', 'c', 'z'], ['k', 'x', 'y', 'w', 'z'], { maxEdits: 2 });
    expect([d.coarse, d.added, d.removed]).toEqual([true, 3, 3]);
    expect(d.hunks).toHaveLength(1);
    expect(d.hunks[0]).toMatchObject({ oldStart: 1, oldLines: 5, newStart: 1, newLines: 5 });
    expect(shown(d.hunks[0]?.lines ?? [])).toEqual([' k', '-a', '-b', '-c', '+x', '+y', '+w', ' z']);
    // Within the limit, the same texts are lined up exactly (six edits, nothing in common).
    expect(lineDiff(['k', 'a', 'b', 'c', 'z'], ['k', 'x', 'y', 'w', 'z'], { maxEdits: 6 }).coarse).toBe(false);
  });

  it('a middle past the work limit is shown coarse', () => {
    const d = lineDiff(['a', 'b'], ['c', 'd'], { maxWork: 0 });
    expect([d.coarse, d.added, d.removed]).toEqual([true, 2, 2]);
    expect(shown(d.hunks[0]?.lines ?? [])).toEqual(['-a', '-b', '+c', '+d']);
  });

  it('the hunks stop at maxLines; the counts still cover the whole text', () => {
    const d = lineDiff(nums(0, 9, 'a'), nums(0, 9, 'b'), { maxEdits: 0, maxLines: 5 });
    expect([d.coarse, d.truncated, d.added, d.removed]).toEqual([true, true, 10, 10]);
    expect(d.hunks).toEqual([
      {
        oldStart: 1,
        oldLines: 5,
        newStart: 0,
        newLines: 0,
        lines: nums(0, 4, 'a').map((text) => ({ op: '-', text })),
      },
    ]);
    // A later hunk past the limit is left out whole.
    const a = nums(1, 20);
    const b = [...a];
    b[1] = 'X2';
    b[17] = 'X18';
    const cut = lineDiff(a, b, { maxLines: 6 });
    expect(cut.truncated).toBe(true);
    expect(cut.hunks.map((h) => h.oldStart)).toEqual([1]);
    expect([cut.added, cut.removed]).toEqual([2, 2]);
  });
});
