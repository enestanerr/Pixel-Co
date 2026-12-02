// The reading tools (docs/12 §3, A8.2): `project_map`, `find`, `impact`, `gaps`. Each reads what the
// engine already keeps (the map, the findings and the scorecard) and never the project's files: an
// answer carries evidence lines the map holds, filtered and clipped, never file contents. Every
// project value is data (`data.ts`); every answer names its project's root; a text answer aims at
// 2,000 tokens and past it lists fewer items and names the argument that narrows the call.

import type { CallToolResult, McpServer } from '@modelcontextprotocol/server';
import {
  brand,
  catalogs,
  type Finding,
  format,
  LAYER_IDS,
  type LayerId,
  type MapNode,
  NODE_KINDS,
  type ProjectMap,
  SCORE_CATEGORIES,
} from '@seyir/core';
import { impactOf } from '@seyir/mapper';
import { z } from 'zod';
import { cleanRel, foldsCase, relativeTo } from '../map/paths.ts';
import type { ProjectRow } from '../store/store.ts';
import { failure, type McpDeps, openConnected, PROJECT_NEEDED, resolveTarget, rootOf } from './context.ts';
import { AIM_CHARS, clean, DATA_NOTICE, noticed, Reply } from './data.ts';

export const READ_ONLY = { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false };

/** The `project` argument every tool takes. */
export const ProjectArg = z
  .string()
  .min(1)
  .max(1024)
  .optional()
  .describe(
    'Absolute path of the project: its root folder or a folder inside it. Leave it out to use the project of the most recently active agent session.',
  );

/** The `project` argument of the tools that hand the person's words to the agent: never guessed. */
export const ProjectNeeded = z
  .string({ error: PROJECT_NEEDED })
  .min(1, { error: PROJECT_NEEDED })
  .max(1024)
  .describe('Absolute path of the folder you work in: the project root or a folder inside it.');

/** At most this many items in one `find` answer (docs/12 §3). */
export const FIND_MAX = 20;
/** At most this many gaps in one `gaps` answer (docs/12 §3). */
export const GAPS_MAX = 10;
/** Lines of the map summary at most (docs/12 §3: two per layer). */
export const MAP_SUMMARY_LINES = 60;

const isoMinute = (ms: number): string => `${new Date(ms).toISOString().slice(0, 16).replace('T', ' ')} UTC`;
const plural = (n: number, one: string, many = `${one}s`): string => `${n} ${n === 1 ? one : many}`;

/**
 * A tool body that may not throw: a fault is the engine's, and its message never reaches the agent.
 * The folder the call names opens or keeps a connected tool session first (docs/16 §5).
 */
export async function guarded(
  deps: McpDeps,
  run: () => Promise<CallToolResult> | CallToolResult,
  project?: unknown,
): Promise<CallToolResult> {
  try {
    await openConnected(deps, project);
    return await run();
  } catch (err) {
    deps.onError?.(err);
    return failure(`The tool failed inside ${brand.name}. Carry on without it.`);
  }
}

/** The answer of a call with a structured part and its text; the structured part carries the notice. */
export function answer(reply: Reply | string, structured: Record<string, unknown>): CallToolResult {
  return {
    content: [{ type: 'text', text: typeof reply === 'string' ? reply : reply.text() }],
    structuredContent: noticed(structured),
  };
}

/**
 * The fixed first field of every structured answer: the same sentence as the text answer's first
 * line, for clients that hand the structured part to the model (decision 0028 item 8).
 */
export const NoticeOut = z.literal(DATA_NOTICE);

// --- project_map -------------------------------------------------------------------------------

const MapStatus = z.enum(['ready', 'scanning', 'no-map', 'refused', 'failed']);
const Scanning = z.object({ scanned: z.number(), total: z.number() });

const ItemOut = z.object({
  id: z.string(),
  kind: z.string(),
  layer: z.string(),
  title: z.string(),
  path: z.string().optional(),
  line: z.number().optional(),
  facts: z.record(z.string(), z.union([z.string(), z.number(), z.boolean()])).optional(),
  evidence: z.object({ path: z.string(), line: z.number(), excerpt: z.string() }).optional(),
});
type ItemOut = z.infer<typeof ItemOut>;

