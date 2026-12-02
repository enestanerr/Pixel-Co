// The preview's journey (decision 0045, docs/18 §6): the frames the engine took at each turn's end and
// the screenshots the project's tests and agent left. A frame is served only by an id its project's
// index lists; a project's screenshot only through the guard every project file goes through, read
// once through the handle that was checked, as the image its first bytes say, never sniffed. A
// project's list of screenshots is walked at most once per 30 s. Every route needs the token.
import { promises as fs } from 'node:fs';
import { type Clock, CommonQuery, type Journey, type JourneyImageType, JourneyShotQuery } from '@seyir/core';
import type { Context, Hono } from 'hono';
import type { MapService } from '../map/service.ts';
import type { JourneyBook } from '../preview/journey.ts';
import { ProjectShotsCache, readProjectShot } from '../preview/project-shots.ts';
import type { Store } from '../store/store.ts';
import { problem, query } from './http.ts';

export interface JourneyRoutesDeps {
  store: Pick<Store, 'getProject'>;
  maps: Pick<MapService, 'target'>;
  journey: Pick<JourneyBook, 'frames' | 'file' | 'taking'>;
  /** For how long a project's list of screenshots is kept. */
  clock: Clock;
}

const MIME: Readonly<Record<JourneyImageType, string>> = { png: 'image/png', jpeg: 'image/jpeg', webp: 'image/webp' };

function image(bytes: Uint8Array<ArrayBuffer>, type: JourneyImageType): Response {
  return new Response(bytes, {
    status: 200,
    headers: {
      'content-type': MIME[type],
      'x-content-type-options': 'nosniff',
      'cache-control': 'no-store',
      'content-length': String(bytes.byteLength),
    },
  });
}

/** A frame's bytes, read without holding the event loop. */
async function readFrame(file: string): Promise<Uint8Array<ArrayBuffer> | undefined> {
  try {
    return new Uint8Array(await fs.readFile(file));
  } catch {
    return undefined;
  }
}

export function mountJourney(app: Hono, deps: JourneyRoutesDeps): void {
  const { store, maps, journey } = deps;
  const shots = new ProjectShotsCache(deps.clock);
  const known = (c: Context, projectId: string): Response | undefined =>
    store.getProject(projectId) ? undefined : problem(c, 'not-found');

  app.get('/api/v1/projects/:id/journey', async (c) => {
    const q = query(c, CommonQuery);
    if (!q.ok) return q.response;
    const projectId = c.req.param('id');
    const stop = known(c, projectId);
    if (stop) return stop;
    const target = maps.target(projectId);
    const found = target ? await shots.find(projectId, target.root, target.excluded) : { shots: [] };
    const answer: Journey = {
      projectId,
      taking: journey.taking(projectId),
      frames: journey.frames(projectId),
      shots: found.shots,
      ...('truncated' in found && found.truncated ? { shotsTruncated: true as const } : {}),
    };
    c.header('cache-control', 'no-store');
    return c.json(answer);
  });

  app.get('/api/v1/projects/:id/journey/frames/:frame', async (c) => {
    const projectId = c.req.param('id');
    const stop = known(c, projectId);
    if (stop) return stop;
    const file = journey.file(projectId, c.req.param('frame'));
    const bytes = file === undefined ? undefined : await readFrame(file);
    return bytes ? image(bytes, 'png') : problem(c, 'not-found');
  });

  app.get('/api/v1/projects/:id/journey/shot', async (c) => {
    const q = query(c, JourneyShotQuery);
    if (!q.ok) return q.response;
    const projectId = c.req.param('id');
    const stop = known(c, projectId);
    if (stop) return stop;
    const target = maps.target(projectId);
    if (!target) return problem(c, 'not-found');
    const shot = await readProjectShot(target.root, q.data.path, target.excluded);
    if ('refused' in shot) return problem(c, shot.refused, shot.reason);
    return image(new Uint8Array(shot.bytes), shot.type);
  });
}
