// Public surface of the mapper (docs/10 §12): scan a project, keep its index current, ask the map.

export { clientExposed, type EnvVarFacts, secretLike } from './detectors/env-vars.ts';
export type { Detector, Finding, ParsedFile, ScanContext } from './detectors/index.ts';
export { DETECTORS, detectorById } from './detectors/index.ts';
export { runKind } from './detectors/run-commands.ts';
export { type AnalyzeInput, type AnalyzeOutput, analyzeFile, envNames, type FileFacts } from './grammar/analyze.ts';
export { type ImportRef, importsOf } from './grammar/imports.ts';
export { type Analyzer, inThreadAnalyzer, type PoolOptions, workerAnalyzer } from './grammar/pool.ts';
export { cyclesOf, IMPACT_DEPTH, type Impact, type ImpactStep, impactOf, orphansOf } from './graph/graph.ts';
export { type Resolution, type ResolveIndex, resolveImport } from './graph/resolve.ts';
export { gapsOf, type KrProfile, type ScorecardInputs, scorecard } from './health/index.ts';
export {
  type FileChange,
  type IndexedFile,
  type IndexOptions,
  MAX_FILE_BYTES,
  MAX_FILES,
  MAX_LOCK_BYTES,
  needsFullScan,
  ProjectIndex,
  scan,
  TIME_BUDGET_MS,
} from './index/project-index.ts';
export { type SecurityLensOptions, securityLens } from './lenses/security.ts';
export {
  find,
  flowsOf,
  LAYER_BOX_MAX,
  lens,
  NODE_PAGE_DEFAULT,
  type NodeQuery,
  nodeDetail,
  summaryOf,
} from './query.ts';
export { type BuildInput, buildMap, type FileState, type InvFile } from './scan/build.ts';
export { grammarOf, isBinaryByName, LANGUAGES, languageOf } from './scan/languages.ts';
export { layerOf, libraryLayer } from './scan/layers.ts';
export { dictionarySize, type Purpose, purposeOf } from './scan/purposes.ts';
export { ALWAYS_SKIPPED, IgnoreRules, walkProject } from './scan/walk.ts';
