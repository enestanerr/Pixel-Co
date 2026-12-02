// The project of a folder the mod names (`$.session.cwd()`), for a session the engine has not seen
// yet: only a project the engine already knows; a folder is never added as a new project here.
import path from 'node:path';
import { resolveProject } from '../sessions/project.ts';
import type { Store } from '../store/store.ts';

/** Folders remembered with their project root's id; resolving one looks at the file system. */
const KEPT = 64;

export function projectFinder(store: Pick<Store, 'getProject'>): (cwd: string) => string | undefined {
  const ids = new Map<string, string>();
  return (cwd) => {
    if (!path.isAbsolute(cwd) || cwd.includes('\0')) return undefined;
    let id = ids.get(cwd);
    if (id === undefined) {
      // A network path is taken as it is, never looked at (findProjectRoot does not walk it).
      id = resolveProject(cwd).id;
      ids.set(cwd, id);
      while (ids.size > KEPT) {
        const oldest = ids.keys().next().value;
        if (oldest === undefined) break;
        ids.delete(oldest);
      }
    }
    return store.getProject(id) ? id : undefined;
  };
}
