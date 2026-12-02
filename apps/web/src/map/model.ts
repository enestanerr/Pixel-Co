// The pure parts of the map page (docs/17 §3): where the layer boxes go and how the arrows between
// them run, what a heat reading draws, how a lens list is sorted and filtered, the request "Ajana
// sor" builds, and what a changed file says. No React and no DOM here, so the unit tests read them
// directly. Text from the project only passes through as text.
import {
  AgentKind,
  type DiffFile,
  LAYER_IDS,
  type LayerId,
  type MapHeat,
  type MessageKey,
  type MessageParams,
  type NodeDetail,
  type NodeHeat,
  type NodeKind,
  redactClip,
  type TableRelation,
  type TableRow,
  withoutControls,
} from '@seyir/core';
import type { Translate } from '../i18n.ts';

export interface Point {
  x: number;
  y: number;
}

export interface Place {
  row: number;
  col: number;
}

/**
 * The fixed place of every layer box (docs/17 §3): the way a request travels runs along the top
 * row, the model and the outside world sit under the server side, and what supports the code
 * (tests, settings, documents, tools) along the bottom. A map looks the same every time it opens.
 */
export const LAYER_PLACES: Readonly<Record<LayerId, Place>> = {
  frontend: { row: 0, col: 0 },
  api: { row: 0, col: 1 },
  service: { row: 0, col: 2 },
  data: { row: 0, col: 3 },
  ai: { row: 1, col: 1 },
  external: { row: 1, col: 2 },
  test: { row: 2, col: 0 },
  config: { row: 2, col: 1 },
  docs: { row: 2, col: 2 },
  tooling: { row: 2, col: 3 },
};

export const BOX_WIDTH = 216;
export const GAP_X = 72;
export const GAP_Y = 64;
/** A box's height before the page has measured it. */
export const BOX_HEIGHT = 96;

/**
 * Where each box goes: its column at a fixed x, its row just below the tallest box of the row above.
 * The same boxes with the same heights get the same places.
 */
export function layerPositions(heights: Readonly<Partial<Record<LayerId, number>>>): Record<LayerId, Point> {
  return gridPositions(LAYER_IDS, (id) => LAYER_PLACES[id], heights, BOX_WIDTH);
}

/** Positions on a grid of fixed columns; each row starts below the tallest item of the row above. */
export function gridPositions<K extends string>(
  ids: readonly K[],
  place: (id: K) => Place,
  heights: Readonly<Partial<Record<K, number>>>,
  width: number,
): Record<K, Point> {
  const tallest = new Map<number, number>();
  let rows = 0;
  for (const id of ids) {
    const { row } = place(id);
    rows = Math.max(rows, row + 1);
    tallest.set(row, Math.max(tallest.get(row) ?? 0, heights[id] ?? BOX_HEIGHT));
  }
  const tops: number[] = [];
  let y = 0;
  for (let row = 0; row < rows; row++) {
    tops[row] = y;
    y += (tallest.get(row) ?? 0) + GAP_Y;
  }
  const out = {} as Record<K, Point>;
  for (const id of ids) {
    const { row, col } = place(id);
    out[id] = { x: col * (width + GAP_X), y: tops[row] ?? 0 };
  }
  return out;
}

export type Side = 'top' | 'right' | 'bottom' | 'left';
export const SIDES: readonly Side[] = ['top', 'right', 'bottom', 'left'];

/** Which side of each box an arrow leaves and enters by. */
export interface Route {
  source: Side;
  target: Side;
}

const layerAt = (row: number, col: number): boolean =>
  LAYER_IDS.some((id) => LAYER_PLACES[id].row === row && LAYER_PLACES[id].col === col);

/**
 * How the arrow from one box to another runs on a grid of `cols` columns, chosen so it does not
 * pass under a third box: neighbours in a row face each other; boxes further apart in a row are
 * joined over the top (under the bottom on the last row); a column with a box between the two goes
 * round its outer side; any other pair runs down or up. A box's arrow to itself loops over its
 * top right corner.
 */
export function gridRoute(
  a: Place,
  b: Place,
  cols: number,
  rows: number,
  occupied: (row: number, col: number) => boolean,
): Route {
  if (a.row === b.row && a.col === b.col) return { source: 'right', target: 'top' };
  if (a.row === b.row) {
    if (Math.abs(a.col - b.col) === 1) {
      return a.col < b.col ? { source: 'right', target: 'left' } : { source: 'left', target: 'right' };
    }
    const side: Side = a.row === rows - 1 && rows > 1 ? 'bottom' : 'top';
    return { source: side, target: side };
  }
  if (a.col === b.col && Math.abs(a.row - b.row) > 1) {
    let between = false;
    for (let row = Math.min(a.row, b.row) + 1; row < Math.max(a.row, b.row); row++) {
      if (occupied(row, a.col)) between = true;
    }
    if (between) {
      const side: Side = a.col <= (cols - 1) / 2 ? 'left' : 'right';
      return { source: side, target: side };
    }
  }
  return a.row < b.row ? { source: 'bottom', target: 'top' } : { source: 'top', target: 'bottom' };
}

