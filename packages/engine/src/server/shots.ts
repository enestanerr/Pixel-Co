// The checkpoint button, the shots and the visual timeline (docs/18 §6, decision 0030 items 12, 13, 15
// and 17). `POST …/checkpoints` keeps a checkpoint by the person and answers at once; its shots come in
// the background. A shot is served only by a name of `SHOT_NAME` that the checkpoint lists, from a
// plain file inside its folder, as `image/png` that is never sniffed. Every route needs the token.
import fs from 'node:fs';
import {
  brand,
  CHECKPOINT_LABEL_MAX,
  CheckpointBody,
  type CheckpointShots,
  CommonQuery,
  type Lang,
  redactClip,
  type SetupNote,
  type Timeline,
  t,
  withoutControls,
} from '@seyir/core';
import type { Context, Hono } from 'hono';
import type { ShotsBook, ShotsNote } from '../preview/shots.ts';
import type { Store } from '../store/store.ts';
import type { CheckpointBook } from '../tasks/checkpoints.ts';
import { body, langOf, problem, query } from './http.ts';

export interface ShotRoutesDeps {
  store: Pick<Store, 'getProject' | 'checkpoints'>;
  checkpoints: Pick<CheckpointBook, 'add'>;
  shots: Pick<ShotsBook, 'state' | 'file'>;
  timeline: (projectId: string) => Timeline | undefined;
  /** The engine's language, for the default label it words itself; the request's comes after. */
  lang?: () => Lang | undefined;
}

const BODY_BYTES = 4096;

/** A reason in the caller's language. */
export function renderShotsNote(lang: Lang, n: ShotsNote): SetupNote {
  const text = t(lang, n.key, { app: brand.name, ...n.params });
  return { key: n.key, ...(n.params ? { params: n.params } : {}), text };
}

export function mountShots(app: Hono, deps: ShotRoutesDeps): void {
  const { store, checkpoints, shots } = deps;

  const known = (c: Context, projectId: string): Response | undefined =>
    store.getProject(projectId) ? undefined : problem(c, 'not-found');

  /** 404 unless the checkpoint is one of this project's. */
  const ownCheckpoint = (c: Context, projectId: string, checkpointId: string): Response | undefined =>
    known(c, projectId) ??
    (store.checkpoints(projectId).some((cp) => cp.id === checkpointId) ? undefined : problem(c, 'not-found'));

  app.post('/api/v1/projects/:id/checkpoints', async (c) => {
    const req = await body(c, CheckpointBody, BODY_BYTES);
    if (!req.ok) return req.response;
    const projectId = c.req.param('id');
    const stop = known(c, projectId);
    if (stop) return stop;
    // Kept by the store as it is: filtered for secrets here, as the agent's tool does.
    const given =
      req.data.label === undefined ? '' : redactClip(withoutControls(req.data.label).trim(), CHECKPOINT_LABEL_MAX);
    const label = given === '' ? t(deps.lang?.() ?? langOf(c), 'shots.label.person') : given;
    return c.json(checkpoints.add(projectId, label, 'person'), 201);
  });

  app.get('/api/v1/projects/:id/checkpoints/:cid/shots', (c) => {
    const q = query(c, CommonQuery);
    if (!q.ok) return q.response;
    const projectId = c.req.param('id');
    const checkpointId = c.req.param('cid');
    const stop = ownCheckpoint(c, projectId, checkpointId);
    if (stop) return stop;
    const s = shots.state(projectId, checkpointId);
    const lang = q.data.lang ?? langOf(c);
    const answer: CheckpointShots = {
      checkpointId,
      state: s.state,
      items: s.items,
      ...(s.note ? { note: renderShotsNote(lang, s.note) } : {}),
    };
    return c.json(answer);
  });

  app.get('/api/v1/projects/:id/checkpoints/:cid/shots/:name', (c) => {
    const projectId = c.req.param('id');
    const checkpointId = c.req.param('cid');
    const stop = ownCheckpoint(c, projectId, checkpointId);
    if (stop) return stop;
    const file = shots.file(projectId, checkpointId, c.req.param('name'));
    if (file === undefined) return problem(c, 'not-found');
    let bytes: Uint8Array<ArrayBuffer>;
    try {
      bytes = new Uint8Array(fs.readFileSync(file));
    } catch {
      return problem(c, 'not-found');
    }
    return new Response(bytes, {
      status: 200,
      headers: {
        'content-type': 'image/png',
        'x-content-type-options': 'nosniff',
        'cache-control': 'no-store',
        'content-length': String(bytes.byteLength),
      },
    });
  });

  app.get('/api/v1/projects/:id/preview/timeline', (c) => {
    const q = query(c, CommonQuery);
    if (!q.ok) return q.response;
    const projectId = c.req.param('id');
    const stop = known(c, projectId);
    if (stop) return stop;
    const answer = deps.timeline(projectId);
    return answer ? c.json(answer) : problem(c, 'not-found');
  });
}
