// Which folders the map reads (TH-18, İ-04, İ-07; decision 0022). A network or device path is never
// touched: asking the file system about it opens a connection to that server. A folder that holds a
// whole drive, the person's home, a system folder or the agent's own data is not a project, so it is
// not scanned. Each agent's folders, its settings file and the engine's folder are never walked,
// watched or served, whichever root holds them. Strings are compared; given `realpath`, a local root
// and those folders are compared by their real paths too, so a link or junction to a refused folder
// is refused as the folder is. A network path is never asked about.
import { realpathSync } from 'node:fs';
import path from 'node:path';
import { AGENT_PRIVATE_FILES, agentOwnPaths } from '@seyir/adapters';
import { type RootRefusal, sensitivePaths } from '@seyir/core';
import { flavor, isRemotePath, normalizeRoot } from '../sessions/project.ts';

/** Files whose contents the map never reads or serves: the core's list and every agent's own files. */
export const isPrivateFile: (rel: string) => boolean = sensitivePaths(AGENT_PRIVATE_FILES);

export interface RootGuardOptions {
  /** The person's home folder. */
  userHome: string;
  /** The engine home (`~/.seyir` or `SEYIR_HOME`). */
  engineHome: string;
  /** Where `CLAUDE_CONFIG_DIR` and the system folders are read from. */
  env: Readonly<Record<string, string | undefined>>;
  platform?: string;
  /**
   * A local path's real path, or undefined when it cannot be had. Left out, only the strings given
   * are compared (a folder reached through a link is then judged by the link's name).
   */
  realpath?: (p: string) => string | undefined;
}

/** The real path of a local path (links and junctions followed); never asked of a network path. */
export function localRealpath(p: string): string | undefined {
  if (isRemotePath(p)) return undefined;
  try {
    return realpathSync.native(p);
  } catch {
    return undefined;
  }
}

export interface RootGuard {
  /** Why `root` is not scanned, or undefined when it may be. */
  refusal(root: string): RootRefusal | undefined;
  /** The private folders and files under `root`, as root-relative paths with forward slashes. */
  privateUnder(root: string): string[];
}

/** POSIX folders that hold the system or every user; each is refused itself, not what is below it. */
const POSIX_SYSTEM = [
  '/bin',
  '/boot',
  '/dev',
  '/etc',
  '/home',
  '/lib',
  '/mnt',
  '/opt',
  '/private',
  '/proc',
  '/root',
  '/sbin',
  '/srv',
  '/sys',
  '/tmp',
  '/usr',
  '/var',
  '/Applications',
  '/Library',
  '/System',
  '/Users',
  '/Volumes',
];

export function rootGuard(opts: RootGuardOptions): RootGuard {
  const platform = opts.platform ?? process.platform;
  const norm = (p: string): string => normalizeRoot(flavor(p).resolve(p), platform);
  /** A local path's real path when it is another, for the paths compared beside the given ones. */
  const realOf = (p: string): string | undefined => {
    const real = opts.realpath?.(p);
    return real !== undefined && norm(real) !== norm(p) ? real : undefined;
  };
  const withReal = (list: readonly string[]): string[] => [
    ...new Set([...list, ...list.flatMap((p) => realOf(p) ?? [])].map(norm)),
  ];
  const homes = withReal([opts.userHome]);
  // Every agent's folders and files, as its adapter names them (A12 gate, security finding 1).
  // The home folder's own flavour joins them, as the folders below it are compared in it.
  const homeFlavor = flavor(opts.userHome) === path.win32 ? 'win32' : 'linux';
  const agents = agentOwnPaths({ env: opts.env, home: opts.userHome, platform: homeFlavor });
  const own = withReal([...agents, opts.engineHome]);
  const privatePaths = own;
  // Windows: the system folder and everything in it; the program folders themselves.
  const windowsTree = [opts.env.SystemRoot ?? opts.env.windir ?? 'C:\\Windows'].map(norm);
  const windowsExact = [opts.env.ProgramFiles, opts.env['ProgramFiles(x86)'], opts.env.ProgramData]
    .filter((p): p is string => typeof p === 'string' && p.trim() !== '')
    .map(norm);
  const posixExact = POSIX_SYSTEM.map((p) => normalizeRoot(p, platform));
  const under = (r: string, base: string): boolean => r === base || r.startsWith(`${base}/`);

  /** The rules on one path's string. */
  const byString = (root: string): RootRefusal | undefined => {
    if (isRemotePath(root)) return 'remote';
    const f = flavor(root);
    if (!f.isAbsolute(root)) return 'remote';
    const resolved = f.resolve(root);
    if (f.dirname(resolved) === resolved) return 'broad';
    const r = norm(root);
    if (homes.some((h) => h === r || h.startsWith(`${r}/`))) return 'broad';
    if (own.some((o) => under(r, o))) return 'broad';
    if (f === path.win32) {
      if (windowsTree.some((w) => under(r, w)) || windowsExact.includes(r)) return 'broad';
    } else if (posixExact.includes(r)) return 'broad';
    return undefined;
  };
  const privateOf = (root: string): string[] => {
    const r = norm(root);
    return privatePaths.filter((p) => p.startsWith(`${r}/`)).map((p) => p.slice(r.length + 1));
  };

  return {
    refusal(root) {
      const given = byString(root);
      if (given) return given;
      // The folder the root leads to, when a link or junction is on the way (R5 gate, security note N1).
      const real = realOf(root);
      return real === undefined ? undefined : byString(real);
    },
    privateUnder(root) {
      if (isRemotePath(root)) return [];
      const real = realOf(root);
      return [...new Set([...privateOf(root), ...(real === undefined ? [] : privateOf(real))])];
    },
  };
}
