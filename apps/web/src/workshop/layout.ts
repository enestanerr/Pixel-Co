// Where each part of the building sits, in art pixels (decisions 0035 and 0038). The building is
// shown whole, never scrolled: on a wide stage its floors stand in two wings on either side of the lift,
// the right wing mirrored so every desk faces the lift; on a narrow one they stand in one tower with the
// lift on its right. Read left to right and top to bottom, the floors keep their order; the lobby is on
// the ground in the lift's right-hand wing, the basement under it. The sizes come from the pictures
// (art-sizes.ts, written by tools/pixel-art.ts).
import { ART_SIZES } from './art-sizes.ts';
import type { Scene, Spot } from './scene-model.ts';

/** A floor picture's width. */
export const WING_W = 372;
/** The building's left edge; the roof's eaves reach a little past it. */
export const BX = 8;
export const LIFT_W = 26;
export const CAR_H = 52;
/**
 * Art pixels per pixel of a person's picture. People are processed at about twice the building's
 * resolution (tools/pixel-art.ts) and drawn at 0.6, so a standing person is about two thirds of a
 * storey, as in the chosen style frame (decision 0041).
 */
export const PERSON_SCALE = 0.6;
/** The roof picture's slab is this many pixels wider than the floors on each side. */
export const ROOF_OVER = 6;
/** The street picture's rows: pavement from the top, then the road, then earth. */
export const STREET_H = ART_SIZES.street?.h ?? 32;
const ROOF_H = ART_SIZES.roof?.h ?? 81;

/** Where people stand on a floor, from the floor picture's own left edge. */
export const DESK_AT = 330;
export const GATE_AT = 176;
export const HELPER_GAP = 30;

/**
 * Where a floor's residents stand (decisions 0040 and 0041), from its picture's left edge: `desk`
 * for the one at a desk, `rest` for the one on a coffee break. Picked on each picture's open floor,
 * near where the style frame's people were. The desk is always clear of the agent's desk and of
 * three helpers beside it (layout.test.ts).
 */
export const SLOTS: Readonly<Record<string, { desk: number; rest: number }>> = {
  frontend: { desk: 66, rest: 198 },
  service: { desk: 80, rest: 165 },
  test: { desk: 78, rest: 260 },
  config: { desk: 150, rest: 255 },
  api: { desk: 95, rest: 230 },
  ai: { desk: 60, rest: 300 },
  docs: { desk: 147, rest: 60 },
  external: { desk: 150, rest: 60 },
  tooling: { desk: 120, rest: 230 },
  scaffold: { desk: 100, rest: 300 },
  lobby: { desk: 122, rest: 122 },
  data: { desk: 80, rest: 270 },
};
const SLOT_FALLBACK = { desk: 104, rest: 210 };
export const slotsOf = (art: string): { desk: number; rest: number } => SLOTS[art] ?? SLOT_FALLBACK;

/** Never drawn larger than this many CSS pixels per art pixel. */
export const MAX_SCALE = 4;

export interface Row {
  key: Spot;
  /** The picture drawn: a layer's, `scaffold` or `lobby`. */
  art: string;
  x: number;
  y: number;
  h: number;
  /** The row people stand on, in scene pixels. */
  ground: number;
  /** Drawn mirrored: the right wing, whose lift is on its left. */
  flip: boolean;
}

export interface Roof {
  x: number;
  y: number;
  flip: boolean;
}

export interface Layout {
  wings: 1 | 2;
  rows: Row[];
  roofs: Roof[];
  width: number;
  height: number;
  /** The street's top row: the pavement starts under the lobby's storey. */
  street: number;
  liftX: number;
  /** The lift car's middle: where riders stand. */
  carX: number;
  liftTop: number;
  liftBottom: number;
  /** The rows the lift shaft marks a floor at: every storey's top but the highest. */
  stops: number[];
  groundOf: (spot: Spot) => number | undefined;
  /** A point on a floor given from its picture's left edge, in scene pixels: mirrored on a mirrored floor. */
  at: (spot: Spot, local: number) => number | undefined;
  /** The way from the lift into a floor: -1 left, 1 right. */
  away: (spot: Spot) => 1 | -1;
}

interface Cell {
  key: Spot;
  art: string;
  h: number;
  ground: number;
}

function cell(key: Spot, art: string): Cell {
  const size = ART_SIZES[art] ?? { w: WING_W, h: 56 };
  return { key, art, h: size.h, ground: size.ground ?? size.h - 1 };
}

