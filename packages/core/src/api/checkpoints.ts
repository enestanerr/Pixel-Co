// What A11 adds to a checkpoint (docs/15 §4, docs/05 §5, docs/18 §6, decision 0031): the git
// reference, the scorecard, the map summary and the usage so far, and the difference between two
// checkpoints with a ready request for going back. Seyir never goes back itself.
import { z } from 'zod';
import { brand } from '../brand.ts';
import { DiffFile } from './diff.ts';
import { SCORE_CATEGORIES } from './findings.ts';
import { Checkpoint } from './tasks.ts';

const count = z.number().int().nonnegative();
const sha = z.string().regex(/^[0-9a-f]{40}$/);
const score = z.number().int().min(0).max(100).nullable();

/** Where a checkpoint's references live in the project's repository; never under `refs/heads`. */
export const CHECKPOINT_REF_PREFIX = `refs/${brand.cli}/checkpoints/`;

/**
 * `clean`: the working tree matched `HEAD`, the reference names that commit. `stash`: it did not; an
 * object made by `git stash create` (working tree and index untouched) holds the tracked changes.
 * `none`: no reference, and `reason` says why.
 */
export const CheckpointGit = z.object({
  kind: z.enum(['clean', 'stash', 'none']),
  head: sha.optional(),
  /** The object the reference points at: `head` when clean, the stash object otherwise. */
  object: sha.optional(),
  ref: z.string().max(300).optional(),
  /** Untracked files the reference does not hold (docs/15 §4). */
  untracked: count,
  reason: z.enum(['no-repo', 'no-commit', 'refused', 'failed', 'timeout']).optional(),
});
export type CheckpointGit = z.infer<typeof CheckpointGit>;

/** The scorecard's eight categories at that moment, in `SCORE_CATEGORIES` order. */
export const CheckpointScores = z.object({
  at: count,
  scores: z.array(score).length(SCORE_CATEGORIES.length),
});
export type CheckpointScores = z.infer<typeof CheckpointScores>;

/** The map at that moment, counted. */
export const CheckpointMap = z.object({
  at: count,
  files: count,
  items: count,
  edges: count,
  /** Items by kind (`component`, `endpoint`, `table`, …), as the map names them. */
  kinds: z.record(z.string().max(60), count),
});
export type CheckpointMap = z.infer<typeof CheckpointMap>;

/** The project's usage up to that moment. */
export const CheckpointUsage = z.object({
  tokens: count,
  /** List price, US dollars. */
  costUsd: z.number().nonnegative(),
  sessions: count,
});
export type CheckpointUsage = z.infer<typeof CheckpointUsage>;

/** `GET /api/v1/projects/:id/checkpoints/:cid`. A part it lacks is in `missing` and absent here. */
export const CheckpointDetail = Checkpoint.extend({
  git: CheckpointGit.optional(),
  scorecard: CheckpointScores.optional(),
  map: CheckpointMap.optional(),
  usage: CheckpointUsage.optional(),
});
export type CheckpointDetail = z.infer<typeof CheckpointDetail>;

export const CHECKPOINT_DIFF_FILES_MAX = 500;

export const CheckpointDiffFile = z.object({
  /** Root-relative, forward slashes. */
  path: z.string(),
  status: z.enum(['added', 'modified', 'deleted', 'renamed']),
  /** `renamed` only: the old path. */
  from: z.string().optional(),
});
export type CheckpointDiffFile = z.infer<typeof CheckpointDiffFile>;

/**
 * `GET /api/v1/projects/:id/checkpoints/:from/diff/:to`: the files that differ between two
 * checkpoints' references (`base: git`), or nothing to compare (`base: none`, `reason`). `restore`
 * is what the person can give the agent, or run themselves, to go back to `from`; Seyir runs nothing.
 * With `?path=` the route answers one file as a `DiffFile` (the A6 shape), `before` being `from`.
 */
export const CheckpointDiff = z.object({
  projectId: z.string(),
  from: z.string(),
  to: z.string(),
  base: z.enum(['git', 'none']),
  reason: z.enum(['no-git', 'refused', 'failed']).optional(),
  files: z.array(CheckpointDiffFile).max(CHECKPOINT_DIFF_FILES_MAX),
  truncated: z.literal(true).optional(),
  restore: z.object({
    /** A ready request for the agent, in the person's language. */
    prompt: z.string().min(1).max(4000),
    /** The git command, shown to copy; absent when there is no reference to go back to. */
    command: z.string().max(400).optional(),
  }),
});
export type CheckpointDiff = z.infer<typeof CheckpointDiff>;

export const CheckpointDiffQuery = z.object({ path: z.string().min(1).max(4096).optional() });
export type CheckpointDiffQuery = z.infer<typeof CheckpointDiffQuery>;

/** With `?path=`: one file between the two references. */
export const CheckpointFileDiff = DiffFile;
export type CheckpointFileDiff = DiffFile;
