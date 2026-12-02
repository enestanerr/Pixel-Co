// Checkpoints (docs/15 §4, decision 0028 item 17, decision 0031 items 11–14). A checkpoint is the record
// and its label: who made it, when, in which session. With its parts (A11) it also copies, at that
// moment, the scorecard's eight scores, the map counted and the project's usage, and keeps the code
// with a git reference of its own, taken in the background one project at a time. A part it could not
// get is named in `missing`; without parts (the tests' book) a checkpoint lacks all four and is valid.
import {
  CHECKPOINT_PARTS,
  type Checkpoint,
  type CheckpointDetail,
  type CheckpointGit,
  type CheckpointMap,
  type CheckpointPart,
  type CheckpointScores,
  type CheckpointUsage,
  type Clock,
  type IdSource,
  type ProjectMap,
  totalTokens,
} from '@seyir/core';
import type { CheckpointGitOps } from '../map/git.ts';
import type { CheckpointParts, DroppedCheckpoint, Store } from '../store/store.ts';

/**
 * An agent's checkpoints take a git reference at most once in this time per project (the 60 s the
 * automatic ones merge on, `AUTO_MERGE_MS`): an agent calling the tool in a loop would otherwise start
 * git and write objects and references each time. One made sooner is kept without it (`git` missing).
 */
export const AGENT_GIT_EVERY_MS = 60_000;
/** Projects whose last agent reference is remembered; past it the memory starts again. */
const AGENT_GIT_PROJECTS_MAX = 1000;

/** Where a checkpoint's parts come from; each copied as the checkpoint is taken. */
export interface CheckpointSources {
  /** The project's folder for git; undefined when it is unknown or refused. */
  root(projectId: string): string | undefined;
  scorecard?(projectId: string): CheckpointScores | undefined;
  map?(projectId: string): CheckpointMap | undefined;
  usage?(projectId: string): CheckpointUsage | undefined;
}

export interface CheckpointBookOptions {
  store: Store;
  clock: Clock;
  ids: IdSource;
  /** What a checkpoint copies; left out, a checkpoint is its record only. */
  parts?: CheckpointSources;
  /** The git reference's maker (`gitCheckpoints()`); left out, no reference is taken. */
  git?: Pick<CheckpointGitOps, 'take' | 'drop'>;
  onError?: (err: unknown) => void;
}

/** The scorecard's last scores: the history's newest point is the scorecard as it stands (decision 0025). */
export function scoresOf(store: Pick<Store, 'scoreHistory'>, projectId: string): CheckpointScores | undefined {
  const last = store.scoreHistory(projectId).at(-1);
  return last === undefined ? undefined : { at: last.at, scores: [...last.scores] };
}

/** The map counted: files in the inventory, items, links and items by kind. */
export function mapCounts(map: ProjectMap | undefined): CheckpointMap | undefined {
  if (map === undefined) return undefined;
  const kinds: Record<string, number> = {};
  for (const n of map.nodes) kinds[n.kind] = (kinds[n.kind] ?? 0) + 1;
  return { at: map.generatedAt, files: map.stats.files, items: map.nodes.length, edges: map.edges.length, kinds };
}

/**
 * The project's usage so far: tokens as the usage routes count them (input, output, cache writes), the
 * list-price cost and its sessions. Undefined when a model's price is unknown: the cost is not known.
 */
export function projectUsage(
  store: Pick<Store, 'usageRange' | 'projectStats'>,
  projectId: string,
): CheckpointUsage | undefined {
  let input = 0;
  let output = 0;
  let cacheWrite = 0;
  let cost = 0;
  for (const r of store.usageRange({ projectId })) {
    if (r.costUsd === undefined) return undefined;
    input += r.inputTokens;
    output += r.outputTokens;
    cacheWrite += r.cacheCreationTokens;
    cost += r.costUsd;
  }
  return {
    tokens: totalTokens({ input, output, cacheWrite }),
    costUsd: cost,
    sessions: store.projectStats(projectId).sessions,
  };
}

export class CheckpointBook {
  private readonly opts: CheckpointBookOptions;
  private readonly onError: (err: unknown) => void;
  private readonly listeners = new Set<(row: Checkpoint) => void>();
  /** Each project's git work, one checkpoint after the other. */
  private readonly lanes = new Map<string, Promise<void>>();
  /** When an agent's checkpoint of each project last took a git reference. */
  private readonly agentGitAt = new Map<string, number>();
  private closed = false;

  constructor(opts: CheckpointBookOptions) {
    this.opts = opts;
    this.onError = opts.onError ?? (() => {});
  }