/** How the arrow between two layer boxes runs (see `gridRoute`). */
export function flowRoute(from: LayerId, to: LayerId): Route {
  return gridRoute(LAYER_PLACES[from], LAYER_PLACES[to], 4, 3, layerAt);
}

export interface Rect {
  x: number;
  y: number;
  width: number;
  height: number;
}

/** The rectangle a drawing is fitted to: every box, with room above and below for the arrows that bow out. */
export function drawingBounds(boxes: readonly Rect[]): Rect {
  if (boxes.length === 0) return { x: 0, y: 0, width: 1, height: 1 };
  const minX = Math.min(...boxes.map((b) => b.x));
  const minY = Math.min(...boxes.map((b) => b.y));
  const maxX = Math.max(...boxes.map((b) => b.x + b.width));
  const maxY = Math.max(...boxes.map((b) => b.y + b.height));
  const side = 24;
  return { x: minX - side, y: minY - ARC_ROOM, width: maxX - minX + 2 * side, height: maxY - minY + 2 * ARC_ROOM };
}

/**
 * Where the boxes of a drawing of `count` items go, in reading order: as square a grid as it can,
 * at most `maxCols` wide. The same count gives the same grid.
 */
export function readingGrid(
  count: number,
  maxCols: number,
): { cols: number; rows: number; place: (i: number) => Place } {
  const cols = Math.max(1, Math.min(maxCols, Math.ceil(Math.sqrt(count))));
  const rows = Math.max(1, Math.ceil(count / cols));
  return { cols, rows, place: (i) => ({ row: Math.floor(i / cols), col: i % cols }) };
}

/** The drawing's key of a table the schema names but the map does not hold. */
export const stubId = (name: string): string => `stub:${name}`;

/**
 * The boxes of the entity-relation drawing in reading order, and their places: the tables by name,
 * then the tables only named by a foreign key (stubs), by name. The same tables give the same places.
 */
export function erLayout(
  tables: ReadonlyArray<Pick<TableRow, 'id' | 'name'>>,
  relations: ReadonlyArray<Pick<TableRelation, 'to' | 'known'>>,
): {
  boxes: Array<{ key: string; name: string; id: string | undefined }>;
  grid: ReturnType<typeof readingGrid>;
  places: Map<string, Place>;
} {
  const known = sortRows(tables, (r) => r.name, 'asc', byCode).map((r) => ({
    key: r.id,
    name: r.name,
    id: r.id as string | undefined,
  }));
  const stubs = [...new Set(relations.filter((r) => !r.known).map((r) => r.to))]
    .sort(byCode)
    .map((name) => ({ key: stubId(name), name, id: undefined }));
  const boxes = [...known, ...stubs];
  const grid = readingGrid(boxes.length, 4);
  const places = new Map<string, Place>(boxes.map((b, i) => [b.key, grid.place(i)]));
  return { boxes, grid, places };
}

/** Where along its side a box's outgoing and incoming arrows meet it, so two opposite arrows do not overlap. */
export const OUT_AT = 0.35;
export const IN_AT = 0.65;

const NORMAL: Readonly<Record<Side, Point>> = {
  top: { x: 0, y: -1 },
  right: { x: 1, y: 0 },
  bottom: { x: 0, y: 1 },
  left: { x: -1, y: 0 },
};

/** The arrowhead's length and half width, in drawing units. */
const HEAD = 9;
const HALF = 4.5;
/** How far an arrow that leaves and enters by the same side bows out (at most): a quarter of its length, 90 at most. */
const BOW_MAX = 90;
/** The room kept around the boxes for those arrows (three quarters of the bow) and their labels. */
export const ARC_ROOM = 84;

const r1 = (v: number): number => Math.round(v * 10) / 10;
const pt = (p: Point): string => `${r1(p.x)},${r1(p.y)}`;

export interface FlowPath {
  /** The line, ending at the base of the arrowhead. */
  line: string;
  /** The arrowhead, its tip at the target box. */
  head: string;
  /** The middle of the line, where its label goes. */
  label: Point;
}

/**
 * A curved arrow from a point on one side of a box to a point on a side of another: it leaves and
 * enters straight out of each side, so two boxes in a row are joined by an arc over or under them.
 */
