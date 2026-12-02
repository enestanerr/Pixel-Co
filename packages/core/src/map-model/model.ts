// The project map (docs/10 §1): what the mapper found in a project, each item with the evidence it
// was found by. The value sets are the ones in docs/01 §3; the mapper fills them, the API serves
// them, the Atölye shows them. Schemas, so the Atölye checks what it is served.
import { z } from 'zod';

export const LAYER_IDS = [
  'frontend',
  'api',
  'service',
  'data',
  'ai',
  'external',
  'test',
  'config',
  'docs',
  'tooling',
] as const;
export type LayerId = (typeof LAYER_IDS)[number];

export const NODE_KINDS = [
  'file',
  'endpoint',
  'table',
  'model-call',
  'library',
  'env-var',
  'page',
  'test-suite',
  'external-service',
  'prompt-file',
] as const;
export type NodeKind = (typeof NODE_KINDS)[number];

export const EDGE_KINDS = [
  'imports',
  'handles',
  'reads',
  'writes',
  'calls',
  'renders',
  'tests',
  'uses-env',
  'references',
] as const;
export type EdgeKind = (typeof EDGE_KINDS)[number];

export const CONFIDENCES = ['certain', 'likely', 'unsure'] as const;
export type Confidence = (typeof CONFIDENCES)[number];

const count = z.number().int().nonnegative();
const line = z.number().int().positive();

/** Where an item was seen: a project-relative path with forward slashes, a 1-based line, the text
 * there (filtered and clipped; for a sensitive file only the name that was read, never a value). */
export const Evidence = z.object({ path: z.string(), line, excerpt: z.string() });
export type Evidence = z.infer<typeof Evidence>;

export const MapNode = z.object({
  /** Stable across scans: kind and path, plus a name where one file holds several items. */
  id: z.string().min(1),
  kind: z.enum(NODE_KINDS),
  layer: z.enum(LAYER_IDS),
  title: z.string(),
  path: z.string().optional(),
  line: line.optional(),
  /** Kind-specific facts (docs/10 §5–8). */
  facts: z.record(z.string(), z.unknown()),
  /** At least one. */
  evidence: z.array(Evidence).min(1),
  confidence: z.enum(CONFIDENCES),
});
export type MapNode = z.infer<typeof MapNode>;

export const MapEdge = z.object({
  from: z.string().min(1),
  to: z.string().min(1),
  kind: z.enum(EDGE_KINDS),
  evidence: Evidence.optional(),
});
export type MapEdge = z.infer<typeof MapEdge>;

export const STACK_KINDS = [
  'language',
  'framework',
  'package-manager',
  'runtime',
  'container',
  'data-tool',
  'ci',
  'hosting',
] as const;
export type StackKind = (typeof STACK_KINDS)[number];

/** One fact about how the project is built, read from a file that says so; no guess. */
export const Stack = z.object({
  kind: z.enum(STACK_KINDS),
  /** A stable id: `python`, `fastapi`, `pnpm`, `docker`. */
  name: z.string().min(1),
  /** The declared version or range, when the evidence states one. */
  version: z.string().optional(),
  /** The folder the evidence is in; `''` is the project root. */
  path: z.string(),
  /** The file that says so: at least one (İ-12). */
  evidence: z.array(Evidence).min(1),
  /** Kind-specific facts, such as a container's services and ports. */
  facts: z.record(z.string(), z.unknown()).optional(),
});
export type Stack = z.infer<typeof Stack>;

/** A layer box: how many files it holds and where its code starts. The title is in the catalog. */
export const Layer = z.object({ id: z.enum(LAYER_IDS), files: count, entryPoints: z.array(z.string()) });
export type Layer = z.infer<typeof Layer>;

export const RUN_KINDS = ['install', 'dev', 'start', 'test', 'build', 'lint', 'other'] as const;
export type RunKind = (typeof RUN_KINDS)[number];

export const RUN_SOURCES = ['package.json', 'Makefile', 'pyproject', 'docker-compose', 'README'] as const;
export type RunSource = (typeof RUN_SOURCES)[number];