export const MapOut = z.object({
  notice: NoticeOut,
  project: z.string(),
  status: MapStatus,
  generatedAt: z.number().optional(),
  scanning: Scanning.optional(),
  stacks: z.array(z.object({ kind: z.string(), name: z.string(), version: z.string().optional() })).optional(),
  layers: z
    .array(
      z.object({
        id: z.string(),
        files: z.number(),
        items: z.record(z.string(), z.number()),
        entryPoints: z.array(z.string()),
        entryPointsTotal: z.number(),
      }),
    )
    .optional(),
  runCommands: z
    .array(z.object({ kind: z.string(), name: z.string(), command: z.string(), path: z.string() }))
    .optional(),
  coverage: z
    .object({ files: z.number(), countedOnly: z.array(z.string()), truncated: z.string().optional() })
    .optional(),
  layer: z.string().optional(),
  items: z.array(ItemOut).optional(),
  itemsTotal: z.number().optional(),
});

/** A short fact list of an item: plain values only, at most five. */
function factsOf(node: MapNode): Record<string, string | number | boolean> {
  const out: Record<string, string | number | boolean> = {};
  for (const [key, value] of Object.entries(node.facts)) {
    if (Object.keys(out).length >= 5) break;
    if (!/^[A-Za-z][A-Za-z0-9_-]{0,39}$/.test(key)) continue;
    if (typeof value === 'string') out[key] = clean(value, 80);
    else if (typeof value === 'number' || typeof value === 'boolean') out[key] = value;
  }
  return out;
}

function itemOf(node: MapNode, rich: boolean): ItemOut {
  const ev = node.evidence[0];
  const facts = rich ? factsOf(node) : {};
  return {
    id: clean(node.id),
    kind: node.kind,
    layer: node.layer,
    title: clean(node.title),
    ...(node.path === undefined ? {} : { path: clean(node.path) }),
    ...(node.line === undefined ? {} : { line: node.line }),
    ...(Object.keys(facts).length > 0 ? { facts } : {}),
    ...(rich && ev ? { evidence: { path: clean(ev.path), line: ev.line, excerpt: clean(ev.excerpt) } } : {}),
  };
}

/** One item as text lines: what and where, then its facts and evidence when asked. */
function itemLines(r: Reply, node: MapNode, rich: boolean): string[] {
  const where = node.path === undefined ? '' : ` · ${r.d(node.path)}${node.line === undefined ? '' : `:${node.line}`}`;
  const lines = [`- ${node.kind} ${r.d(node.title)} · ${node.layer}${where}`];
  if (!rich) return lines;
  const parts: string[] = [];
  const facts = Object.entries(factsOf(node)).map(([k, v]) => `${k} ${typeof v === 'string' ? r.d(v) : String(v)}`);
  if (facts.length > 0) parts.push(`facts: ${facts.join(', ')}`);
  const ev = node.evidence[0];
  if (ev) parts.push(`evidence: ${r.d(ev.path)}:${ev.line} ${r.d(ev.excerpt)}`);
  if (parts.length > 0) lines.push(`  ${parts.join(' · ')}`);
  return lines;
}

/** Items per kind in each layer, files left out. */
function kindsByLayer(map: ProjectMap): Map<LayerId, Record<string, number>> {
  const out = new Map<LayerId, Record<string, number>>();
  for (const n of map.nodes) {
    if (n.kind === 'file') continue;
    const row = out.get(n.layer) ?? {};
    row[n.kind] = (row[n.kind] ?? 0) + 1;
    out.set(n.layer, row);
  }
  return out;
}