export function flowPath(source: Point, sourceSide: Side, target: Point, targetSide: Side): FlowPath {
  const ns = NORMAL[sourceSide];
  const nt = NORMAL[targetSide];
  const end = { x: target.x + nt.x * HEAD, y: target.y + nt.y * HEAD };
  const dist = Math.hypot(end.x - source.x, end.y - source.y);
  const reach =
    sourceSide === targetSide ? Math.max(40, Math.min(BOW_MAX, dist * 0.25)) : Math.max(40, Math.min(180, dist * 0.45));
  const c1 = { x: source.x + ns.x * reach, y: source.y + ns.y * reach };
  const c2 = { x: end.x + nt.x * reach, y: end.y + nt.y * reach };
  const across = { x: -nt.y, y: nt.x };
  const head = [
    target,
    { x: end.x + across.x * HALF, y: end.y + across.y * HALF },
    { x: end.x - across.x * HALF, y: end.y - across.y * HALF },
  ];
  return {
    line: `M${pt(source)} C${pt(c1)} ${pt(c2)} ${pt(end)}`,
    head: `M${head.map(pt).join(' L')} Z`,
    // A cubic curve's middle point: (P0 + 3 P1 + 3 P2 + P3) / 8.
    label: {
      x: r1((source.x + 3 * c1.x + 3 * c2.x + end.x) / 8),
      y: r1((source.y + 3 * c1.y + 3 * c2.y + end.y) / 8),
    },
  };
}

export type Touch = 'read' | 'write' | 'run';

/**
 * What one heat reading draws: the kind of touch, how strong it still is (0–1) and, while two agents
 * work in the project, whose touch it is (docs/16 §6).
 */
export interface Glow {
  touch: Touch;
  level: number;
  agents?: readonly AgentKind[];
}

/**
 * A write shows over a read, whatever their strengths (docs/10 §11); between a read and a command's
 * glow the stronger shows, a read on a tie. No heat, or none left: nothing.
 */
export function glowOf(
  h: { read?: number; write?: number; run?: number; agents?: readonly AgentKind[] } | undefined,
): Glow | undefined {
  if (!h) return undefined;
  const write = h.write ?? 0;
  const read = h.read ?? 0;
  const run = h.run ?? 0;
  const agents = h.agents && h.agents.length > 0 ? { agents: h.agents } : {};
  if (write > 0) return { touch: 'write', level: write, ...agents };
  if (read <= 0 && run <= 0) return undefined;
  return read >= run ? { touch: 'read', level: read, ...agents } : { touch: 'run', level: run, ...agents };
}

/** The agents of a heat reading's items, in the order of the agent kinds; empty while one agent works. */
export function heatAgents(heat: MapHeat | undefined): AgentKind[] {
  const seen = new Set<AgentKind>();
  for (const n of heat?.nodes ?? []) for (const a of n.agents ?? []) seen.add(a);
  return AgentKind.options.filter((a) => seen.has(a));
}

/** The item "ajanı izle" moves to: the hottest one (the engine sends the hottest first). */
export function hottest(heat: MapHeat | undefined): NodeHeat | undefined {
  return heat?.nodes[0];
}

/** The folder a file of a crowded box is grouped under: at most its first two folders (as the map groups it). */
export function folderOf(path: string): string {
  const cut = path.lastIndexOf('/');
  if (cut < 0) return '';
  const dir = path.slice(0, cut);
  const second = dir.indexOf('/', dir.indexOf('/') + 1);
  return dir.indexOf('/') < 0 || second < 0 ? dir : dir.slice(0, second);
}

/** A path cut after each slash, so a long one wraps at a folder; joined again it is the path. */
export function pathParts(text: string): Array<{ at: number; part: string }> {
  const parts: Array<{ at: number; part: string }> = [];
  let at = 0;
  for (;;) {
    const slash = text.indexOf('/', at);
    if (slash < 0) {
      parts.push({ at, part: text.slice(at) });
      return parts;
    }
    parts.push({ at, part: text.slice(at, slash) });
    at = slash + 1;
  }
}

export type SortDir = 'asc' | 'desc';
export type SortValue = string | number | undefined;

const byCode = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0);

/**
 * Rows ordered by one column: numbers by size, text by the language's order (a collator), a missing
 * value last in either direction, and rows that tie in their given order (the order is stable).
 */
export function sortRows<R>(
  rows: readonly R[],
  value: (row: R) => SortValue,
  dir: SortDir,
  compareText: (a: string, b: string) => number = byCode,
): R[] {
  const sign = dir === 'asc' ? 1 : -1;
  return rows
    .map((row, i) => ({ row, i, v: value(row) }))
    .sort((a, b) => {
      if (a.v === undefined || b.v === undefined) {
        return a.v === b.v ? a.i - b.i : a.v === undefined ? 1 : -1;
      }
      let c: number;
      if (typeof a.v === 'number' && typeof b.v === 'number') c = a.v - b.v;
      else if (typeof a.v === 'number') c = -1;
      else if (typeof b.v === 'number') c = 1;
      else c = compareText(a.v, b.v);
      return c === 0 ? a.i - b.i : sign * c;
    })
    .map((x) => x.row);
}

