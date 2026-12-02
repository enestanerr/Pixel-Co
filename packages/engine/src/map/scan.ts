// One scan of a folder in this process, for `scan <dir>` on the command line (docs/04 §5): nothing
// is stored, nothing is watched, no engine is needed, and the threads stop when the scan is done.
import type { EnvLens, LensView, LibrariesLens, MapSummary, ProjectMap } from '@seyir/core';
import { lens, scan, summaryOf, workerAnalyzer } from '@seyir/mapper';
import { isPrivateFile } from './roots.ts';

export interface FolderScan {
  map: ProjectMap;
  summary: NonNullable<MapSummary['map']>;
  libraries: LibrariesLens['items'];
  env: Omit<EnvLens, 'lens'>;
}

const NO_ENV: Omit<EnvLens, 'lens'> = { items: [], missingFromExample: [], unusedInCode: [], exposedSecrets: [] };

function envOf(view: LensView): Omit<EnvLens, 'lens'> {
  if (view.lens !== 'env' || !('items' in view) || !('missingFromExample' in view)) return NO_ENV;
  const { lens: _lens, ...rest } = view;
  return rest;
}

export interface ScanFolderOptions {
  /** Root-relative private paths never walked or read (the root guard's `privateUnder`). */
  excluded?: readonly string[];
}

export async function scanFolder(root: string, opts: ScanFolderOptions = {}): Promise<FolderScan> {
  const analyzer = workerAnalyzer();
  try {
    const map = await scan(root, {
      analyzer,
      sensitive: isPrivateFile,
      ...(opts.excluded ? { excluded: opts.excluded } : {}),
    });
    const libs = lens(map, 'libraries');
    return {
      map,
      summary: summaryOf(map),
      libraries: libs.lens === 'libraries' && 'items' in libs ? libs.items : [],
      env: envOf(lens(map, 'env')),
    };
  } finally {
    await analyzer.close();
  }
}
