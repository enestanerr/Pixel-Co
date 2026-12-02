// Hand-built maps for the lens tests (lenses.test.ts) and their timing (perf-lenses.test.ts).
import type { LensView, MapEdge, MapNode, ProjectMap } from '@seyir/core';

export type Kind = MapNode['kind'];
export type Layer = MapNode['layer'];

export interface ItemOpts {
  title?: string;
  path?: string;
  line?: number;
  facts?: Record<string, unknown>;
  confidence?: MapNode['confidence'];
}

/** An item; its evidence is where it is (a placeholder for one without a path). */
export function item(id: string, kind: Kind, layer: Layer, o: ItemOpts = {}): MapNode {
  return {
    id,
    kind,
    layer,
    title: o.title ?? id,
    ...(o.path !== undefined ? { path: o.path } : {}),
    ...(o.line !== undefined ? { line: o.line } : {}),
    facts: o.facts ?? {},
    evidence: [{ path: o.path ?? 'x', line: o.line ?? 1, excerpt: '' }],
    confidence: o.confidence ?? 'certain',
  };
}

/** A file whose imports were read: the map builder then counts its importers. */
export const file = (path: string, layer: Layer, facts: Record<string, unknown> = { importedBy: 0 }): MapNode =>
  item(`file:${path}`, 'file', layer, { title: path, path, facts });

export const edge = (from: string, to: string, kind: MapEdge['kind']): MapEdge => ({ from, to, kind });

export function mapOf(nodes: MapNode[], edges: MapEdge[] = [], more: Partial<ProjectMap> = {}): ProjectMap {
  return {
    root: '/Users/demo/shop',
    generatedAt: 1,
    stacks: [],
    layers: [],
    nodes,
    edges,
    runCommands: [],
    subprojects: [],
    stats: { files: 0, lines: 0, byLanguage: {}, skipped: 0, links: 0 },
    coverage: { languages: [], unresolvedImports: 0, partiallyParsed: [], detectorsRun: [], detectorsSkipped: [] },
    ...more,
  };
}

export const lib = (ecosystem: string, name: string): MapNode =>
  item(`library:${ecosystem}:${name}`, 'library', 'service', { title: name, facts: { name, ecosystem } });
export const stackAt = (kind: ProjectMap['stacks'][number]['kind'], name: string, path: string) => ({
  kind,
  name,
  path,
  evidence: [],
});
export const languages = (
  ...l: Array<[string, number, 'full' | 'inventory-only']>
): ProjectMap['coverage']['languages'] => l.map(([lang, files, support]) => ({ lang, files, support }));
export const coverageOf = (langs: ProjectMap['coverage']['languages']): ProjectMap['coverage'] => ({
  languages: langs,
  unresolvedImports: 0,
  partiallyParsed: [],
  detectorsRun: [],
  detectorsSkipped: [],
});
export const notReadOf = (view: LensView): unknown => ('notRead' in view ? view.notRead : undefined);
