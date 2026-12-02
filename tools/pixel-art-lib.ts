// Turns generated pixel-art sheets into real pixel art (decision 0035): an image model draws a
// sheet at about four to eight screen pixels per art pixel, never on an exact grid, with soft
// edges. These functions find the grid, take one colour per cell, cut the sheet into its parts at
// the flat magenta bars between them, cut a sprite out of its flat background and reduce the
// colours. PNG is read and written with node:zlib alone, so no image library is added.
import { crc32, deflateSync, inflateSync } from 'node:zlib';

/** RGBA pixels, four bytes each, row by row. */
export interface Img {
  width: number;
  height: number;
  data: Uint8Array;
}

export const blank = (width: number, height: number): Img => ({
  width,
  height,
  data: new Uint8Array(width * height * 4),
});

const SIGNATURE = Uint8Array.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

/** Reads an 8-bit, non-interlaced PNG of colour type 2 (RGB), 6 (RGBA) or 3 (palette). */
export function decodePng(bytes: Uint8Array): Img {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  if (!SIGNATURE.every((b, i) => bytes[i] === b)) throw new Error('not a PNG');
  let width = 0;
  let height = 0;
  let type = 0;
  let palette = new Uint8Array(0);
  let alpha = new Uint8Array(0);
  const idat: Uint8Array[] = [];
  for (let at = 8; at < bytes.length; ) {
    const length = view.getUint32(at);
    const name = String.fromCharCode(...bytes.subarray(at + 4, at + 8));
    const body = bytes.subarray(at + 8, at + 8 + length);
    if (name === 'IHDR') {
      width = view.getUint32(at + 8);
      height = view.getUint32(at + 12);
      const depth = body[8];
      type = body[9] ?? 0;
      if (depth !== 8 || body[12] !== 0 || ![2, 3, 6].includes(type)) {
        throw new Error(`unsupported PNG: depth ${depth}, type ${type}, interlace ${body[12]}`);
      }
    } else if (name === 'PLTE') palette = Uint8Array.from(body);
    else if (name === 'tRNS') alpha = Uint8Array.from(body);
    else if (name === 'IDAT') idat.push(body);
    at += 12 + length;
  }
  const channels = type === 6 ? 4 : type === 2 ? 3 : 1;
  const raw = inflateSync(Buffer.concat(idat));
  const stride = width * channels;
  const rows = new Uint8Array(height * stride);
  for (let y = 0; y < height; y++) {
    const filter = raw[y * (stride + 1)];
    const src = raw.subarray(y * (stride + 1) + 1, (y + 1) * (stride + 1));
    const out = rows.subarray(y * stride, (y + 1) * stride);
    const prev = y > 0 ? rows.subarray((y - 1) * stride, y * stride) : undefined;
    for (let i = 0; i < stride; i++) {
      const a = i >= channels ? (out[i - channels] ?? 0) : 0;
      const b = prev ? (prev[i] ?? 0) : 0;
      const c = prev && i >= channels ? (prev[i - channels] ?? 0) : 0;
      const x = src[i] ?? 0;
      let v = x;
      if (filter === 1) v = x + a;
      else if (filter === 2) v = x + b;
      else if (filter === 3) v = x + ((a + b) >> 1);
      else if (filter === 4) {
        const p = a + b - c;
        const pa = Math.abs(p - a);
        const pb = Math.abs(p - b);
        const pc = Math.abs(p - c);
        v = x + (pa <= pb && pa <= pc ? a : pb <= pc ? b : c);
      }
      out[i] = v & 0xff;
    }
  }
  const img = blank(width, height);
  for (let p = 0; p < width * height; p++) {
    if (channels === 1) {
      const k = rows[p] ?? 0;
      img.data.set([palette[k * 3] ?? 0, palette[k * 3 + 1] ?? 0, palette[k * 3 + 2] ?? 0, alpha[k] ?? 255], p * 4);
    } else {
      img.data.set([rows[p * channels] ?? 0, rows[p * channels + 1] ?? 0, rows[p * channels + 2] ?? 0], p * 4);
      img.data[p * 4 + 3] = channels === 4 ? (rows[p * 4 + 3] ?? 255) : 255;
    }
  }
  return img;
}

function chunk(name: string, body: Uint8Array): Uint8Array {
  const out = new Uint8Array(12 + body.length);
  const view = new DataView(out.buffer);
  view.setUint32(0, body.length);
  out.set(Buffer.from(name, 'latin1'), 4);
  out.set(body, 8);
  view.setUint32(8 + body.length, crc32(out.subarray(4, 8 + body.length)));
  return out;
}

/**
 * Writes the image as a palette PNG when it has at most 256 colours (pixel art always does after
 * `reduceColours`), else as RGBA. Fully transparent pixels become one transparent entry.
 */
