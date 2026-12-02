// What changed between two versions of a map (docs/10 §9): the Atölye gets the ids, not the map.
import type { MapDiff, MapEdge, MapNode, ProjectMap } from './model.ts';

/** A node and the edges leaving it, as one comparable text: an edge change changes its source. */
function signatures(nodes: readonly MapNode[], edges: readonly MapEdge[]): Map<string, string> {
  const out = new Map<string, string>();
  const leaving = new Map<string, MapEdge[]>();
  for (const e of edges) {
    const list = leaving.get(e.from);
    if (list) list.push(e);
    else leaving.set(e.from, [e]);
  }
  for (const n of nodes) out.set(n.id, JSON.stringify([n, leaving.get(n.id) ?? []]));
  return out;
}

/** Ids added, changed and removed from `before` to `after`, each list sorted. */
export function diffMaps(before: ProjectMap | undefined, after: ProjectMap): MapDiff {
  const old = signatures(before?.nodes ?? [], before?.edges ?? []);
  const now = signatures(after.nodes, after.edges);
  const added: string[] = [];
  const changed: string[] = [];
  const removed: string[] = [];
  for (const [id, sig] of now) {
    const was = old.get(id);
    if (was === undefined) added.push(id);
    else if (was !== sig) changed.push(id);
  }
  for (const id of old.keys()) if (!now.has(id)) removed.push(id);
  const byId = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);
  return {
    generatedAt: after.generatedAt,
    added: added.sort(byId),
    changed: changed.sort(byId),
    removed: removed.sort(byId),
  };
}

/** Whether a diff carries nothing. */
export const emptyDiff = (d: MapDiff): boolean => d.added.length + d.changed.length + d.removed.length === 0;
