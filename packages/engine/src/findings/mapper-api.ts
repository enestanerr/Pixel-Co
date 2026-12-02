// What the findings service takes from the mapper (decision 0025): `scorecard(map, inputs)` and
// `gapsOf(card)`, and the security lens from the kept findings, `securityLens(map, findings, opts)`.
// The lens is looked up on the package's exports by name, so the engine builds while the mapper adds
// it; until it is there the security lens is the map-only one.
import type { Finding, FindingCore, LensView, ProjectMap, Scorecard, SecurityLens } from '@seyir/core';
import * as mapper from '@seyir/mapper';
import { gapsOf, type ScorecardInputs, scorecard } from '@seyir/mapper';

export type { ScorecardInputs };

export interface SecurityLensOptions {
  outbound: boolean;
  noGit?: boolean;
}

interface MapperLens {
  securityLens?: (map: ProjectMap, findings: readonly Finding[], opts: SecurityLensOptions) => SecurityLens;
}

const api = mapper as unknown as MapperLens;

/** The scorecard of the map, from the mapper. */
export function scorecardOf(map: ProjectMap, inputs: ScorecardInputs): Scorecard | undefined {
  return scorecard(map, inputs);
}

/** The gap findings of a scorecard: one for each failed criterion but the security ones. */
export function gapsOfCard(card: Scorecard): FindingCore[] {
  return gapsOf(card);
}

/** The security lens from the kept findings; the map-only lens while the mapper has no `securityLens`. */
export function securityLensOf(map: ProjectMap, findings: readonly Finding[], opts: SecurityLensOptions): LensView {
  return api.securityLens ? api.securityLens(map, findings, opts) : mapper.lens(map, 'security');
}