export function encodePng(img: Img): Uint8Array {
  const index = new Map<number, number>();
  const keyOf = (p: number): number => {
    const d = img.data;
    return (d[p * 4 + 3] ?? 0) === 0
      ? 0
      : (((d[p * 4] ?? 0) << 24) | ((d[p * 4 + 1] ?? 0) << 16) | ((d[p * 4 + 2] ?? 0) << 8) | (d[p * 4 + 3] ?? 0)) >>>
          0;
  };
  for (let p = 0; p < img.width * img.height && index.size <= 256; p++) {
    const k = keyOf(p);
    if (!index.has(k)) index.set(k, index.size);
  }
  const paletted = index.size <= 256;
  const channels = paletted ? 1 : 4;
  const stride = img.width * channels;
  const raw = new Uint8Array(img.height * (stride + 1));
  for (let y = 0; y < img.height; y++) {
    for (let x = 0; x < img.width; x++) {
      const p = y * img.width + x;
      const at = y * (stride + 1) + 1 + x * channels;
      if (paletted) raw[at] = index.get(keyOf(p)) ?? 0;
      else raw.set(img.data.subarray(p * 4, p * 4 + 4), at);
    }
  }
  const head = new Uint8Array(13);
  const hv = new DataView(head.buffer);
  hv.setUint32(0, img.width);
  hv.setUint32(4, img.height);
  head.set([8, paletted ? 3 : 6, 0, 0, 0], 8);
  const parts = [SIGNATURE, chunk('IHDR', head)];
  if (paletted) {
    const plte = new Uint8Array(index.size * 3);
    const trns = new Uint8Array(index.size);
    for (const [k, i] of index) {
      plte.set([(k >>> 24) & 0xff, (k >>> 16) & 0xff, (k >>> 8) & 0xff], i * 3);
      trns[i] = k & 0xff;
    }
    parts.push(chunk('PLTE', plte));
    if (trns.some((a) => a !== 255)) parts.push(chunk('tRNS', trns));
  }
  parts.push(chunk('IDAT', deflateSync(raw, { level: 9 })), chunk('IEND', new Uint8Array(0)));
  return Buffer.concat(parts);
}

const at = (img: Img, x: number, y: number): number => (y * img.width + x) * 4;

/** A part of the image. */
export function crop(img: Img, x: number, y: number, width: number, height: number): Img {
  const out = blank(width, height);
  for (let row = 0; row < height; row++) {
    out.data.set(img.data.subarray(at(img, x, y + row), at(img, x + width, y + row)), row * width * 4);
  }
  return out;
}

/** Flat magenta, the colour the sheets put between their parts. */
export const isMagenta = (r: number, g: number, b: number): boolean => r > 190 && g < 90 && b > 190;

/** The runs of rows that are not magenta bars, each at least `min` rows high. */
export function splitRows(img: Img, min = 16): Array<{ y: number; height: number }> {
  const parts: Array<{ y: number; height: number }> = [];
  let start = -1;
  for (let y = 0; y <= img.height; y++) {
    let magenta = 0;
    if (y < img.height) {
      for (let x = 0; x < img.width; x++) {
        const p = at(img, x, y);
        if (isMagenta(img.data[p] ?? 0, img.data[p + 1] ?? 0, img.data[p + 2] ?? 0)) magenta++;
      }
    }
    const bar = y === img.height || magenta > img.width * 0.6;
    if (!bar && start < 0) start = y;
    if (bar && start >= 0) {
      if (y - start >= min) parts.push({ y: start, height: y - start });
      start = -1;
    }
  }
  return parts;
}

const diff = (img: Img, a: number, b: number): number =>
  Math.abs((img.data[a] ?? 0) - (img.data[b] ?? 0)) +
  Math.abs((img.data[a + 1] ?? 0) - (img.data[b + 1] ?? 0)) +
  Math.abs((img.data[a + 2] ?? 0) - (img.data[b + 2] ?? 0));

/**
 * The art pixel's size and where the grid starts, along one axis: the size and offset whose grid
 * lines fall on the strongest colour edges. Sizes from 3 to 16 screen pixels, in 0.05 steps.
 */
export function findGrid(img: Img, axis: 'x' | 'y'): { cell: number; offset: number } {
  const best = gridScores(img, axis);
  const max = Math.max(...best.map((s) => s.score));
  const pick = best.find((s) => s.score >= max * 0.85) ?? best[0] ?? { cell: 4, offset: 0 };
  return { cell: Math.round(pick.cell * 100) / 100, offset: pick.offset };
}

/**
 * Art pixels are square: one size for both axes, the finest whose summed score along x and y is
 * close to the best, each axis with its own offset.
 */
export function findSquareGrid(img: Img): { x: { cell: number; offset: number }; y: { cell: number; offset: number } } {
  const xs = gridScores(img, 'x');
  const ys = gridScores(img, 'y');
  const sums = xs.map((s, i) => s.score / Math.max(1e-9, maxOf(xs)) + (ys[i]?.score ?? 0) / Math.max(1e-9, maxOf(ys)));
  const max = Math.max(...sums);
  const i = Math.max(
    0,
    sums.findIndex((s) => s >= max * 0.85),
  );
  const cell = Math.round((xs[i]?.cell ?? 4) * 100) / 100;
  return { x: { cell, offset: xs[i]?.offset ?? 0 }, y: { cell, offset: ys[i]?.offset ?? 0 } };
}

const maxOf = (s: Array<{ score: number }>): number => Math.max(...s.map((v) => v.score));

