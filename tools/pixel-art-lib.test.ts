// group: U2U-IZLE
// Making the building's floor pictures (decisions 0041 and 0042). Every picture here is built by hand.
// Ground line pictures are 20 wide: the middle 80% is columns 2–17, 16 pixels, of which at least 70%
// (11.2, so 12) must be stone.
import { describe, expect, it } from 'vitest';
import { blank, cutSky, groundLine, hardAlpha, type Img, mirror, patch, seamless, shrink } from './pixel-art-lib.ts';

type Rgb = [number, number, number];
const WALL: Rgb = [240, 180, 140];
const LIGHT_STONE: Rgb = [200, 200, 220];
const DARK_STONE: Rgb = [160, 160, 175];
const FOOT: Rgb = [40, 30, 30];

function picture(rows: (y: number) => Rgb, height = 30): Img {
  const img = blank(20, height);
  for (let y = 0; y < height; y++) for (let x = 0; x < 20; x++) img.data.set([...rows(y), 255], (y * 20 + x) * 4);
  return img;
}

/** A warm wall over a two-tone slab whose top row is 25. */
const floor = (): Img => picture((y) => (y < 25 ? WALL : y < 27 ? LIGHT_STONE : DARK_STONE));

/** Covers the first `n` middle columns of a row with a dark foot. */
function feet(img: Img, y: number, n: number): Img {
  for (let x = 2; x < 2 + n; x++) img.data.set([...FOOT, 255], (y * 20 + x) * 4);
  return img;
}

const px = (img: Img, x: number, y: number): number[] =>
  Array.from(img.data.subarray((y * img.width + x) * 4, (y * img.width + x) * 4 + 4));

/** A one-row picture from RGBA pixels. */
function row(...pixels: number[][]): Img {
  const img = blank(pixels.length, 1);
  pixels.forEach((p, x) => {
    img.data.set(p, x * 4);
  });
  return img;
}

describe('U2U-IZLE floor ground line', () => {
  it('is the row above a two-tone stone slab', () => {
    expect(groundLine(floor())).toBe(24);
  });

  it('still finds the slab when feet cover four of its sixteen middle pixels', () => {
    // 12 of 16 stone: 12 ≥ 11.2.
    expect(groundLine(feet(floor(), 25, 4))).toBe(24);
  });

  it('drops to the next stone row when feet cover five', () => {
    // 11 of 16 stone: 11 < 11.2, so row 25 is not the slab's top; row 26 is, and people stand on 25.
    expect(groundLine(feet(floor(), 25, 5))).toBe(25);
  });

  it('does not take a warm wall, a pale peach floor or a dark basement wall for stone', () => {
    // Peach (230, 200, 190): bright and only 40 apart, but blue is 40 under red, more than 30.
    for (const c of [WALL, [230, 200, 190] as Rgb, [40, 50, 60] as Rgb]) expect(groundLine(picture(() => c))).toBe(29);
  });

  it('looks twice as far up in a picture stored at twice the resolution', () => {
    // 60 rows, stone from row 30. At scale 2 the search starts at 60 − 32 = 28, so it finds 30; at
    // scale 1 it starts at 60 − 16 = 44 and takes row 44 for the slab's top.
    const tall = picture((y) => (y < 30 ? WALL : LIGHT_STONE), 60);
    expect([groundLine(tall, 2), groundLine(tall)]).toEqual([29, 43]);
  });
});

describe('U2U-IZLE shrinking a picture', () => {
  it('averages the pixels each new one covers', () => {
    const grey = (v: number) => [v, v, v, 255];
    expect(Array.from(shrink(row(grey(0), grey(100), grey(200), grey(40)), 2, 1).data)).toEqual([
      ...grey(50),
      ...grey(120),
    ]);
  });

  it('counts a pixel split between two new ones by the part each covers', () => {
    // 3 → 2: the first covers 0 and half of 90, (0 + 45) / 1.5 = 30; the second half of 90 and 180,
    // (45 + 180) / 1.5 = 150.
    const grey = (v: number) => [v, v, v, 255];
    expect(Array.from(shrink(row(grey(0), grey(90), grey(180)), 2, 1).data)).toEqual([...grey(30), ...grey(150)]);
  });

  it('does not let a see-through pixel lend its colour', () => {
    // Red and a see-through blue: the colour is red, half opaque (127.5 rounds to 128).
    expect(Array.from(shrink(row([200, 0, 0, 255], [0, 0, 200, 0]), 1, 1).data)).toEqual([200, 0, 0, 128]);
  });
});

