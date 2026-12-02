// The map routes (docs/18 §4) and their answers: the summary the layer boxes are drawn from, pages
// of items, one item with its edges, lens views (docs/10 §12, docs/17 §3), impact, file contents.
import { z } from 'zod';
import {
  CONFIDENCES,
  Coverage,
  LAYER_IDS,
  Layer,
  MapEdge,
  MapNode,
  MapStats,
  NODE_KINDS,
  RunCommand,
  Stack,
  Subproject,
} from '../map-model/model.ts';
import { Finding, SECURITY_AREA_IDS, SECURITY_RULES } from './findings.ts';
import { NodeHeat } from './heat.ts';
import { CommonQuery } from './schemas.ts';

const count = z.number().int().nonnegative();
const layerId = z.enum(LAYER_IDS);
const byLayer = z.partialRecord(layerId, count);

/** The lenses of the map page, in the order the page lists them (docs/17 §3). */
export const LENS_IDS = [
  'architecture',
  'api',
  'data',
  'model',
  'libraries',
  'env',
  'ui',
  'tests',
  'security',
] as const;
export type LensId = (typeof LENS_IDS)[number];

/** Imports from files of one layer to files of another: the arrows between the boxes. */
export const LayerFlow = z.object({ from: layerId, to: layerId, imports: count });
export type LayerFlow = z.infer<typeof LayerFlow>;

export const ScanProgress = z.object({ scanned: count, total: count });
export type ScanProgress = z.infer<typeof ScanProgress>;

/**
 * Why a project's folder is never scanned (decision 0022): it is not on this computer (a network or
 * device path), or it is too broad to be a project (a drive, a home folder, a system folder, the
 * agent's or the engine's own data).
 */
export const ROOT_REFUSALS = ['remote', 'broad'] as const;
export type RootRefusal = (typeof ROOT_REFUSALS)[number];

/** `GET /projects/:id/map`. No map yet: `map` is absent; a scan running: `scanning` says how far. */
export const MapSummary = z.object({
  projectId: z.string().min(1),
  /** The folder is not scanned at all; no map is kept or served for it. */
  refused: z.enum(ROOT_REFUSALS).optional(),
  scanning: ScanProgress.optional(),
  /** The last scan failed before it made a map; the old map, if any, still stands. */
  failed: z.literal(true).optional(),
  map: z
    .object({
      generatedAt: count,
      stacks: z.array(Stack),
      layers: z.array(Layer),
      flows: z.array(LayerFlow),
      /** Items per kind. */
      kinds: z.partialRecord(z.enum(NODE_KINDS), count),
      runCommands: z.array(RunCommand),
      subprojects: z.array(Subproject),
      stats: MapStats,
      coverage: Coverage,
    })
    .optional(),
});
export type MapSummary = z.infer<typeof MapSummary>;

export const NODE_PAGE_MAX = 500;

export const MapNodesQuery = CommonQuery.extend({
  layer: layerId.optional(),
  kind: z.enum(NODE_KINDS).optional(),
  q: z.string().max(200).optional(),
  offset: z.coerce.number().int().min(0).max(10_000_000).default(0),
  limit: z.coerce.number().int().min(1).max(NODE_PAGE_MAX).default(100),
});
export type MapNodesQuery = z.infer<typeof MapNodesQuery>;

export const ImpactQuery = CommonQuery.extend({ path: z.string().min(1).max(1024) });

/** `GET /projects/:id/map/nodes?layer=&kind=&q=&offset=&limit=`: items in id order. */
export const NodePage = z.object({ total: count, offset: count, limit: count, items: z.array(MapNode) });
export type NodePage = z.infer<typeof NodePage>;

/** What the side panel names at the other end of an edge. */
export const NodeRef = z.object({
  id: z.string(),
  kind: z.enum(NODE_KINDS),
  layer: layerId,
  title: z.string(),
  path: z.string().optional(),
});
export type NodeRef = z.infer<typeof NodeRef>;

export const NODE_EDGES_MAX = 200;

/**
 * `GET /projects/:id/map/nodes/:nodeId`: the item, its edges (at most 200 each way), the items they
 * reach, and its heat while an agent's touch on it is still warm.
 */