/** The offset whose grid lines of the given size fall on the strongest edges. */
export function bestOffset(img: Img, axis: 'x' | 'y', cell: number): number {
  const edge = edges(img, axis);
  let best = { offset: 0, score: -Infinity };
  for (let offset = 0; offset < cell; offset += 0.25) {
    let sum = 0;
    let n = 0;
    for (let line = offset; line < edge.length; line += cell) {
      sum += edge[Math.round(line)] ?? 0;
      n++;
    }
    if (sum / n > best.score) best = { offset, score: sum / n };
  }
  return best.offset;
}

/** How much the colour changes between each line and the one before it, along one axis. */
function edges(img: Img, axis: 'x' | 'y'): Float64Array {
  const length = axis === 'x' ? img.width : img.height;
  const across = axis === 'x' ? img.height : img.width;
  const edge = new Float64Array(length);
  for (let i = 1; i < length; i++) {
    let sum = 0;
    for (let j = 0; j < across; j += 2) {
      sum += axis === 'x' ? diff(img, at(img, i, j), at(img, i - 1, j)) : diff(img, at(img, j, i), at(img, j, i - 1));
    }
    edge[i] = sum;
  }
  return edge;
}

/** For each size from 3 to 16 in 0.05 steps, the best offset and its score. */
function gridScores(img: Img, axis: 'x' | 'y'): Array<{ cell: number; offset: number; score: number }> {
  const edge = edges(img, axis);
  const length = edge.length;
  const mean = edge.reduce((s, v) => s + v, 0) / length;
  // A grid of twice the true size also lands on edges only, so it scores as well; a grid of half the
  // size lands between edges half the time and scores about half. So the answer is the finest size
  // whose best offset scores close to the best of all.
  const bySize: Array<{ cell: number; offset: number; score: number }> = [];
  for (let step = 0; step <= 260; step++) {
    const cell = 3 + step * 0.05;
    let top = { cell, offset: 0, score: -Infinity };
    for (let offset = 0; offset < cell; offset += 0.5) {
      let sum = 0;
      let n = 0;
      for (let line = offset; line < length; line += cell) {
        sum += edge[Math.round(line)] ?? 0;
        n++;
      }
      const score = sum / n - mean;
      if (score > top.score) top = { cell, offset, score };
    }
    bySize.push(top);
  }
  return bySize;
}

/**
 * One pixel per grid cell: the most common colour of the cell's middle half (colours are compared at
 * five bits a channel, and the winning group's average is kept).
 */
export function sample(
  img: Img,
  gx: { cell: number; offset: number },
  gy: { cell: number; offset: number },
  { inset = 0.25, bits = 5 }: { inset?: number; bits?: number } = {},
): Img {
  const cols = Math.floor((img.width - gx.offset) / gx.cell);
  const rows = Math.floor((img.height - gy.offset) / gy.cell);
  const shift = 8 - bits;
  const out = blank(cols, rows);
  for (let cy = 0; cy < rows; cy++) {
    for (let cx = 0; cx < cols; cx++) {
      const x0 = Math.floor(gx.offset + (cx + inset) * gx.cell);
      const x1 = Math.max(x0 + 1, Math.floor(gx.offset + (cx + 1 - inset) * gx.cell));
      const y0 = Math.floor(gy.offset + (cy + inset) * gy.cell);
      const y1 = Math.max(y0 + 1, Math.floor(gy.offset + (cy + 1 - inset) * gy.cell));
      const groups = new Map<number, number[]>();
      for (let y = y0; y < y1 && y < img.height; y++) {
        for (let x = x0; x < x1 && x < img.width; x++) {
          const p = at(img, x, y);
          const d = img.data;
          const key =
            (((d[p] ?? 0) >> shift) << 24) |
            (((d[p + 1] ?? 0) >> shift) << 16) |
            (((d[p + 2] ?? 0) >> shift) << 8) |
            ((d[p + 3] ?? 0) >> shift);
          const g = groups.get(key) ?? [0, 0, 0, 0, 0];
          g[0] = (g[0] ?? 0) + 1;
          for (let c = 0; c < 4; c++) g[c + 1] = (g[c + 1] ?? 0) + (d[p + c] ?? 0);
          groups.set(key, g);
        }
      }
      let top: number[] = [1, 0, 0, 0, 0];
      for (const g of groups.values()) if ((g[0] ?? 0) > (top[0] ?? 0)) top = g;
      const n = top[0] ?? 1;
      out.data.set(
        [1, 2, 3, 4].map((c) => Math.round((top[c] ?? 0) / n)),
        at(out, cx, cy),
      );
    }
  }
  return out;
}

