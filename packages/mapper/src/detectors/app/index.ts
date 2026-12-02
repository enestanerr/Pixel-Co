// Model calls and prompt files (D-13), external services (D-14), the user interface (D-16) and
// tests (D-17); docs/10 §7, §8.3 and §8.4.
import type { Detector } from '../detector.ts';
import { modelCalls } from './model-calls.ts';
import { externalServices } from './services.ts';
import { testSuites } from './tests.ts';
import { uiRoutes } from './ui.ts';

export { isModelName, promptReason } from './model-calls.ts';
export { npmService, pyService, SERVICES } from './services.ts';
export { coverageOf, isTestFile, isTestSide, testsEdges } from './tests.ts';
export { devServerOf, isComponentFile, joinRoute, pagesOf, portOfCommand, vitePortOf } from './ui.ts';

export const APP_DETECTORS: readonly Detector[] = [modelCalls, externalServices, uiRoutes, testSuites];
