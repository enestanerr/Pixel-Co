// The engine lock (docs/04 §5, §7): `<home>/engine.lock` holds the running engine's pid and
// port. A second start finds it and talks to that engine; a lock whose process is gone is
// stale and is replaced. The file is created exclusively, so two starts cannot both win.
// - Deleting or rebuilding the records holds the same lock as a maintenance lock: no port, so no
//   client, hook or status line takes it for an engine and sends its token anywhere (security
//   finding G3 at the A13 gate), and no engine starts meanwhile.
// - A stale lock is replaced under a second exclusive file, `engine.lock.take`, and only while it is
//   still the very lock found stale: two starts that both found it cannot both replace it, nor can
//   one remove the lock the other just wrote (A2 finding G5, security finding G13 at the A13 gate).
import fs from 'node:fs';
import net from 'node:net';
import path from 'node:path';
import { LOCK_FILE } from '../files.ts';

export interface EngineLock {
  pid: number;
  /** The engine's port; 0 in a maintenance lock, which has no server. */
  port: number;
  startedAt: number;
  version: string;
  /** Held while the records are deleted or rebuilt: there is no engine to talk to, and none may start. */
  maintenance?: true;
}

export function lockPath(home: string): string {
  return path.join(home, LOCK_FILE);
}

const takePath = (home: string) => path.join(home, `${LOCK_FILE}.take`);

const isPort = (v: unknown): v is number => Number.isInteger(v) && (v as number) > 0 && (v as number) < 65_536;

function readText(file: string): string | undefined {
  try {
    return fs.readFileSync(file, 'utf8');
  } catch {
    return undefined;
  }
}

function parseLock(text: string | undefined): EngineLock | undefined {
  if (text === undefined) return undefined;
  let value: Partial<EngineLock>;
  try {
    value = JSON.parse(text) as Partial<EngineLock>;
  } catch {
    return undefined;
  }
  if (value === null || typeof value !== 'object') return undefined;
  const maintenance = value.maintenance === true;
  if (!Number.isInteger(value.pid) || (value.pid as number) <= 0) return undefined;
  if (!maintenance && !isPort(value.port)) return undefined;
  return {
    pid: value.pid as number,
    port: maintenance ? 0 : (value.port as number),
    startedAt: typeof value.startedAt === 'number' ? value.startedAt : 0,
    version: typeof value.version === 'string' ? value.version : '',
    ...(maintenance ? { maintenance: true as const } : {}),
  };
}

export function readLock(home: string): EngineLock | undefined {
  return parseLock(readText(lockPath(home)));
}

/** Signal 0 checks that a process exists without touching it. */
export function isAlive(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch (err) {
    return (err as NodeJS.ErrnoException).code === 'EPERM';
  }
}

/**
 * The lock of an engine to talk to: an engine's lock (not a maintenance lock) whose process is alive.
 * Clients, hook forwarders and the status line read the engine from this alone.
 */
export function liveEngineLock(home: string): EngineLock | undefined {
  const lock = readLock(home);
  return lock !== undefined && lock.maintenance !== true && isAlive(lock.pid) ? lock : undefined;
}

const sameLock = (a: EngineLock, b: EngineLock) =>
  a.pid === b.pid && a.port === b.port && a.startedAt === b.startedAt && a.version === b.version;

/**
 * Removes the lock file if it is still `stale`'s text, under the takeover file. False when another
 * process holds the takeover file; one left by a process that ended is removed for the next try.
 */
function replaceStale(home: string, staleText: string | undefined): boolean {
  const guard = takePath(home);
  try {
    fs.writeFileSync(guard, String(process.pid), { flag: 'wx', mode: 0o600 });
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code !== 'EEXIST') throw err;
    const owner = Number(readText(guard));
    if (!(Number.isInteger(owner) && owner > 0 && isAlive(owner))) fs.rmSync(guard, { force: true });
    return false;
  }
  try {
    // Another start may have written its own lock since the stale one was read: that one stays.
    if (readText(lockPath(home)) === staleText) fs.rmSync(lockPath(home), { force: true });
  } finally {
    fs.rmSync(guard, { force: true });
  }
  return true;
}

export interface TakeOptions {
  /**
   * A lock found to belong to no engine although its process is alive (the pid was given to another
   * program): replaced like a stale one while the file still holds exactly that lock.
   */
  notEngine?: EngineLock;
}

/** Writes the lock unless a live engine holds it; a stale or unreadable lock is replaced. */
export function takeLock(
  home: string,
  lock: EngineLock,
  opts: TakeOptions = {},
): { ok: true } | { ok: false; holder?: EngineLock } {
  const file = lockPath(home);
  for (let attempt = 0; attempt < 3; attempt++) {
    try {
      fs.writeFileSync(file, JSON.stringify(lock), { flag: 'wx', mode: 0o600 });
      return { ok: true };
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code !== 'EEXIST') throw err;
    }
    const text = readText(file);
    const holder = parseLock(text);
    const notEngine = holder !== undefined && opts.notEngine !== undefined && sameLock(holder, opts.notEngine);
    if (holder && holder.pid !== lock.pid && isAlive(holder.pid) && !notEngine) return { ok: false, holder };
    replaceStale(home, text);
  }
  return { ok: false };
}

/**
 * True only when a connection to the port on 127.0.0.1 is refused: nothing listens there. A connection
 * made, any other error and no answer within the time are false, so a busy engine is never taken for
 * a stale lock.
 */
export function nothingListens(port: number, timeoutMs = 1000): Promise<boolean> {
  return new Promise((resolve) => {
    const socket = net.connect({ host: '127.0.0.1', port });
    const done = (value: boolean) => {
      clearTimeout(timer);
      socket.destroy();
      resolve(value);
    };
    const timer = setTimeout(() => done(false), timeoutMs);
    socket.once('connect', () => done(false));
    socket.once('error', (err: NodeJS.ErrnoException) => done(err.code === 'ECONNREFUSED'));
  });
}

/** Removes the lock only when it is this process's own. */
export function releaseLock(home: string, pid: number): void {
  if (readLock(home)?.pid === pid) fs.rmSync(lockPath(home), { force: true });
}