  /** Told of every checkpoint kept, whoever made it (A10: its screenshots start); returns the unsubscribe function. */
  subscribe(listener: (row: Checkpoint) => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  /**
   * Whether a checkpoint by `by` made now would go without a git reference because of the agent's
   * bound: an agent's checkpoint within `AGENT_GIT_EVERY_MS` of its last reference in the project.
   * Never for the person or the automatic ones.
   */
  gitHeldBack(projectId: string, by: Checkpoint['by']): boolean {
    if (by !== 'agent' || this.opts.git === undefined || this.opts.parts === undefined) return false;
    const last = this.agentGitAt.get(projectId);
    const now = this.opts.clock.now();
    // A clock set back counts as time gone by: the bound never holds git back for good.
    return last !== undefined && now >= last && now - last < AGENT_GIT_EVERY_MS;
  }

  /**
   * Keeps a checkpoint of the project with what it copies now; the store keeps the newest 200 of each
   * maker. The git reference follows in the background: until it is kept, `git` stays in `missing`.
   * An agent's checkpoint made within `AGENT_GIT_EVERY_MS` of its last reference gets none.
   */
  add(projectId: string, label: string, by: Checkpoint['by'], sessionId?: string): Checkpoint {
    const takeGit = !this.gitHeldBack(projectId, by);
    if (takeGit && by === 'agent' && this.opts.git !== undefined && this.opts.parts !== undefined) {
      if (this.agentGitAt.size >= AGENT_GIT_PROJECTS_MAX && !this.agentGitAt.has(projectId)) this.agentGitAt.clear();
      this.agentGitAt.set(projectId, this.opts.clock.now());
    }
    const parts = this.copy(projectId);
    const missing = CHECKPOINT_PARTS.filter(
      (p) => !((p === 'scorecard' && parts.scorecard) || (p === 'map' && parts.map)),
    );
    const row: Checkpoint = {
      id: this.opts.ids.next(),
      projectId,
      ts: this.opts.clock.now(),
      label,
      by,
      ...(sessionId === undefined ? {} : { sessionId }),
      missing,
    };
    const dropped = this.opts.store.addCheckpoint(row, parts);
    if (this.opts.git !== undefined && this.opts.parts !== undefined) this.queue(row, dropped, takeGit);
    for (const listener of this.listeners) {
      try {
        listener({ ...row, missing: [...row.missing] });
      } catch {
        // a listener's failure never undoes the checkpoint
      }
    }
    return { ...row, missing: [...row.missing] };
  }

  /** Newest first. */
  list(projectId: string): Checkpoint[] {
    return this.opts.store.checkpoints(projectId);
  }

  /** One checkpoint with its parts; undefined when the project has none by that id. */
  detail(projectId: string, id: string): CheckpointDetail | undefined {
    return this.opts.store.checkpointDetail(projectId, id);
  }

  /** Writes a kept checkpoint's label (an automatic one merged with the next); false when it is gone. */
  relabel(id: string, label: string): boolean {
    return this.opts.store.setCheckpointLabel(id, label);
  }

  /** Resolves once no git work waits or runs (tests, the engine's stop). */
  async idle(): Promise<void> {
    while (this.lanes.size > 0) await Promise.all([...this.lanes.values()]);
  }

  /** Takes no new reference and waits for the ones under way. */
  async close(): Promise<void> {
    this.closed = true;
    await this.idle();
  }

  private copy(projectId: string): CheckpointParts {
    const src = this.opts.parts;
    if (src === undefined) return {};
    const take = <T>(fn: ((projectId: string) => T | undefined) | undefined): T | undefined => {
      try {
        return fn?.call(src, projectId);
      } catch (err) {
        this.onError(err);
        return undefined;
      }
    };
    const scorecard = take(src.scorecard);
    const map = take(src.map);
    const usage = take(src.usage);
    return {
      ...(scorecard ? { scorecard } : {}),
      ...(map ? { map } : {}),
      ...(usage ? { usage } : {}),
    };
  }

  private queue(row: Checkpoint, dropped: readonly DroppedCheckpoint[], takeGit: boolean): void {
    // Without a reference to take, only the references of the checkpoints let go need git.
    if (!takeGit && !dropped.some((d) => d.ref)) return;
    const before = this.lanes.get(row.projectId) ?? Promise.resolve();
    const next = before
      .then(() => this.keep(row, dropped, takeGit))
      .catch((err) => this.onError(err))
      .finally(() => {
        if (this.lanes.get(row.projectId) === next) this.lanes.delete(row.projectId);
      });
    this.lanes.set(row.projectId, next);
  }

  /**
   * Takes the reference (when `takeGit`), keeps it with the checkpoint, and deletes the references of
   * the ones let go.
   */
  private async keep(row: Checkpoint, dropped: readonly DroppedCheckpoint[], takeGit: boolean): Promise<void> {
    const git = this.opts.git;
    if (git === undefined || this.closed) return;
    const store = this.opts.store;
    const root = this.opts.parts?.root(row.projectId);
    if (!takeGit) {
      const refs = dropped.filter((d) => d.ref).map((d) => d.id);
      if (refs.length > 0 && root !== undefined) await git.drop(root, refs);
      return;
    }
    const taken: CheckpointGit =
      root === undefined ? { kind: 'none', untracked: 0, reason: 'refused' } : await git.take(root, row.id);
    if (store.setCheckpointParts(row.id, { git: taken })) {
      if (taken.kind !== 'none') {
        // Read again: the shots may have changed what it lacks meanwhile.
        const now = store.checkpointDetail(row.projectId, row.id);
        if (now)
          store.setCheckpointMissing(
            row.id,
            now.missing.filter((p): p is CheckpointPart => p !== 'git'),
          );
      }
    } else if (taken.ref !== undefined && root !== undefined) {
      // Let go while its reference was taken: the reference goes too.
      await git.drop(root, [row.id]);
    }
    const refs = dropped.filter((d) => d.ref).map((d) => d.id);
    if (refs.length > 0 && root !== undefined) await git.drop(root, refs);
  }
}
