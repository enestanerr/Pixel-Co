// How the agent gets about the building (decision 0035): on a floor it walks; to change floors it
// walks to the lift, rides it and walks out. One step is one frame of a slow, stepped animation
// (8 a second); the drawing calls `stepWalker` each frame and draws what it returns. Pure, so the
// rules are tested without a browser.
import type { Bubble, Spot } from './scene-model.ts';

/** Art pixels a walker moves on a floor, and the lift car moves, in one frame. */
export const WALK = 4;
export const RIDE = 8;

/** How long a new floor must hold before the agent heads there, so a passing touch is not followed. */
export const SETTLE_MS = 1500;

/**
 * When the place the scene gives (`next`) becomes the place drawn (`shown`): `undefined` when they are
 * the same, otherwise the wait in ms. The gate is news both ways: going down to ask, and leaving once
 * the answer came, show at once; so does a first place. Any other change, a floor or no place at all,
 * waits SETTLE_MS (docs/17 §7).
 */
export function settleAfter(next: Spot | undefined, shown: Spot | undefined): number | undefined {
  if (next === shown) return undefined;
  if (next === 'lobby' || shown === 'lobby' || shown === undefined) return 0;
  return SETTLE_MS;
}

export type Mode = 'still' | 'walk' | 'ride';

export interface Walker {
  spot: Spot;
  /** The middle of the figure, in scene pixels. */
  x: number;
  /** The row the feet are on, in scene pixels. */
  y: number;
  mode: Mode;
  /** 1 faces right, -1 left. */
  facing: 1 | -1;
  /** The row the lift car's floor is on. The car stays where the walker left it. */
  carY: number;
  /** Frames since the walker was placed; picks the walking frame. */
  tick: number;
}

export interface Goal {
  spot: Spot;
  x: number;
}

export interface Track {
  /** The row people stand on in a spot, or undefined when the building has no such floor. */
  groundOf: (spot: Spot) => number | undefined;
  /** Where the lift car's middle is. */
  carX: number;
}

/** The walker standing at its goal, with the car on its floor (the first frame, or no motion). */
export function place(goal: Goal, track: Track): Walker | undefined {
  const y = track.groundOf(goal.spot);
  if (y === undefined) return undefined;
  return { spot: goal.spot, x: goal.x, y, mode: 'still', facing: 1, carY: y, tick: 0 };
}

const approach = (from: number, to: number, by: number): number =>
  from < to ? Math.min(to, from + by) : Math.max(to, from - by);

function walkTo(w: Walker, x: number, y: number, tick: number): Walker {
  return { ...w, x: approach(w.x, x, WALK), y, mode: 'walk', facing: x < w.x ? -1 : 1, tick };
}

/** One frame towards the goal. */
export function stepWalker(w: Walker, goal: Goal, track: Track): Walker {
  const tick = w.tick + 1;
  const goalY = track.groundOf(goal.spot);
  if (goalY === undefined) return { ...w, mode: 'still', tick };
  if (w.mode === 'ride') {
    const carY = approach(w.carY, goalY, RIDE);
    // Out of the car on arrival; the walk to the goal starts next frame.
    if (carY === goalY) return { ...w, spot: goal.spot, carY, y: carY, mode: 'walk', tick };
    return { ...w, carY, y: carY, tick };
  }
  const hereY = track.groundOf(w.spot);
  // The floor it stood on is gone (the map changed): it is simply at its goal.
  if (hereY === undefined) return { ...(place(goal, track) ?? w), tick };
  if (w.spot !== goal.spot) {
    if (w.x !== track.carX) return walkTo(w, track.carX, hereY, tick);
    return { ...w, mode: 'ride', tick };
  }
  if (w.x !== goal.x) return walkTo(w, goal.x, hereY, tick);
  return { ...w, y: hereY, mode: 'still', tick };
}

/** The walking frame: each lasts two steps. */
export const walkFrame = (tick: number): 1 | 2 => (Math.floor(tick / 2) % 2 === 0 ? 1 : 2);

/** A walker hops one art pixel on every second step, so a walk bounces like a cartoon's. */
export const hopOf = (w: Walker): number => (w.mode === 'walk' && w.tick % 2 === 1 ? 1 : 0);

/**
 * The cartoon touch drawn round the agent once it stands at its goal (decision 0039): code rising
 * from the desk while it builds, tests, fixes or ships; pages while it reads; a sweat drop at the
 * gate; stars when the turn is the user's; smoke when the turn failed; dots while it is silent.
 * Nothing while it walks or rides, and nothing without a bubble: the touch only repeats the bubble.
 */
export type Fx = 'code' | 'read' | 'sweat' | 'cheer' | 'smoke' | 'wait';

const FX: Record<Bubble, Fx> = {
  build: 'code',
  test: 'code',
  fix: 'code',
  ship: 'code',
  look: 'read',
  permission: 'sweat',
  turn: 'cheer',
  error: 'smoke',
  quiet: 'wait',
};

export function fxOf(bubble: Bubble | undefined, mode: Mode): Fx | undefined {
  return mode === 'still' && bubble ? FX[bubble] : undefined;
}
