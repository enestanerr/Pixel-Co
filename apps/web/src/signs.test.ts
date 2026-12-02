// group: U2U-IZLE
// The signs' drawing (decision 0043): the outline is every empty cell next to a filled one, corners
// included, and a grid becomes one path of row runs. Every expected grid and path is written by hand.
import { describe, expect, it } from 'vitest';
import { outlineOf, pathOf, TONE_SIGN } from './signs.tsx';

describe('[U2U-IZLE] pixel signs', () => {
  it('a single cell in the middle is ringed on all eight sides', () => {
    expect(outlineOf(['...', '.#.', '...'])).toEqual(['###', '#.#', '###']);
  });

  it('a cell in the corner is ringed only where the grid goes on', () => {
    expect(outlineOf(['#..', '...', '...'])).toEqual(['.#.', '##.', '...']);
  });

  it('a filled cell is never part of the outline, and a far cell stays empty', () => {
    expect(outlineOf(['##...', '.....', '.....'])).toEqual(['..#..', '###..', '.....']);
  });

  it('each run of cells in a row is one rectangle', () => {
    expect(pathOf(['.##', '#.#'])).toBe('M1 0h2v1h-2zM0 1h1v1h-1zM2 1h1v1h-1z');
  });

  it('a path can be drawn for another mark, and a grid without it is empty', () => {
    expect(pathOf(['.gg', 'g..'], 'g')).toBe('M1 0h2v1h-2zM0 1h1v1h-1z');
    expect(pathOf(['...'], 'g')).toBe('');
  });

  it('red is the cross alone: only a real error is drawn in it', () => {
    expect(Object.entries(TONE_SIGN).filter(([, sign]) => sign === 'cross')).toEqual([['bad', 'cross']]);
    expect(TONE_SIGN.risk).toBe('bang');
  });
});
