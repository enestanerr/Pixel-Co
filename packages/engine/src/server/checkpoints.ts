// A checkpoint with what it carries, and the difference between two (docs/18 §6, decision 0031 items 12
// and 15). `GET …/checkpoints/:cid` gives the checkpoint with its git reference, scorecard, map summary
// and usage; `GET …/checkpoints/:from/diff/:to` the files that differ between two references and a
// ready request for going back (Seyir runs nothing), or with `?path=` that one file. Every route needs
// the token; an id that is no checkpoint id is `422`, an unknown project or checkpoint `404`.
import { CheckpointDiffQuery, CommonQuery } from '@seyir/core';
import type { Context, Hono } from 'hono';
import type { CheckpointDiffMiss, CheckpointDiffs } from '../map/checkpoint-diff.ts';
import type { Store } from '../store/store.ts';
import type { CheckpointBook } from '../tasks/checkpoints.ts';
import { langOf, problem, query } from './http.ts';

export interface CheckpointRoutesDeps {
  store: Pick<Store, 'getProject'>;
  checkpoints: Pick<CheckpointBook, 'detail'>;
  diffs: Pick<CheckpointDiffs, 'diff' | 'file'>;
}

/** A checkpoint id as the engine makes them (a ULID; the tests' ids too), and nothing else. */
const CHECKPOINT_ID = /^[A-Za-z0-9][A-Za-z0-9_-]{0,199}$/;

const DiffQuery = CommonQuery.extend(CheckpointDiffQuery.shape);

function missed(c: Context, m: CheckpointDiffMiss): Response {
  switch (m.miss) {
    case 'path-outside':
      return problem(c, 'outside-project', 'path');
    case 'path-unknown':
      return problem(c, 'not-found', 'path');
    case 'no-git':
      return problem(c, 'conflict', m.reason);
    default:
      return problem(c, 'not-found');
  }
}

export function mountCheckpoints(app: Hono, deps: CheckpointRoutesDeps): void {
  const { store, checkpoints, diffs } = deps;

  /** 422 for an id that is none, 404 for an unknown project. */
  const checked = (c: Context, projectId: string, ...ids: string[]): Response | undefined => {
    const bad = ids.filter((id) => !CHECKPOINT_ID.test(id));
    if (bad.length > 0) return problem(c, 'invalid-request', 'checkpoint');
    return store.getProject(projectId) ? undefined : problem(c, 'not-found');
  };

  app.get('/api/v1/projects/:id/checkpoints/:cid', (c) => {
    const q = query(c, CommonQuery);
    if (!q.ok) return q.response;
    const projectId = c.req.param('id');
    const checkpointId = c.req.param('cid');
    const stop = checked(c, projectId, checkpointId);
    if (stop) return stop;
    const detail = checkpoints.detail(projectId, checkpointId);
    return detail ? c.json(detail) : problem(c, 'not-found');
  });

  app.get('/api/v1/projects/:id/checkpoints/:from/diff/:to', async (c) => {
    const q = query(c, DiffQuery);
    if (!q.ok) return q.response;
    const projectId = c.req.param('id');
    const from = c.req.param('from');
    const to = c.req.param('to');
    const stop = checked(c, projectId, from, to);
    if (stop) return stop;
    if (q.data.path !== undefined) {
      const file = await diffs.file(projectId, from, to, q.data.path);
      return 'miss' in file ? missed(c, file) : c.json(file);
    }
    const answer = await diffs.diff(projectId, from, to, q.data.lang ?? langOf(c));
    return 'miss' in answer ? missed(c, answer) : c.json(answer);
  });
}
