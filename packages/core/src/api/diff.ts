// The diff route (docs/18 §4): what a session changed in the files it wrote. Each file at the last
// commit (`HEAD`, read from git's objects only) against the file on disk now, both held to the file
// route's guards and filtered for secrets. Two checkpoints (`from`, `to`) come with their stage
// (A11); until then a request that names them is answered `422`, as setup levels 2 and 3 are
// (decision 0009, item 6).
import { z } from 'zod';
import { FILE_REFUSALS } from './map.ts';
import { CommonQuery } from './schemas.ts';

const count = z.number().int().nonnegative();

/** Most files one answer lists; the session's last written come first. */
export const DIFF_FILES_MAX = 100;
/** Most hunk lines one file carries. */
export const DIFF_FILE_LINES_MAX = 2000;
/** Most hunk lines one answer carries; files past it come without hunks, marked `truncated`. */
export const DIFF_LINES_MAX = 10_000;

/** `GET /projects/:id/diff?session=&path=`. */
export const DiffQuery = CommonQuery.extend({
  session: z.string().min(1).max(128),
  /** One of the session's files only, with its hunks up to the file limit. */
  path: z.string().min(1).max(1024).optional(),
  /** Checkpoints (A11): not served yet; naming one is `422`. */
  from: z.never().optional(),
  to: z.never().optional(),
});
export type DiffQuery = z.infer<typeof DiffQuery>;

export const DIFF_OPS = [' ', '-', '+'] as const;

/** `@@ -oldStart,oldLines +newStart,newLines @@` and its lines; a start is 1-based, or the line before when its side is empty. */
export const DiffHunk = z.object({
  oldStart: count,
  oldLines: count,
  newStart: count,
  newLines: count,
  lines: z.array(z.object({ op: z.enum(DIFF_OPS), text: z.string() })),
});
export type DiffHunk = z.infer<typeof DiffHunk>;

/** Why a file is not compared: the file route's refusals (docs/18 §4); `not-found` is a file the map does not hold. */
export const DIFF_REFUSALS = ['outside-project', 'file-hidden', 'not-found'] as const;

export const DiffFile = z.object({
  /** Root-relative, forward slashes. */
  path: z.string(),
  /** The session's write calls on the file, and when the last one started. */
  writes: count,
  lastAt: count,
  refused: z.enum(DIFF_REFUSALS).optional(),
  reason: z.enum(FILE_REFUSALS).optional(),
  /** The file at `HEAD`: there, not there (new since the commit), or unknown (no history, git failed, too slow). */
  before: z.enum(['present', 'absent', 'unknown']).optional(),
  /** The file on disk now: there, or gone. */
  after: z.enum(['present', 'absent']).optional(),
  added: count,
  removed: count,
  hunks: z.array(DiffHunk),
  /** Too different to line up within the work limit: the changed middle is shown removed and added whole. */
  coarse: z.literal(true).optional(),
  /** Hunks stop at a line limit; the counts still cover the whole file. */
  truncated: z.literal(true).optional(),
});
export type DiffFile = z.infer<typeof DiffFile>;

/**
 * `GET /projects/:id/diff?session=`: the session's written files, the last written first. `base` says
 * where the "before" side comes from: the last commit, or nowhere (no git, no repository, no commit
 * yet), and then no file has hunks. Files written outside the project are only counted.
 */
export const SessionDiff = z.object({
  projectId: z.string(),
  sessionId: z.string(),
  base: z.enum(['head', 'none']),
  files: z.array(DiffFile),
  /** Written files outside the project's folder: neither listed nor read. */
  outside: count,
  /** The session wrote more files than one answer lists. */
  more: z.literal(true).optional(),
});
export type SessionDiff = z.infer<typeof SessionDiff>;
