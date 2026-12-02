// Where an agent's path lands on the map: the file's node and the items that name the same file
// (endpoints, tables, model calls…), through one index per map version. Heat, trails, the diff route
// and the narrator all ask through here, so they agree on what a path is.
import type { LayerId, MapNode, ProjectMap } from '@seyir/core';
import { relativeTo } from './paths.ts';

export interface MapLocator {
  readonly root: string;
  /** The map's version (`generatedAt`). */
  readonly version: number;
  /** Whether paths compare without case. */
  readonly fold: boolean;
  /** The root-relative path of an agent's path; undefined outside the root. */
  rel(raw: string, cwd?: string): string | undefined;
  /** The file's node first, then the items whose `path` is that file; empty when the map does not hold it. */
  nodesOf(rel: string): readonly MapNode[];
  /** The file node of a root-relative path. */
  fileOf(rel: string): MapNode | undefined;
  /** The layer of the file an agent's path names, from its file node. */
  layerOf(raw: string, cwd?: string): LayerId | undefined;
  /** Whether the map has files in the layer. */
  hasLayer(layer: LayerId): boolean;
}

const indexes = new WeakMap<ProjectMap, { fold: boolean; byPath: Map<string, MapNode[]> }>();

function indexOf(map: ProjectMap, fold: boolean): Map<string, MapNode[]> {
  const known = indexes.get(map);
  if (known && known.fold === fold) return known.byPath;
  const byPath = new Map<string, MapNode[]>();
  for (const n of map.nodes) {
    if (n.path === undefined) continue;
    const key = fold ? n.path.toLowerCase() : n.path;
    const list = byPath.get(key);
    if (!list) byPath.set(key, [n]);
    else if (n.kind === 'file') list.unshift(n);
    else list.push(n);
  }
  indexes.set(map, { fold, byPath });
  return byPath;
}

export function mapLocator(root: string, map: ProjectMap, fold: boolean): MapLocator {
  const byPath = indexOf(map, fold);
  const nodesOf = (rel: string): readonly MapNode[] => byPath.get(fold ? rel.toLowerCase() : rel) ?? [];
  const fileOf = (rel: string): MapNode | undefined => {
    const first = nodesOf(rel)[0];
    return first?.kind === 'file' ? first : undefined;
  };
  return {
    root,
    version: map.generatedAt,
    fold,
    rel: (raw, cwd) => relativeTo(root, raw, cwd, fold),
    nodesOf,
    fileOf,
    layerOf: (raw, cwd) => {
      const rel = relativeTo(root, raw, cwd, fold);
      return rel === undefined ? undefined : fileOf(rel)?.layer;
    },
    hasLayer: (layer) => map.layers.some((l) => l.id === layer && l.files > 0),
  };
}