export const NodeDetail = z.object({
  node: MapNode,
  outgoing: z.array(MapEdge),
  incoming: z.array(MapEdge),
  outgoingTotal: count,
  incomingTotal: count,
  neighbors: z.array(NodeRef),
  heat: NodeHeat.optional(),
  /** The item's open findings (decision 0025); absent before the first check ran. */
  findings: z.array(Finding).optional(),
});
export type NodeDetail = z.infer<typeof NodeDetail>;

export const ImpactStep = z.object({
  /** 1: imports the file directly; 2 and 3: through one or two others. */
  depth: z.number().int().min(1),
  files: z.array(z.string()),
  byLayer,
});

/** `GET /projects/:id/map/impact?path=`: what a change to the file reaches (docs/10 §5). */
export const MapImpact = z.object({
  path: z.string(),
  direct: count,
  indirect: count,
  steps: z.array(ImpactStep),
  byLayer,
});
export type MapImpact = z.infer<typeof MapImpact>;

export const LibraryRow = z.object({
  id: z.string(),
  name: z.string(),
  ecosystem: z.string(),
  layer: layerId,
  /** Exact from a lock file, else the declared range. */
  version: z.string(),
  exact: z.boolean(),
  dev: z.boolean(),
  declaredIn: z.array(z.string()),
  /** Files that import it; absent where imports are not read (Go, Rust and the rest). */
  usedIn: count.optional(),
  /** Declared and imported nowhere: "maybe unused" (scripts and configs may use it). */
  unused: z.literal(true).optional(),
  purpose: z.object({ tr: z.string(), en: z.string() }).optional(),
  confidence: z.enum(CONFIDENCES),
});
export type LibraryRow = z.infer<typeof LibraryRow>;

export const ENV_DECL_SOURCES = ['example', 'env', 'compose', 'ci'] as const;

export const EnvRow = z.object({
  id: z.string(),
  name: z.string(),
  usedIn: z.array(z.object({ path: z.string(), line: z.number().int().positive() })),
  declaredIn: z.array(
    z.object({ path: z.string(), line: z.number().int().positive(), source: z.enum(ENV_DECL_SOURCES) }),
  ),
  hasDefault: z.boolean(),
  /** A prefix the bundler hands to the browser (`NEXT_PUBLIC_`, `VITE_`, …). */
  clientExposed: z.boolean(),
  /** The name reads like a key or a password. */
  secretLike: z.boolean(),
});
export type EnvRow = z.infer<typeof EnvRow>;

/** A layer with too many items for one box, by folder (docs/17 §3: more than 200). */
export const LayerFolders = z.object({
  layer: layerId,
  folders: z.array(z.object({ folder: z.string(), files: count })),
});
export type LayerFolders = z.infer<typeof LayerFolders>;

export const ArchitectureLens = z.object({
  lens: z.literal('architecture'),
  layers: z.array(Layer),
  flows: z.array(LayerFlow),
  folders: z.array(LayerFolders),
  /** Rings of files importing each other, at most 50. */
  cycles: z.array(z.array(z.string())),
  cyclesTotal: count,
  /** Code files nothing imports and nothing starts, at most 200; maybe loaded in a way the map cannot see. */
  orphans: z.array(z.string()),
  orphansTotal: count,
});
export type ArchitectureLens = z.infer<typeof ArchitectureLens>;

/**
 * What a lens's detectors cannot read in this project (docs/10 §10, İ-05): a stack the map found
 * with no detector for this lens, or a language that is only counted. An empty lens with no such
 * entry means "looked, found none"; with one, "I have no detector for this".
 */
export const LensNotRead = z.object({
  /** The stack's or language's name as the map's stacks and coverage name it. */
  what: z.string().min(1).max(200),
  /** Files of it the lens could not look into, when known. */
  files: count.optional(),
});
export type LensNotRead = z.infer<typeof LensNotRead>;
export const LibrariesLens = z.object({
  lens: z.literal('libraries'),
  items: z.array(LibraryRow),
  notRead: z.array(LensNotRead).optional(),
});
export type LibrariesLens = z.infer<typeof LibrariesLens>;

