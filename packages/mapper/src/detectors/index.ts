// The detector registry (docs/10 §6). A new detector: its file in its group's folder, its entry in
// that group's list, and a sample project under `samples/` with its expected result written by hand.
import type { MapNode } from '@seyir/core';
import { HEALTH_DETECTORS } from '../health/index.ts';
import { SECURITY_DETECTORS } from '../security/index.ts';
import { APP_DETECTORS } from './app/index.ts';
import { DATABASE_DETECTORS, mergeTable } from './database/index.ts';
import type { Detector } from './detector.ts';
import { ENDPOINT_DETECTORS } from './endpoints/index.ts';
import { envVars } from './env-vars.ts';
import { runCommands } from './run-commands.ts';

export const DETECTORS: readonly Detector[] = [
  envVars,
  runCommands,
  ...ENDPOINT_DETECTORS,
  ...DATABASE_DETECTORS,
  ...APP_DETECTORS,
  ...SECURITY_DETECTORS,
  ...HEALTH_DETECTORS,
];

export const detectorById: ReadonlyMap<string, Detector> = new Map(DETECTORS.map((d) => [d.id, d]));

/** Two nodes of one id from different detectors: joined where their kind says how, else the first stays. */
export function mergeNodes(a: MapNode, b: MapNode): MapNode {
  return a.kind === 'table' && b.kind === 'table' ? mergeTable(a, b) : a;
}

export type { Detector, Finding, ParsedFile, ScanContext } from './detector.ts';
