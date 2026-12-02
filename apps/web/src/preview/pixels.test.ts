// group: U2U-ONIZLEME
// The comparison of two screenshots (docs/14 §5, decision 0030 item 14) on pixel arrays made by hand:
// a channel must change by more than 2 % of 255 (5.1, so 5 is not a change and 6 is), changed pixels
// fall into 16-pixel cells, cells that touch (a corner is enough) make one frame, frames that overlap
// are merged, and a pixel only one image covers counts as changed. Every expected frame below is
// worked out from the cell grid by hand.
import { describe, expect, it } from 'vitest';
import { diffRegions, type Pixels } from './pixels.ts';

/** A plain grey image. */
function image(width: number, height: number, grey = 100): Pixels & { data: Uint8ClampedArray } {
  const data = new Uint8ClampedArray(width * height * 4);
  for (let i = 0; i < data.length; i += 4) {
    data[i] = grey;
    data[i + 1] = grey;
    data[i + 2] = grey;
    data[i + 3] = 255;
  }
  return { width, height, data };
}

/** Adds `by` to one channel of one pixel. */
function nudge(img: Pixels & { data: Uint8ClampedArray }, x: number, y: number, by: number, channel = 0): void {
  const i = (y * img.width + x) * 4 + channel;
  img.data[i] = (img.data[i] ?? 0) + by;
}

describe('[U2U-ONIZLEME] changed regions between two screenshots', () => {
  it('finds nothing in two equal images', () => {
    expect(diffRegions(image(40, 20), image(40, 20))).toEqual({ width: 40, height: 20, changed: 0, regions: [] });
  });

  it('counts a channel as changed only above 2 % of its range', () => {
    const a = image(32, 32);
    const five = image(32, 32);
    nudge(five, 3, 3, 5);
    expect(diffRegions(a, five).changed).toBe(0);
    const six = image(32, 32);
    nudge(six, 3, 3, 6);
    expect(diffRegions(a, six)).toEqual({
      width: 32,
      height: 32,
      changed: 1,
      regions: [{ x: 0, y: 0, width: 16, height: 16 }],
    });
  });

  it('looks at every channel, alpha too', () => {
    for (const channel of [1, 2, 3]) {
      const b = image(16, 16);
      nudge(b, 15, 15, -50, channel);
      expect(diffRegions(image(16, 16), b).regions).toEqual([{ x: 0, y: 0, width: 16, height: 16 }]);
    }
  });

  it('frames each cell group apart when the cells do not touch', () => {
    const b = image(64, 32);
    nudge(b, 5, 5, 40); // cell (0, 0)
    nudge(b, 50, 20, 40); // cell (3, 1)
    expect(diffRegions(image(64, 32), b).regions).toEqual([
      { x: 0, y: 0, width: 16, height: 16 },
      { x: 48, y: 16, width: 16, height: 16 },
    ]);
  });

  it('merges cells that touch at a corner into one frame', () => {
    const b = image(64, 64);
    nudge(b, 15, 15, 40); // cell (0, 0)
    nudge(b, 16, 16, 40); // cell (1, 1)
    nudge(b, 40, 40, 40); // cell (2, 2)
    const d = diffRegions(image(64, 64), b);
    expect(d.changed).toBe(3);
    expect(d.regions).toEqual([{ x: 0, y: 0, width: 48, height: 48 }]);
  });

  it('merges a frame lying inside another one', () => {
    // The border cells of a 5 × 5 grid and the middle cell: two separate groups, one inside the other's frame.
    const b = image(80, 80);
    for (let c = 0; c < 5; c++) {
      for (let r = 0; r < 5; r++) {
        if (c === 0 || r === 0 || c === 4 || r === 4 || (c === 2 && r === 2)) nudge(b, c * 16 + 8, r * 16 + 8, 30);
      }
    }
    const d = diffRegions(image(80, 80), b);
    expect(d.changed).toBe(17);
    expect(d.regions).toEqual([{ x: 0, y: 0, width: 80, height: 80 }]);
  });

  it('keeps a frame inside the image when the last cell is cut', () => {
    const b = image(20, 20);
    nudge(b, 18, 18, 9);
    expect(diffRegions(image(20, 20), b).regions).toEqual([{ x: 16, y: 16, width: 4, height: 4 }]);
  });

  it('counts the part only one image covers as changed', () => {
    const d = diffRegions(image(16, 16), image(16, 32));
    expect(d).toEqual({ width: 16, height: 32, changed: 256, regions: [{ x: 0, y: 16, width: 16, height: 16 }] });
  });

  it('takes another cell size and threshold when given', () => {
    const b = image(8, 8);
    nudge(b, 2, 2, 3);
    nudge(b, 6, 6, 3);
    // 3 is above 1 % of 255 (2.55); with 4-pixel cells the two pixels are in cells (0, 0) and (1, 1), which touch.
    expect(diffRegions(image(8, 8), b, { threshold: 0.01, cell: 4 }).regions).toEqual([
      { x: 0, y: 0, width: 8, height: 8 },
    ]);
    expect(diffRegions(image(8, 8), b).changed).toBe(0);
  });
});