export function layoutScene(scene: Pick<Scene, 'floors' | 'basement'>, wings: 1 | 2 = 1): Layout {
  // Top to bottom: the floors, then the lobby. The basement goes under the lobby.
  const items = [...scene.floors.map((f) => cell(f.layer, f.finding ? 'scaffold' : f.layer)), cell('lobby', 'lobby')];
  const b = scene.basement;
  const base = b ? cell(b.layer, b.finding ? 'scaffold' : b.layer) : undefined;
  const liftX = BX + WING_W;
  const rightX = liftX + LIFT_W;
  const width = wings === 2 ? rightX + WING_W + BX : liftX + LIFT_W + 6;
  const xOf = (col: 0 | 1) => (col === 0 ? BX : rightX);

  // The storeys from the ground up. In two wings each holds two floors, the lower-numbered on the
  // right; an odd one out stands alone at the top of the right wing.
  const stack: Array<Array<{ c: Cell; col: 0 | 1 }>> = [];
  if (wings === 1) {
    for (let i = items.length - 1; i >= 0; i--) {
      const c = items[i];
      if (c) stack.push([{ c, col: 0 }]);
    }
  } else {
    for (let i = items.length - 1; i >= 0; i -= 2) {
      const right = items[i];
      const left = items[i - 1];
      if (!right) continue;
      stack.push(
        left
          ? [
              { c: left, col: 0 },
              { c: right, col: 1 },
            ]
          : [{ c: right, col: 1 }],
      );
    }
  }

  const rows: Row[] = [];
  const tops: number[] = [];
  const roofOn = new Map<0 | 1, number>();
  let y = ROOF_H;
  for (let k = stack.length - 1; k >= 0; k--) {
    const storey = stack[k] ?? [];
    const h = Math.max(...storey.map((e) => e.c.h));
    tops.push(y);
    for (const e of storey) {
      // A shorter picture sits on the storey's floor; the gap above it is the wall.
      const ry = y + h - e.c.h;
      rows.push({
        key: e.c.key,
        art: e.c.art,
        x: xOf(e.col),
        y: ry,
        h: e.c.h,
        ground: ry + e.c.ground,
        flip: e.col === 1,
      });
      if (!roofOn.has(e.col)) roofOn.set(e.col, y);
    }
    y += h;
  }
  const stops = tops.slice(1);
  if (base) {
    const col = wings === 2 ? 1 : 0;
    stops.push(y);
    rows.push({ key: base.key, art: base.art, x: xOf(col), y, h: base.h, ground: y + base.ground, flip: col === 1 });
    y += base.h;
  }
  const roofs: Roof[] = [...roofOn].map(([col, top]) => ({
    x: xOf(col) - ROOF_OVER,
    y: top - ROOF_H,
    flip: col === 1,
  }));
  const lobby = rows.find((r) => r.key === 'lobby');
  // The pavement starts under the lobby's storey, as in the style frame, where it runs below the slab
  // of the lowest floor beside the lobby (decision 0042); the lobby stands on its storey's floor.
  const street = lobby ? lobby.y + lobby.h : y;
  const byKey = new Map<Spot, Row>(rows.map((r) => [r.key, r]));
  return {
    wings,
    rows,
    roofs,
    width,
    height: Math.max(y, street + STREET_H) + 8,
    street,
    liftX,
    carX: liftX + LIFT_W / 2,
    liftTop: tops[0] ?? ROOF_H,
    liftBottom: y,
    stops,
    groundOf: (spot) => byKey.get(spot)?.ground,
    at: (spot, local) => {
      const r = byKey.get(spot);
      return r === undefined ? undefined : r.flip ? r.x + WING_W - local : r.x + local;
    },
    away: (spot) => (byKey.get(spot)?.flip ? 1 : -1),
  };
}

/**
 * The scale that shows the whole layout in a box: as large as both sides allow, at most MAX_SCALE.
 * When whole device pixels lose less than a tenth of that, they are taken, so the pixels stay even.
 */
export function fitScale(boxW: number, boxH: number, layout: Pick<Layout, 'width' | 'height'>, dpr: number): number {
  if (boxW <= 0 || boxH <= 0) return 1;
  const k = Math.min(boxW / layout.width, boxH / layout.height, MAX_SCALE);
  const whole = Math.floor(k * dpr) / dpr;
  return whole >= 0.9 * k && whole > 0 ? whole : Math.floor(k * 100) / 100;
}

/** The building for a box: one tower or two wings, whichever is drawn larger; one tower on a tie. */
export function fitBuilding(
  scene: Pick<Scene, 'floors' | 'basement'>,
  boxW: number,
  boxH: number,
  dpr: number,
): { layout: Layout; scale: number } {
  const one = layoutScene(scene, 1);
  const two = layoutScene(scene, 2);
  const s1 = fitScale(boxW, boxH, one, dpr);
  const s2 = fitScale(boxW, boxH, two, dpr);
  return s2 > s1 ? { layout: two, scale: s2 } : { layout: one, scale: s1 };
}