/** The three lists of docs/10 §8.2, by name, beside every variable. */
export const EnvLens = z.object({
  lens: z.literal('env'),
  notRead: z.array(LensNotRead).optional(),
  items: z.array(EnvRow),
  /** Read in the code, named in no example file. */
  missingFromExample: z.array(z.string()),
  /** Named in an example file, read nowhere in the code. */
  unusedInCode: z.array(z.string()),
  /** Handed to the browser while the name reads like a secret (G-07). */
  exposedSecrets: z.array(z.string()),
});
export type EnvLens = z.infer<typeof EnvLens>;

const confidence = z.enum(CONFIDENCES);
const lineNo = z.number().int().positive();

/** An endpoint as the API lens lists it (docs/10 §6.2). */
export const ApiRow = z.object({
  id: z.string(),
  method: z.string(),
  /** With every prefix joined (`/api/orders/{id}`). */
  path: z.string(),
  /** The function or class that answers, as written. */
  handler: z.string(),
  framework: z.string(),
  router: z.string().optional(),
  params: z.array(z.string()),
  /** Where the route is declared. */
  file: z.string(),
  line: lineNo.optional(),
  /** The file whose code answers (`handles`). */
  handlerFile: z.string().optional(),
  /** Whether a check of the caller guards it: D-19 fills it (A7); absent until then. */
  auth: z.enum(['yes', 'no', 'unsure']).optional(),
  /** Tables it reads and writes (`reads`, `writes`). */
  reads: z.array(NodeRef),
  writes: z.array(NodeRef),
  /** Test files that import the handler's file (`tests`). */
  tests: z.array(z.string()),
  confidence,
});
export type ApiRow = z.infer<typeof ApiRow>;

export const ApiLens = z.object({
  lens: z.literal('api'),
  items: z.array(ApiRow),
  notRead: z.array(LensNotRead).optional(),
});
export type ApiLens = z.infer<typeof ApiLens>;

export const TableColumn = z.object({
  name: z.string(),
  type: z.string().optional(),
  nullable: z.boolean().optional(),
  primaryKey: z.boolean().optional(),
  /** A foreign key: the table as the schema names it, and the column when one is named or known. */
  references: z.object({ table: z.string(), column: z.string().optional() }).optional(),
});
export type TableColumn = z.infer<typeof TableColumn>;

export const TablePolicy = z.object({
  name: z.string(),
  /** `ALL`, `SELECT`, `INSERT`, `UPDATE`, `DELETE`. */
  command: z.string(),
  /** Empty: every role. */
  roles: z.array(z.string()),
  /** The conditions as written, filtered and clipped. */
  using: z.string().optional(),
  check: z.string().optional(),
  restrictive: z.boolean().optional(),
  path: z.string(),
  line: lineNo,
});
export type TablePolicy = z.infer<typeof TablePolicy>;

/** A table as the data lens lists it (docs/10 §6.3): its final shape after every source and migration. */
export const TableRow = z.object({
  id: z.string(),
  /** As the first definition writes it. */
  name: z.string(),
  file: z.string().optional(),
  line: lineNo.optional(),
  columns: z.array(TableColumn),
  indexes: z.array(z.object({ name: z.string().optional(), columns: z.array(z.string()), unique: z.boolean() })),
  rls: z.enum(['enabled', 'disabled', 'unknown']),
  policies: z.array(TablePolicy),
  /** Where it is defined: SQL, a migration, a model. */
  definedIn: z.array(z.object({ path: z.string(), line: lineNo, source: z.string() })),
  /** The code names of the table: model classes, client names. */
  models: z.array(z.string()),
  /** A column some sources define and others lack ("the model and the migration disagree"). */
  mismatches: z.array(z.object({ column: z.string(), in: z.array(z.string()), missingIn: z.array(z.string()) })),
  /** The database the sources name (`postgresql`, `sqlite`, …), when one does. */
  provider: z.string().optional(),
  /** Endpoints that read it and that write it (`reads`, `writes`). */
  readBy: z.array(NodeRef),
  writtenBy: z.array(NodeRef),
  confidence,
});
export type TableRow = z.infer<typeof TableRow>;

