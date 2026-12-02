// The journey card's view of the engine's answer (decision 0045): the frames of the app or the
// screenshots of its tests as one list, oldest first; which of the two a card opens on; and which
// places the strip of thumbnails shows when there are more than it holds. No rule of the engine is
// made here; this only lays out what it sent.
import type { Journey, JourneyImageType } from '@seyir/core';

export type JourneySource = 'frames' | 'shots';

export type JourneyItem =
  | { kind: 'frame'; key: string; ts: number; id: string }
  | { kind: 'shot'; key: string; ts: number; path: string; type: JourneyImageType };

/** Thumbnails in the strip at most. */
export const JOURNEY_STRIP_MAX = 12;
/** How long a time-lapse rests on each image. */
export const JOURNEY_PLAY_MS = 700;

/** The images of one source, oldest first as the engine sent them. */
export function journeyItems(journey: Journey, source: JourneySource): JourneyItem[] {
  if (source === 'frames') return journey.frames.map((f) => ({ kind: 'frame', key: `f:${f.id}`, ts: f.ts, id: f.id }));
  return journey.shots.map((s) => ({
    kind: 'shot',
    key: `s:${s.ts}:${s.bytes}:${s.path}`,
    ts: s.ts,
    path: s.path,
    type: s.type,
  }));
}

/**
 * The source a card opens on: the app's own frames when there are any, else the tests' screenshots
 * when there are any; with neither, the frames for an app the bench runs and the screenshots for one
 * it cannot (`shotsFirst`).
 */
export function openingSource(journey: Journey, shotsFirst: boolean): JourneySource {
  if (journey.frames.length > 0) return 'frames';
  if (journey.shots.length > 0) return 'shots';
  return shotsFirst ? 'shots' : 'frames';
}

/** The places of `n` images the strip shows: all of them, or `max` spread evenly with the first and the last. */
export function stripPlaces(n: number, max: number = JOURNEY_STRIP_MAX): number[] {
  if (n <= 0) return [];
  if (n <= max || max < 2) return Array.from({ length: Math.min(n, Math.max(max, 1)) }, (_, i) => i);
  const out: number[] = [];
  for (let i = 0; i < max; i += 1) {
    const at = Math.round((i * (n - 1)) / (max - 1));
    if (out.at(-1) !== at) out.push(at);
  }
  return out;
}

/** The strip's place nearest `index`, so the strip marks where the stage is. */
export function nearestPlace(places: readonly number[], index: number): number | undefined {
  let best: number | undefined;
  for (const p of places) if (best === undefined || Math.abs(p - index) < Math.abs(best - index)) best = p;
  return best;
}