describe('U2U-IZLE mirroring a picture', () => {
  it('reverses each row', () => {
    const r = [255, 0, 0, 255];
    const g = [0, 255, 0, 255];
    const b = [0, 0, 255, 255];
    expect(Array.from(mirror(row(r, g, b)).data)).toEqual([...b, ...g, ...r]);
  });
});

describe('U2U-IZLE patching an edited picture', () => {
  // 16 × 16 in blocks of 4. The room: red 10x + 5y, green 5x + 10y, blue 100. The edit draws it all
  // lighter and flatter, round(0.8 v + 40) per channel, so its fitted colours are 1.25 e − 50 (blue,
  // which does not vary, is shifted by 100 − 120 = −20).
  const room = (x: number, y: number): Rgb => [10 * x + 5 * y, 5 * x + 10 * y, 100];
  const lighter = (c: Rgb): Rgb => c.map((v) => Math.round(0.8 * v + 40)) as Rgb;
  function paint(f: (x: number, y: number) => Rgb): Img {
    const img = blank(16, 16);
    for (let y = 0; y < 16; y++) for (let x = 0; x < 16; x++) img.data.set([...f(x, y), 255], (y * 16 + x) * 4);
    return img;
  }
  // A person in block (1, 1), pixels 4–7 both ways, whom the edit removed.
  const person = (x: number, y: number): boolean => x >= 4 && x < 8 && y >= 4 && y < 8;
  const withPerson = paint((x, y) => (person(x, y) ? [250, 20, 200] : room(x, y)));
  const edited = paint((x, y) => lighter(room(x, y)));

  it('takes the removed person from the edit, in the original colours', () => {
    const { img } = patch(withPerson, edited, { block: 4 });
    let worst = 0;
    for (let y = 0; y < 16; y++)
      for (let x = 0; x < 16; x++) {
        const want = room(x, y);
        const got = px(img, x, y);
        want.forEach((v, c) => {
          worst = Math.max(worst, Math.abs((got[c] ?? 0) - v));
        });
      }
    // The fitted edit is the room to within rounding: 1.25 × (a rounding of half) is under 1.
    expect(worst).toBeLessThanOrEqual(1);
    expect(px(img, 5, 5).slice(0, 3)).not.toEqual([250, 20, 200]);
  });

  it('changes the person block and the blocks around it, and keeps the rest exactly', () => {
    const { img, changed, gain, offset } = patch(withPerson, edited, { block: 4 });
    // Blocks (0–2, 0–2): 9 of 16.
    expect(changed).toBe(9 / 16);
    expect(gain.map((g) => Math.round(g * 100) / 100)).toEqual([1.25, 1.25, 1]);
    expect(offset.map(Math.round)).toEqual([-50, -50, -20]);
    // Pixel (15, 15) reads between the middles of blocks 3 and 3 (clamped): no share of the edit.
    expect(px(img, 15, 15)).toEqual([225, 225, 100, 255]);
  });

  it('keeps the original exactly where the edit only changed the colours', () => {
    const plain = paint(room);
    const { img, changed } = patch(plain, edited, { block: 4 });
    expect(changed).toBe(0);
    expect(Array.from(img.data)).toEqual(Array.from(plain.data));
  });

  it('can be given its colour line, for an edit of a different room', () => {
    // The line the edit is known to need, and no tint: the same 9 blocks, the same colours.
    const fit = { gain: [1.25, 1.25, 1] as Rgb, offset: [-50, -50, -20] as Rgb };
    const { img, changed, gain } = patch(withPerson, edited, { block: 4, radius: 0, fit });
    expect(changed).toBe(9 / 16);
    expect(gain).toEqual([1.25, 1.25, 1]);
    expect(px(img, 5, 5).slice(0, 3)).toEqual(room(5, 5).map((v) => expect.closeTo(v, 0)));
  });

  it('takes every pixel from the edit when told the room is a different one', () => {
    // Nothing of the original is kept, not even far from the person: (15, 15) is the edit's
    // round(0.8 × 225 + 40) = 220, fitted back to 1.25 × 220 − 50 = 225; the person is gone.
    const fit = { gain: [1.25, 1.25, 1] as Rgb, offset: [-50, -50, -20] as Rgb };
    const { img, changed } = patch(withPerson, edited, { block: 4, radius: 0, fit, whole: true });
    expect(changed).toBe(1);
    expect(px(img, 15, 15)).toEqual([225, 225, 100, 255]);
    expect(px(img, 5, 5).slice(0, 3)).toEqual(room(5, 5).map((v) => expect.closeTo(v, 0)));
  });
});

