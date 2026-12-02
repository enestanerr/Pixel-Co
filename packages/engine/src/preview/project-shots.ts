// The screenshots a project's tests and agent left (decision 0045): for a desktop or mobile app the
// bench cannot run, the journey is drawn from them. An image counts when it sits in a folder such
// tools write to (`screenshots`, `__screenshots__`, `test-results`, `playwright-report`, `goldens` …)
// or is named like a screenshot, and starts as a PNG, JPEG or WebP does. They are read where they are,
// through the walk and the guard every project file goes through; nothing is copied or written.
import { promises as fs } from 'node:fs';
import {
  type Clock,
  JOURNEY_SHOT_BYTES_MAX,
  JOURNEY_SHOTS_MAX,
  type JourneyImageType,
  type ProjectShot,
  redact,
  withoutControls,
} from '@seyir/core';
import { cleanRel } from '../map/paths.ts';
import {
  deeperThan,
  type FileRefusal,
  headOf,
  hiddenOnTheWay,
  readChecked,
  realFileUnder,
  walkProject,
} from '../map/project-files.ts';

/** The images a screenshot is saved as. */
export const SHOT_IMAGE = /\.(png|jpe?g|webp)$/i;
/** A folder test runners, snapshot tools and agents write screenshots to. */
export const SHOT_FOLDER =
  /^(screenshots?|__screenshots__|__image_snapshots__|test-results|playwright-report|snapshots|goldens|failures|artifacts)$/i;
/** A file named like a screenshot, wherever it is. */
export const SHOT_FILE = /(screen[-_ ]?shot|screen[-_ ]?cap|snapshot)/i;

/** How deep and how wide the search goes before it stops and says so. */
export const SHOTS_DEPTH = 8;
export const SHOTS_ENTRIES = 20_000;

/** Whether a path from the root reads like a screenshot a tool left. */
export function isShotPath(rel: string): boolean {
  if (!SHOT_IMAGE.test(rel)) return false;
  const parts = rel.split('/');
  const name = parts[parts.length - 1] ?? '';
  return parts.slice(0, -1).some((p) => SHOT_FOLDER.test(p)) || SHOT_FILE.test(name);
}

/** The kind of image the first bytes say, or undefined when they are not one of the three. */
export function imageType(head: Uint8Array): JourneyImageType | undefined {
  const at = (i: number, bytes: readonly number[]) => bytes.every((b, j) => head[i + j] === b);
  if (at(0, [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) return 'png';
  if (at(0, [0xff, 0xd8, 0xff])) return 'jpeg';
  // `RIFF`, four bytes of length, `WEBP`.
  if (at(0, [0x52, 0x49, 0x46, 0x46]) && at(8, [0x57, 0x45, 0x42, 0x50])) return 'webp';
  return undefined;
}

/** A path shown as it is: no control or direction characters in it, and nothing the filter hides. */
const plainPath = (rel: string): boolean => withoutControls(rel) === rel && redact(rel).hits.length === 0;

/**
 * The project's screenshots, oldest written first; at most `JOURNEY_SHOTS_MAX`, the newest kept, and
 * `truncated` when there were more or the search stopped at its bounds. A file with a second name (a
 * hard link) or larger than `JOURNEY_SHOT_BYTES_MAX` is left out.
 */
export async function findProjectShots(
  root: string,
  excluded: readonly string[],
): Promise<{ shots: ProjectShot[]; truncated?: true }> {
  const shots: ProjectShot[] = [];
  const { stopped } = await walkProject(
    root,
    excluded,
    { depth: SHOTS_DEPTH, entries: SHOTS_ENTRIES },
    async (rel, abs) => {
      if (!isShotPath(rel) || !plainPath(rel)) return undefined;
      const st = await fs.lstat(abs).catch(() => undefined);
      if (!st?.isFile() || st.nlink > 1 || st.size === 0 || st.size > JOURNEY_SHOT_BYTES_MAX) return undefined;
      const type = imageType(await headOf(abs, 12));
      if (type) shots.push({ path: rel, ts: Math.floor(st.mtimeMs), bytes: st.size, type });
      return undefined;
    },
  );
  shots.sort((a, b) => a.ts - b.ts || (a.path < b.path ? -1 : a.path > b.path ? 1 : 0));
  const more = shots.length > JOURNEY_SHOTS_MAX;
  if (more) shots.splice(0, shots.length - JOURNEY_SHOTS_MAX);
  return stopped || more ? { shots, truncated: true } : { shots };
}

export type ProjectShotRefusal =
  | FileRefusal
  | { refused: 'file-hidden'; reason: 'sensitive' }
  | { refused: 'not-found'; reason: 'image' };

/**
 * The bytes and kind of the screenshot at `rel` under `root`, or why it is not served: a path that is
 * not clean or leads out of the root, one that does not read like a screenshot, one a walk would not
 * reach (a private or excluded part, a folder it does not enter, too deep), a link or a second name, a
 * file too large, or bytes that are not one of the three images. The file is read once, through the
 * handle that was checked.
 */
export async function readProjectShot(
  root: string,
  rel: string,
  excluded: readonly string[],
): Promise<{ bytes: Buffer; type: JourneyImageType } | ProjectShotRefusal> {
  const clean = cleanRel(rel);
  if (clean === undefined) return { refused: 'outside-project', reason: 'path' };
  if (!isShotPath(clean)) return { refused: 'not-found', reason: 'image' };
  if (hiddenOnTheWay(clean, excluded) || !plainPath(clean)) return { refused: 'file-hidden', reason: 'sensitive' };
  if (deeperThan(clean, SHOTS_DEPTH)) return { refused: 'not-found', reason: 'path' };
  const file = await realFileUnder(root, clean, JOURNEY_SHOT_BYTES_MAX);
  if ('refused' in file) return file;
  const bytes = await readChecked(file, JOURNEY_SHOT_BYTES_MAX);
  if ('refused' in bytes) return bytes;
  const type = imageType(bytes.subarray(0, 12));
  if (!type) return { refused: 'not-found', reason: 'image' };
  return { bytes, type };
}

/** How long a project's list of screenshots is kept before its folders are walked again. */
export const SHOTS_FRESH_MS = 30_000;

type FoundShots = Awaited<ReturnType<typeof findProjectShots>>;

/**
 * Each project's screenshots, walked at most once per `SHOTS_FRESH_MS` and never twice at a time: the
 * page asks every 15 s, and a walk reads up to 20,000 entries (security finding D3 at R5).
 */
export class ProjectShotsCache {
  private readonly entries = new Map<string, { at: number; root: string; found: Promise<FoundShots> }>();
  private readonly clock: Clock;
  private readonly freshMs: number;

  constructor(clock: Clock, freshMs = SHOTS_FRESH_MS) {
    this.clock = clock;
    this.freshMs = freshMs;
  }

  find(projectId: string, root: string, excluded: readonly string[]): Promise<FoundShots> {
    const now = this.clock.now();
    const kept = this.entries.get(projectId);
    if (kept && kept.root === root && now - kept.at < this.freshMs) return kept.found;
    const found = findProjectShots(root, excluded);
    this.entries.set(projectId, { at: now, root, found });
    found.catch(() => this.entries.delete(projectId));
    return found;
  }
}
