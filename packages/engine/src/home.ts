// The engine's home folder (docs/04 §7): `~/.seyir`, or `SEYIR_HOME` when set. Tests always
// pass a temporary folder; the real one is only touched by the running product.
import { chmodSync, mkdirSync } from 'node:fs';
import { homedir } from 'node:os';
import path from 'node:path';
// The brand module alone: the hook forwarder loads this file and must start fast (decision 0032 annex 3).
import { brand, envVar } from '@seyir/core/brand';

export function resolveHome(env: Readonly<Record<string, string | undefined>>, home: string = homedir()): string {
  const fromEnv = env[envVar.home];
  return fromEnv && fromEnv.trim() !== '' ? path.resolve(fromEnv) : path.join(home, brand.homeDir);
}

/** Creates the folder, or narrows an existing one, to the user only (0700 on POSIX). */
export function ensureHome(dir: string): string {
  mkdirSync(dir, { recursive: true, mode: 0o700 });
  chmodSync(dir, 0o700);
  return dir;
}
