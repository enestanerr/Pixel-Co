// The diff route (docs/18 §4): what a session changed in the files it wrote. The files come from the
// session's write calls (edit, create), the last written first; each one is compared from the last
// commit (git objects only, see git.ts) to the file on disk now. Both sides are held to the file
// route's guards (read.ts) and filtered for secrets before they are compared, and the line diff is
// bounded (`lineDiff`). Nothing in the project is written.
import {
  type Clock,
  DIFF_FILE_LINES_MAX,
  DIFF_FILES_MAX,
  DIFF_LINES_MAX,
  type DiffFile,
  type DiffHunk,
  isShell,
  type LineHunk,
  lineDiff,
  redactClip,
  type SessionDiff,
  type SessionSummary,
  type SeyirEvent,
  splitLines,
} from '@seyir/core';
import { IgnoreRules, isBinaryByName } from '@seyir/mapper';
import { type BaseReader, gitBase, type HeadFiles } from './git.ts';
import { cleanRel, relativeTo } from './paths.ts';
import { type FileRefusal, readGuarded, refuseByPath, shownText } from './read.ts';
import type { MapTarget } from './service.ts';

export interface DiffServiceOptions {
  clock: Clock;
  /** A session's summary and events (the tracker). */
  sessions: {
    summary(sessionId: string): SessionSummary | undefined;
    eventsOf(sessionId: string): { events: SeyirEvent[] } | undefined;
  };
  maps: { target(projectId: string): MapTarget | undefined };
  /** Where the last commit is read from; git by default. */
  base?: BaseReader;
  /** Files compared at the same time (4). */
  parallel?: number;
  /** After this long, the files not compared yet come without a "before" side (10 s). */
  deadlineMs?: number;
}

/** Why there is no diff: no map, an unknown session, or `path` outside the project or not one the session wrote. */
export type DiffMiss = { miss: 'map' | 'session' | 'path-outside' | 'path-unknown' };

interface Written {
  key: string;
  rel: string;
  writes: number;
  lastAt: number;
}

/** Written paths outside the project are counted up to this many. */
const OUTSIDE_MAX = 10_000;

export const refusal = (r: FileRefusal): Pick<DiffFile, 'refused' | 'reason'> =>
  'reason' in r ? { refused: r.refused, reason: r.reason } : { refused: r.refused };

const shown = (h: LineHunk): DiffHunk => ({
  ...h,
  lines: h.lines.map((l) => ({ op: l.op, text: redactClip(l.text, 2000) })),
});

/**
 * The line diff of two shown texts (already filtered, see `shownText`) as `DiffFile` reports it, within
 * the file's and the answer's line limits: the checkpoints' file diff (A11) uses the same as this route.
 */
export function textDiff(
  before: string | undefined,
  after: string | undefined,
): Pick<DiffFile, 'added' | 'removed' | 'hunks' | 'coarse' | 'truncated'> {
  const d = lineDiff(splitLines(before ?? ''), splitLines(after ?? ''), { maxLines: DIFF_FILE_LINES_MAX });
  const hunks: DiffHunk[] = [];
  let budget = DIFF_LINES_MAX;
  let cut = d.truncated;
  for (const h of d.hunks) {
    if (h.lines.length > budget) {
      cut = true;
      break;
    }
    budget -= h.lines.length;
    hunks.push(shown(h));
  }
  return {
    added: d.added,
    removed: d.removed,
    hunks,
    ...(d.coarse ? { coarse: true as const } : {}),
    ...(cut ? { truncated: true as const } : {}),
  };
}

async function pool<T, R>(items: readonly T[], size: number, work: (item: T) => Promise<R>): Promise<R[]> {
  const out: R[] = [];
  let next = 0;
  const runner = async (): Promise<void> => {
    while (next < items.length) {
      const i = next++;
      out[i] = await work(items[i] as T);
    }
  };
  await Promise.all(Array.from({ length: Math.max(1, Math.min(size, items.length)) }, runner));
  return out;
}

export class DiffService {
  private readonly opts: DiffServiceOptions;
  private readonly base: BaseReader;

  constructor(opts: DiffServiceOptions) {
    this.opts = opts;
    this.base = opts.base ?? gitBase();
  }

