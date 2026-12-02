// A bounded line diff for the code viewer (docs/18 §4, the diff route). The common head and tail
// are set aside; the middle is lined up with Myers' algorithm, whose cost grows with the number of
// edits rather than with the product of the lengths. A middle that needs more than `maxEdits`
// edits, or more than `maxWork` steps to find them, is shown coarse: removed and added whole. The
// answer is hunks with `context` lines around each change, at most `maxLines` lines in all; the
// counts always cover the whole text. The cost is linear in the lines plus at most `maxWork`
// steps, whatever the texts hold. Pure.
import type { DiffLine } from './unified.ts';

export interface LineHunk {
  /** First old line, 1-based; when the hunk removes nothing, the line after which it adds. */
  oldStart: number;
  oldLines: number;
  newStart: number;
  newLines: number;
  lines: DiffLine[];
}

export interface LineDiff {
  hunks: LineHunk[];
  added: number;
  removed: number;
  /** The middle could not be lined up within the limits: it is shown removed and added whole. */
  coarse: boolean;
  /** The hunks stop at `maxLines`. */
  truncated: boolean;
}

export interface LineDiffOptions {
  /** Unchanged lines shown around a change (3). */
  context?: number;
  /** Most edits looked for before the middle is shown coarse (1000). */
  maxEdits?: number;
  /** Most comparison steps before the middle is shown coarse (4 000 000). */
  maxWork?: number;
  /** Most hunk lines in the answer (2000). */
  maxLines?: number;
}

export const LINE_DIFF_DEFAULTS = { context: 3, maxEdits: 1000, maxWork: 4_000_000, maxLines: 2000 } as const;

const SAME = 0;
const DEL = 1;
const INS = 2;

const at = (a: Int32Array, i: number): number => a[i] ?? 0;

/**
 * The edit script that turns `xa` into `xb` (lines as ids), one code per step, or undefined past the
 * limits. Forward Myers: `v[k]` is the furthest `x` reached on diagonal `k = x - y`; the reached
 * window of each round is kept to walk the path back.
 */
function myers(xa: Int32Array, xb: Int32Array, maxEdits: number, maxWork: number): Uint8Array | undefined {
  const n = xa.length;
  const m = xb.length;
  const limit = Math.min(maxEdits, n + m);
  const off = limit + 1;
  const v = new Int32Array(2 * limit + 3);
  const trace: Int32Array[] = [];
  let work = 0;
  for (let d = 0; d <= limit; d++) {
    for (let k = -d; k <= d; k += 2) {
      let x =
        k === -d || (k !== d && at(v, off + k - 1) < at(v, off + k + 1)) ? at(v, off + k + 1) : at(v, off + k - 1) + 1;
      let y = x - k;
      while (x < n && y < m && xa[x] === xb[y]) {
        x++;
        y++;
        work++;
      }
      v[off + k] = x;
      work++;
      if (x >= n && y >= m) {
        trace.push(v.slice(off - d, off + d + 1));
        return backtrack(xa.length, xb.length, trace);
      }
      if (work > maxWork) return undefined;
    }
    trace.push(v.slice(off - d, off + d + 1));
  }
  return undefined;
}

/** Walks the rounds back from (n, m): each round is one edit followed by a run of equal lines. */
function backtrack(n: number, m: number, trace: readonly Int32Array[]): Uint8Array {
  const reversed: number[] = [];
  let x = n;
  let y = m;
  for (let d = trace.length - 1; d > 0; d--) {
    const prev = trace[d - 1] ?? new Int32Array(0);
    const get = (k: number) => at(prev, k + d - 1);
    const k = x - y;
    const down = k === -d || (k !== d && get(k - 1) < get(k + 1));
    const prevK = down ? k + 1 : k - 1;
    const prevX = get(prevK);
    const prevY = prevX - prevK;
    const startX = down ? prevX : prevX + 1;
    while (x > startX) {
      reversed.push(SAME);
      x--;
      y--;
    }
    reversed.push(down ? INS : DEL);
    x = prevX;
    y = prevY;
  }
  while (x > 0 && y > 0) {
    reversed.push(SAME);
    x--;
    y--;
  }
  const codes = new Uint8Array(reversed.length);
  for (let i = 0; i < reversed.length; i++) codes[i] = reversed[reversed.length - 1 - i] ?? SAME;
  return codes;
}

/** The middle's edit script: lines turned into ids first, so a comparison is one number against another. */
function middleCodes(
  a: readonly string[],
  b: readonly string[],
  start: number,
  endA: number,
  endB: number,
  maxEdits: number,
  maxWork: number,
): Uint8Array | undefined {
  const n = endA - start;
  const m = endB - start;
  if (n === 0 || m === 0) return new Uint8Array(n + m).fill(n === 0 ? INS : DEL);
  const ids = new Map<string, number>();
  const id = (s: string | undefined): number => {
    const key = s ?? '';
    let found = ids.get(key);
    if (found === undefined) {
      found = ids.size;
      ids.set(key, found);
    }
    return found;
  };
  const xa = new Int32Array(n);
  for (let i = 0; i < n; i++) xa[i] = id(a[start + i]);
  const xb = new Int32Array(m);
  for (let j = 0; j < m; j++) xb[j] = id(b[start + j]);
  return myers(xa, xb, maxEdits, maxWork);
}