/** Reduces the colours to at most `count` by median cut; transparent pixels stay transparent. */
export function reduceColours(img: Img, count: number): Img {
  const pixels: number[][] = [];
  for (let p = 0; p < img.width * img.height; p++) {
    if ((img.data[p * 4 + 3] ?? 0) > 0) pixels.push([0, 1, 2].map((c) => img.data[p * 4 + c] ?? 0));
  }
  const boxes: number[][][] = [pixels];
  while (boxes.length < count) {
    let pick = -1;
    let span = 0;
    let axis = 0;
    boxes.forEach((box, i) => {
      if (box.length < 2) return;
      for (let c = 0; c < 3; c++) {
        // A loop, not Math.max(...values): a full-size image has too many pixels for spread arguments.
        let lo = 255;
        let hi = 0;
        for (const v of box) {
          const value = v[c] ?? 0;
          if (value < lo) lo = value;
          if (value > hi) hi = value;
        }
        const s = hi - lo;
        if (s > span) {
          span = s;
          pick = i;
          axis = c;
        }
      }
    });
    if (pick < 0 || span === 0) break;
    const box = (boxes[pick] ?? []).sort((a, b) => (a[axis] ?? 0) - (b[axis] ?? 0));
    const half = box.length >> 1;
    boxes.splice(pick, 1, box.slice(0, half), box.slice(half));
  }
  const palette = boxes
    .filter((b) => b.length > 0)
    .map((b) => [0, 1, 2].map((c) => Math.round(b.reduce((s, v) => s + (v[c] ?? 0), 0) / b.length)));
  const out = blank(img.width, img.height);
  for (let p = 0; p < img.width * img.height; p++) {
    if ((img.data[p * 4 + 3] ?? 0) === 0) continue;
    let best: number[] = palette[0] ?? [0, 0, 0];
    let bestD = Infinity;
    for (const colour of palette) {
      const d = [0, 1, 2].reduce((s, c) => s + ((img.data[p * 4 + c] ?? 0) - (colour[c] ?? 0)) ** 2, 0);
      if (d < bestD) {
        bestD = d;
        best = colour;
      }
    }
    out.data.set([...best, 255], p * 4);
  }
  return out;
}

/**
 * The row people stand on in a floor strip: the dark line just above the slab. The slab is stone:
 * light, nearly grey and no warmer than lavender (brightest channel over 150, channels within 50 of
 * each other, blue at most 30 under red), whatever its shade, since a slab is drawn in two or three
 * tones with mortar lines. Its top is the highest of the bottom 16 rows (16 × `scale` for a picture
 * stored at `scale` times the art's resolution) whose middle 80% is at least 70% stone: props stand
 * on the slab and their feet may cover a little of its top row. A warm wall or a dark basement wall
 * is not stone. Returns the bottom row when no slab is found.
 */
export function groundLine(img: Img, scale = 1): number {
  const x0 = Math.floor(img.width * 0.1);
  const x1 = Math.floor(img.width * 0.9);
  const stone = (y: number): boolean => {
    let n = 0;
    for (let x = x0; x < x1; x++) {
      const p = at(img, x, y);
      const r = img.data[p] ?? 0;
      const g = img.data[p + 1] ?? 0;
      const b = img.data[p + 2] ?? 0;
      const hi = Math.max(r, g, b);
      if (hi > 150 && hi - Math.min(r, g, b) < 50 && b >= r - 30) n++;
    }
    return n >= (x1 - x0) * 0.7;
  };
  for (let y = Math.max(1, img.height - 16 * scale); y < img.height; y++) if (stone(y)) return y - 1;
  return img.height - 1;
}

/**
 * Area-average resize: every new pixel is the mean of the old pixels it covers, a partly covered one
 * counted by the part it covers, colours weighted by their opacity. Shrinking this way keeps a
 * picture's colours, which picking one old pixel per new one does not.
 */
export function shrink(img: Img, width: number, height: number): Img {
  const out = blank(width, height);
  const sx = img.width / width;
  const sy = img.height / height;
  for (let y = 0; y < height; y++) {
    const y0 = y * sy;
    const y1 = y0 + sy;
    for (let x = 0; x < width; x++) {
      const x0 = x * sx;
      const x1 = x0 + sx;
      let r = 0;
      let g = 0;
      let b = 0;
      let a = 0;
      let area = 0;
      for (let j = Math.floor(y0); j < Math.min(img.height, Math.ceil(y1)); j++) {
        const wy = Math.min(y1, j + 1) - Math.max(y0, j);
        for (let i = Math.floor(x0); i < Math.min(img.width, Math.ceil(x1)); i++) {
          const w = (Math.min(x1, i + 1) - Math.max(x0, i)) * wy;
          if (w <= 0) continue;
          const p = at(img, i, j);
          const alpha = (img.data[p + 3] ?? 0) / 255;
          r += (img.data[p] ?? 0) * alpha * w;
          g += (img.data[p + 1] ?? 0) * alpha * w;
          b += (img.data[p + 2] ?? 0) * alpha * w;
          a += alpha * w;
          area += w;
        }
      }
      if (a > 0) out.data.set([r / a, g / a, b / a, (255 * a) / area].map(Math.round), at(out, x, y));
    }
  }
  return out;
}

/** What `patch` did: the share of blocks it took from the edited picture, and its colour fit. */
export interface Patched {
  img: Img;
  changed: number;
  gain: [number, number, number];
  offset: [number, number, number];
}

