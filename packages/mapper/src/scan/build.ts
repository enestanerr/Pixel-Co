// Builds the map from what is known about each file (docs/10 §1–§10). A full scan and an
// incremental update both end here, so the two give the same map for the same files (ENT-DIZIN).
import {
  type Coverage,
  FINDINGS_MAX,
  type FindingCore,
  LAYER_IDS,
  type Layer,
  type LayerId,
  type MapEdge,
  type MapNode,
  type ProjectMap,
  type RunCommand,
  SEVERITIES,
  type Stack,
  type Subproject,
} from '@seyir/core';
import { testsEdges } from '../detectors/app/index.ts';
import { dataEdges, type FileUses } from '../detectors/database/index.ts';
import { detectorById, type Finding, mergeNodes, type ScanContext } from '../detectors/index.ts';
import type { FileFacts } from '../grammar/analyze.ts';
import { pythonModules, pythonRoots, type ResolveIndex, resolveImport } from '../graph/resolve.ts';
import { entryPoints } from './entries.ts';
import { grammarOf, LANGUAGES } from './languages.ts';
import { hintOf, layerOf, libraryLayer } from './layers.ts';
import { baseOf, dirOf, normalizePy } from './manifests.ts';
import { type DeclaredDep, globTest, type ProjectInfo } from './project.ts';
import { purposeOf } from './purposes.ts';

export interface InvFile {
  rel: string;
  size: number;
  mtimeMs: number;
  lang: string;
  sensitive: boolean;
  /** Over the size limit: counted, not read (docs/10 §2.2). */
  large: boolean;
  /** Binary by its extension: counted, not read. */
  binaryName: boolean;
}

export interface FileState {
  hash: string;
  facts: FileFacts;
}

export interface BuildInput {
  root: string;
  generatedAt: number;
  inv: ReadonlyMap<string, InvFile>;
  state: ReadonlyMap<string, FileState>;
  info: ProjectInfo;
  stacks: Stack[];
  subprojects: Subproject[];
  ctx: ScanContext;
  detectorsRun: string[];
  detectorsSkipped: Array<{ id: string; why: string }>;
  links: number;
  truncated?: Coverage['truncated'];
}

const byText = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0);

/** Specs that are not a library: another package of this workspace, a local folder. */
const LOCAL_SPEC = /^(workspace:|link:|file:|portal:|\.{0,2}\/)/;

/** At most this many evidence lines on a library; `declaredIn` keeps every manifest. */
const MAX_LIB_EVIDENCE = 5;

/** Partially parsed files listed by name; past this many only the count is told. */
export const MAX_PARTIAL_LISTED = 200;

/** Entry points shown on a layer box. */
const MAX_ENTRIES_SHOWN = 20;

