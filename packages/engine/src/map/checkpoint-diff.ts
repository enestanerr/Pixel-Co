// The difference between two checkpoints (docs/15 §4, docs/18, decision 0031 item 15): the files that
// differ between their git references, read from the objects only (git.ts), at most 500, and a ready
// request for going back to the first one with the git command for it. Seyir runs nothing. With a path,
// that one file as the session diff shows a file (`DiffFile`): both sides read with `cat-file`, held to
// the file route's rules (private and sensitive paths, what the walk leaves out, binary, size) and
// filtered for secrets before they are compared. Nothing in the project is written.
import {
  type CheckpointDetail,
  type CheckpointDiff,
  type CheckpointDiffFile,
  type CheckpointFileDiff,
  type DiffFile,
  type Lang,
  redact,
  redactClip,
  t,
  withoutControls,
} from '@seyir/core';
import { IgnoreRules, isBinaryByName } from '@seyir/mapper';
import type { Store } from '../store/store.ts';
import { refusal, textDiff } from './diff.ts';
import { type CheckpointGitOps, type CheckpointObjects, gitCheckpoints, type HeadBlob } from './git.ts';
import { cleanRel } from './paths.ts';
import { refuseByPath, shownText } from './read.ts';
import type { MapTarget } from './service.ts';

export interface CheckpointDiffsOptions {
  store: Pick<Store, 'getProject' | 'checkpointDetail'>;
  maps: { target(projectId: string): MapTarget | undefined };
  /** The engine's offset from UTC in minutes, for the time a request names; UTC when left out. */
  tzOffsetMinutes?: () => number;
  /** Where the two references are read; git by default. */
  git?: Pick<CheckpointGitOps, 'open'>;
}

/**
 * Why there is no answer: an unknown project or checkpoint, a path outside the project or not among
 * the files that differ, or nothing to read a file from (`no-git`, with the reason).
 */
export type CheckpointDiffMiss =
  | { miss: 'project' | 'checkpoint' | 'path-outside' | 'path-unknown' }
  | { miss: 'no-git'; reason: NoBase };

type NoBase = NonNullable<CheckpointDiff['reason']>;

/** The checkpoint's label in a request: one line, secrets filtered, at most this many characters. */
const RESTORE_LABEL_MAX = 120;

/** `2026-11-20 15:00 UTC+03:00`: the moment at the engine's offset, with the offset named for the agent. */
export function pointStamp(ts: number, offsetMinutes: number): string {
  const m = Math.round(offsetMinutes);
  const iso = new Date(ts + m * 60_000).toISOString();
  const abs = Math.abs(m);
  const zone = `UTC${m < 0 ? '-' : '+'}${String(Math.floor(abs / 60)).padStart(2, '0')}:${String(abs % 60).padStart(2, '0')}`;
  return `${iso.slice(0, 10)} ${iso.slice(11, 16)} ${zone}`;
}

/**
 * What the person can give the agent, or run, to go back to `from`: the command only with a reference.
 * Without one, the request names the point by its label and time, so the agent knows which it is.
 */
export function restoreOf(
  object: string | undefined,
  lang: Lang,
  point: { label: string; ts: number },
  offsetMinutes = 0,
): CheckpointDiff['restore'] {
  if (object === undefined) {
    const label = redactClip(withoutControls(point.label).replace(/\s+/g, ' ').trim(), RESTORE_LABEL_MAX);
    return { prompt: t(lang, 'checkpoints.restore.noGit', { label, at: pointStamp(point.ts, offsetMinutes) }) };
  }
  const command = `git restore --source=${object} --worktree -- .`;
  return { prompt: t(lang, 'checkpoints.restore.prompt', { command }), command };
}

/** A path as shown: secrets filtered, no control characters. */
const shownPath = (p: string): string => withoutControls(redact(p).text);

type Side = { text: string | undefined } | { refused: Pick<DiffFile, 'refused' | 'reason'> };

export class CheckpointDiffs {
  private readonly opts: CheckpointDiffsOptions;
  private readonly git: Pick<CheckpointGitOps, 'open'>;

  constructor(opts: CheckpointDiffsOptions) {
    this.opts = opts;
    this.git = opts.git ?? gitCheckpoints();
  }

  private pair(
    projectId: string,
    fromId: string,
    toId: string,
  ): { from: CheckpointDetail; to: CheckpointDetail } | CheckpointDiffMiss {
    if (!this.opts.store.getProject(projectId)) return { miss: 'project' };
    const from = this.opts.store.checkpointDetail(projectId, fromId);
    const to = this.opts.store.checkpointDetail(projectId, toId);
    return from && to ? { from, to } : { miss: 'checkpoint' };
  }