/** The map in short: the stack, two lines per layer, how to run it, what it could not read. */
export function mapSummary(
  project: ProjectRow,
  map: ProjectMap,
): { reply: Reply; structured: Omit<z.infer<typeof MapOut>, 'notice'> } {
  const r = new Reply();
  r.add(`Project ${r.d(project.root)}, map of ${isoMinute(map.generatedAt)}.`);
  const stacks = map.stacks.slice(0, 12);
  if (stacks.length > 0)
    r.add(`Stack: ${stacks.map((s) => r.d(s.version ? `${s.name} ${s.version}` : s.name, 60)).join(', ')}`);
  r.add('Layers (files, items, entry points):');
  const kinds = kindsByLayer(map);
  const layers = map.layers.filter((l) => l.files > 0 || kinds.has(l.id));
  for (const l of layers) {
    const items = kinds.get(l.id) ?? {};
    const counted = Object.entries(items)
      .sort((a, b) => b[1] - a[1])
      .map(([k, n]) => `${k} ${n}`);
    r.add(`- ${l.id}: ${plural(l.files, 'file')}${counted.length > 0 ? `; ${counted.join(', ')}` : ''}`);
    const shown = l.entryPoints.slice(0, 3).map((e) => r.d(e));
    const more = l.entryPoints.length - shown.length;
    r.add(`  entry points: ${shown.length > 0 ? shown.join(', ') : 'none found'}${more > 0 ? ` (+${more} more)` : ''}`);
  }
  const runs = map.runCommands.slice(0, 8);
  if (runs.length > 0) {
    r.add('Run commands:');
    for (const c of runs) r.add(`- ${c.kind}: ${r.d(c.command)}${c.path === '' ? '' : ` in ${r.d(c.path)}`}`);
  }
  const countedOnly = map.coverage.languages.filter((l) => l.support === 'inventory-only');
  const cover = [`${plural(map.stats.files, 'file')} in the inventory`];
  if (countedOnly.length > 0)
    cover.push(`only counted, not read: ${countedOnly.map((l) => `${r.d(l.lang, 40)} (${l.files})`).join(', ')}`);
  if (map.coverage.truncated) cover.push(`the map was cut short (${map.coverage.truncated.reason})`);
  r.add(`Coverage: ${cover.join('; ')}.`);
  r.add("For one layer's items call project_map with detail 'full' and that layer; find searches items by name.");
  const structured: Omit<z.infer<typeof MapOut>, 'notice'> = {
    project: rootOf(project),
    status: 'ready',
    generatedAt: map.generatedAt,
    stacks: stacks.map((s) => ({
      kind: s.kind,
      name: clean(s.name, 60),
      ...(s.version ? { version: clean(s.version, 60) } : {}),
    })),
    layers: layers.map((l) => ({
      id: l.id,
      files: l.files,
      items: kinds.get(l.id) ?? {},
      entryPoints: l.entryPoints.slice(0, 3).map((e) => clean(e)),
      entryPointsTotal: l.entryPoints.length,
    })),
    runCommands: runs.map((c) => ({
      kind: c.kind,
      name: clean(c.name),
      command: clean(c.command),
      path: clean(c.path),
    })),
    coverage: {
      files: map.stats.files,
      countedOnly: countedOnly.map((l) => clean(l.lang, 40)),
      ...(map.coverage.truncated ? { truncated: map.coverage.truncated.reason } : {}),
    },
  };
  return { reply: r, structured };
}

/**
 * A map that is not there yet, or will never be: say so and start a scan when one can run. `empty`
 * is what the tool's answer holds when there is nothing to list (`find` and `gaps`: no items), so the
 * structured part keeps the tool's output schema in every state.
 */
function noMap(deps: McpDeps, project: ProjectRow, empty: Record<string, unknown> = {}): CallToolResult {
  const summary = deps.maps.summary(project.id);
  const r = new Reply();
  const head = `Project ${r.d(project.root)}`;
  const base = { project: rootOf(project), ...empty };
  if (summary?.refused) {
    r.add(
      `${head}: ${brand.name} does not scan this folder (${summary.refused === 'remote' ? 'it is not on this computer' : 'it is too broad to be one project'}). Search the repository yourself.`,
    );
    return answer(r, { ...base, status: 'refused' });
  }
  deps.maps.ensure(project.id);
  const scanning = deps.maps.summary(project.id)?.scanning;
  if (scanning) {
    r.add(
      `${head}: the map is being made (${scanning.scanned} of ${scanning.total} files read). Call again in a moment.`,
    );
    return answer(r, { ...base, status: 'scanning', scanning: { scanned: scanning.scanned, total: scanning.total } });
  }
  const failed = summary?.failed === true;
  r.add(
    failed
      ? `${head}: the last scan could not read the folder. Search the repository yourself.`
      : `${head}: there is no map yet; a scan has been asked for. Call again in a moment.`,
  );
  return answer(r, { ...base, status: failed ? 'failed' : 'no-map' });
}

/** What `find` and `gaps` hold when there is no map to look in. */
const NOTHING_LISTED = { total: 0, items: [] };

