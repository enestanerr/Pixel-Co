// group: U2U-IZLE
// How the agent moves through the building (decision 0035): it walks on a floor, rides the lift to
// change floors, and stands still at its goal. Every position is worked out by hand from WALK = 4,
// RIDE = 8 and the track below.
import { describe, expect, it } from 'vitest';
import {
  fxOf,
  hopOf,
  place,
  RIDE,
  settleAfter,
  stepWalker,
  type Track,
  WALK,
  type Walker,
  walkFrame,
} from './motion.ts';
import type { Spot } from './scene-model.ts';

// Two floors and the lobby; the car's middle is at x = 100.
const GROUND: Partial<Record<Spot, number>> = { frontend: 50, api: 110, lobby: 170 };
const track: Track = { groundOf: (s) => GROUND[s], carX: 100 };

function run(w: Walker, goal: { spot: Spot; x: number }, steps: number): Walker {
  let out = w;
  for (let i = 0; i < steps; i++) out = stepWalker(out, goal, track);
  return out;
}

describe('U2U-IZLE when a new place is followed', () => {
  it('goes to the gate and leaves it at once, and waits 1.5 s for any other change', () => {
    expect(settleAfter('lobby', 'frontend')).toBe(0);
    // The answer came and no floor is warm: the agent leaves the gate now, not never.
    expect(settleAfter(undefined, 'lobby')).toBe(0);
    expect(settleAfter('api', 'lobby')).toBe(0);
    expect(settleAfter('frontend', undefined)).toBe(0);
    expect(settleAfter('api', 'frontend')).toBe(1500);
    // Ninety seconds without a touch: the floor is let go too, after the same wait.
    expect(settleAfter(undefined, 'frontend')).toBe(1500);
  });

  it('does nothing when the place has not changed', () => {
    expect(settleAfter('api', 'api')).toBeUndefined();
    expect(settleAfter('lobby', 'lobby')).toBeUndefined();
    expect(settleAfter(undefined, undefined)).toBeUndefined();
  });
});

describe('U2U-IZLE walker', () => {
  it('starts standing at its goal with the car on its floor', () => {
    expect(WALK).toBe(4);
    expect(RIDE).toBe(8);
    expect(place({ spot: 'api', x: 60 }, track)).toEqual({
      spot: 'api',
      x: 60,
      y: 110,
      mode: 'still',
      facing: 1,
      carY: 110,
      tick: 0,
    });
    expect(place({ spot: 'docs', x: 60 }, track)).toBeUndefined();
  });

  it('walks along its floor four pixels a frame, facing the way it goes, and stops on the spot', () => {
    const w = place({ spot: 'api', x: 60 }, track) as Walker;
    const one = stepWalker(w, { spot: 'api', x: 50 }, track);
    expect([one.x, one.mode, one.facing]).toEqual([56, 'walk', -1]);
    // 60 → 56 → 52 → 50 (the last step is short), then still.
    const three = run(w, { spot: 'api', x: 50 }, 3);
    expect([three.x, three.mode]).toEqual([50, 'walk']);
    expect(run(w, { spot: 'api', x: 50 }, 4).mode).toBe('still');
  });

  it('changes floors by walking to the lift, riding it and walking out', () => {
    const w = place({ spot: 'api', x: 92 }, track) as Walker;
    const goal = { spot: 'frontend' as Spot, x: 80 };
    // Two frames to the car (92 → 96 → 100), then it boards.
    const atCar = run(w, goal, 2);
    expect([atCar.x, atCar.facing, atCar.spot]).toEqual([100, 1, 'api']);
    const boarded = stepWalker(atCar, goal, track);
    expect(boarded.mode).toBe('ride');
    // 110 → 102 → 94 → … → 54 → 50: eight frames up, eight pixels each, the last one four.
    const riding = run(boarded, goal, 7);
    expect([riding.carY, riding.y, riding.mode, riding.spot]).toEqual([54, 54, 'ride', 'api']);
    const out = stepWalker(riding, goal, track);
    expect([out.carY, out.spot, out.mode]).toEqual([50, 'frontend', 'walk']);
    // Then 100 → 96 → … → 80 on the new floor: five frames, facing left.
    const there = run(out, goal, 5);
    expect([there.x, there.y, there.facing]).toEqual([80, 50, -1]);
    expect(stepWalker(there, goal, track).mode).toBe('still');
  });

  it('stays still when the goal has no floor, and is put at its goal when its own floor goes', () => {
    const w = place({ spot: 'api', x: 60 }, track) as Walker;
    expect(stepWalker(w, { spot: 'docs', x: 10 }, track)).toMatchObject({ spot: 'api', x: 60, mode: 'still' });
    const lost: Walker = { ...w, spot: 'docs' };
    expect(stepWalker(lost, { spot: 'lobby', x: 30 }, track)).toMatchObject({
      spot: 'lobby',
      x: 30,
      y: 170,
      carY: 170,
      mode: 'still',
      tick: 1,
    });
  });

  it('shows each walking frame for two steps', () => {
    expect([0, 1, 2, 3, 4, 5].map(walkFrame)).toEqual([1, 1, 2, 2, 1, 1]);
  });

  it('hops one pixel on every second step of a walk, and never while still or riding', () => {
    const w = place({ spot: 'api', x: 60 }, track) as Walker;
    expect([0, 1, 2, 3].map((tick) => hopOf({ ...w, mode: 'walk', tick }))).toEqual([0, 1, 0, 1]);
    expect(hopOf({ ...w, mode: 'still', tick: 1 })).toBe(0);
    expect(hopOf({ ...w, mode: 'ride', tick: 1 })).toBe(0);
  });
});

describe('U2U-IZLE cartoon touch round the agent', () => {
  it('repeats the bubble: code for work, pages for reading, sweat at the gate, stars, smoke and dots', () => {
    expect(fxOf('build', 'still')).toBe('code');
    expect(fxOf('test', 'still')).toBe('code');
    expect(fxOf('fix', 'still')).toBe('code');
    expect(fxOf('ship', 'still')).toBe('code');
    expect(fxOf('look', 'still')).toBe('read');
    expect(fxOf('permission', 'still')).toBe('sweat');
    expect(fxOf('turn', 'still')).toBe('cheer');
    expect(fxOf('error', 'still')).toBe('smoke');
    expect(fxOf('quiet', 'still')).toBe('wait');
  });

  it('draws nothing on the way or without a bubble', () => {
    expect(fxOf('build', 'walk')).toBeUndefined();
    expect(fxOf('permission', 'ride')).toBeUndefined();
    expect(fxOf(undefined, 'still')).toBeUndefined();
  });
});