  /** The repository both references are read from, or why there is none. */
  private async repo(
    projectId: string,
    from: CheckpointDetail,
    to: CheckpointDetail,
  ): Promise<{ target: MapTarget; objects: CheckpointObjects; a: string; b: string } | { reason: NoBase }> {
    const a = from.git?.object;
    const b = to.git?.object;
    if (a === undefined || b === undefined) return { reason: 'no-git' };
    const target = this.opts.maps.target(projectId);
    if (!target) return { reason: 'refused' };
    const opened = await this.git.open(target.root);
    if (typeof opened === 'string') return { reason: opened };
    return { target, objects: opened, a, b };
  }

  /** `GET …/checkpoints/:from/diff/:to`. */
  async diff(
    projectId: string,
    fromId: string,
    toId: string,
    lang: Lang,
  ): Promise<CheckpointDiff | CheckpointDiffMiss> {
    const pair = this.pair(projectId, fromId, toId);
    if ('miss' in pair) return pair;
    const restore = restoreOf(pair.from.git?.object, lang, pair.from, this.opts.tzOffsetMinutes?.() ?? 0);
    const none = (reason: NoBase): CheckpointDiff => ({
      projectId,
      from: fromId,
      to: toId,
      base: 'none',
      reason,
      files: [],
      restore,
    });
    const repo = await this.repo(projectId, pair.from, pair.to);
    if ('reason' in repo) return none(repo.reason);
    const changes = await repo.objects.changes(repo.a, repo.b);
    if (changes === undefined) return none('failed');
    const files = changes.files.map(
      (f): CheckpointDiffFile => ({
        path: shownPath(f.path),
        status: f.status,
        ...(f.from === undefined ? {} : { from: shownPath(f.from) }),
      }),
    );
    return {
      projectId,
      from: fromId,
      to: toId,
      base: 'git',
      files,
      ...(changes.truncated ? { truncated: true as const } : {}),
      restore,
    };
  }

  /** `GET …/checkpoints/:from/diff/:to?path=`: one file of the difference, `before` being `from`. */
  async file(
    projectId: string,
    fromId: string,
    toId: string,
    raw: string,
  ): Promise<CheckpointFileDiff | CheckpointDiffMiss> {
    const rel = cleanRel(raw);
    if (rel === undefined) return { miss: 'path-outside' };
    const pair = this.pair(projectId, fromId, toId);
    if ('miss' in pair) return pair;
    const repo = await this.repo(projectId, pair.from, pair.to);
    if ('reason' in repo) return { miss: 'no-git', reason: repo.reason };
    const changes = await repo.objects.changes(repo.a, repo.b, rel);
    if (changes === undefined) return { miss: 'no-git', reason: 'failed' };
    const found = changes.found;
    if (found === undefined) return { miss: 'path-unknown' };
    const { target, objects } = repo;
    const entry = { path: rel, writes: 0, lastAt: pair.to.ts, added: 0, removed: 0, hunks: [] };
    const old = found.from ?? rel;
    // Private and sensitive paths, on either side of a rename, whether the map holds them or not.
    for (const p of found.from === undefined ? [rel] : [old, rel]) {
      const hidden = refuseByPath(p, target.locator?.fileOf(p), target.excluded);
      if (hidden) return { ...entry, ...refusal(hidden) };
    }
    // What the walk leaves out (`vendor/`, `dist/`, an ignored file) is not shown: the map leaves it out.
    const rules = new IgnoreRules(target.root, target.excluded);
    const known = (p: string): boolean =>
      target.locator?.fileOf(p) !== undefined || (!target.truncated && !rules.ignores(p));
    const after = found.status === 'deleted' ? ('absent' as const) : ('present' as const);
    if (!known(rel) || !known(old)) return { ...entry, before: 'unknown', after };
    if (isBinaryByName(rel) || isBinaryByName(old)) return { ...entry, refused: 'file-hidden', reason: 'binary' };
    const read = async (object: string, p: string, absent: boolean): Promise<Side> => {
      if (absent) return { text: undefined };
      const blob: HeadBlob = await objects.blob(object, p);
      if ('large' in blob) return { refused: { refused: 'file-hidden', reason: 'large' } };
      if ('failed' in blob) return { refused: { refused: 'not-found' } };
      if ('absent' in blob) return { text: undefined };
      if (blob.bytes.includes(0)) return { refused: { refused: 'file-hidden', reason: 'binary' } };
      return { text: shownText(p, new TextDecoder().decode(blob.bytes)) };
    };
    const a = await read(repo.a, old, found.status === 'added');
    if ('refused' in a) return { ...entry, ...a.refused };
    const b = await read(repo.b, rel, found.status === 'deleted');
    if ('refused' in b) return { ...entry, ...b.refused };
    return {
      ...entry,
      before: a.text === undefined ? 'absent' : 'present',
      after: b.text === undefined ? 'absent' : 'present',
      ...textDiff(a.text, b.text),
    };
  }
}