/** The middle value; of an even count, the mean of the middle two; of none, 0. */
function median(values: number[]): number {
  const s = [...values].sort((a, b) => a - b);
  const m = s.length;
  if (!m) return 0;
  return m % 2 ? (s[(m - 1) / 2] ?? 0) : ((s[m / 2 - 1] ?? 0) + (s[m / 2] ?? 0)) / 2;
}

/**
 * Takes from an edited picture only what the edit changed. An image model asked to remove the people
 * from a picture redraws all of it: lighter, flatter, softer, and tinted differently from place to
 * place. Here the original is kept wherever the two agree, and the edited picture is used only in the
 * blocks of `block` × `block` pixels whose mean colour still differs by more than `threshold` in some
 * channel once its colours are fitted, and in the blocks around them.
 *
 * The fit has two parts, found in three rounds over the blocks that agree. First a straight line per
 * channel for the whole picture, by least squares over the blocks' mean colours: block means line up
 * where single pixels of a redrawn picture do not quite, so the line is not pulled flat by them. Then,
 * for each block, the median of what the line leaves over in the blocks within `radius` blocks of it,
 * so a tint that changes across the picture is fitted too, while a removed person, a few blocks among
 * many, does not move the median. The pixels taken from the edit are drawn in the fitted colours. The
 * edge between the two fades across one block. Both pictures are the same size and line up.
 *
 * When the edit drew a different room into a copy of the original's shell, nothing of the original
 * room should be kept, only its colours: `whole` takes every pixel from the edit, in the fitted
 * colours, and `fit` gives the straight line (a line fitted between two different rooms means
 * nothing), so only the tint, found where the shell and the walls agree, is fitted. `radius` 0 fits
 * no tint.
 */
export interface PatchOptions {
  block?: number;
  threshold?: number;
  radius?: number;
  fit?: { gain: [number, number, number]; offset: [number, number, number] };
  whole?: boolean;
}

export function patch(original: Img, edited: Img, options: PatchOptions = {}): Patched {
  const { block = 8, threshold = 40, radius = 8, fit, whole = false } = options;
  const { width, height } = original;
  const bw = Math.ceil(width / block);
  const bh = Math.ceil(height / block);
  const nb = bw * bh;
  // Each block's mean per channel, of the edit and of the original.
  const means = new Float64Array(nb * 6);
  const count = new Float64Array(nb);
  for (let y = 0; y < height; y++)
    for (let x = 0; x < width; x++) {
      const k = Math.floor(y / block) * bw + Math.floor(x / block);
      count[k] = (count[k] ?? 0) + 1;
      for (let c = 0; c < 3; c++) {
        means[k * 6 + c] = (means[k * 6 + c] ?? 0) + (edited.data[at(edited, x, y) + c] ?? 0);
        means[k * 6 + 3 + c] = (means[k * 6 + 3 + c] ?? 0) + (original.data[at(original, x, y) + c] ?? 0);
      }
    }
  for (let k = 0; k < nb; k++) for (let i = 0; i < 6; i++) means[k * 6 + i] = (means[k * 6 + i] ?? 0) / (count[k] || 1);
  let flags = new Uint8Array(nb);
  const gain: [number, number, number] = fit ? [...fit.gain] : [1, 1, 1];
  const offset: [number, number, number] = fit ? [...fit.offset] : [0, 0, 0];
  const field = new Float64Array(nb * 3);
  for (let round = 0; round < 3; round++) {
    for (let c = 0; c < 3 && !fit; c++) {
      let n = 0;
      let se = 0;
      let so = 0;
      let see = 0;
      let seo = 0;
      for (let k = 0; k < nb; k++) {
        if (flags[k]) continue;
        const e = means[k * 6 + c] ?? 0;
        const o = means[k * 6 + 3 + c] ?? 0;
        n++;
        se += e;
        so += o;
        see += e * e;
        seo += e * o;
      }
      const ve = n ? see / n - (se / n) ** 2 : 0;
      const g = ve > 1e-9 ? (seo / n - (se / n) * (so / n)) / ve : 1;
      gain[c] = g;
      offset[c] = n ? so / n - g * (se / n) : 0;
    }
    // What the straight line leaves over in each block's mean.
    const rest = new Float64Array(nb * 3);
    for (let k = 0; k < nb; k++)
      for (let c = 0; c < 3; c++)
        rest[k * 3 + c] = (means[k * 6 + 3 + c] ?? 0) - (gain[c] ?? 1) * (means[k * 6 + c] ?? 0) - (offset[c] ?? 0);
    const next = new Uint8Array(nb);
    for (let by = 0; by < bh; by++)
      for (let bx = 0; bx < bw; bx++) {
        const k = by * bw + bx;
        for (let c = 0; c < 3; c++) {
          if (radius <= 0) {
            if (Math.abs(rest[k * 3 + c] ?? 0) > threshold) next[k] = 1;
            continue;
          }
          const near: number[] = [];
          const all: number[] = [];
          for (let ny = Math.max(0, by - radius); ny <= Math.min(bh - 1, by + radius); ny++)
            for (let nx = Math.max(0, bx - radius); nx <= Math.min(bw - 1, bx + radius); nx++) {
              const v = rest[(ny * bw + nx) * 3 + c] ?? 0;
              all.push(v);
              if (!flags[ny * bw + nx]) near.push(v);
            }
          const tint = median(near.length ? near : all);
          field[k * 3 + c] = tint;
          if (Math.abs((rest[k * 3 + c] ?? 0) - tint) > threshold) next[k] = 1;
        }
      }
    flags = next;
  }
  // The blocks around a changed one change too: an edit's edge is seldom on a block's edge.
  const grown = new Uint8Array(nb);
  for (let by = 0; by < bh; by++)
    for (let bx = 0; bx < bw; bx++) {
      let on = 0;
      for (let dy = -1; dy <= 1; dy++)
        for (let dx = -1; dx <= 1; dx++) {
          const nx = bx + dx;
          const ny = by + dy;
          if (nx >= 0 && ny >= 0 && nx < bw && ny < bh && flags[ny * bw + nx]) on = 1;
        }
      grown[by * bw + bx] = on;
    }
  // Each pixel's share of the edited picture, and the block tint, read between block middles.
  const cell = (bx: number, by: number): number =>
    Math.min(bh - 1, Math.max(0, by)) * bw + Math.min(bw - 1, Math.max(0, bx));
  const img = blank(width, height);
  for (let y = 0; y < height; y++) {
    const fy = (y + 0.5) / block - 0.5;
    const y0 = Math.floor(fy);
    const ty = fy - y0;
    for (let x = 0; x < width; x++) {
      const fx = (x + 0.5) / block - 0.5;
      const x0 = Math.floor(fx);
      const tx = fx - x0;
      const k00 = cell(x0, y0);
      const k10 = cell(x0 + 1, y0);
      const k01 = cell(x0, y0 + 1);
      const k11 = cell(x0 + 1, y0 + 1);
      const mix = (v: (k: number) => number): number =>
        (1 - ty) * ((1 - tx) * v(k00) + tx * v(k10)) + ty * ((1 - tx) * v(k01) + tx * v(k11));
      const w = whole ? 1 : mix((k) => grown[k] ?? 0);
      const p = at(original, x, y);
      for (let c = 0; c < 3; c++) {
        const o = original.data[p + c] ?? 0;
        if (w === 0) {
          img.data[p + c] = o;
          continue;
        }
        const tint = mix((k) => field[k * 3 + c] ?? 0);
        const e = (gain[c] ?? 1) * (edited.data[at(edited, x, y) + c] ?? 0) + (offset[c] ?? 0) + tint;
        img.data[p + c] = Math.round(Math.min(255, Math.max(0, w * e + (1 - w) * o)));
      }
      img.data[p + 3] = original.data[p + 3] ?? 255;
    }
  }
  let changed = 0;
  for (const g of grown) changed += g;
  return { img, changed: whole ? 1 : changed / nb, gain, offset };
}