/** Line operations that turn `a` into `b`, as hunks. */
export function lineDiff(a: readonly string[], b: readonly string[], opts: LineDiffOptions = {}): LineDiff {
  const context = Math.max(0, Math.floor(opts.context ?? LINE_DIFF_DEFAULTS.context));
  const maxLines = Math.max(0, Math.floor(opts.maxLines ?? LINE_DIFF_DEFAULTS.maxLines));
  const maxEdits = Math.max(0, Math.floor(opts.maxEdits ?? LINE_DIFF_DEFAULTS.maxEdits));
  const maxWork = Math.max(0, Math.floor(opts.maxWork ?? LINE_DIFF_DEFAULTS.maxWork));
  let start = 0;
  while (start < a.length && start < b.length && a[start] === b[start]) start++;
  let endA = a.length;
  let endB = b.length;
  while (endA > start && endB > start && a[endA - 1] === b[endB - 1]) {
    endA--;
    endB--;
  }
  const midA = endA - start;
  const midB = endB - start;
  let codes = middleCodes(a, b, start, endA, endB, maxEdits, maxWork);
  const coarse = codes === undefined;
  if (codes === undefined) {
    codes = new Uint8Array(midA + midB);
    codes.fill(DEL, 0, midA);
    codes.fill(INS, midA);
  }
  let added = 0;
  let removed = 0;
  for (const c of codes) {
    if (c === INS) added++;
    else if (c === DEL) removed++;
  }
  const { hunks, truncated } = hunksOf(a, b, start, codes, a.length - endA, context, maxLines);
  return { hunks, added, removed, coarse, truncated };
}

/**
 * Hunks over the whole sequence: `start` equal lines, the middle's codes, then `suffix` equal lines.
 * Changes closer than two contexts apart share one hunk, as in `unifiedDiff`.
 */
function hunksOf(
  a: readonly string[],
  b: readonly string[],
  start: number,
  codes: Uint8Array,
  suffix: number,
  context: number,
  maxLines: number,
): { hunks: LineHunk[]; truncated: boolean } {
  const total = start + codes.length + suffix;
  const groups: number[] = [];
  let first = -1;
  let last = -1;
  for (let j = 0; j < codes.length; j++) {
    if (codes[j] === SAME) continue;
    const pos = start + j;
    if (last >= 0 && pos - last <= 2 * context) {
      last = pos;
      continue;
    }
    if (first >= 0) groups.push(first, last);
    first = pos;
    last = pos;
  }
  if (first >= 0) groups.push(first, last);

  const midEnd = start + codes.length;
  const codeAt = (pos: number): number => (pos >= start && pos < midEnd ? (codes[pos - start] ?? SAME) : SAME);
  let pos = 0;
  let ai = 0;
  let bi = 0;
  /** Moves the cursor to `to` without emitting; equal stretches are skipped in one step. */
  const advance = (to: number) => {
    while (pos < to) {
      if (pos < start || pos >= midEnd) {
        const stop = pos < start ? Math.min(to, start) : to;
        ai += stop - pos;
        bi += stop - pos;
        pos = stop;
        continue;
      }
      const c = codeAt(pos);
      if (c !== INS) ai++;
      if (c !== DEL) bi++;
      pos++;
    }
  };

  const hunks: LineHunk[] = [];
  let emitted = 0;
  let truncated = false;
  for (let g = 0; g < groups.length && !truncated; g += 2) {
    const from = Math.max(0, (groups[g] ?? 0) - context);
    const to = Math.min(total - 1, (groups[g + 1] ?? 0) + context);
    advance(from);
    const oldStart = ai + 1;
    const newStart = bi + 1;
    const lines: DiffLine[] = [];
    let oldLines = 0;
    let newLines = 0;
    while (pos <= to) {
      if (emitted >= maxLines) {
        truncated = true;
        break;
      }
      const c = codeAt(pos);
      if (c === SAME) {
        lines.push({ op: ' ', text: a[ai] ?? '' });
        ai++;
        bi++;
        oldLines++;
        newLines++;
      } else if (c === DEL) {
        lines.push({ op: '-', text: a[ai] ?? '' });
        ai++;
        oldLines++;
      } else {
        lines.push({ op: '+', text: b[bi] ?? '' });
        bi++;
        newLines++;
      }
      pos++;
      emitted++;
    }
    if (lines.length > 0) {
      hunks.push({
        oldStart: oldLines === 0 ? oldStart - 1 : oldStart,
        oldLines,
        newStart: newLines === 0 ? newStart - 1 : newStart,
        newLines,
        lines,
      });
    }
  }
  return { hunks, truncated };
}
