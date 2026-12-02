// The scorecard (docs/11 §4, decision 0025): the `KR` detector reads what the criteria need from the
// files into `map.profile`; `scorecard` scores the eight categories from the map, its profile and
// what only the engine knows (git, sessions, the last test run, the plan, the findings it keeps);
// `gapsOf` turns each failed criterion into a gap finding.
import type { Detector } from '../detectors/detector.ts';
import { scorecardProfile } from './profile.ts';

export const HEALTH_DETECTORS: readonly Detector[] = [scorecardProfile];

export { CONTRACT_MARKER, KR_ID, type KrProfile, readmeFacts } from './profile.ts';
export { gapsOf, type ScorecardInputs, scorecard } from './scorecard.ts';
