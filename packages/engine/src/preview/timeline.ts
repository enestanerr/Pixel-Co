// The visual timeline (docs/14 §5, decision 0030 item 15): every checkpoint of the project, oldest
// first, with the plan step done by then, the state of its shots and the root at 1280 for the strip,
// and the files the agent's sessions wrote since the checkpoint before (their write calls, as the diff
// route reads them; at most 50, the newest written first, and how many there were). The scorecard
// and the trail come in A11; until then a checkpoint lists them among what it lacks.
import {
  type Checkpoint,
  isShell,
  leafSteps,
  type ProjectPlanReport,
  redactClip,
  type ShotsState,
  type Timeline,
  type TimelineItem,
  withoutControls,
} from '@seyir/core';
import { foldsCase, relativeTo } from '../map/paths.ts';
import type { Store } from '../store/store.ts';
import { ROOT_SLUG } from './shots.ts';

/** Files listed per checkpoint (decision 0030 item 15). */
export const TIMELINE_FILES_MAX = 50;
/** Sessions of the project whose write calls are read, the newest first. */
const SESSIONS_MAX = 500;
const THUMB = `${ROOT_SLUG}-1280.png`;

export interface TimelineDeps {
  store: Pick<Store, 'getProject' | 'checkpoints' | 'sessions' | 'events'>;
  plans: { report(projectId: string): ProjectPlanReport };
  shots: {
    state(projectId: string, checkpointId: string): { state: ShotsState; items: ReadonlyArray<{ name: string }> };
  };
}

/** The first index whose checkpoint is at or after `ts`; -1 past the last. */
function bucketOf(times: readonly number[], ts: number): number {
  let lo = 0;
  let hi = times.length;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if ((times[mid] ?? 0) < ts) lo = mid + 1;
    else hi = mid;
  }
  return lo < times.length ? lo : -1;
}

/** The title of the step done last at or before each checkpoint, from the plan as it stands now. */
function stepsDone(report: ProjectPlanReport, checkpoints: readonly Checkpoint[]): Array<string | undefined> {
  const done = leafSteps(report.plan?.steps ?? [])
    .map((s, order) => ({ s, order }))
    .filter(({ s }) => s.status === 'done' && s.doneAt !== undefined);
  return checkpoints.map((cp) => {
    let best: { at: number; order: number; title: string } | undefined;
    for (const { s, order } of done) {
      const at = s.doneAt ?? 0;
      if (at > cp.ts) continue;
      if (!best || at > best.at || (at === best.at && order > best.order)) best = { at, order, title: s.title };
    }
    const title = best === undefined ? '' : redactClip(withoutControls(best.title).trim(), 200);
    return title === '' ? undefined : title;
  });
}

/** For each checkpoint, the files written after the one before it and up to it. */
function written(
  store: TimelineDeps['store'],
  projectId: string,
  root: string,
  checkpoints: readonly Checkpoint[],
): Array<Map<string, { rel: string; lastAt: number }>> {
  const buckets = checkpoints.map(() => new Map<string, { rel: string; lastAt: number }>());
  const times = checkpoints.map((c) => c.ts);
  const last = times[times.length - 1];
  if (last === undefined) return buckets;
  const fold = foldsCase(root);
  for (const s of store.sessions({ projectId, limit: SESSIONS_MAX })) {
    if (s.startedAt > last) continue;
    for (const e of store.events({ sessionId: s.id, kinds: ['tool.started'], until: last + 1 })) {
      if (e.kind !== 'tool.started' || (e.category !== 'edit' && e.category !== 'create') || isShell(e)) continue;
      const bucket = buckets[bucketOf(times, e.ts)];
      if (!bucket) continue;
      for (const raw of e.paths) {
        const rel = relativeTo(root, raw, s.cwd || undefined, fold);
        if (rel === undefined) continue;
        const key = fold ? rel.toLowerCase() : rel;
        const f = bucket.get(key);
        if (f) f.lastAt = Math.max(f.lastAt, e.ts);
        else bucket.set(key, { rel, lastAt: e.ts });
      }
    }
  }
  return buckets;
}

/** `GET …/preview/timeline`; undefined for an unknown project. */
export function timeline(deps: TimelineDeps, projectId: string): Timeline | undefined {
  const project = deps.store.getProject(projectId);
  if (!project) return undefined;
  // The store lists the newest first.
  const checkpoints = [...deps.store.checkpoints(projectId)].reverse();
  if (checkpoints.length === 0) return { items: [] };
  const steps = stepsDone(deps.plans.report(projectId), checkpoints);
  const files = written(deps.store, projectId, project.root, checkpoints);
  const items = checkpoints.map((checkpoint, i): TimelineItem => {
    const shots = deps.shots.state(projectId, checkpoint.id);
    const list = [...(files[i]?.values() ?? [])].sort(
      (a, b) => b.lastAt - a.lastAt || (a.rel < b.rel ? -1 : a.rel > b.rel ? 1 : 0),
    );
    const step = steps[i];
    return {
      checkpoint,
      ...(step === undefined ? {} : { step }),
      shots: shots.state,
      ...(shots.state === 'done' && shots.items.some((s) => s.name === THUMB) ? { thumb: THUMB } : {}),
      files: list.slice(0, TIMELINE_FILES_MAX).map((f) => redactClip(withoutControls(f.rel), 1024)),
      filesTotal: list.length,
    };
  });
  return { items };
}