/** One layer's items, as many as fit in the aim, the rest counted. */
function mapFull(project: ProjectRow, map: ProjectMap, layer: LayerId): CallToolResult {
  const r = new Reply();
  const nodes = map.nodes.filter((n) => n.layer === layer).sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
  r.add(`Project ${r.d(project.root)}, layer ${layer}: ${plural(nodes.length, 'item')}.`);
  const shown: MapNode[] = [];
  for (const n of nodes) {
    const lines = itemLines(r, n, false);
    if (r.size() + lines.join('\n').length > AIM_CHARS - 200) break;
    r.add(...lines);
    shown.push(n);
  }
  if (shown.length < nodes.length)
    r.add(`${nodes.length - shown.length} more items. Narrow with find (\`kind\`, \`query\`, \`layer\`).`);
  return answer(r, {
    project: rootOf(project),
    status: 'ready',
    generatedAt: map.generatedAt,
    layer,
    items: shown.map((n) => itemOf(n, false)),
    itemsTotal: nodes.length,
  });
}

export const MapIn = z.object({
  project: ProjectArg,
  layer: z.enum(LAYER_IDS).optional().describe("One layer; required with detail 'full'."),
  detail: z
    .enum(['summary', 'full'])
    .optional()
    .describe("'summary' (default): every layer in two lines. 'full': the items of one layer."),
});

export function projectMap(deps: McpDeps, args: z.infer<typeof MapIn>): CallToolResult {
  const target = resolveTarget(deps, args.project);
  if (!target.ok) return target.result;
  const { project } = target;
  if (args.detail === 'full' && args.layer === undefined)
    return failure(`detail 'full' needs a layer: one of ${LAYER_IDS.join(', ')}.`);
  const map = deps.maps.current(project.id);
  if (!map) return noMap(deps, project);
  if (args.detail === 'full' && args.layer !== undefined) return mapFull(project, map, args.layer);
  const { reply, structured } = mapSummary(project, map);
  return answer(reply, structured);
}

// --- find --------------------------------------------------------------------------------------

export const FindIn = z.object({
  project: ProjectArg,
  query: z.string().min(1).max(200).describe('Words to look for in item names, paths and facts.'),
  kind: z.enum(NODE_KINDS).optional().describe('Only items of this kind.'),
  layer: z.enum(LAYER_IDS).optional().describe('Only items of this layer.'),
  limit: z.number().int().min(1).max(FIND_MAX).optional().describe(`At most this many items (${FIND_MAX}).`),
});

export const FindOut = z.object({
  notice: NoticeOut,
  project: z.string(),
  status: MapStatus,
  scanning: Scanning.optional(),
  /** Items that match; 0 while there is no map (see `status`). */
  total: z.number(),
  items: z.array(ItemOut),
});

/** How well a node matches: 0 its title, 1 its path or id, 2 a fact; undefined when it does not. */
function matchRank(node: MapNode, q: string): number | undefined {
  if (node.title.toLowerCase().includes(q)) return 0;
  if (node.path?.toLowerCase().includes(q) || node.id.toLowerCase().includes(q)) return 1;
  for (const v of Object.values(node.facts)) if (typeof v === 'string' && v.toLowerCase().includes(q)) return 2;
  return undefined;
}

export function findItems(deps: McpDeps, args: z.infer<typeof FindIn>): CallToolResult {
  const target = resolveTarget(deps, args.project);
  if (!target.ok) return target.result;
  const { project } = target;
  const map = deps.maps.current(project.id);
  if (!map) return noMap(deps, project, NOTHING_LISTED);
  const q = args.query.trim().toLowerCase();
  if (q === '') return failure('`query` needs at least one letter or digit.');
  const ranked: Array<{ node: MapNode; rank: number }> = [];
  for (const node of map.nodes) {
    if ((args.kind && node.kind !== args.kind) || (args.layer && node.layer !== args.layer)) continue;
    const rank = matchRank(node, q);
    if (rank !== undefined) ranked.push({ node, rank });
  }
  ranked.sort((a, b) => a.rank - b.rank || (a.node.id < b.node.id ? -1 : a.node.id > b.node.id ? 1 : 0));
  const limit = args.limit ?? FIND_MAX;
  const build = (rich: boolean, count: number) => {
    const r = new Reply();
    const nodes = ranked.slice(0, count).map((x) => x.node);
    r.add(`Project ${r.d(project.root)}: ${plural(ranked.length, 'item')} match ${r.d(args.query)}.`);
    for (const n of nodes) r.add(...itemLines(r, n, rich));
    if (ranked.length > nodes.length)
      r.add(`${ranked.length - nodes.length} more. Narrow with \`kind\`, \`layer\` or a longer \`query\`.`);
    return { r, nodes, rich };
  };
  // Facts and evidence first; past the aim without them, then fewer items.
  let made = build(true, limit);
  if (made.r.size() > AIM_CHARS) made = build(false, limit);
  for (let n = limit - 1; made.r.size() > AIM_CHARS && n > 0; n--) made = build(false, n);
  return answer(made.r, {
    project: rootOf(project),
    status: 'ready',
    total: ranked.length,
    items: made.nodes.map((n) => itemOf(n, made.rich)),
  });
}