/** Rows whose text holds every word typed, in any case; an empty filter keeps them all. */
export function filterRows<R>(rows: readonly R[], text: (row: R) => string, query: string): R[] {
  const words = query
    .toLowerCase()
    .split(/\s/)
    .filter((w) => w !== '');
  if (words.length === 0) return [...rows];
  return rows.filter((row) => {
    const t = text(row).toLowerCase();
    return words.every((w) => t.includes(w));
  });
}

/** What "Ajana sor" is about: an item of the map, and where it was seen. */
export interface AskItem {
  kind: NodeKind;
  title: string;
  path?: string | undefined;
  line?: number | undefined;
}

/** Most characters of an item's name and of its path the request carries. */
export const ASK_TITLE_MAX = 200;
export const ASK_PATH_MAX = 300;

const LINE_BREAKS = /[\t\n\r\u2028\u2029]/g;

/**
 * A name or path from the project as one plain line for the clipboard: without the characters a
 * terminal or a text direction obeys, every line break and tab a space, secrets filtered, clipped.
 * The text is pasted as the person's own message, so a hostile name must not start a new line of
 * instructions or reorder what is shown.
 */
export function askLine(text: string, max: number): string {
  return redactClip(withoutControls(text).replace(LINE_BREAKS, ' '), max);
}

/**
 * The request to paste into the agent's window: what the item is, where it is, what to check, and
 * that nothing is to be changed. The page never sends it anywhere.
 */
export function askText(t: Translate, item: AskItem): string {
  const name = askLine(item.title, ASK_TITLE_MAX);
  const path = item.path === undefined ? undefined : askLine(item.path, ASK_PATH_MAX);
  const what = t('ui.role.named', { name, role: t(`ui.role.${item.kind}`) });
  const where =
    path === undefined
      ? t('ui.ask.nowhere')
      : item.line === undefined
        ? path
        : t('ui.ask.where', { path, line: item.line });
  return t('ui.ask.text', { what, where, check: t(`ui.ask.check.${item.kind}`) });
}

/**
 * The file whose code answers an item (its `handles` edge): an endpoint's impact is that file's
 * (docs/17 §3, "etki: 3 dosya"). The first such edge to a file; none, nothing.
 */
export function handlingFile(
  detail: Pick<NodeDetail, 'outgoing' | 'neighbors'>,
): { id: string; path: string } | undefined {
  const edge = detail.outgoing.find((e) => e.kind === 'handles' && e.to.startsWith('file:'));
  if (!edge) return undefined;
  const ref = detail.neighbors.find((n) => n.id === edge.to);
  const path = ref?.path ?? edge.to.slice('file:'.length);
  return path === '' ? undefined : { id: edge.to, path };
}

export type NoteTone = 'info' | 'wait' | 'risk';

export interface Note {
  key: MessageKey;
  tone: NoteTone;
  params?: MessageParams;
}

/**
 * What a changed file says beside its counts: why it is not shown, or that it is new, gone, of an
 * unknown past, compared coarsely, cut at the line limit, or unchanged since the commit. Without a
 * commit to compare with, the list as a whole says so and the files say nothing more.
 */
export function diffNotes(file: DiffFile, base: 'head' | 'none'): Note[] {
  if (file.refused) {
    if (file.refused === 'not-found') return [{ key: 'ui.diff.refused.not-found', tone: 'wait' }];
    if (file.reason) {
      return [{ key: `ui.code.refused.${file.reason}`, tone: file.reason === 'sensitive' ? 'risk' : 'wait' }];
    }
    return [
      {
        key: file.refused === 'outside-project' ? 'ui.diff.refused.outside-project' : 'ui.code.refused.sensitive',
        tone: 'wait',
      },
    ];
  }
  if (base === 'none') return [];
  const notes: Note[] = [];
  if (file.before === 'absent') notes.push({ key: 'ui.diff.new', tone: 'info' });
  if (file.before === 'unknown') notes.push({ key: 'ui.diff.unknown', tone: 'wait' });
  if (file.after === 'absent') notes.push({ key: 'ui.diff.deleted', tone: 'wait' });
  if (file.coarse) notes.push({ key: 'ui.diff.coarse', tone: 'info' });
  if (file.truncated) notes.push({ key: 'ui.diff.truncated', tone: 'info' });
  if (
    notes.length === 0 &&
    file.before === 'present' &&
    file.after === 'present' &&
    file.added === 0 &&
    file.removed === 0
  ) {
    notes.push({ key: 'ui.diff.same', tone: 'info' });
  }
  return notes;
}
