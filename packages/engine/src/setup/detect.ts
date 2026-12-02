// Discovery (docs/06 §7.1 step 1): is the agent's command on PATH. Found by looking at the
// folders, never by running anything (decision 0008). Since level 3 runs what is found, only PATH
// folders that are absolute and on this machine count (TH-17, TH-18, decision 0015): a relative
// entry (`.`, `bin`, an empty one) is the current folder's, where a cloned project could put its own
// `claude.exe`; a network one (`\\server\share`, `\\?\UNC\…`) would send the person's Windows
// credentials to that server the moment it is looked into, so it is never asked about.
import fs from 'node:fs';
import path from 'node:path';
import { isRemotePath } from '../sessions/project.ts';

type Env = Readonly<Record<string, string | undefined>>;
/** Whether a file is there; the tests count what is asked. */
export type IsFile = (file: string) => boolean;

/** Environment names are case-insensitive on Windows; a copied object is not. */
function envValue(env: Env, name: string, platform: string): string | undefined {
  if (platform !== 'win32') return env[name];
  const key = Object.keys(env).find((k) => k.toUpperCase() === name);
  return key === undefined ? undefined : env[key];
}

const isFile: IsFile = (file) => {
  try {
    return fs.statSync(file).isFile();
  } catch {
    return false;
  }
};

/**
 * Absolute on the disk that is looked into: a drive letter on Windows (`\bin` hangs on whichever
 * drive the process stands on), a leading slash elsewhere; never a network or device path.
 */
export function isLocalAbsoluteDir(dir: string): boolean {
  if (isRemotePath(dir)) return false;
  return process.platform === 'win32' ? /^[A-Za-z]:[\\/]/.test(dir) : dir.startsWith('/');
}

/** PATH's folders that count, in order: the absolute ones on this machine (`isLocalAbsoluteDir`). */
export function pathFolders(env: Env, platform: string = process.platform): string[] {
  return (envValue(env, 'PATH', platform) ?? '')
    .split(platform === 'win32' ? ';' : ':')
    .map((raw) => raw.trim().replace(/^"(.*)"$/, '$1'))
    .filter((dir) => dir !== '' && isLocalAbsoluteDir(dir));
}

/** The command's file in the first PATH folder that counts, with Windows' PATHEXT endings there. */
export function findOnPath(
  command: string,
  env: Env,
  platform: string = process.platform,
  exists: IsFile = isFile,
): string | undefined {
  const exts =
    platform === 'win32'
      ? (envValue(env, 'PATHEXT', platform) ?? '.COM;.EXE;.BAT;.CMD')
          .split(';')
          .filter((e) => e !== '')
          .map((e) => e.toLowerCase())
      : [''];
  for (const dir of pathFolders(env, platform)) {
    for (const ext of exts) {
      const file = path.join(dir, command + ext);
      if (exists(file)) return file;
    }
  }
  return undefined;
}
