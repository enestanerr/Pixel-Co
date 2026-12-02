// group: U2U-IZLE
// The live strip beside the building (decision 0043): the newest steps across the session's turns,
// newest first by when each last moved. Expected orders are worked out by hand from the times below.
import type { FeedLine, FeedTurn } from '@seyir/core';
import { describe, expect, it } from 'vitest';
import type { FeedData } from '../data.ts';
import { LIVE_LINES, latestLines } from './live.tsx';

function line(id: string, at: number, lastAt: number): FeedLine {
  // Only the times and the id are read by the strip's order; the rest is the smallest shape the type takes.
  return { id, key: 'narrator.state.working', text: id, tone: 'work', at, lastAt, count: 1, open: 0, failed: 0 };
}

function feed(...turns: FeedLine[][]): FeedData {
  return { turns: turns.map((lines, i) => ({ id: `t${i}`, lines }) as unknown as FeedTurn) };
}

describe('U2U-IZLE latestLines', () => {
  it('takes the newest steps across turns, newest first, by when each last moved', () => {
    // a moved last at 50, d at 40, c at 30, b at 20, e at 10.
    const lines = latestLines(
      feed([line('a', 1, 50), line('b', 2, 20)], [line('c', 3, 30), line('d', 4, 40), line('e', 5, 10)]),
    );
    expect(LIVE_LINES).toBe(4);
    expect(lines.map((l) => l.id)).toEqual(['a', 'd', 'c', 'b']);
  });

  it('breaks a tie by the later start, so a step that began later stays on top', () => {
    const lines = latestLines(feed([line('early', 10, 90), line('late', 20, 90)]), 2);
    expect(lines.map((l) => l.id)).toEqual(['late', 'early']);
  });

  it('is empty with no feed and with no turns, and does not reorder the feed it is given', () => {
    expect(latestLines(undefined)).toEqual([]);
    expect(latestLines(feed())).toEqual([]);
    const given = feed([line('x', 1, 1), line('y', 2, 2)]);
    latestLines(given);
    expect(given.turns[0]?.lines.map((l) => l.id)).toEqual(['x', 'y']);
  });
});