/** How the project is run, tested or built, as one of its files says (D-18). */
export const RunCommand = z.object({
  kind: z.enum(RUN_KINDS),
  /** The script, target or service name; for a README line, the program. */
  name: z.string(),
  /** What to type, in the folder `path`. Filtered: a key on the line is hidden. */
  command: z.string(),
  source: z.enum(RUN_SOURCES),
  path: z.string(),
  evidence: Evidence,
  /**
   * A dev or start script's port, when the script sets it (`--port 5174`, `-p 4000`, `PORT=3001`)
   * or, for a script that starts Vite, the folder's `vite.config` does (`server.port`); no default
   * port is assumed (docs/10 §8.3).
   */
  port: z.number().int().min(1).max(65535).optional(),
});
export type RunCommand = z.infer<typeof RunCommand>;

/** A folder of a repository with several apps (`apps/*`, `packages/*`, `services/*`, workspaces). */
export const Subproject = z.object({
  path: z.string(),
  name: z.string(),
  /** Stack names found in that folder. */
  stacks: z.array(z.string()),
});
export type Subproject = z.infer<typeof Subproject>;

export const LANGUAGE_SUPPORT = ['full', 'inventory-only'] as const;
export type LanguageSupport = (typeof LANGUAGE_SUPPORT)[number];

export const TRUNCATE_REASONS = ['file-limit', 'time-limit'] as const;

/** What the map could and could not read (docs/10 §10); the coverage line says it. */
export const Coverage = z.object({
  languages: z.array(z.object({ lang: z.string(), files: count, support: z.enum(LANGUAGE_SUPPORT) })),
  unresolvedImports: count,
  partiallyParsed: z.array(z.string()),
  detectorsRun: z.array(z.string()),
  detectorsSkipped: z.array(z.object({ id: z.string(), why: z.string() })),
  truncated: z.object({ reason: z.enum(TRUNCATE_REASONS), skippedDirs: z.array(z.string()) }).optional(),
});
export type Coverage = z.infer<typeof Coverage>;

export const MapStats = z.object({
  /** Files in the inventory: everything not ignored, binary and large files included. */
  files: count,
  /** Lines of the text files that were read. */
  lines: count,
  /** Files per language, by the extension or the name. */
  byLanguage: z.record(z.string(), count),
  /** Inventory files whose content was not read: binary, over the size limit, or sensitive. */
  skipped: count,
  /** Symbolic links and junctions met on the walk; none is followed. */
  links: count,
});
export type MapStats = z.infer<typeof MapStats>;

export const SEVERITIES = ['critical', 'high', 'medium', 'low', 'info'] as const;
export type Severity = (typeof SEVERITIES)[number];

/** A risk found, a safeguard in place, or a gap: something missing (docs/11 §2). */
export const FINDING_KINDS = ['risk', 'safeguard', 'gap'] as const;
export type FindingKind = (typeof FINDING_KINDS)[number];

export const EFFORTS = ['small', 'medium', 'large'] as const;
export type Effort = (typeof EFFORTS)[number];

export const FINDING_EVIDENCE_MAX = 10;
export const FINDING_NODES_MAX = 50;
export const FINDING_PARAMS_MAX = 8;
export const FINDING_PARAM_CHARS = 120;

const findingParams = z
  .record(z.string(), z.union([z.string().max(FINDING_PARAM_CHARS), z.number()]))
  .refine((o) => Object.keys(o).length <= FINDING_PARAMS_MAX);

/**
 * What a security check or the scorecard found (docs/11 §2, decision 0025), with its evidence. The
 * title, the reason and the task are catalog keys; `params` are the values they name, filtered.
 */
