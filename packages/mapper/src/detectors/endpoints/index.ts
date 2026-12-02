// Endpoint detectors D-01…D-06 (docs/10 §6.2). Each finds the routes of one framework; its
// `finalize` joins the prefixes that a router gets in another file.
import { hasWeb } from '../../security/common.ts';
import type { Detector } from '../detector.ts';
import { djangoDetector } from './django.ts';
import { expressDetector } from './express.ts';
import { fastapiDetector } from './fastapi.ts';
import { flaskDetector } from './flask.ts';
import { nestDetector } from './nest.ts';
import { nextDetector } from './next.ts';

/**
 * D-19 (docs/10 §6.4, decision 0025): whether each endpoint asks who is calling. The trace is made
 * inside the six detectors above (`facts.auth`); this entry only tells the scan it ran.
 */
const authTrace: Detector = {
  id: 'D-19',
  title: 'Who may call each endpoint',
  applies: hasWeb,
  files: () => [],
  detect: () => [],
};

export const ENDPOINT_DETECTORS: readonly Detector[] = [
  fastapiDetector,
  flaskDetector,
  djangoDetector,
  expressDetector,
  nextDetector,
  nestDetector,
  authTrace,
];