/** The picture mirrored left to right. */
export function mirror(img: Img): Img {
  const out = blank(img.width, img.height);
  for (let y = 0; y < img.height; y++)
    for (let x = 0; x < img.width; x++)
      out.data.set(img.data.subarray(at(img, x, y), at(img, x, y) + 4), at(out, img.width - 1 - x, y));
  return out;
}

/** Options for {@link cutSky}. */
export interface SkyOptions {
  /** Points inside pockets of sky that outlines close in, flooded through backdrop colours only. */
  seeds?: ReadonlyArray<readonly [number, number]>;
  /** The largest closed pocket of sky blue that is taken for sky. */
  pocket?: number;
  /** Things smaller than this that the sky surrounds on every side are taken for sky. */
  speck?: number;
}

const neighbours4 = (p: number, width: number, size: number): number[] => {
  const x = p % width;
  return [
    x > 0 ? p - 1 : -1,
    x < width - 1 ? p + 1 : -1,
    p >= width ? p - width : -1,
    p + width < size ? p + width : -1,
  ];
};

/**
 * A crop of the style frame with the sky behind its objects made transparent (decision 0042). Every
 * object the frame draws has a dark outline; the sky, its clouds and the skyline and trees far behind
 * have none. So the sky is every pixel joined to the top row or a side without crossing an outline,
 * the outline grown by one pixel so that a one-pixel gap in it lets nothing through. Then, in order:
 * the pixels in the grown ring that are the colour of the sky beside them; the pockets outlines close
 * in, flooded from `seeds` through blue or the teal of far trees; small closed pockets of sky blue
 * (between a crane's struts); and specks the sky surrounds (a lit window, a far bird).
 */
