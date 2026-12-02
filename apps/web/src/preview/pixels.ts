// The comparison of two screenshots (docs/14 §5, decision 0030 item 14), done in the Workshop on the
// pixels a canvas gives, with no image library. A pixel has changed when one of its channels (red,
// green, blue or alpha) differs by more than SHOT_DIFF_THRESHOLD of its range. Changed pixels are
// collected into the cells of a grid; cells that touch, also at a corner, are one region, and
// regions whose frames overlap are merged, so each changed part of the page gets one frame.
import { SHOT_DIFF_THRESHOLD } from '@seyir/core';

/** RGBA pixels, four bytes each, row by row (what `getImageData` gives). */
export interface Pixels {
  width: number;
  height: number;
  data: ArrayLike<number>;
}

/** A frame around a changed part, in pixels of the compared area. */
export interface Region {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface PixelDiff {
  /** The compared area: the larger width and the larger height of the two. */
  width: number;
  height: number;
  /** Changed pixels; a pixel only one image covers counts as changed. */
  changed: number;
  /** Top to bottom, then left to right. */
  regions: Region[];
}

/** The grid's cell, in pixels. */
export const DIFF_CELL = 16;

export interface DiffOptions {
  /** Share of a channel's range (0–255) a change must exceed. */
  threshold?: number;
  cell?: number;
}

function changedAt(a: Pixels, b: Pixels, x: number, y: number, limit: number): boolean {
  const inA = x < a.width && y < a.height;
  const inB = x < b.width && y < b.height;
  if (!inA || !inB) return true;
  const i = (y * a.width + x) * 4;
  const j = (y * b.width + x) * 4;
  for (let k = 0; k < 4; k++) {
    if (Math.abs((a.data[i + k] ?? 0) - (b.data[j + k] ?? 0)) > limit) return true;
  }
  return false;
}

const overlaps = (p: Region, q: Region): boolean =>
  p.x < q.x + q.width && q.x < p.x + p.width && p.y < q.y + q.height && q.y < p.y + p.height;

function union(p: Region, q: Region): Region {
  const x = Math.min(p.x, q.x);
  const y = Math.min(p.y, q.y);
  return {
    x,
    y,
    width: Math.max(p.x + p.width, q.x + q.width) - x,
    height: Math.max(p.y + p.height, q.y + q.height) - y,
  };
}

/** Merges frames that overlap until none do. */
function mergeOverlapping(regions: Region[]): Region[] {
  const out = [...regions];
  let merged = true;
  while (merged) {
    merged = false;
    for (let i = 0; i < out.length && !merged; i++) {
      for (let j = i + 1; j < out.length; j++) {
        const p = out[i];
        const q = out[j];
        if (p && q && overlaps(p, q)) {
          out[i] = union(p, q);
          out.splice(j, 1);
          merged = true;
          break;
        }
      }
    }
  }
  return out;
}

export function diffRegions(a: Pixels, b: Pixels, opts: DiffOptions = {}): PixelDiff {
  const limit = (opts.threshold ?? SHOT_DIFF_THRESHOLD) * 255;
  const cell = Math.max(1, Math.floor(opts.cell ?? DIFF_CELL));
  const width = Math.max(a.width, b.width);
  const height = Math.max(a.height, b.height);
  const cols = Math.ceil(width / cell);
  const rows = Math.ceil(height / cell);
  const marked = new Uint8Array(cols * rows);
  let changed = 0;
  for (let y = 0; y < height; y++) {
    const row = Math.floor(y / cell) * cols;
    for (let x = 0; x < width; x++) {
      if (!changedAt(a, b, x, y, limit)) continue;
      changed++;
      marked[row + Math.floor(x / cell)] = 1;
    }
  }

  // Connected cells, eight neighbours each, walked with a stack (no recursion).
  const seen = new Uint8Array(cols * rows);
  const regions: Region[] = [];
  for (let start = 0; start < marked.length; start++) {
    if (!marked[start] || seen[start]) continue;
    let minC = cols;
    let minR = rows;
    let maxC = -1;
    let maxR = -1;
    const stack = [start];
    seen[start] = 1;
    while (stack.length > 0) {
      const at = stack.pop() ?? 0;
      const c = at % cols;
      const r = (at - c) / cols;
      minC = Math.min(minC, c);
      maxC = Math.max(maxC, c);
      minR = Math.min(minR, r);
      maxR = Math.max(maxR, r);
      for (let dr = -1; dr <= 1; dr++) {
        for (let dc = -1; dc <= 1; dc++) {
          const nr = r + dr;
          const nc = c + dc;
          if (nr < 0 || nc < 0 || nr >= rows || nc >= cols) continue;
          const n = nr * cols + nc;
          if (marked[n] && !seen[n]) {
            seen[n] = 1;
            stack.push(n);
          }
        }
      }
    }
    const x = minC * cell;
    const y = minR * cell;
    regions.push({
      x,
      y,
      width: Math.min(width, (maxC + 1) * cell) - x,
      height: Math.min(height, (maxR + 1) * cell) - y,
    });
  }
  const sorted = mergeOverlapping(regions).sort((p, q) => p.y - q.y || p.x - q.x);
  return { width, height, changed, regions: sorted };
}