// --- impact ------------------------------------------------------------------------------------

export const ImpactIn = z.object({
  project: ProjectArg,
  path: z
    .string()
    .min(1)
    .max(1024)
    .describe(
      'The file, relative to the project root as the map writes it (an absolute path inside the root works too).',
    ),
});

const FileOut = z.object({ path: z.string(), layer: z.string() });
export const ImpactOut = z.object({
  notice: NoticeOut,
  project: z.string(),
  status: MapStatus,
  scanning: Scanning.optional(),
  path: z.string().optional(),
  direct: z.array(FileOut).optional(),
  directTotal: z.number().optional(),
  indirect: z.array(FileOut.extend({ depth: z.number() })).optional(),
  indirectTotal: z.number().optional(),
  byLayer: z.record(z.string(), z.number()).optional(),
  tests: z.array(z.string()).optional(),
  testsTotal: z.number().optional(),
});

/** The root-relative path of what the agent named, or undefined when it is no path of the root. */
function relOf(project: ProjectRow, raw: string): string | undefined {
  const absolute = /^[A-Za-z]:[\\/]/.test(raw) || raw.startsWith('/') || raw.startsWith('\\');
  if (absolute) return relativeTo(project.root, raw, undefined, foldsCase(project.root));
  return cleanRel(raw.replaceAll('\\', '/').replace(/^\.\//, ''));
}

export function impact(deps: McpDeps, args: z.infer<typeof ImpactIn>): CallToolResult {
  const target = resolveTarget(deps, args.project);
  if (!target.ok) return target.result;
  const { project } = target;
  const map = deps.maps.current(project.id);
  if (!map) return noMap(deps, project);
  const rel = relOf(project, args.path);
  const node = rel === undefined ? undefined : map.nodes.find((n) => n.kind === 'file' && n.path === rel);
  const found = rel === undefined || !node ? undefined : impactOf(map, rel);
  if (!found || rel === undefined) {
    const r = new Reply();
    r.add(
      `The file ${r.d(args.path)} is not on the map of ${r.d(project.root)}.`,
      'Pass a path relative to the project root as find and project_map show it.',
    );
    return failure(r);
  }
  const layerOf = new Map<string, LayerId>();
  for (const n of map.nodes) if (n.kind === 'file' && n.path !== undefined) layerOf.set(n.path, n.layer);
  const direct = (found.steps[0]?.files ?? []).map((p) => ({ path: p, layer: layerOf.get(p) ?? 'service' }));
  const indirect = found.steps
    .slice(1)
    .flatMap((s) => s.files.map((p) => ({ path: p, layer: layerOf.get(p) ?? 'service', depth: s.depth })));
  // Related tests: test files among what it reaches, and those whose `tests` edges point at it or at them.
  const reached = new Set([rel, ...direct.map((d) => d.path), ...indirect.map((d) => d.path)]);
  const tests = new Set<string>();
  for (const f of [...direct, ...indirect]) if (f.layer === 'test') tests.add(f.path);
  const pathOf = new Map<string, string>();
  for (const n of map.nodes) if (n.path !== undefined) pathOf.set(n.id, n.path);
  for (const e of map.edges) {
    if (e.kind !== 'tests') continue;
    const to = pathOf.get(e.to);
    const from = pathOf.get(e.from);
    if (to !== undefined && from !== undefined && reached.has(to)) tests.add(from);
  }
  const testList = [...tests].sort();

  const build = (cap: number) => {
    const r = new Reply();
    const byLayer = Object.entries(found.byLayer)
      .map(([l, n]) => `${l} ${n}`)
      .join(', ');
    r.add(`Impact of a change to ${r.d(rel)} in ${r.d(project.root)}${byLayer ? ` (by layer: ${byLayer})` : ''}:`);
    r.add(`Imported directly by ${plural(direct.length, 'file')}:`);
    for (const d of direct.slice(0, cap)) r.add(`- ${r.d(d.path)} (${d.layer})`);
    if (direct.length > cap) r.add(`- … ${direct.length - cap} more`);
    r.add(`Reached through other files (2 to 3 steps): ${plural(indirect.length, 'file')}:`);
    for (const d of indirect.slice(0, cap)) r.add(`- ${r.d(d.path)} (${d.layer}, ${d.depth} steps)`);
    if (indirect.length > cap) r.add(`- … ${indirect.length - cap} more`);
    r.add(`Related tests: ${testList.length === 0 ? 'none found' : testList.length}`);
    for (const t of testList.slice(0, cap)) r.add(`- ${r.d(t)}`);
    if (testList.length > cap) r.add(`- … ${testList.length - cap} more`);
    return r;
  };
  let cap = 40;
  let r = build(cap);
  while (r.size() > AIM_CHARS && cap > 1) {
    cap = Math.floor(cap / 2);
    r = build(cap);
  }
  return answer(r, {
    project: rootOf(project),
    status: 'ready',
    path: clean(rel),
    direct: direct.slice(0, cap).map((d) => ({ path: clean(d.path), layer: d.layer })),
    directTotal: direct.length,
    indirect: indirect.slice(0, cap).map((d) => ({ path: clean(d.path), layer: d.layer, depth: d.depth })),
    indirectTotal: indirect.length,
    byLayer: { ...found.byLayer },
    tests: testList.slice(0, cap).map((t) => clean(t)),
    testsTotal: testList.length,
  });
}

// --- gaps --------------------------------------------------------------------------------------

export const GapsIn = z.object({
  project: ProjectArg,
  category: z
    .enum(SCORE_CATEGORIES)
    .optional()
    .describe(
      'A scorecard category: C run, T tests, G security, B documentation, Y structure, S version control, I traceability, D deployment.',
    ),
  kind: z.enum(['risk', 'gap']).optional().describe("'risk': security risks; 'gap': unmet scorecard criteria."),
  limit: z.number().int().min(1).max(GAPS_MAX).optional().describe(`At most this many (${GAPS_MAX}).`),
});

const GapOut = z.object({
  id: z.string(),
  rule: z.string(),
  kind: z.string(),
  severity: z.string(),
  /** The catalog sentence with `{name}` where a project value goes; the values are in `params`. */
  title: z.string(),
  params: z.record(z.string(), z.union([z.string(), z.number()])).optional(),
  evidence: z.array(z.object({ path: z.string(), line: z.number(), excerpt: z.string() })),
  evidenceTotal: z.number(),
  task: z.object({ goal: z.string(), effort: z.string() }).optional(),
});

export const GapsOut = z.object({
  notice: NoticeOut,
  project: z.string(),
  status: MapStatus,
  scanning: Scanning.optional(),
  /** Open findings; 0 while there is no map (see `status`). */
  total: z.number(),
  items: z.array(GapOut),
});

/** A catalog sentence in English with the brand filled in and the project's values left as `{name}`. */
function template(key: string): string | undefined {
  const cat: Readonly<Record<string, string>> = catalogs.en;
  const text = cat[key];
  return text === undefined ? undefined : format(text, { app: brand.name });
}

/** The same sentence with the project's values inside the markers. */
function filled(r: Reply, key: string, f: Finding): string | undefined {
  const text = template(key);
  if (text === undefined) return undefined;
  const params: Record<string, string | number> = {};
  for (const [k, v] of Object.entries(f.params ?? {})) params[k] = typeof v === 'string' ? r.d(v, 120) : v;
  return format(text, params);
}

const inCategory = (rule: string, cat: string): boolean =>
  cat === 'G' ? rule.startsWith('G-') || rule.startsWith('KR-G') : rule.startsWith(`KR-${cat}`);

export async function gaps(deps: McpDeps, args: z.infer<typeof GapsIn>): Promise<CallToolResult> {
  const target = resolveTarget(deps, args.project);
  if (!target.ok) return target.result;
  const { project } = target;
  if (!deps.maps.current(project.id)) return noMap(deps, project, NOTHING_LISTED);
  await deps.findings.ensure(project.id);
  const open = deps.findings
    .list(project.id, { state: 'open' })
    .items.filter(
      (f) =>
        f.kind !== 'safeguard' &&
        (args.kind === undefined || f.kind === args.kind) &&
        (args.category === undefined || inCategory(f.rule, args.category)),
    );
  const limit = args.limit ?? GAPS_MAX;
  const list = open.slice(0, limit);
  const build = (evidence: number) => {
    const r = new Reply();
    r.add(
      `Project ${r.d(project.root)}: ${plural(open.length, 'open finding')}${open.length > list.length ? `, the ${list.length} most severe below` : ''}.`,
    );
    list.forEach((f, i) => {
      r.add(`${i + 1}. ${f.severity} · ${f.kind} · ${f.rule} · id ${r.d(f.id)}`);
      r.add(`   ${filled(r, f.title, f) ?? f.rule}`);
      for (const e of f.evidence.slice(0, evidence)) r.add(`   evidence: ${r.d(e.path)}:${e.line} ${r.d(e.excerpt)}`);
      if (f.evidence.length > evidence) r.add(`   evidence: ${f.evidence.length - evidence} more places`);
      const goal = f.fix ? filled(r, `${f.fix.taskTemplate}.goal`, f) : undefined;
      if (goal && f.fix) r.add(`   task (${f.fix.effort}): ${goal}`);
    });
    if (open.length > list.length) r.add('Narrow with `category`, `kind` or `limit`.');
    if (list.length > 0) r.add('You need not report a fix: the next scan checks it.');
    return r;
  };
  let evidence = 3;
  let r = build(evidence);
  while (r.size() > AIM_CHARS && evidence > 0) r = build(--evidence);
  return answer(r, {
    project: rootOf(project),
    status: 'ready',
    total: open.length,
    items: list.map((f) => {
      const goal = f.fix ? template(`${f.fix.taskTemplate}.goal`) : undefined;
      const params: Record<string, string | number> = {};
      for (const [k, v] of Object.entries(f.params ?? {})) params[k] = typeof v === 'string' ? clean(v, 120) : v;
      return {
        id: clean(f.id),
        rule: f.rule,
        kind: f.kind,
        severity: f.severity,
        title: template(f.title) ?? f.rule,
        ...(Object.keys(params).length > 0 ? { params } : {}),
        evidence: f.evidence
          .slice(0, evidence)
          .map((e) => ({ path: clean(e.path), line: e.line, excerpt: clean(e.excerpt) })),
        evidenceTotal: f.evidence.length,
        ...(goal && f.fix ? { task: { goal, effort: f.fix.effort } } : {}),
      };
    }),
  });
}

// --- registration ------------------------------------------------------------------------------

export function registerReadTools(server: McpServer, deps: McpDeps): void {
  server.registerTool(
    'project_map',
    {
      title: 'Project map',
      description:
        "Returns the project's stack, its layers (frontend, API, service, data, AI calls, tests, config...) with file counts and entry points, how to run it and what the map could not read. Call it before searching the repository: it is cheaper than reading files and always up to date. With detail 'full' and a layer it lists that layer's items.",
      inputSchema: MapIn,
      outputSchema: MapOut,
      annotations: READ_ONLY,
    },
    (args) => guarded(deps, () => projectMap(deps, args), args.project),
  );
  server.registerTool(
    'find',
    {
      title: 'Find in the map',
      description: `Searches the project map by name, path or fact: endpoints, tables, model calls, environment variables, pages, libraries, files. Returns up to ${FIND_MAX} items with their path, line, layer, short facts and one evidence line, and says how many more match. Cheaper than searching the repository.`,
      inputSchema: FindIn,
      outputSchema: FindOut,
      annotations: READ_ONLY,
    },
    (args) => guarded(deps, () => findItems(deps, args), args.project),
  );
  server.registerTool(
    'impact',
    {
      title: 'Impact of a change',
      description:
        'Before you change a file, shows which files import it directly and which reach it through others (up to three steps), their layers, and the related tests to run afterwards.',
      inputSchema: ImpactIn,
      outputSchema: ImpactOut,
      annotations: READ_ONLY,
    },
    (args) => guarded(deps, () => impact(deps, args), args.project),
  );
  server.registerTool(
    'gaps',
    {
      title: 'Open gaps',
      description: `The project's open security risks and unmet scorecard criteria, most severe first (at most ${GAPS_MAX}): id, title, severity, evidence lines and a suggested task. Use it to choose what to fix; you need not report a fix, the next scan checks it.`,
      inputSchema: GapsIn,
      outputSchema: GapsOut,
      annotations: READ_ONLY,
    },
    (args) => guarded(deps, () => gaps(deps, args), args.project),
  );
}