export function cutSky(img: Img, options: SkyOptions = {}): Img {
  const { width: w, height: h, data: d } = img;
  const size = w * h;
  const pocket = options.pocket ?? 600;
  const speck = options.speck ?? 24;
  const channel = (p: number, c: number): number => d[p * 4 + c] ?? 0;
  const dark = new Uint8Array(size);
  for (let p = 0; p < size; p++)
    dark[p] = 0.3 * channel(p, 0) + 0.59 * channel(p, 1) + 0.11 * channel(p, 2) < 50 ? 1 : 0;
  const wall = new Uint8Array(size);
  for (let p = 0; p < size; p++) {
    if (!dark[p]) continue;
    const x = p % w;
    const y = (p - x) / w;
    for (let dy = -1; dy <= 1; dy++)
      for (let dx = -1; dx <= 1; dx++)
        if (x + dx >= 0 && x + dx < w && y + dy >= 0 && y + dy < h) wall[(y + dy) * w + x + dx] = 1;
  }
  const sky = new Uint8Array(size);
  const flood = (starts: number[], pass: (p: number) => boolean): void => {
    const stack = starts.filter((p) => !sky[p] && pass(p));
    for (const p of stack) sky[p] = 1;
    while (stack.length > 0) {
      const p = stack.pop() ?? 0;
      for (const q of neighbours4(p, w, size))
        if (q >= 0 && !sky[q] && pass(q)) {
          sky[q] = 1;
          stack.push(q);
        }
    }
  };
  const edge: number[] = [];
  for (let x = 0; x < w; x++) edge.push(x);
  for (let y = 0; y < h; y++) edge.push(y * w, y * w + w - 1);
  flood(edge, (p) => !wall[p]);
  const backdrop = (p: number): boolean => {
    const [r, g, b] = [channel(p, 0), channel(p, 1), channel(p, 2)];
    return (b > 140 && b > r + 60 && b > g + 20) || (g > r + 40 && b > 60);
  };
  for (const [x, y] of options.seeds ?? []) flood([y * w + x], (p) => !wall[p] && backdrop(p));
  // Two passes reach a ring pixel in a corner, whose sky neighbours join only in the first.
  for (let pass = 0; pass < 2; pass++)
    for (let p = 0; p < size; p++) {
      if (sky[p] || dark[p] || !wall[p]) continue;
      const near = neighbours4(p, w, size).some(
        (q) => q >= 0 && sky[q] && [0, 1, 2].reduce((s, c) => s + Math.abs(channel(p, c) - channel(q, c)), 0) < 90,
      );
      if (near) sky[p] = 1;
    }
  // Groups of joined pixels that are not sky; `within` says which pixels may join.
  const groups = (within: (p: number) => boolean): number[][] => {
    const id = new Int32Array(size).fill(-1);
    const found: number[][] = [];
    for (let p0 = 0; p0 < size; p0++) {
      if ((id[p0] ?? -1) >= 0 || !within(p0)) continue;
      const group = [p0];
      id[p0] = found.length;
      for (let k = 0; k < group.length; k++)
        for (const q of neighbours4(group[k] ?? 0, w, size))
          if (q >= 0 && (id[q] ?? 0) < 0 && within(q)) {
            id[q] = found.length;
            group.push(q);
          }
      found.push(group);
    }
    return found;
  };
  for (const group of groups((p) => !sky[p] && !dark[p])) {
    if (group.length > pocket) continue;
    const mean = [0, 1, 2].map((c) => group.reduce((s, p) => s + channel(p, c), 0) / group.length);
    const [r = 0, g = 0, b = 0] = mean;
    if (b > 200 && r < 120 && g > 120 && g < 200) for (const p of group) sky[p] = 1;
  }
  for (const group of groups((p) => !sky[p])) {
    if (group.length >= speck) continue;
    const inside = new Set(group);
    // A pixel on the picture's edge is not surrounded: what stands on the edge stays.
    const surrounded = group.every((p) =>
      neighbours4(p, w, size).every((q) => q >= 0 && (inside.has(q) || sky[q] === 1)),
    );
    if (surrounded) for (const p of group) sky[p] = 1;
  }
  const out: Img = { width: w, height: h, data: Uint8Array.from(d) };
  for (let p = 0; p < size; p++) if (sky[p]) out.data[p * 4 + 3] = 0;
  return out;
}

/** Every pixel fully opaque or fully transparent, split at `cut`; colours are kept. */
export function hardAlpha(img: Img, cut = 128): Img {
  const out: Img = { width: img.width, height: img.height, data: Uint8Array.from(img.data) };
  for (let i = 3; i < out.data.length; i += 4) out.data[i] = (out.data[i] ?? 0) >= cut ? 255 : 0;
  return out;
}

/**
 * A picture that repeats left to right without a seam: `overlap` columns narrower, its first
 * `overlap` columns fading from the columns that follow its end into its own. Its last column then
 * runs on into its first as the original runs on past the end.
 */
export function seamless(img: Img, overlap: number): Img {
  const width = img.width - overlap;
  const out = blank(width, img.height);
  for (let y = 0; y < img.height; y++)
    for (let x = 0; x < width; x++) {
      const t = x < overlap ? x / overlap : 1;
      for (let c = 0; c < 4; c++) {
        const own = img.data[at(img, x, y) + c] ?? 0;
        const next = x < overlap ? (img.data[at(img, x + width, y) + c] ?? 0) : own;
        out.data[at(out, x, y) + c] = Math.round(t * own + (1 - t) * next);
      }
    }
  return out;
}