export const FindingCore = z
  .object({
    /** `<rule>:<16 hex digits>` (`findingId`), or `<rule>:project` for one about the whole project. */
    id: z.string().min(1).max(200),
    /** `G-04` or `KR-C2`. */
    rule: z.string().regex(/^(G-\d{2}|KR-[A-Z]\d)$/),
    kind: z.enum(FINDING_KINDS),
    severity: z.enum(SEVERITIES),
    confidence: z.enum(CONFIDENCES),
    title: z.string().min(1),
    /** Why it matters: the Simple voice's sentence. */
    why: z.string().min(1),
    params: findingParams.optional(),
    /** Where it was seen. A risk or a safeguard has at least one; a gap (something missing) may have none. */
    evidence: z.array(Evidence).max(FINDING_EVIDENCE_MAX),
    /** Map items it is about. */
    nodes: z.array(z.string()).max(FINDING_NODES_MAX),
    /** The catalog prefix of its task (`<prefix>.goal`, `<prefix>.expected`) and the work it takes. */
    fix: z.object({ taskTemplate: z.string().min(1), effort: z.enum(EFFORTS) }).optional(),
  })
  // İ-12: a risk or a safeguard is something seen in a file, so it names where. `Finding` extends
  // this schema and keeps the rule (test audit U3 at the A13 gate).
  .refine((f) => f.kind === 'gap' || f.evidence.length > 0, {
    path: ['evidence'],
    message: 'a risk or a safeguard needs evidence',
  });
export type FindingCore = z.infer<typeof FindingCore>;

const FNV_OFFSET = 0xcbf29ce484222325n;
const FNV_PRIME = 0x100000001b3n;
const U64 = 0xffffffffffffffffn;

/** The UTF-8 bytes of `text`; a lone surrogate is encoded as its own code unit. */
function utf8(text: string): number[] {
  const out: number[] = [];
  for (const ch of text) {
    const c = ch.codePointAt(0) ?? 0;
    if (c < 0x80) out.push(c);
    else if (c < 0x800) out.push(0xc0 | (c >> 6), 0x80 | (c & 63));
    else if (c < 0x10000) out.push(0xe0 | (c >> 12), 0x80 | ((c >> 6) & 63), 0x80 | (c & 63));
    else out.push(0xf0 | (c >> 18), 0x80 | ((c >> 12) & 63), 0x80 | ((c >> 6) & 63), 0x80 | (c & 63));
  }
  return out;
}

/** FNV-1a over the UTF-8 bytes, 64 bits, as 16 hex digits: a stable digest for ids, not a secret. */
export function digest64(text: string): string {
  let h = FNV_OFFSET;
  for (const b of utf8(text)) h = ((h ^ BigInt(b)) * FNV_PRIME) & U64;
  return h.toString(16).padStart(16, '0');
}

/**
 * A finding's id (decision 0025): the rule and a digest of where it was seen: the path, the excerpt
 * with its spaces squeezed, and which of the same excerpts in that file it is. The line is left out,
 * so a line added above keeps the id and a dismissal stays. A key (`'project'`) is used as it is.
 */
export function findingId(rule: string, at: { path: string; excerpt: string } | string, occurrence = 0): string {
  if (typeof at === 'string') return `${rule}:${at}`;
  const excerpt = at.excerpt.replace(/\s+/g, ' ').trim();
  return `${rule}:${digest64(`${at.path}\n${excerpt}\n${occurrence}`)}`;
}

export const ProjectMap = z.object({
  root: z.string(),
  generatedAt: count,
  stacks: z.array(Stack),
  layers: z.array(Layer),
  nodes: z.array(MapNode),
  edges: z.array(MapEdge),
  runCommands: z.array(RunCommand),
  subprojects: z.array(Subproject),
  stats: MapStats,
  coverage: Coverage,
  /** What the security checks found in the files (decision 0025); absent when none did, and in maps made before A7. */
  findings: z.array(FindingCore).optional(),
  /** What the scorecard reads from the files; its shape is the mapper's own (decision 0025). */
  profile: z.record(z.string(), z.unknown()).optional(),
});
export type ProjectMap = z.infer<typeof ProjectMap>;

/** What changed between two versions of a map; the Atölye gets only this (docs/10 §9). */
export const MapDiff = z.object({
  generatedAt: count,
  added: z.array(z.string()),
  changed: z.array(z.string()),
  removed: z.array(z.string()),
});
export type MapDiff = z.infer<typeof MapDiff>;
