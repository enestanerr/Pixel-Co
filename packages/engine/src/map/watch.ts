// The project watcher (docs/10 §9): file events of a scanned project, gathered for 300 ms and
// handed on as one batch. Folders the walk leaves out are not watched at all, links are not
// followed, and nothing here reads a file.
import path from 'node:path';
import type { FileChange } from '@seyir/mapper';
import { type FSWatcher, watch } from 'chokidar';
import { systemTimers, type Timers } from '../timers.ts';

export interface WatchOptions {
  root: string;
  /** What the walk would leave out; such paths are not watched (`dir` for folders). */
  ignores: (rel: string, dir: boolean) => boolean;
  onBatch: (changes: FileChange[]) => void;
  /** How long events are gathered after the first one of a batch (300 ms). */
  batchMs?: number;
  timers?: Timers;
}

const KINDS = new Set<FileChange['kind']>(['add', 'change', 'unlink', 'addDir', 'unlinkDir']);

export class ProjectWatcher {
  private readonly opts: WatchOptions;
  private readonly timers: Timers;
  private readonly pending = new Map<string, FileChange>();
  private watcher: FSWatcher | undefined;
  private timer: unknown;
  private closed = false;

  constructor(opts: WatchOptions) {
    this.opts = opts;
    this.timers = opts.timers ?? systemTimers;
  }

  /** Resolves once the first look at the folders is done; events after that are batched. */
  start(): Promise<void> {
    const root = path.resolve(this.opts.root);
    const w = watch(root, {
      ignoreInitial: true,
      followSymlinks: false,
      persistent: true,
      ignored: (abs: string, stats?: { isDirectory(): boolean }) => {
        const rel = this.relOf(abs);
        if (rel === undefined) return true;
        if (rel === '') return false;
        return this.opts.ignores(rel, stats?.isDirectory() ?? false);
      },
    });
    this.watcher = w;
    w.on('all', (event: string, abs: string) => {
      const kind = event as FileChange['kind'];
      if (!KINDS.has(kind)) return;
      const rel = this.relOf(abs);
      if (rel === undefined || rel === '') return;
      this.note({ kind, rel });
    });
    w.on('error', () => {
      // a folder that went away or cannot be watched: the next scan sees the files as they are
    });
    return new Promise((resolve) => {
      w.on('ready', () => resolve());
    });
  }

  async close(): Promise<void> {
    this.closed = true;
    this.timers.clear(this.timer);
    this.pending.clear();
    await this.watcher?.close();
    this.watcher = undefined;
  }

  /** Project-relative with forward slashes; undefined for a path outside the root. */
  private relOf(abs: string): string | undefined {
    const rel = path.relative(path.resolve(this.opts.root), abs);
    if (rel.startsWith('..') || path.isAbsolute(rel)) return undefined;
    return rel.split(path.sep).join('/');
  }

  private note(change: FileChange): void {
    if (this.closed) return;
    // The last event of a path in a batch stands: add then unlink is gone, unlink then add is back.
    this.pending.delete(change.rel);
    this.pending.set(change.rel, change);
    if (this.timer !== undefined) return;
    this.timer = this.timers.set(() => this.flush(), this.opts.batchMs ?? 300);
  }

  private flush(): void {
    this.timer = undefined;
    if (this.closed || this.pending.size === 0) return;
    const batch = [...this.pending.values()];
    this.pending.clear();
    this.opts.onBatch(batch);
  }
}
