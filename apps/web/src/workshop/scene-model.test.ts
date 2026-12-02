// group: U2U-IZLE
// What the workshop's building shows (decision 0035): floors from the map's layers in the building's
// order, scaffolding only where the scorecard names the missing layer, the agent on the hottest layer
// that has a floor, its pose and bubble from the session, and the helpers beside it. Every expected
// value is worked out by hand from the decision and the inputs here.
import type { MapHeat, MapSummary, NowCard, Scorecard, SessionSummary } from '@seyir/core';
import { describe, expect, it } from 'vitest';
import { buildScene, HELPERS_SHOWN, storey } from './scene-model.ts';

type MapOf = NonNullable<MapSummary['map']>;

function map(layers: Array<[MapOf['layers'][number]['id'], number]>): MapSummary['map'] {
  // Only `layers` is read by the scene; the rest is the smallest shape the type takes.
  return { layers: layers.map(([id, files]) => ({ id, files, entryPoints: [] })) } as unknown as MapOf;
}

function heat(layers: Array<[MapHeat['layers'][number]['layer'], number]>): MapHeat {
  return { projectId: 'p', at: 0, nodes: [], layers: layers.map(([layer, h]) => ({ layer, heat: h })) };
}

function scorecard(failing: string[]): Scorecard {
  const ids = ['KR-T2', 'KR-B1'] as const;
  return {
    projectId: 'p',
    at: 0,
    weakest: [],
    history: [],
    categories: [
      {
        id: 'T',
        score: 0,
        criteria: ids.map((id) => ({ id, weight: 1, state: failing.includes(id) ? 'fail' : 'pass', evidence: [] })),
      },
    ],
  } as unknown as Scorecard;
}

function session(state: SessionSummary['state']): SessionSummary {
  return { id: 's', state } as unknown as SessionSummary;
}

function now(phase: NowCard['phase'], subagents = 0, more?: number): NowCard {
  return {
    phase,
    subagents: Array.from({ length: subagents }, (_, i) => ({
      id: `a${i}`,
      actor: `YardÄ±mcÄ± ${i + 1}`,
      text: 'okuyor',
      since: 0,
      depth: 1,
    })),
    ...(more === undefined ? {} : { moreSubagents: more }),
  } as unknown as NowCard;
}

describe('U2U-IZLE buildScene floors', () => {
  it('stands a floor for each layer with files, top to bottom, and puts data in the basement', () => {
    const s = buildScene({
      map: map([
        ['data', 4],
        ['frontend', 12],
        ['test', 3],
        ['api', 0],
      ]),
      heat: undefined,
      scorecard: undefined,
      session: undefined,
      now: undefined,
    });
    // api has no files: no floor. Order is the building's, not the map's.
    expect(s.floors.map((f) => f.layer)).toEqual(['frontend', 'test']);
    expect(s.basement?.layer).toBe('data');
    expect(s.basement?.files).toBe(4);
  });

  it('scaffolds the test and docs floors only while the scorecard says they are missing', () => {
    const both = buildScene({
      map: map([['frontend', 2]]),
      heat: undefined,
      scorecard: scorecard(['KR-T2', 'KR-B1']),
      session: undefined,
      now: undefined,
    });
    expect(both.floors.map((f) => [f.layer, f.finding])).toEqual([
      ['frontend', undefined],
      ['test', 'KR-T2:project'],
      ['docs', 'KR-B1:project'],
    ]);
    const passing = buildScene({
      map: map([['frontend', 2]]),
      heat: undefined,
      scorecard: scorecard([]),
      session: undefined,
      now: undefined,
    });
    expect(passing.floors.map((f) => f.layer)).toEqual(['frontend']);
    // With files, the floor is built even if the criterion still fails.
    const built = buildScene({
      map: map([['test', 5]]),
      heat: undefined,
      scorecard: scorecard(['KR-T2']),
      session: undefined,
      now: undefined,
    });
    expect(built.floors).toEqual([{ layer: 'test', files: 5, heat: 0 }]);
  });

  it('numbers floors from 1 at the lowest above the lobby', () => {
    const s = buildScene({
      map: map([
        ['frontend', 1],
        ['api', 1],
        ['tooling', 1],
      ]),
      heat: undefined,
      scorecard: undefined,
      session: undefined,
      now: undefined,
    });
    expect(storey(s.floors, 'frontend')).toBe(3);
    expect(storey(s.floors, 'api')).toBe(2);
    expect(storey(s.floors, 'tooling')).toBe(1);
    expect(storey(s.floors, 'docs')).toBe(0);
  });
});

