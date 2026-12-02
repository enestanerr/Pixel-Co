// What the workshop's building shows (decision 0035): which floors stand, which one is scaffolded,
// where the agent is and how it stands. Everything here is read off engine data (the map's layers,
// the live heat, the scorecard and the session); nothing is worked out that the engine did not say.
import type { LayerId, MapHeat, MapSummary, NowCard, Scorecard, SessionSummary } from '@seyir/core';

/** Floors above the lobby, top to bottom. The data layer is the basement, under the lobby. */
export const ABOVE_GROUND: readonly LayerId[] = [
  'frontend',
  'api',
  'service',
  'ai',
  'external',
  'test',
  'docs',
  'config',
  'tooling',
];
export const BASEMENT: LayerId = 'data';

/** A missing layer the scorecard names: its floor stands scaffolded while the gap is open. */
const SCAFFOLD_FOR: Partial<Record<LayerId, string>> = { test: 'KR-T2', docs: 'KR-B1' };

/** Heat from which a floor counts as recently worked: 0.1 is a touch 45 s old (core/api/heat.ts). */
export const WARM = 0.1;

export interface Floor {
  layer: LayerId;
  /** Files of the layer in the map; 0 on a scaffolded floor. */
  files: number;
  /** The layer's live heat, 0–1. */
  heat: number;
  /** The scorecard gap that put the scaffolding up (`KR-T2:project`); absent on a built floor. */
  finding?: string;
}

/** Where a person can be: a floor of the map or the lobby, where permission is asked. */
export type Spot = LayerId | 'lobby';

export type Pose = 'type' | 'stand' | 'raise';

/** The picture over the agent's head. Phases while it works, else what the session waits for. */
export type Bubble = 'look' | 'build' | 'test' | 'fix' | 'ship' | 'permission' | 'turn' | 'error' | 'quiet';

export interface Helper {
  id: string;
  actor: string;
  text: string;
  depth: number;
}

export interface Agent {
  /** Where the agent is now; absent when the data does not place it (no heat yet), so it stays put. */
  spot: Spot | undefined;
  pose: Pose;
  bubble: Bubble | undefined;
  /** What it is doing, in the engine's sentence (decision 0043): said in its speech bubble. */
  text: string | undefined;
  helpers: Helper[];
  /** Helpers the engine counted but did not list. */
  moreHelpers: number;
}

export interface Scene {
  /** Floors above the lobby, top to bottom. */
  floors: Floor[];
  basement: Floor | undefined;
  /** The agent, or nothing once the session has ended. */
  agent: Agent | undefined;
  /** Floors worked on in the last 45 s or so, other than the agent's own. */
  warm: LayerId[];
}

const PHASE_BUBBLE: Record<NowCard['phase'], Bubble | undefined> = {
  exploring: 'look',
  building: 'build',
  testing: 'test',
  fixing: 'fix',
  shipping: 'ship',
  idle: undefined,
};

/** Helpers shown beside the agent; the rest are counted. */
export const HELPERS_SHOWN = 3;

function failing(scorecard: Scorecard | undefined, criterion: string): boolean {
  for (const c of scorecard?.categories ?? []) {
    for (const r of c.criteria) if (r.id === criterion) return r.state === 'fail';
  }
  return false;
}

function placeAgent(
  session: SessionSummary,
  now: NowCard | undefined,
  hottest: LayerId | undefined,
): Agent | undefined {
  if (session.state === 'ended') return undefined;
  const listed = (now?.subagents ?? []).map((a) => ({ id: a.id, actor: a.actor, text: a.text, depth: a.depth }));
  const helpers = listed.slice(0, HELPERS_SHOWN);
  const moreHelpers = listed.length - helpers.length + (now?.moreSubagents ?? 0);
  const base = { helpers, moreHelpers, text: now?.text };
  switch (session.state) {
    case 'waiting-permission':
      return { ...base, spot: 'lobby', pose: 'raise', bubble: 'permission' };
    case 'waiting-user':
      return { ...base, spot: hottest, pose: 'stand', bubble: 'turn' };
    case 'failed':
      return { ...base, spot: hottest, pose: 'stand', bubble: 'error' };
    case 'silent':
      return { ...base, spot: hottest, pose: 'type', bubble: 'quiet' };
    default:
      return { ...base, spot: hottest, pose: 'type', bubble: now ? PHASE_BUBBLE[now.phase] : undefined };
  }
}

export function buildScene(input: {
  map: MapSummary['map'];
  heat: MapHeat | undefined;
  scorecard: Scorecard | undefined;
  session: SessionSummary | undefined;
  now: NowCard | undefined;
}): Scene {
  const files = new Map((input.map?.layers ?? []).map((l) => [l.id, l.files]));
  const heatOf = new Map((input.heat?.layers ?? []).map((l) => [l.layer, l.heat]));
  const floorOf = (layer: LayerId): Floor | undefined => {
    const n = files.get(layer) ?? 0;
    if (n > 0) return { layer, files: n, heat: heatOf.get(layer) ?? 0 };
    const criterion = SCAFFOLD_FOR[layer];
    if (criterion && failing(input.scorecard, criterion)) {
      return { layer, files: 0, heat: 0, finding: `${criterion}:project` };
    }
    return undefined;
  };
  const floors = ABOVE_GROUND.map(floorOf).filter((f): f is Floor => f !== undefined);
  const basement = floorOf(BASEMENT);
  const standing = new Set([...floors, ...(basement ? [basement] : [])].filter((f) => !f.finding).map((f) => f.layer));
  // The agent is on the hottest layer that has a floor: the one touched last, as the heat fades with
  // time. The engine lists layers in the map's order, not by heat; on a tie the first listed wins.
  let hottest: LayerId | undefined;
  let most = 0;
  for (const l of input.heat?.layers ?? []) {
    if (l.heat > most && standing.has(l.layer)) {
      hottest = l.layer;
      most = l.heat;
    }
  }
  const agent = input.session ? placeAgent(input.session, input.now, hottest) : undefined;
  const warm = [...floors, ...(basement ? [basement] : [])]
    .filter((f) => f.heat >= WARM && f.layer !== agent?.spot)
    .map((f) => f.layer);
  return { floors, basement, agent, warm };
}

/**
 * The storey mark on a floor's plate: floors above the lobby count up from 1 at the lowest. The
 * lobby and the basement have words of their own in the catalogue.
 */
export function storey(floors: readonly Floor[], layer: LayerId): number {
  const i = floors.findIndex((f) => f.layer === layer);
  return i < 0 ? 0 : floors.length - i;
}
