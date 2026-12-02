// The security checks (docs/11 §3, decision 0025): G-01, G-03…G-13 and G-15…G-20 look at the
// files as detectors and return `issue` findings, which build.ts gathers into `map.findings`.
// G-02 (git) and G-14 (the registry) are the engine's. D-19 lives with the endpoint detectors, and
// so do the findings of G-04, G-15, G-16 and G-17, which need the joined endpoints; their entries
// here only tell the scan that they ran.
import type { Detector } from '../detectors/detector.ts';
import { CODE_CHECKS } from './checks.ts';
import { containers } from './docker.ts';
import { ENDPOINT_CHECKS } from './endpoints.ts';
import { envExample } from './env-example.ts';
import { passwordStorage } from './passwords.ts';
import { rowSecurity } from './rls.ts';
import { secretsInCode } from './secrets.ts';

export const SECURITY_DETECTORS: readonly Detector[] = [
  secretsInCode,
  envExample,
  rowSecurity,
  ...CODE_CHECKS,
  passwordStorage,
  ...ENDPOINT_CHECKS,
  containers,
];
