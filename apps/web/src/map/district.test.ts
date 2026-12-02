// group: U2U-HARITA
// The map as a pixel city (decision 0043, R3): one block a file up to the cap, and a sign of 8 × 8
// cells for every layer. Expected values are worked out by hand.
import { LAYER_IDS } from '@seyir/core';
import { describe, expect, it } from 'vitest';
import { pathOf } from '../signs.tsx';
import { blocksOf, LAYER_ICONS, MAX_BLOCKS } from './district.tsx';

describe('U2U-HARITA district blocks', () => {
  it('stands one block for each file, up to the cap', () => {
    expect(MAX_BLOCKS).toBe(40);
    expect(blocksOf(0)).toBe(0);
    expect(blocksOf(1)).toBe(1);
    expect(blocksOf(16)).toBe(16);
    expect(blocksOf(40)).toBe(40);
    expect(blocksOf(1499)).toBe(40);
  });

  it('stands no block for a count that is not a whole number of files', () => {
    expect(blocksOf(-3)).toBe(0);
    expect(blocksOf(2.7)).toBe(2);
  });
});

describe('U2U-HARITA district signs', () => {
  it('has a sign of 8 rows of 8 cells for every layer, and nothing more', () => {
    expect(Object.keys(LAYER_ICONS).sort()).toEqual([...LAYER_IDS].sort());
    for (const id of LAYER_IDS) {
      const rows = LAYER_ICONS[id];
      expect(rows).toHaveLength(8);
      for (const row of rows) expect(row).toMatch(/^[.#gbyr]{8}$/);
    }
  });

  it("draws the api sign's two prongs as the first cells of its outline", () => {
    // Row 0 of the api sign is "..#..#..": two one-cell runs at x = 2 and x = 5.
    expect(pathOf(LAYER_ICONS.api).startsWith('M2 0h1v1h-1zM5 0h1v1h-1z')).toBe(true);
    // Its blue face: rows 3 and 4, cells 2 to 5.
    expect(pathOf(LAYER_ICONS.api, 'b')).toBe('M2 3h4v1h-4zM2 4h4v1h-4z');
  });
});
