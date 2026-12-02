// group: U2U-ONIZLEME
// The journey card's layout of the engine's answer (decision 0045): each source as one list in the
// engine's order, the source a card opens on, and the places of the thumbnail strip. Every expected
// value is worked out by hand from the answers below.
import type { Journey } from '@seyir/core';
import { describe, expect, it } from 'vitest';
import { journeyItems, nearestPlace, openingSource, stripPlaces } from './journey-model.ts';

const T0 = 1_795_608_000_000;
const frame = (i: number) => ({ id: `${T0 + i}-0000000${i}`, ts: T0 + i, width: 1280, height: 800, bytes: 100 });
const shot = (path: string, ts: number) => ({ path, ts, bytes: 64, type: 'png' as const });
const journey = (frames: number, shots: number): Journey => ({
  projectId: 'p',
  taking: 'on',
  frames: Array.from({ length: frames }, (_, i) => frame(i)),
  shots: Array.from({ length: shots }, (_, i) => shot(`screenshots/s${i}.png`, T0 + 10 * i)),
});

describe('[U2U-ONIZLEME] the journey card', () => {
  it('lays out the frames and the screenshots as the engine sent them, a screenshot keyed by time and size', () => {
    const j = journey(2, 1);
    expect(journeyItems(j, 'frames')).toEqual([
      { kind: 'frame', key: `f:${T0}-00000000`, ts: T0, id: `${T0}-00000000` },
      { kind: 'frame', key: `f:${T0 + 1}-00000001`, ts: T0 + 1, id: `${T0 + 1}-00000001` },
    ]);
    expect(journeyItems(j, 'shots')).toEqual([
      { kind: 'shot', key: `s:${T0}:64:screenshots/s0.png`, ts: T0, path: 'screenshots/s0.png', type: 'png' },
    ]);
    expect(journeyItems(journey(0, 0), 'frames')).toEqual([]);
  });

  it("opens on the app's frames, else on the screenshots, else on what the page can show", () => {
    expect(openingSource(journey(1, 3), true)).toBe('frames');
    expect(openingSource(journey(0, 3), false)).toBe('shots');
    expect(openingSource(journey(0, 0), false)).toBe('frames');
    expect(openingSource(journey(0, 0), true)).toBe('shots');
  });

  it('shows every place up to the strip size, and past it the first, the last and an even spread', () => {
    expect(stripPlaces(0)).toEqual([]);
    expect(stripPlaces(3)).toEqual([0, 1, 2]);
    expect(stripPlaces(12)).toEqual([0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11]);
    // 30 images over 12 places: i × 29 / 11, rounded.
    expect(stripPlaces(30)).toEqual([0, 3, 5, 8, 11, 13, 16, 18, 21, 24, 26, 29]);
    // 5 over 4: 0, 1.33, 2.67, 4 → 0 1 3 4.
    expect(stripPlaces(5, 4)).toEqual([0, 1, 3, 4]);
  });

  it('marks the place nearest the stage, the earlier one on a tie', () => {
    const places = [0, 3, 5, 8];
    expect(nearestPlace(places, 4)).toBe(3);
    expect(nearestPlace(places, 7)).toBe(8);
    expect(nearestPlace(places, 0)).toBe(0);
    expect(nearestPlace([], 2)).toBeUndefined();
  });
});