/** A foreign key for the entity-relation drawing: `to` is a table id when the map holds the table. */
export const TableRelation = z.object({
  from: z.string(),
  column: z.string(),
  to: z.string(),
  toColumn: z.string().optional(),
  /** The referenced table is on the map; otherwise `to` is its name as written (`auth.users`). */
  known: z.boolean(),
});
export type TableRelation = z.infer<typeof TableRelation>;

export const DataLens = z.object({
  lens: z.literal('data'),
  notRead: z.array(LensNotRead).optional(),
  items: z.array(TableRow),
  relations: z.array(TableRelation),
});
export type DataLens = z.infer<typeof DataLens>;

/** A variable a model call's key is likely read from: its name only, never a value. */
export const ModelKey = z.object({ name: z.string(), clientExposed: z.boolean() });
export type ModelKey = z.infer<typeof ModelKey>;

/** Most endpoints one model row names; `endpointsTotal` counts them all. */
export const MODEL_ENDPOINTS_MAX = 50;

/** "Where is AI called?" (docs/10 §7.2): one call site. */
export const ModelRow = z.object({
  id: z.string(),
  provider: z.string(),
  sdk: z.string(),
  call: z.string(),
  /** The model, when the call names it in a string. */
  model: z.string().optional(),
  streaming: z.literal(true).optional(),
  tools: z.literal(true).optional(),
  file: z.string(),
  line: lineNo.optional(),
  /** Endpoints whose handling file reaches the call's file through imports, at most 3 steps; the first 50. */
  endpoints: z.array(NodeRef),
  endpointsTotal: count,
  /** Prompt files the call references (`references`). */
  prompts: z.array(NodeRef),
  /** Variables that read like a key, read in the call's file or a file it imports directly. */
  keys: z.array(ModelKey),
  confidence,
});
export type ModelRow = z.infer<typeof ModelRow>;

export const PromptRow = z.object({
  id: z.string(),
  title: z.string(),
  file: z.string(),
  line: lineNo.optional(),
  format: z.string(),
  /** Why the file counts as a prompt: its folder, its name, a `system` key. */
  reason: z.string(),
  /** Model calls that reference it. */
  usedBy: count,
  confidence,
});
export type PromptRow = z.infer<typeof PromptRow>;

export const ModelLens = z.object({
  lens: z.literal('model'),
  notRead: z.array(LensNotRead).optional(),
  items: z.array(ModelRow),
  prompts: z.array(PromptRow),
  /** Model names written in the code ("which models are used"), each with the files naming it. */
  models: z.array(z.object({ name: z.string(), files: z.array(z.string()) })),
});
export type ModelLens = z.infer<typeof ModelLens>;

export const PageRow = z.object({
  id: z.string(),
  route: z.string(),
  framework: z.string(),
  file: z.string(),
  line: lineNo.optional(),
  confidence,
});
export type PageRow = z.infer<typeof PageRow>;

/** Most component files the UI lens lists. */
export const UI_COMPONENTS_MAX = 500;

/** The interface (docs/10 §8.3): pages, component files and how to start it for a preview. */
export const UiLens = z.object({
  lens: z.literal('ui'),
  notRead: z.array(LensNotRead).optional(),
  pages: z.array(PageRow),
  /** Component files, in path order, at most `UI_COMPONENTS_MAX`. */
  components: z.array(z.string()),
  componentsTotal: count,
  /** The `dev` and `start` commands, with the port when the script or the Vite config sets one. */
  devServers: z.array(RunCommand),
});
export type UiLens = z.infer<typeof UiLens>;

export const SuiteRow = z.object({
  id: z.string(),
  framework: z.string(),
  /** The project folder the suite belongs to; `''` is the root. */
  dir: z.string(),
  files: count,
  tests: count,
  config: z.string().optional(),
  coverage: z.object({ percent: z.number().min(0).max(100), path: z.string() }).optional(),
  confidence,
});
export type SuiteRow = z.infer<typeof SuiteRow>;

/** The last test command an agent ran in the project and how it ended, from events (docs/10 §8.4). */
export const TestRun = z.object({
  sessionId: z.string(),
  /** When the command finished. */
  at: count,
  ok: z.boolean(),
  passed: count.optional(),
  failed: count.optional(),
  total: count.optional(),
});
export type TestRun = z.infer<typeof TestRun>;