/** The image cut or widened to `width` about its middle; widening repeats the edge columns. */
export function fitWidth(img: Img, width: number): Img {
  const out = blank(width, img.height);
  const shift = Math.floor((img.width - width) / 2);
  for (let y = 0; y < img.height; y++) {
    for (let x = 0; x < width; x++) {
      const sx = Math.min(img.width - 1, Math.max(0, x + shift));
      out.data.set(img.data.subarray(at(img, sx, y), at(img, sx, y) + 4), at(out, x, y));
    }
  }
  return out;
}

/**
 * Removes lone pixels: a pixel that matches at most one of its eight neighbours takes the colour
 * that at least `majority` of them share. One-pixel lines keep two matching neighbours and stay.
 */
export function despeckle(img: Img, majority = 5): Img {
  const out: Img = { width: img.width, height: img.height, data: Uint8Array.from(img.data) };
  const key = (p: number): number =>
    ((img.data[p] ?? 0) << 24) |
    ((img.data[p + 1] ?? 0) << 16) |
    ((img.data[p + 2] ?? 0) << 8) |
    (img.data[p + 3] ?? 0);
  for (let y = 1; y < img.height - 1; y++) {
    for (let x = 1; x < img.width - 1; x++) {
      const self = key(at(img, x, y));
      const counts = new Map<number, { n: number; p: number }>();
      let same = 0;
      for (let dy = -1; dy <= 1; dy++) {
        for (let dx = -1; dx <= 1; dx++) {
          if (dx === 0 && dy === 0) continue;
          const p = at(img, x + dx, y + dy);
          const k = key(p);
          if (k === self) same++;
          const c = counts.get(k) ?? { n: 0, p };
          c.n++;
          counts.set(k, c);
        }
      }
      if (same > 1) continue;
      for (const c of counts.values()) {
        if (c.n >= majority) out.data.set(img.data.subarray(c.p, c.p + 4), at(out, x, y));
      }
    }
  }
  return out;
}

/**
 * Makes the flat background around a sprite transparent: every pixel joined to the image's edge
 * through pixels within `tolerance` of the background colour.
 */
export function cutOut(img: Img, tolerance = 40): Img {
  const out: Img = { width: img.width, height: img.height, data: Uint8Array.from(img.data) };
  // The background is the most common colour along the border, not one corner, which a figure or a
  // stray pixel may touch.
  const border = new Map<number, { n: number; p: number }>();
  const tally = (x: number, y: number): void => {
    const p = at(img, x, y);
    const key = ((img.data[p] ?? 0) << 16) | ((img.data[p + 1] ?? 0) << 8) | (img.data[p + 2] ?? 0);
    const c = border.get(key) ?? { n: 0, p };
    c.n++;
    border.set(key, c);
  };
  for (let x = 0; x < img.width; x++) {
    tally(x, 0);
    tally(x, img.height - 1);
  }
  for (let y = 0; y < img.height; y++) {
    tally(0, y);
    tally(img.width - 1, y);
  }
  let common = { n: 0, p: 0 };
  for (const c of border.values()) if (c.n > common.n) common = c;
  const bg = [0, 1, 2].map((c) => img.data[common.p + c] ?? 0);
  const near = (p: number): boolean =>
    [0, 1, 2].reduce((s, c) => s + Math.abs((img.data[p + c] ?? 0) - (bg[c] ?? 0)), 0) <= tolerance;
  const seen = new Uint8Array(img.width * img.height);
  const stack: number[] = [];
  for (let x = 0; x < img.width; x++) stack.push(x, (img.height - 1) * img.width + x);
  for (let y = 0; y < img.height; y++) stack.push(y * img.width, y * img.width + img.width - 1);
  while (stack.length > 0) {
    const i = stack.pop() ?? 0;
    if (seen[i] || !near(i * 4)) continue;
    seen[i] = 1;
    out.data[i * 4 + 3] = 0;
    const x = i % img.width;
    if (x > 0) stack.push(i - 1);
    if (x < img.width - 1) stack.push(i + 1);
    if (i >= img.width) stack.push(i - img.width);
    if (i < img.width * (img.height - 1)) stack.push(i + img.width);
  }
  return out;
}

/** The smallest box holding every visible pixel, or the whole image when none is. */
export function trim(img: Img): Img {
  let x0 = img.width;
  let y0 = img.height;
  let x1 = -1;
  let y1 = -1;
  for (let y = 0; y < img.height; y++) {
    for (let x = 0; x < img.width; x++) {
      if ((img.data[at(img, x, y) + 3] ?? 0) === 0) continue;
      x0 = Math.min(x0, x);
      y0 = Math.min(y0, y);
      x1 = Math.max(x1, x);
      y1 = Math.max(y1, y);
    }
  }
  return x1 < 0 ? img : crop(img, x0, y0, x1 - x0 + 1, y1 - y0 + 1);
}

/** Nearest-neighbour resize, for fitting parts of slightly different sizes to one size. */
export function resize(img: Img, width: number, height: number): Img {
  const out = blank(width, height);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const sx = Math.min(img.width - 1, Math.floor(((x + 0.5) * img.width) / width));
      const sy = Math.min(img.height - 1, Math.floor(((y + 0.5) * img.height) / height));
      out.data.set(img.data.subarray(at(img, sx, sy), at(img, sx, sy) + 4), at(out, x, y));
    }
  }
  return out;
}
