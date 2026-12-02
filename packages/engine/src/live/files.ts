// Live session files (decision 0032 item 1). Codex gives each request's usage and its limits only in
// its session file, so after a hook of a Codex session the engine reads the new lines of the file the
// hook names. The path comes from the hook body and is not trusted: the adapter says whether it is
// inside the agent's own session folders, and here the real path must be that same path (no link, no
// junction anywhere on the way) and a plain file. Only complete lines are read, at most `maxChunk`
// bytes per pass; what is left is read on the next pass. A pass also runs a little after the last
// hook, because the agent writes the turn's last usage after its last hook.
import fs from 'node:fs';
import path from 'node:path';
import type { AdapterEnv, AdapterKind, AgentAdapter, LiveReader } from '@seyir/adapters';
import type { Incoming } from '../pipeline/pipeline.ts';

export interface LiveFilesOptions {
  submit: (items: readonly Incoming[]) => void;
  env: AdapterEnv;
  /** Most bytes read in one pass. */
  maxChunk?: number;
  /** Most files followed at once; the one heard from longest ago is dropped. */
  maxFiles?: number;
  /** How long after a hook the file is read once more. */
  settleMs?: number;
  /** Runs `fn` after `ms`; returns a cancel function. The engine's timers, or a test's. */
  schedule?: (fn: () => void, ms: number) => () => void;
  /** The lines a pass read and how many of them the reader knew: the format guard's record. */
  onLines?: (agent: AdapterKind, lines: number, recognized: number) => void;
  /**
   * Whether the agent's file may still be trusted: false once over a fifth of its lines are not
   * recognised (decision 0032 item 1). Then nothing is sent and the usage stays unknown.
   */
  usable?: (agent: AdapterKind) => boolean;
}

export interface LiveFilesStats {
  /** Hook bodies whose path the adapter or the real-path check refused. */
  refused: number;
  /** Lines handed to a reader. */
  lines: number;
  /** Read or open errors. */
  errors: number;
}

interface Followed {
  agent: AdapterKind;
  file: string;
  reader: LiveReader;
  offset: number;
  /** A line longer than this is skipped to its end. */
  skipping: boolean;
  busy: boolean;
  again: boolean;
  cancel?: () => void;
}

/** A line of a session file longer than this carries no number we read (decision 0032 item 1). */
const MAX_LINE = 1024 * 1024;

const defaultSchedule = (fn: () => void, ms: number) => {
  const t = setTimeout(fn, ms);
  t.unref?.();
  return () => clearTimeout(t);
};

const sessionOf = (payload: unknown): string | undefined => {
  const id =
    typeof payload === 'object' && payload !== null ? (payload as { session_id?: unknown }).session_id : undefined;
  return typeof id === 'string' && id.length > 0 && id.length <= 200 ? id : undefined;
};

export class LiveFiles {
  readonly stats: LiveFilesStats = { refused: 0, lines: 0, errors: 0 };
  private readonly opts: Required<Omit<LiveFilesOptions, 'schedule'>> & Pick<LiveFilesOptions, 'schedule'>;
  private readonly followed = new Map<string, Followed>();
  private readonly running = new Set<Promise<void>>();

  constructor(opts: LiveFilesOptions) {
    this.opts = {
      maxChunk: 4 * 1024 * 1024,
      maxFiles: 32,
      settleMs: 2000,
      onLines: () => {},
      usable: () => true,
      ...opts,
    };
  }

  /** A hook body of this adapter reached the receiver. Never throws; the work runs afterwards. */
  seen(adapter: AgentAdapter, payload: unknown): void {
    try {
      const live = adapter.live;
      if (!live) return;
      const named = live.pathOf(payload);
      const sessionId = sessionOf(payload);
      if (!named || !sessionId) return;
      const file = this.checked(named, (p) => live.allowed(p, this.opts.env));
      if (!file) {
        this.stats.refused++;
        return;
      }
      const key = `${adapter.kind}|${sessionId}|${this.keyOf(file)}`;
      let f = this.followed.get(key);
      if (f) this.followed.delete(key);
      else
        f = {
          agent: adapter.kind,
          file,
          reader: live.reader(sessionId),
          offset: 0,
          skipping: false,
          busy: false,
          again: false,
        };
      this.followed.set(key, f);
      this.trim();
      this.pass(f);
      f.cancel?.();
      const later = f;
      f.cancel = (this.opts.schedule ?? defaultSchedule)(() => this.pass(later), this.opts.settleMs);
    } catch {
      this.stats.errors++;
    }
  }

