// Questions the import graph answers (docs/10 §5): what a change to a file reaches, which files
// import each other in a ring, which code nothing uses.
import type { LayerId, MapImpact, MapNode, ProjectMap } from '@seyir/core';

export type Impact = MapImpact;
export type ImpactStep = MapImpact['steps'][number];

/** How far impact looks (docs/10 §5). */
export const IMPACT_DEPTH = 3;

const byText = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0);

function fileNodes(map: ProjectMap): Map<string, MapNode> {
  const out = new Map<string, MapNode>();
  for (const n of map.nodes) if (n.kind === 'file' && n.path !== undefined) out.set(n.id, n);
  return out;
}

/** File → file import edges as adjacency, both directions. */
function adjacency(map: ProjectMap, files: ReadonlyMap<string, MapNode>) {
  const out = new Map<string, string[]>();
  const into = new Map<string, string[]>();
  for (const e of map.edges) {
    if (e.kind !== 'imports' || !files.has(e.from) || !files.has(e.to)) continue;
    out.set(e.from, [...(out.get(e.from) ?? []), e.to]);
    into.set(e.to, [...(into.get(e.to) ?? []), e.from]);
  }
  return { out, into };
}

/** Who is affected when `path` changes: importers, their importers, and theirs (3 steps). */
export function impactOf(map: ProjectMap, path: string, depth = IMPACT_DEPTH): Impact | undefined {
  const files = fileNodes(map);
  const start = `file:${path}`;
  if (!files.has(start)) return undefined;
  const { into } = adjacency(map, files);
  const seen = new Set<string>([start]);
  let frontier = [start];
  const steps: ImpactStep[] = [];
  const total: Partial<Record<LayerId, number>> = {};
  for (let d = 1; d <= depth && frontier.length > 0; d++) {
    const next: string[] = [];
    for (const id of frontier) {
      for (const from of into.get(id) ?? []) {
        if (seen.has(from)) continue;
        seen.add(from);
        next.push(from);
      }
    }
    if (next.length === 0) break;
    const byLayer: Partial<Record<LayerId, number>> = {};
    for (const id of next) {
      const layer = files.get(id)?.layer;
      if (!layer) continue;
      byLayer[layer] = (byLayer[layer] ?? 0) + 1;
      total[layer] = (total[layer] ?? 0) + 1;
    }
    steps.push({ depth: d, files: next.map((id) => files.get(id)?.path ?? id).sort(byText), byLayer });
    frontier = next;
  }
  const direct = steps[0]?.files.length ?? 0;
  const indirect = steps.slice(1).reduce((n, s) => n + s.files.length, 0);
  return { path, direct, indirect, steps, byLayer: total };
}

/** Rings of files that import each other (Tarjan, iterative), each sorted, smallest file first. */
export function cyclesOf(map: ProjectMap): string[][] {
  const files = fileNodes(map);
  const { out } = adjacency(map, files);
  const index = new Map<string, number>();
  const low = new Map<string, number>();
  const onStack = new Set<string>();
  const stack: string[] = [];
  const rings: string[][] = [];
  let counter = 0;
  for (const startId of [...files.keys()].sort(byText)) {
    if (index.has(startId)) continue;
    const work: Array<{ id: string; next: number }> = [{ id: startId, next: 0 }];
    index.set(startId, counter);
    low.set(startId, counter);
    counter++;
    stack.push(startId);
    onStack.add(startId);
    while (work.length > 0) {
      const top = work[work.length - 1];
      if (!top) break;
      const kids = out.get(top.id) ?? [];
      if (top.next < kids.length) {
        const kid = kids[top.next++] as string;
        if (!index.has(kid)) {
          index.set(kid, counter);
          low.set(kid, counter);
          counter++;
          stack.push(kid);
          onStack.add(kid);
          work.push({ id: kid, next: 0 });
        } else if (onStack.has(kid)) {
          low.set(top.id, Math.min(low.get(top.id) ?? 0, index.get(kid) ?? 0));
        }
        continue;
      }
      work.pop();
      const parent = work[work.length - 1];
      if (parent) low.set(parent.id, Math.min(low.get(parent.id) ?? 0, low.get(top.id) ?? 0));
      if (low.get(top.id) === index.get(top.id)) {
        const ring: string[] = [];
        for (;;) {
          const id = stack.pop();
          if (id === undefined) break;
          onStack.delete(id);
          ring.push(id);
          if (id === top.id) break;
        }
        if (ring.length > 1) rings.push(ring.map((id) => files.get(id)?.path ?? id).sort(byText));
      }
    }
  }
  return rings.sort((a, b) => byText(a[0] ?? '', b[0] ?? ''));
}

/** Layers where unused code would be a finding; tests, configs, docs and tools are run, not imported. */
const CODE_LAYERS = new Set<LayerId>(['frontend', 'api', 'service', 'data', 'ai']);

/** Code files nobody imports that are no entry point either; maybe loaded in a way the map cannot see. */
export function orphansOf(map: ProjectMap): string[] {
  const out: string[] = [];
  for (const n of map.nodes) {
    if (n.kind !== 'file' || !n.path || !CODE_LAYERS.has(n.layer)) continue;
    if (n.facts.importedBy !== 0 || n.facts.entry === true) continue;
    if (/(^|\/)__init__\.py$/.test(n.path)) continue;
    out.push(n.path);
  }
  return out.sort(byText);
}