describe('U2U-IZLE buildScene agent', () => {
  const twoFloors = map([
    ['frontend', 3],
    ['api', 2],
    ['data', 1],
  ]);

  it('puts the agent on the hottest layer that has a floor, with its phase over its head', () => {
    const s = buildScene({
      map: twoFloors,
      // `ai` is hotter but has no floor; the next hottest with one is api.
      heat: heat([
        ['ai', 0.9],
        ['api', 0.6],
        ['frontend', 0.2],
      ]),
      scorecard: undefined,
      session: session('working'),
      now: now('testing'),
    });
    expect(s.agent).toMatchObject({ spot: 'api', pose: 'type', bubble: 'test' });
    // frontend is warm (0.2 â‰¥ 0.1) and is not the agent's floor.
    expect(s.warm).toEqual(['frontend']);
  });

  it('finds the hottest layer wherever the engine lists it: the layers come in the map order, not by heat', () => {
    // The engine lists layers in LAYER_IDS order (frontend before api); api was touched last.
    const s = buildScene({
      map: twoFloors,
      heat: heat([
        ['frontend', 0.31],
        ['api', 0.6],
      ]),
      scorecard: undefined,
      session: session('working'),
      now: now('building'),
    });
    expect(s.agent?.spot).toBe('api');
    expect(s.warm).toEqual(['frontend']);
    // Two layers equally hot: the first listed wins, so the choice does not flicker.
    const tie = buildScene({
      map: twoFloors,
      heat: heat([
        ['frontend', 0.5],
        ['api', 0.5],
      ]),
      scorecard: undefined,
      session: session('working'),
      now: now('building'),
    });
    expect(tie.agent?.spot).toBe('frontend');
  });

  it('leaves the spot open when nothing is warm, so the drawing keeps the agent where it was', () => {
    const s = buildScene({
      map: twoFloors,
      heat: heat([]),
      scorecard: undefined,
      session: session('working'),
      now: now('idle'),
    });
    expect(s.agent).toMatchObject({ spot: undefined, pose: 'type', bubble: undefined });
  });

  it('sends the agent to the lobby with its hand up while it waits for permission', () => {
    const s = buildScene({
      map: twoFloors,
      heat: heat([['api', 1]]),
      scorecard: undefined,
      session: session('waiting-permission'),
      now: now('building'),
    });
    expect(s.agent).toMatchObject({ spot: 'lobby', pose: 'raise', bubble: 'permission' });
    // The agent is in the lobby, so the floor it last touched counts as warm.
    expect(s.warm).toEqual(['api']);
  });

  it("says the engine's own sentence in the agent's bubble, and nothing when there is no card", () => {
    const card = { ...now('testing'), text: 'Testleri çalıştırıyor' } as NowCard;
    const said = buildScene({
      map: twoFloors,
      heat: undefined,
      scorecard: undefined,
      session: session('working'),
      now: card,
    });
    expect(said.agent?.text).toBe('Testleri çalıştırıyor');
    const silent = buildScene({
      map: twoFloors,
      heat: undefined,
      scorecard: undefined,
      session: session('working'),
      now: undefined,
    });
    expect(silent.agent?.text).toBeUndefined();
  });

  it('shows the waiting, failed and quiet states', () => {
    const base = { map: twoFloors, heat: heat([['data', 0.5]]), scorecard: undefined, now: now('fixing') };
    expect(buildScene({ ...base, session: session('waiting-user') }).agent).toMatchObject({
      spot: 'data',
      pose: 'stand',
      bubble: 'turn',
    });
    expect(buildScene({ ...base, session: session('failed') }).agent).toMatchObject({ pose: 'stand', bubble: 'error' });
    expect(buildScene({ ...base, session: session('silent') }).agent).toMatchObject({ pose: 'type', bubble: 'quiet' });
  });

  it('has no agent once the session has ended', () => {
    const s = buildScene({
      map: twoFloors,
      heat: heat([['api', 1]]),
      scorecard: undefined,
      session: session('ended'),
      now: undefined,
    });
    expect(s.agent).toBeUndefined();
    expect(s.warm).toEqual(['api']);
  });

  it('keeps three helpers beside the agent and counts the rest', () => {
    const s = buildScene({
      map: twoFloors,
      heat: undefined,
      scorecard: undefined,
      session: session('working'),
      now: now('exploring', 5, 2),
    });
    expect(HELPERS_SHOWN).toBe(3);
    expect(s.agent?.helpers.map((h) => h.id)).toEqual(['a0', 'a1', 'a2']);
    // Two listed but not shown, and two the engine counted without listing.
    expect(s.agent?.moreHelpers).toBe(4);
  });
});