describe('U2U-IZLE patching an edit tinted differently from place to place', () => {
  // 32 × 16 in blocks of 4: 8 × 4 blocks. The room: red 5x + 5y, green 3x + 6y, blue 100. The edit
  // is lighter everywhere and its left half (x < 16) is also 40 redder: no one straight line fits
  // both halves, so the halves' blocks differ by about 40 from any line. Within 1 block, the median of
  // a block's neighbours always comes from its own half (at the seam, 6 of 9 or 4 of 6 are on its
  // side), so the tint is fitted block by block.
  const room = (x: number, y: number): Rgb => [5 * x + 5 * y, 3 * x + 6 * y, 100];
  const tinted = (x: number, y: number): Rgb => {
    const [r, g, b] = room(x, y).map((v) => Math.round(0.8 * v + 40)) as Rgb;
    return [x < 16 ? r + 40 : r, g, b];
  };
  function paint(f: (x: number, y: number) => Rgb): Img {
    const img = blank(32, 16);
    for (let y = 0; y < 16; y++) for (let x = 0; x < 32; x++) img.data.set([...f(x, y), 255], (y * 32 + x) * 4);
    return img;
  }

  it('fits the tint and keeps the original exactly', () => {
    const plain = paint(room);
    const { img, changed } = patch(plain, paint(tinted), { block: 4, threshold: 16, radius: 1 });
    expect(changed).toBe(0);
    expect(Array.from(img.data)).toEqual(Array.from(plain.data));
  });

  it('still finds a removed person in a tinted half', () => {
    // A person in block (6, 2), pixels 24–27 by 8–11: it and the blocks around it, columns 5–7 by
    // rows 1–3, are 9 of 32.
    const person = (x: number, y: number): boolean => x >= 24 && x < 28 && y >= 8 && y < 12;
    const withPerson = paint((x, y) => (person(x, y) ? [250, 20, 200] : room(x, y)));
    const { changed } = patch(withPerson, paint(tinted), { block: 4, threshold: 16, radius: 1 });
    expect(changed).toBe(9 / 32);
  });

  it('without a tint fit takes the tinted parts from the edit', () => {
    const plain = paint(room);
    expect(patch(plain, paint(tinted), { block: 4, threshold: 16, radius: 0 }).changed).toBeGreaterThan(0);
  });
});

