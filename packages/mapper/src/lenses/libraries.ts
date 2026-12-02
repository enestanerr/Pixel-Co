// The libraries lens (docs/10 §8.1): each declared library with its version, whether a lock file
// fixes it, whether only development needs it, how many files import it and "maybe unused".
// `notRead` names the manifests the map found whose dependencies no reader takes.
import type { LensNotRead, LibrariesLens, LibraryRow, MapNode, ProjectMap } from '@seyir/core';
import { text, texts, withNotRead } from './common.ts';

/**
 * The manifests whose dependencies are read (`scan/project.ts`, docs/10 §3, §8.1), and those the
 * map finds a stack by (`scan/stacks.ts`) or that hold an ecosystem's dependency list while no
 * reader takes them: their libraries are missing from the lens. Names are file names.
 */
export const LIBRARIES_READS: { reads: readonly string[]; unreadManifests: readonly string[] } = {
  reads: [
    'package.json',
    'pyproject.toml',
    'requirements*.txt',
    'Pipfile',
    'go.mod',
    'Cargo.toml',
    'Gemfile',
    'composer.json',
    '*.csproj',
    'pom.xml',
  ],
  unreadManifests: [
    'setup.py',
    'setup.cfg',
    'environment.yml',
    'build.gradle',
    'build.gradle.kts',
    'build.sbt',
    'deno.json',
    'deno.jsonc',
    'Package.swift',
    'pubspec.yaml',
    'mix.exs',
  ],
};

/** The unread manifests among the map's files, each with how many there are, in the rule's order. */
function manifestsNotRead(map: ProjectMap): LensNotRead[] {
  const unread = new Set(LIBRARIES_READS.unreadManifests);
  const counts = new Map<string, number>();
  for (const n of map.nodes) {
    if (n.kind !== 'file' || !n.path) continue;
    const name = n.path.slice(n.path.lastIndexOf('/') + 1);
    if (unread.has(name)) counts.set(name, (counts.get(name) ?? 0) + 1);
  }
  return LIBRARIES_READS.unreadManifests.flatMap((what) => {
    const files = counts.get(what);
    return files === undefined ? [] : [{ what, files }];
  });
}

function libraryRow(n: MapNode): LibraryRow {
  const f = n.facts;
  const row: LibraryRow = {
    id: n.id,
    name: text(f.name, n.title),
    ecosystem: text(f.ecosystem),
    layer: n.layer,
    version: text(f.version),
    exact: f.exact === true,
    dev: f.dev === true,
    declaredIn: texts(f.declaredIn),
    confidence: n.confidence,
  };
  if (typeof f.usedIn === 'number') row.usedIn = f.usedIn;
  if (f.unused === true) row.unused = true;
  const p = f.purpose as { tr?: unknown; en?: unknown } | undefined;
  if (p && typeof p.tr === 'string' && typeof p.en === 'string') row.purpose = { tr: p.tr, en: p.en };
  return row;
}

export function librariesLens(map: ProjectMap): LibrariesLens {
  return {
    lens: 'libraries',
    items: map.nodes.filter((n) => n.kind === 'library').map(libraryRow),
    ...withNotRead(manifestsNotRead(map)),
  };
}