  /** The session's diff in the project, or only the file `path` of it. */
  async session(projectId: string, sessionId: string, path?: string): Promise<SessionDiff | DiffMiss> {
    const target = this.opts.maps.target(projectId);
    if (!target?.locator) return { miss: 'map' };
    let only: string | undefined;
    if (path !== undefined) {
      only = cleanRel(path);
      if (only === undefined) return { miss: 'path-outside' };
    }
    const s = this.opts.sessions.summary(sessionId);
    if (!s || s.projectId !== projectId) return { miss: 'session' };
    const { files, outside } = this.written(target, s);
    let list = files;
    if (only !== undefined) {
      const key = target.fold ? only.toLowerCase() : only;
      list = files.filter((f) => f.key === key);
      if (list.length === 0) return { miss: 'path-unknown' };
    }
    const more = list.length > DIFF_FILES_MAX;
    list = list.slice(0, DIFF_FILES_MAX);
    // The repository is vetted once for this request (git.ts); the next request vets it again.
    const head = await this.base.open(target.root);
    const base = head ? 'head' : 'none';
    const started = this.opts.clock.now();
    // What the walk would decide for a path the map lacks, by the walk's own rules, read for this
    // request when first needed (the rule files may have changed since the scan).
    let rules: IgnoreRules | undefined;
    const keptByWalk = (rel: string): boolean => {
      if (target.truncated) return false;
      rules ??= new IgnoreRules(target.root, target.excluded);
      return !rules.ignores(rel);
    };
    const compared = await pool(list, this.opts.parallel ?? 4, (f) =>
      this.compare(target, f, head, started, keptByWalk),
    );
    // The answer's line budget goes to the files in order, whole hunks at a time.
    let budget = DIFF_LINES_MAX;
    for (const f of compared) {
      const kept: DiffHunk[] = [];
      for (const h of f.hunks) {
        if (h.lines.length > budget) {
          budget = 0;
          f.truncated = true;
          break;
        }
        budget -= h.lines.length;
        kept.push(h);
      }
      f.hunks = kept;
    }
    return { projectId, sessionId, base, files: compared, outside, ...(more ? { more: true as const } : {}) };
  }

  /** The files the session's write calls named, inside the root, the last written first. */
  private written(target: MapTarget, s: SessionSummary): { files: Written[]; outside: number } {
    const byKey = new Map<string, Written>();
    const outside = new Set<string>();
    for (const e of this.opts.sessions.eventsOf(s.id)?.events ?? []) {
      if (e.kind !== 'tool.started' || (e.category !== 'edit' && e.category !== 'create') || isShell(e)) continue;
      for (const raw of e.paths) {
        const rel = relativeTo(target.root, raw, s.cwd || undefined, target.fold);
        if (rel === undefined) {
          if (outside.size < OUTSIDE_MAX) outside.add(raw);
          continue;
        }
        const key = target.fold ? rel.toLowerCase() : rel;
        const f = byKey.get(key);
        if (f) {
          f.writes++;
          f.lastAt = Math.max(f.lastAt, e.ts);
        } else {
          byKey.set(key, { key, rel, writes: 1, lastAt: e.ts });
        }
      }
    }
    const files = [...byKey.values()].sort(
      (a, b) => b.lastAt - a.lastAt || (a.rel < b.rel ? -1 : a.rel > b.rel ? 1 : 0),
    );
    return { files, outside: outside.size };
  }

  private async compare(
    target: MapTarget,
    f: Written,
    head: HeadFiles | undefined,
    started: number,
    keptByWalk: (rel: string) => boolean,
  ): Promise<DiffFile> {
    const node = target.locator?.fileOf(f.rel);
    // The disk's spelling when the map holds the file: git's tree compares with case.
    const rel = node?.path ?? f.rel;
    const entry = { path: rel, writes: f.writes, lastAt: f.lastAt, added: 0, removed: 0, hunks: [] };
    try {
      // Private and sensitive paths (the map's own rule, `isPrivateFile`), whether the map holds them or not.
      const hidden = refuseByPath(rel, node, target.excluded);
      if (hidden) return { ...entry, ...refusal(hidden) };
      // A file the map does not hold is not read: it may be ignored for a reason (decision 0022).
      const disk = await readGuarded(target.root, rel, node !== undefined);
      if ('refused' in disk) return { ...entry, ...refusal(disk) };
      if ('present' in disk) return { ...entry, refused: 'not-found' };
      const after = 'text' in disk ? ('present' as const) : ('absent' as const);
      // A file the map does not hold that is not on disk either: most often one the session deleted,
      // which the rescan then dropped. Its last commit is shown when the walk would have kept it, so
      // the viewer can say it was deleted (docs/17 §3, decision 0024); not when the walk leaves it out
      // (`vendor/`, `dist/`, an ignored file: git would show what the map leaves out), nor when the
      // map was cut short. Size and binary are the commit's own, below.
      const known = node !== undefined || keptByWalk(rel);
      if (!known || head === undefined || this.opts.clock.now() - started > (this.opts.deadlineMs ?? 10_000))
        return { ...entry, before: 'unknown', after };
      // The walk would have kept it only as an inventory row: a binary name is not read (docs/10 §2).
      if (node === undefined && isBinaryByName(rel)) return { ...entry, refused: 'file-hidden', reason: 'binary' };
      const blob = await head.blob(rel);
      if ('large' in blob) return { ...entry, refused: 'file-hidden', reason: 'large' };
      if ('failed' in blob) return { ...entry, before: 'unknown', after };
      let before: string | undefined;
      if ('bytes' in blob) {
        if (blob.bytes.includes(0)) return { ...entry, refused: 'file-hidden', reason: 'binary' };
        before = shownText(rel, new TextDecoder().decode(blob.bytes));
      }
      const d = lineDiff(splitLines(before ?? ''), splitLines('text' in disk ? disk.text : ''), {
        maxLines: DIFF_FILE_LINES_MAX,
      });
      return {
        ...entry,
        before: before === undefined ? 'absent' : 'present',
        after,
        added: d.added,
        removed: d.removed,
        hunks: d.hunks.map(shown),
        ...(d.coarse ? { coarse: true as const } : {}),
        ...(d.truncated ? { truncated: true as const } : {}),
      };
    } catch {
      return { ...entry, refused: 'not-found' };
    }
  }
}