  /** Resolves once no read is under way, the ones a finished read started again included. */
  async idle(): Promise<void> {
    while (this.running.size > 0) await Promise.all([...this.running]);
  }

  /** Stops the delayed passes (engine shutdown). */
  close(): void {
    for (const f of this.followed.values()) f.cancel?.();
    this.followed.clear();
  }

  private keyOf(file: string): string {
    return this.opts.env.platform === 'win32' ? file.toLowerCase() : file;
  }

  /** The file when the adapter allows it and its real path is the path itself; else undefined. */
  private checked(named: string, allowed: (p: string) => boolean): string | undefined {
    if (!path.isAbsolute(named)) return undefined;
    const resolved = path.resolve(named);
    if (!allowed(resolved)) return undefined;
    let real: string;
    try {
      real = fs.realpathSync.native(resolved);
      const st = fs.lstatSync(resolved);
      if (!st.isFile() || st.isSymbolicLink()) return undefined;
    } catch {
      return undefined;
    }
    if (this.keyOf(real) !== this.keyOf(resolved)) return undefined;
    return allowed(real) ? real : undefined;
  }

  private trim(): void {
    while (this.followed.size > this.opts.maxFiles) {
      const oldest = this.followed.keys().next().value;
      if (oldest === undefined) return;
      this.followed.get(oldest)?.cancel?.();
      this.followed.delete(oldest);
    }
  }

  private pass(f: Followed): void {
    if (f.busy) {
      f.again = true;
      return;
    }
    f.busy = true;
    const run: Promise<void> = this.read(f).finally(() => {
      this.running.delete(run);
      f.busy = false;
      if (f.again) {
        f.again = false;
        this.pass(f);
      }
    });
    this.running.add(run);
  }

  private async read(f: Followed): Promise<void> {
    let handle: fs.promises.FileHandle | undefined;
    try {
      handle = await fs.promises.open(f.file, 'r');
      const size = (await handle.stat()).size;
      if (size < f.offset) {
        // The file was cut or replaced: start it again.
        f.offset = 0;
        f.skipping = false;
      }
      if (size === f.offset) return;
      const want = Math.min(this.opts.maxChunk, size - f.offset);
      const buf = Buffer.alloc(want);
      const { bytesRead } = await handle.read(buf, 0, want, f.offset);
      // Only up to the last line end: a cut multi-byte character waits with its line.
      const end = buf.lastIndexOf(0x0a, bytesRead - 1);
      if (end < 0) {
        if (bytesRead === this.opts.maxChunk) {
          // A chunk with no line end: a line too long to carry a number we read.
          f.offset += bytesRead;
          f.skipping = true;
          f.again = f.offset < size;
        }
        return;
      }
      f.offset += end + 1;
      const lines = buf.subarray(0, end).toString('utf8').split('\n');
      if (f.skipping) {
        lines.shift();
        f.skipping = false;
      }
      const out: Incoming[] = [];
      const before = f.reader.stats();
      for (const raw of lines) {
        const line = raw.endsWith('\r') ? raw.slice(0, -1) : raw;
        if (line.length === 0 || line.length > MAX_LINE) continue;
        this.stats.lines++;
        for (const e of f.reader.push(line)) out.push({ draft: e.draft, ts: e.ts });
      }
      const after = f.reader.stats();
      this.opts.onLines(f.agent, after.lines - before.lines, after.recognized - before.recognized);
      if (out.length > 0 && this.opts.usable(f.agent)) this.opts.submit(out);
      if (f.offset < size) f.again = true;
    } catch {
      this.stats.errors++;
    } finally {
      await handle?.close().catch(() => {});
    }
  }
}