export function buildMap(input: BuildInput): ProjectMap {
  const { inv, state, info } = input;
  const files = new Set(inv.keys());
  const dirs = new Set<string>();
  for (const rel of files) {
    for (let d = dirOf(rel); d !== '' && !dirs.has(d); d = dirOf(d)) dirs.add(d);
  }

  // Workspace packages: matched by the workspace globs, or named by a `workspace:` dependency.
  const globs = input.info.workspaceGlobs.filter((g) => !g.startsWith('!')).map(globTest);
  const wsNames = new Set(
    info.deps.filter((d) => d.ecosystem === 'npm' && d.spec?.startsWith('workspace:')).map((d) => d.name),
  );
  const workspaces = new Map(
    info.npm
      .filter((m) => m.name && (wsNames.has(m.name) || globs.some((g) => g.test(m.dir))))
      .map((m) => [m.name as string, m] as const),
  );
  const libDeps = info.deps.filter(
    (d) => !(d.spec && LOCAL_SPEC.test(d.spec)) && !(d.ecosystem === 'npm' && workspaces.has(d.name)),
  );
  const pyManifests = info.manifests.filter((m) =>
    /^(pyproject\.toml|setup\.py|setup\.cfg|Pipfile|requirements\.txt)$/.test(baseOf(m)),
  );
  const idx: ResolveIndex = {
    files,
    dirs,
    workspaces,
    tsconfigs: info.tsconfigs,
    pyRoots: pythonRoots(pyManifests, dirs),
    npmDeps: new Set(libDeps.filter((d) => d.ecosystem === 'npm').map((d) => d.name)),
    pyModules: pythonModules(new Set(libDeps.filter((d) => d.ecosystem === 'pypi').map((d) => normalizePy(d.name)))),
  };

  // Imports → edges; library use; what each file's imports say about its layer.
  const edges: MapEdge[] = [];
  const edgeKeys = new Set<string>();
  const libUse = new Map<string, Set<string>>();
  const fileHints = new Map<string, ReturnType<typeof hintOf>>();
  const importedBy = new Map<string, number>();
  // Per file, the files each import line resolves to: also a line whose edge an earlier import drew.
  const importsAt = new Map<string, Map<number, string[]>>();
  let unresolved = 0;
  for (const rel of [...files].sort(byText)) {
    const f = inv.get(rel);
    const facts = state.get(rel)?.facts;
    if (!f || !facts?.imports) continue;
    const grammar = grammarOf(rel, f.lang);
    if (!grammar) continue;
    fileHints.set(
      rel,
      hintOf(
        facts.imports.map((i) => i.spec),
        grammar === 'python',
      ),
    );
    for (const ref of facts.imports) {
      for (const r of resolveImport(rel, grammar, ref, idx)) {
        let to: string | undefined;
        if (r.kind === 'file') {
          if (r.to === rel) continue;
          to = `file:${r.to}`;
          const at = importsAt.get(rel) ?? new Map<number, string[]>();
          importsAt.set(rel, at);
          const targets = at.get(ref.line) ?? [];
          if (!targets.includes(r.to) && targets.length < 64) targets.push(r.to);
          at.set(ref.line, targets);
        } else if (r.kind === 'library') {
          const key = `${r.ecosystem}:${r.name}`;
          to = `library:${key}`;
          const users = libUse.get(key) ?? new Set<string>();
          users.add(rel);
          libUse.set(key, users);
        } else if (r.kind === 'unresolved') unresolved++;
        if (!to) continue;
        const key = `file:${rel}\u0000${to}`;
        if (edgeKeys.has(key)) continue;
        edgeKeys.add(key);
        if (r.kind === 'file') importedBy.set(r.to, (importedBy.get(r.to) ?? 0) + 1);
        edges.push({
          from: `file:${rel}`,
          to,
          kind: 'imports',
          evidence: { path: rel, line: ref.line, excerpt: ref.text },
        });
      }
    }
  }

  // A test file tests each source file it imports (docs/10 §8.4).
  for (const e of testsEdges(edges)) {
    const key = `${e.from}\u0000${e.to}\u0000${e.kind}`;
    if (edgeKeys.has(key)) continue;
    edgeKeys.add(key);
    edges.push(e);
  }

  // Entry points and layers.
  const runFindings = collect(input, 'D-18').filter((f): f is Extract<Finding, { type: 'run' }> => f.type === 'run');
  const entries = entryPoints({
    files,
    info,
    idx,
    mainGuards: [...state].filter(([, s]) => s.facts.mainGuard).map(([rel]) => rel),
    commands: runFindings.map((f) => ({ dir: f.command.path, command: f.command.command })),
    scripts: info.npm.flatMap((m) => Object.values(m.scripts).map((s) => ({ dir: m.dir, command: s }))),
  });
  const layerOfFile = new Map<string, LayerId>();
  for (const rel of files) {
    const f = inv.get(rel);
    if (f) layerOfFile.set(rel, layerOf(rel, f.lang, fileHints.get(rel)));
  }

  // File nodes.
  const nodes: MapNode[] = [];
  let lines = 0;
  let skipped = 0;
  const byLanguage: Record<string, number> = {};
  const partial: string[] = [];
  for (const rel of [...files].sort(byText)) {
    const f = inv.get(rel);
    if (!f) continue;
    const s = state.get(rel);
    byLanguage[f.lang] = (byLanguage[f.lang] ?? 0) + 1;
    const facts: Record<string, unknown> = { lang: f.lang, size: f.size };
    if (f.sensitive) facts.sensitive = true;
    const skip = f.large
      ? 'large'
      : f.binaryName || s?.facts.binary
        ? 'binary'
        : f.sensitive && f.lang !== 'env'
          ? 'sensitive'
          : undefined;
    if (skip) {
      facts.skipped = skip;
      skipped++;
    } else if (s?.facts.lines !== undefined && f.lang !== 'env') {
      facts.lines = s.facts.lines;
      lines += s.facts.lines;
    }
    if (s?.facts.partial || (s && s.facts.v === '' && !skip)) {
      facts.partial = true;
      partial.push(rel);
    }
    if (entries.has(rel)) facts.entry = true;
    if (LANGUAGES[f.lang]?.support === 'full' && grammarOf(rel, f.lang)) facts.importedBy = importedBy.get(rel) ?? 0;
    nodes.push({
      id: `file:${rel}`,
      kind: 'file',
      layer: layerOfFile.get(rel) ?? 'service',
      title: baseOf(rel),
      path: rel,
      facts,
      evidence: [{ path: rel, line: 1, excerpt: '' }],
      confidence: 'certain',
    });
  }

  // Libraries: one node per ecosystem and name, whichever manifests declare it.
  const libs = new Map<string, DeclaredDep[]>();
  for (const d of libDeps) {
    const key = `${d.ecosystem}:${d.ecosystem === 'pypi' ? normalizePy(d.name) : d.name}`;
    const list = libs.get(key) ?? [];
    list.push(d);
    libs.set(key, list);
  }
  const graphed = new Set(['npm', 'pypi']);
  for (const [key, list] of libs) {
    list.sort(
      (a, b) =>
        a.manifest.split('/').length - b.manifest.split('/').length ||
        byText(a.manifest, b.manifest) ||
        a.line - b.line,
    );
    const first = list[0];
    if (!first) continue;
    const name = key.slice(key.indexOf(':') + 1);
    const dev = list.every((d) => d.dev);
    const facts: Record<string, unknown> = {
      name: first.ecosystem === 'pypi' ? name : first.name,
      ecosystem: first.ecosystem,
      version: first.locked ?? first.spec ?? '',
      exact: first.locked !== undefined,
      direct: true,
      dev,
      declaredIn: [...new Set(list.map((d) => d.manifest))].sort(byText),
      vulnerabilities: [],
    };
    let confidence: MapNode['confidence'] = 'certain';
    if (graphed.has(first.ecosystem)) {
      const used = libUse.get(key)?.size ?? 0;
      facts.usedIn = used;
      if (used === 0 && !dev && !first.name.startsWith('@types/')) {
        facts.unused = true;
        confidence = 'unsure';
      }
    }
    const purpose = purposeOf(first.ecosystem, name);
    if (purpose) facts.purpose = purpose;
    nodes.push({
      id: `library:${key}`,
      kind: 'library',
      layer: libraryLayer(name, first.ecosystem, dev),
      title: first.name,
      facts,
      evidence: list.slice(0, MAX_LIB_EVIDENCE).map((d) => ({ path: d.manifest, line: d.line, excerpt: d.excerpt })),
      confidence,
    });
  }

  // Detectors: each one's findings from every file, joined by its `finalize`.
  const runs: RunCommand[] = [];
  const nodeIds = new Set(nodes.map((n) => n.id));
  const detected: MapEdge[] = [];
  const uses: FileUses[] = [];
  // What the security checks found, and what the scorecard reads from the files (decision 0025).
  const issues = new Map<string, FindingCore>();
  const profile = new Map<string, unknown>();
  // Where each detector node sits: a node another detector found too is joined into it.
  const detectedAt = new Map<string, number>();
  for (const id of input.detectorsRun) {
    const d = detectorById.get(id);
    if (!d) continue;
    const all = collect(input, id);
    let joined: Finding[] = all;
    if (d.finalize) {
      try {
        joined = d.finalize(all, input.ctx);
      } catch {
        joined = [];
      }
    }
    for (const f of joined) {
      if (f.type === 'node') {
        const at = detectedAt.get(f.node.id);
        const prev = at === undefined ? undefined : nodes[at];
        if (at !== undefined && prev) nodes[at] = mergeNodes(prev, f.node);
        else if (!nodeIds.has(f.node.id)) {
          nodeIds.add(f.node.id);
          detectedAt.set(f.node.id, nodes.length);
          nodes.push(f.node);
        }
      } else if (f.type === 'edge') detected.push(f.edge);
      else if (f.type === 'run') runs.push(f.command);
      else if (f.type === 'uses') uses.push(f.uses);
      else if (f.type === 'issue') {
        if (!issues.has(f.issue.id)) issues.set(f.issue.id, f.issue);
      } else if (f.type === 'profile') profile.set(f.key, f.value);
    }
  }
  for (const e of detected) {
    const key = `${e.from}\u0000${e.to}\u0000${e.kind}`;
    if (!nodeIds.has(e.from) || !nodeIds.has(e.to) || edgeKeys.has(key)) continue;
    edgeKeys.add(key);
    edges.push(e);
  }

  // What each endpoint's handler reads and writes (docs/10 §6.2): joined here, once the nodes are
  // merged and the imports and `handles` edges drawn, from what each file's functions do.
  for (const e of dataEdges(nodes, edges, uses, importsAt)) {
    const key = `${e.from}\u0000${e.to}\u0000${e.kind}`;
    if (!nodeIds.has(e.from) || !nodeIds.has(e.to) || edgeKeys.has(key)) continue;
    edgeKeys.add(key);
    edges.push(e);
  }

  // Layers.
  const counts = new Map<LayerId, number>();
  const layerEntries = new Map<LayerId, string[]>();
  for (const n of nodes) {
    if (n.kind !== 'file' || !n.path) continue;
    counts.set(n.layer, (counts.get(n.layer) ?? 0) + 1);
    if (entries.has(n.path)) layerEntries.set(n.layer, [...(layerEntries.get(n.layer) ?? []), n.path]);
  }
  const layers: Layer[] = LAYER_IDS.filter((id) => (counts.get(id) ?? 0) > 0).map((id) => ({
    id,
    files: counts.get(id) ?? 0,
    entryPoints: (layerEntries.get(id) ?? []).sort(byText).slice(0, MAX_ENTRIES_SHOWN),
  }));

  // Coverage (docs/10 §10).
  const languages = Object.entries(byLanguage)
    .filter(([lang]) => LANGUAGES[lang]?.code)
    .map(([lang, n]) => ({ lang, files: n, support: LANGUAGES[lang]?.support ?? 'inventory-only' }))
    .sort((a, b) => b.files - a.files || byText(a.lang, b.lang));
  const coverage: Coverage = {
    languages,
    unresolvedImports: unresolved,
    partiallyParsed: partial.sort(byText).slice(0, MAX_PARTIAL_LISTED),
    detectorsRun: [...input.detectorsRun],
    detectorsSkipped: [...input.detectorsSkipped],
  };
  if (input.truncated) coverage.truncated = input.truncated;

  const sourceOrder = ['package.json', 'Makefile', 'pyproject', 'docker-compose', 'README'];
  runs.sort(
    (a, b) =>
      byText(a.path, b.path) ||
      sourceOrder.indexOf(a.source) - sourceOrder.indexOf(b.source) ||
      byText(a.evidence.path, b.evidence.path) ||
      a.evidence.line - b.evidence.line,
  );
  nodes.sort((a, b) => byText(a.id, b.id));
  // Most severe first; past the cap the least severe are dropped (decision 0025).
  const findings = [...issues.values()]
    .sort(
      (a, b) =>
        SEVERITIES.indexOf(a.severity) - SEVERITIES.indexOf(b.severity) || byText(a.rule, b.rule) || byText(a.id, b.id),
    )
    .slice(0, FINDINGS_MAX);
  edges.sort((a, b) => byText(a.from, b.from) || byText(a.to, b.to) || byText(a.kind, b.kind));

  return {
    root: input.root,
    generatedAt: input.generatedAt,
    stacks: input.stacks,
    layers,
    nodes,
    edges,
    runCommands: runs,
    subprojects: input.subprojects,
    stats: { files: files.size, lines, byLanguage: sortKeys(byLanguage), skipped, links: input.links },
    coverage,
    ...(findings.length > 0 ? { findings } : {}),
    ...(profile.size > 0 ? { profile: Object.fromEntries([...profile].sort(([a], [b]) => byText(a, b))) } : {}),
  };
}

/** Every finding of detector `id`, file by file in path order. */
function collect(input: BuildInput, id: string): Finding[] {
  const out: Finding[] = [];
  for (const rel of [...input.state.keys()].sort(byText)) {
    if (!input.inv.has(rel)) continue;
    const list = input.state.get(rel)?.facts.findings?.[id];
    if (list) out.push(...list);
  }
  return out;
}

function sortKeys(r: Record<string, number>): Record<string, number> {
  return Object.fromEntries(Object.entries(r).sort(([a], [b]) => byText(a, b)));
}