describe('U2U-IZLE cutting the sky out of the style frame', () => {
  // 14 × 12. An object: a dark ring at x and y 2–9 (28 pixels) round a 6 × 6 inside at 3–8.
  const SKY: Rgb = [60, 150, 250];
  const INK: Rgb = [10, 10, 20];
  const LEAF: Rgb = [100, 200, 40];
  const ring = (x: number, y: number): boolean =>
    x >= 2 && x <= 9 && y >= 2 && y <= 9 && (x === 2 || x === 9 || y === 2 || y === 9);
  const inside = (x: number, y: number): boolean => x >= 3 && x <= 8 && y >= 3 && y <= 8;
  function paint(f: (x: number, y: number) => Rgb): Img {
    const img = blank(14, 12);
    for (let y = 0; y < 12; y++) for (let x = 0; x < 14; x++) img.data.set([...f(x, y), 255], (y * 14 + x) * 4);
    return img;
  }
  const object = (fill: Rgb) => paint((x, y) => (ring(x, y) ? INK : inside(x, y) ? fill : SKY));
  const alpha = (img: Img, points: Array<[number, number]>): number[] =>
    points.map(([x, y]) => img.data[(y * img.width + x) * 4 + 3] ?? -1);

  it('clears the sky round an outlined object and keeps the object', () => {
    // (1, 5) and (10, 10) touch the ring: they are in the grown outline and join the sky by colour.
    const out = cutSky(object(LEAF));
    expect(
      alpha(out, [
        [0, 0],
        [1, 5],
        [10, 10],
        [13, 11],
      ]),
    ).toEqual([0, 0, 0, 0]);
    expect(
      alpha(out, [
        [2, 2],
        [3, 3],
        [5, 5],
        [9, 9],
      ]),
    ).toEqual([255, 255, 255, 255]);
  });

  it('lets no sky into an object through a one-pixel gap in its outline', () => {
    // The gap's pixel is sky coloured and goes; the leaf beside it differs by 40 + 50 + 210 = 300.
    const gap = paint((x, y) => (x === 2 && y === 5 ? SKY : ring(x, y) ? INK : inside(x, y) ? LEAF : SKY));
    expect(
      alpha(cutSky(gap), [
        [2, 5],
        [3, 5],
        [5, 5],
      ]),
    ).toEqual([0, 255, 255]);
  });

  it('clears a small closed pocket of sky blue, not glass and not a larger one', () => {
    // The pocket is 36 pixels; the ring stays, being 28, not under 24.
    expect(
      alpha(cutSky(object(SKY)), [
        [2, 2],
        [3, 3],
        [5, 5],
      ]),
    ).toEqual([255, 0, 0]);
    expect(alpha(cutSky(object([170, 220, 250])), [[5, 5]])).toEqual([255]);
    expect(alpha(cutSky(object(SKY), { pocket: 35 }), [[5, 5]])).toEqual([255]);
  });

  it('floods a pocket from a seed through blue or far-tree teal only', () => {
    // The seed reaches 4–7 (the rest of the inside is in the grown outline), and the two ring
    // passes the inside's edge and then its corners.
    const seeds = [[5, 5]] as const;
    expect(alpha(cutSky(object(SKY), { pocket: 0 }), [[5, 5]])).toEqual([255]);
    expect(
      alpha(cutSky(object(SKY), { pocket: 0, seeds }), [
        [2, 2],
        [3, 3],
        [5, 5],
      ]),
    ).toEqual([255, 0, 0]);
    expect(alpha(cutSky(object([60, 170, 110]), { pocket: 0, seeds }), [[5, 5]])).toEqual([0]);
    expect(alpha(cutSky(object(LEAF), { pocket: 0, seeds }), [[5, 5]])).toEqual([255]);
  });

  it('clears a speck the sky surrounds and keeps one standing on the edge', () => {
    const block = (x0: number, y0: number) =>
      paint((x, y) => (x >= x0 && x <= x0 + 1 && y >= y0 && y <= y0 + 1 ? INK : SKY));
    expect(alpha(cutSky(block(5, 5)), [[5, 5]])).toEqual([0]);
    expect(alpha(cutSky(block(5, 10)), [[5, 11]])).toEqual([255]);
  });
});

describe('U2U-IZLE hard edges and seamless tiles', () => {
  it('makes every pixel opaque or transparent at 128', () => {
    const out = hardAlpha(row([10, 20, 30, 127], [10, 20, 30, 128]));
    expect(Array.from(out.data)).toEqual([10, 20, 30, 0, 10, 20, 30, 255]);
  });

  it('fades the first columns from the ones after the end', () => {
    // 6 → 4 with an overlap of 2: column 0 is column 4 (40), column 1 half of 10 and half of 50.
    const grey = (v: number) => [v, v, v, 255];
    const out = seamless(row(grey(0), grey(10), grey(20), grey(30), grey(40), grey(50)), 2);
    expect(Array.from(out.data)).toEqual([...grey(40), ...grey(30), ...grey(20), ...grey(30)]);
  });
});
