// MCP-only mode (docs/16 §5, decision 0032 annex 6). A tool that speaks MCP but has no hooks gives no
// session id, so the engine keeps one "connected tool session" per project: the first MCP call that
// names a local folder no watched session works in opens it, every call keeps it open, and 30 minutes
// without a call end it. Its events are the engine's own: `session.started` with the folder as `cwd`
// (the project is found from it as for any session), `file.changed` for what the project's watcher
// saw change (channel `fs`), and `session.ended` with reason `idle`. The agent kind is `unknown`: the
// engine does not know the tool. A folder the map's root guard refuses opens nothing (decision 0022):
// a drive, the person's home or a folder above it, a system folder, the agents' and the engine's own.
import fs from 'node:fs';
import path from 'node:path';
import { brand, type Clock, type Draft, type IdSource } from '@seyir/core';
import type { FileChange } from '@seyir/mapper';
import { isRemotePath, resolveProject } from '../sessions/project.ts';

export const CONNECTED_IDLE_MS = 30 * 60_000;
/** Changed files told per watcher batch; a branch switch or a generator is not a file-by-file story. */
export const CONNECTED_FILES_MAX = 50;

export interface ConnectedOptions {
  clock: Clock;
  ids: IdSource;
  submit: (draft: Draft) => void;
  /** Whether the map's root guard refuses this folder (decision 0022). */
  refused: (root: string) => boolean;
  idleMs?: number;
}

interface Open {
  projectId: string;
  root: string;
  lastAt: number;
}

const CHANGE: Readonly<Partial<Record<FileChange['kind'], 'add' | 'modify' | 'delete'>>> = {
  add: 'add',
  change: 'modify',
  unlink: 'delete',
};

export class ConnectedSessions {
  private readonly opts: ConnectedOptions;
  private readonly open = new Map<string, Open>();

  constructor(opts: ConnectedOptions) {
    this.opts = opts;
  }

  /** Whether this session is one of the connected tool sessions. */
  owns(sessionId: string): boolean {
    return this.open.has(sessionId);
  }

  /** A call reached a connected session: it stays open. */
  touched(sessionId: string): void {
    const s = this.open.get(sessionId);
    if (s) s.lastAt = this.opts.clock.now();
  }

  /** The connected session open in this project, if any. */
  sessionOf(projectId: string): string | undefined {
    for (const [id, s] of this.open) if (s.projectId === projectId) return id;
    return undefined;
  }

  /**
   * The folder as its real local path when a connected session may open there; undefined when it is
   * refused: not absolute, a network path, not a folder, or a folder (or the project above it) the
   * root guard refuses.
   */
  localRoot(given: string): string | undefined {
    if (given.length === 0 || given.length > 4096 || given.includes('\0')) return undefined;
    if (!path.isAbsolute(given) || isRemotePath(given)) return undefined;
    let real: string;
    try {
      real = fs.realpathSync.native(path.resolve(given));
      if (!fs.statSync(real).isDirectory()) return undefined;
    } catch {
      return undefined;
    }
    if (isRemotePath(real) || this.opts.refused(real)) return undefined;
    try {
      if (this.opts.refused(resolveProject(real).root)) return undefined;
    } catch {
      return undefined;
    }
    return real;
  }

  /** Opens a connected session in this folder and gives the draft that starts it. */
  start(root: string): Draft {
    const sessionId = `${brand.cli}-tool-${this.opts.ids.next()}`;
    this.open.set(sessionId, { projectId: resolveProject(root).id, root, lastAt: this.opts.clock.now() });
    return { kind: 'session.started', sessionId, agent: 'unknown', channel: 'mcp', source: 'startup', cwd: root };
  }

  /**
   * Opens again a connected session the tracker ended while calls still came: read tools leave no
   * event, and a session without events for 30 minutes ends there. One project keeps one session.
   */
  resume(sessionId: string): Draft | undefined {
    const s = this.open.get(sessionId);
    if (!s) return undefined;
    s.lastAt = this.opts.clock.now();
    return { kind: 'session.started', sessionId, agent: 'unknown', channel: 'mcp', source: 'resume', cwd: s.root };
  }

  /** What the project's watcher saw change, told in its connected session (if one is open there). */
  files(projectId: string, changes: readonly FileChange[]): void {
    const sessionId = this.sessionOf(projectId);
    if (sessionId === undefined) return;
    let told = 0;
    for (const c of changes) {
      const change = CHANGE[c.kind];
      if (change === undefined) continue;
      if (told++ >= CONNECTED_FILES_MAX) break;
      this.opts.submit({ kind: 'file.changed', sessionId, agent: 'unknown', channel: 'fs', path: c.rel, change });
    }
  }

  /** Ends the sessions no call reached for the idle time. */
  sweep(): void {
    const now = this.opts.clock.now();
    const idle = this.opts.idleMs ?? CONNECTED_IDLE_MS;
    for (const [sessionId, s] of [...this.open]) {
      if (now - s.lastAt < idle) continue;
      this.end(sessionId, 'idle');
    }
  }

  /** Ends every connected session: the engine stops, and the next run would not know them as its own. */
  close(): void {
    for (const sessionId of [...this.open.keys()]) this.end(sessionId, 'other');
  }

  private end(sessionId: string, reason: 'idle' | 'other'): void {
    this.open.delete(sessionId);
    this.opts.submit({ kind: 'session.ended', sessionId, agent: 'unknown', channel: 'mcp', reason });
  }
}