export const TestsLens = z.object({
  lens: z.literal('tests'),
  notRead: z.array(LensNotRead).optional(),
  items: z.array(SuiteRow),
  /** Code files outside the test layer that some test imports (`tests`), and those none does, per layer. */
  tested: byLayer,
  untested: byLayer,
  /** Endpoints whose handling file no test imports. */
  untestedEndpoints: z.array(NodeRef),
  /** The engine adds it; the map alone does not know it. */
  lastRun: TestRun.optional(),
});
export type TestsLens = z.infer<typeof TestsLens>;

/**
 * Why a check could not look (decision 0025): files of a language it does not read, outside
 * requests off, endpoints whose caller check is unsure, tables whose row security is unknown, no git
 * repository, packages without an exact version.
 */
export const NOT_CHECKED_REASONS = [
  'language',
  'outbound-off',
  'auth-unsure',
  'rls-unknown',
  'no-git',
  'no-version',
] as const;
export type NotCheckedReason = (typeof NOT_CHECKED_REASONS)[number];

export const NotChecked = z.object({
  rule: z.enum(SECURITY_RULES),
  why: z.enum(NOT_CHECKED_REASONS),
  /** How many files, endpoints, tables or packages it could not look at. */
  count: count.optional(),
  /** The language, for `language`. */
  lang: z.string().optional(),
});
export type NotChecked = z.infer<typeof NotChecked>;

export const SecurityArea = z.object({
  id: z.enum(SECURITY_AREA_IDS),
  /** Open risks: most severe first, then the least effort. */
  risks: z.array(Finding),
  safeguards: z.array(Finding),
  notChecked: z.array(NotChecked),
});
export type SecurityArea = z.infer<typeof SecurityArea>;

/** The security lens (docs/11 §3.3): each area's safeguards and risks side by side; never "safe". */
export const SecurityLens = z.object({
  lens: z.literal('security'),
  /** The seven areas, in `SECURITY_AREA_IDS` order. */
  areas: z.array(SecurityArea).length(SECURITY_AREA_IDS.length),
  /** Closed by the person: they do not count, and stand apart. */
  dismissed: z.array(Finding),
  /** Open risks per severity. */
  open: z.object({ critical: count, high: count, medium: count, low: count }),
});
export type SecurityLens = z.infer<typeof SecurityLens>;

/** A lens with no detector yet: the page says so instead of "none" (docs/10 §10). */
export const UnavailableLens = z.object({
  lens: z.enum(LENS_IDS),
  unavailable: z.literal('no-detector'),
});
export type UnavailableLens = z.infer<typeof UnavailableLens>;

export const LensView = z.union([
  ArchitectureLens,
  ApiLens,
  DataLens,
  ModelLens,
  LibrariesLens,
  EnvLens,
  UiLens,
  TestsLens,
  SecurityLens,
  UnavailableLens,
]);
export type LensView = z.infer<typeof LensView>;

export const FILE_LINES_MAX = 2000;

export const FileQuery = CommonQuery.extend({
  path: z.string().min(1).max(1024),
  from: z.coerce.number().int().min(1).max(10_000_000).default(1),
  to: z.coerce.number().int().min(1).max(10_000_000).optional(),
});
export type FileQuery = z.infer<typeof FileQuery>;

/** `GET /projects/:id/file?path=&from=&to=`: lines `from`…`to` (1-based, inclusive), filtered. */
export const FileSlice = z.object({
  path: z.string(),
  from: z.number().int().positive(),
  to: z.number().int().nonnegative(),
  totalLines: count,
  lines: z.array(z.string()),
});
export type FileSlice = z.infer<typeof FileSlice>;

/**
 * Why a file is not served (docs/18 §4), sent as the problem's `detail`: `outside-project` with
 * `path` (the path leaves the root) or `link` (it goes through a link), `file-hidden` with the rest.
 */
export const FILE_REFUSALS = ['path', 'link', 'sensitive', 'binary', 'large'] as const;
export type FileRefusalReason = (typeof FILE_REFUSALS)[number];

/** `POST /projects/:id/scan`: accepted; progress comes over the stream. */
export const ScanAccepted = z.object({ projectId: z.string(), scanning: z.literal(true) });
export type ScanAccepted = z.infer<typeof ScanAccepted>;
