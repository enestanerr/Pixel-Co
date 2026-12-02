// What the map routes answer (docs/10 §12, docs/18 §4): a search over items, one item with its
// edges, the summary the layer boxes are drawn from, and the lens views of the map page.
import {
  type LayerFlow,
  type LayerId,
  type LensId,
  type LensView,
  type MapSummary,
  NODE_EDGES_MAX,
  NODE_PAGE_MAX,
  type NodeDetail,
  type NodeKind,
  type NodePage,
  type ProjectMap,
} from '@seyir/core';
import { cyclesOf, orphansOf } from './graph/graph.ts';
import { apiLens } from './lenses/api.ts';
import { byText, refOf } from './lenses/common.ts';
import { dataLens } from './lenses/data.ts';
import { envLens } from './lenses/env.ts';
import { librariesLens } from './lenses/libraries.ts';
import { modelLens } from './lenses/model.ts';
import { mapFindings, securityLens } from './lenses/security.ts';
import { testsLens } from './lenses/tests.ts';
import { uiLens } from './lenses/ui.ts';
import { dirOf } from './scan/manifests.ts';

export interface NodeQuery {
  layer?: LayerId;
  kind?: NodeKind;
  /** Matched against the title, the path and the id, ignoring case. */
  q?: string;
  offset?: number;
  limit?: number;
}

export const NODE_PAGE_DEFAULT = 100;

/** Items that match `query`, in id order, one page of them. */
export function find(map: ProjectMap, query: NodeQuery = {}): NodePage {
  const q = query.q?.trim().toLowerCase() ?? '';
  const items = map.nodes.filter(
    (n) =>
      (!query.layer || n.layer === query.layer) &&
      (!query.kind || n.kind === query.kind) &&
      (q === '' ||
        n.title.toLowerCase().includes(q) ||
        (n.path?.toLowerCase().includes(q) ?? false) ||
        n.id.toLowerCase().includes(q)),
  );
  const limit = Math.min(NODE_PAGE_MAX, Math.max(1, Math.trunc(query.limit ?? NODE_PAGE_DEFAULT)));
  const offset = Math.max(0, Math.trunc(query.offset ?? 0));
  return { total: items.length, offset, limit, items: items.slice(offset, offset + limit) };
}

/** One item, its edges both ways (at most 200 each) and the items at their other ends. */
export function nodeDetail(map: ProjectMap, id: string): NodeDetail | undefined {
  const node = map.nodes.find((n) => n.id === id);
  if (!node) return undefined;
  const outgoing = map.edges.filter((e) => e.from === id);
  const incoming = map.edges.filter((e) => e.to === id);
  const shownOut = outgoing.slice(0, NODE_EDGES_MAX);
  const shownIn = incoming.slice(0, NODE_EDGES_MAX);
  const ends = new Set([...shownOut.map((e) => e.to), ...shownIn.map((e) => e.from)]);
  const neighbors = map.nodes.filter((n) => ends.has(n.id)).map(refOf);
  return {
    node,
    outgoing: shownOut,
    incoming: shownIn,
    outgoingTotal: outgoing.length,
    incomingTotal: incoming.length,
    neighbors,
  };
}

/** Imports between files of different layers, counted per pair: the arrows between the boxes. */
export function flowsOf(map: ProjectMap): LayerFlow[] {
  const layerOf = new Map<string, LayerId>();
  for (const n of map.nodes) if (n.kind === 'file') layerOf.set(n.id, n.layer);
  const counts = new Map<string, LayerFlow>();
  for (const e of map.edges) {
    if (e.kind !== 'imports') continue;
    const from = layerOf.get(e.from);
    const to = layerOf.get(e.to);
    if (!from || !to || from === to) continue;
    const key = `${from}>${to}`;
    const flow = counts.get(key) ?? { from, to, imports: 0 };
    flow.imports++;
    counts.set(key, flow);
  }
  return [...counts.values()].sort((a, b) => byText(a.from, b.from) || byText(a.to, b.to));
}

/** The map without its items: what the summary route serves. */
export function summaryOf(map: ProjectMap): NonNullable<MapSummary['map']> {
  const kinds: Partial<Record<NodeKind, number>> = {};
  for (const n of map.nodes) kinds[n.kind] = (kinds[n.kind] ?? 0) + 1;
  return {
    generatedAt: map.generatedAt,
    stacks: map.stacks,
    layers: map.layers,
    flows: flowsOf(map),
    kinds,
    runCommands: map.runCommands,
    subprojects: map.subprojects,
    stats: map.stats,
    coverage: map.coverage,
  };
}

/** A box holds this many files before it is shown by folder (docs/17 §3). */
export const LAYER_BOX_MAX = 200;
const MAX_CYCLES = 50;
const MAX_ORPHANS = 200;

/** The folder a file is grouped under in a crowded box: at most its first two folders. */
const folderKey = (path: string): string => dirOf(path).split('/').slice(0, 2).join('/');

function architecture(map: ProjectMap): LensView {
  const folders: Array<{ layer: LayerId; folders: Array<{ folder: string; files: number }> }> = [];
  for (const layer of map.layers) {
    if (layer.files <= LAYER_BOX_MAX) continue;
    const counts = new Map<string, number>();
    for (const n of map.nodes) {
      if (n.kind !== 'file' || n.layer !== layer.id || !n.path) continue;
      const key = folderKey(n.path);
      counts.set(key, (counts.get(key) ?? 0) + 1);
    }
    folders.push({
      layer: layer.id,
      folders: [...counts]
        .map(([folder, files]) => ({ folder, files }))
        .sort((a, b) => b.files - a.files || byText(a.folder, b.folder)),
    });
  }
  const cycles = cyclesOf(map);
  const orphans = orphansOf(map);
  return {
    lens: 'architecture',
    layers: map.layers,
    flows: flowsOf(map),
    folders,
    cycles: cycles.slice(0, MAX_CYCLES),
    cyclesTotal: cycles.length,
    orphans: orphans.slice(0, MAX_ORPHANS),
    orphansTotal: orphans.length,
  };
}

/**
 * A lens's view of the map, worked out from the map alone (pure, the same map gives the same view);
 * a lens whose detectors come later says so, and every other lens but the architecture one names
 * what its detectors cannot read in this project (docs/10 §10, `lenses/*.ts`). The tests lens's last
 * run is the engine's.
 */
export function lens(map: ProjectMap, id: LensId): LensView {
  switch (id) {
    case 'architecture':
      return architecture(map);
    case 'api':
      return apiLens(map);
    case 'data':
      return dataLens(map);
    case 'model':
      return modelLens(map);
    case 'libraries':
      return librariesLens(map);
    case 'env':
      return envLens(map);
    case 'ui':
      return uiLens(map);
    case 'tests':
      return testsLens(map);
    case 'security':
      return securityLens(map, mapFindings(map), { outbound: false });
    default:
      return { lens: id, unavailable: 'no-detector' };
  }
}
