// Findings, the scorecard, task drafts and the outbound switches (docs/18 §4, decision 0025). A
// finding is dismissed with a reason and opened again; its task text is drafted here and only marked
// sent when the person copied it or wrote it to a prompt box: nothing is sent from the engine. Every
// route needs the token like every route; a project without a map answers `409 map-not-ready`.
import {
  CommonQuery,
  DismissBody,
  FindingsQuery,
  type Scorecard,
  SentBody,
  SettingsPatch,
  TaskDraftBody,
} from '@seyir/core';
import type { Context, Hono } from 'hono';
import type { ChangeRefusal, FindingChange, FindingsService } from '../findings/service.ts';
import type { MapService } from '../map/service.ts';
import type { Store } from '../store/store.ts';
import { body, langOf, problem, query } from './http.ts';
import { MAP_NOT_READY } from './map.ts';

export interface FindingRoutesDeps {
  store: Store;
  maps: Pick<MapService, 'current'>;
  findings: FindingsService;
}

/** Bytes a findings request body may have. */
const BODY_BYTES = 4096;

function refused(c: Context, why: ChangeRefusal): Response {
  switch (why) {
    case 'not-found':
      return problem(c, 'not-found', 'finding');
    case 'ambiguous':
      // The same id in two projects (a project-wide one): `?project=` says which.
      return problem(c, 'invalid-request', 'project');
    default:
      return problem(c, 'conflict', why);
  }
}

const answer = (c: Context, change: FindingChange): Response =>
  change.ok ? c.json(change.finding) : refused(c, change.why);

export function mountFindings(app: Hono, deps: FindingRoutesDeps): void {
  const { store, maps, findings } = deps;

  /** 404 for an unknown project, 409 while it has no map; undefined when the route may answer. */
  const ready = (c: Context, projectId: string): Response | undefined => {
    if (!store.getProject(projectId)) return problem(c, 'not-found');
    if (!maps.current(projectId)) return problem(c, 'conflict', MAP_NOT_READY);
    return undefined;
  };

  app.get('/api/v1/projects/:id/findings', async (c) => {
    const q = query(c, FindingsQuery);
    if (!q.ok) return q.response;
    const projectId = c.req.param('id');
    const stop = ready(c, projectId);
    if (stop) return stop;
    await findings.ensure(projectId);
    return c.json(findings.list(projectId, q.data));
  });

  app.post('/api/v1/findings/:id/dismiss', async (c) => {
    const req = await body(c, DismissBody, BODY_BYTES);
    if (!req.ok) return req.response;
    return answer(c, findings.dismiss(c.req.param('id'), req.data.reason, c.req.query('project')));
  });

  app.post('/api/v1/findings/:id/reopen', (c) => answer(c, findings.reopen(c.req.param('id'), c.req.query('project'))));

  app.post('/api/v1/projects/:id/findings/sent', async (c) => {
    const req = await body(c, SentBody, BODY_BYTES);
    if (!req.ok) return req.response;
    const projectId = c.req.param('id');
    const stop = ready(c, projectId);
    if (stop) return stop;
    const sent = findings.markSent(projectId, req.data.ids);
    return sent.ok ? c.json({ items: sent.items }) : problem(c, 'not-found', 'finding');
  });

  app.get('/api/v1/projects/:id/scorecard', async (c) => {
    const q = query(c, CommonQuery);
    if (!q.ok) return q.response;
    const projectId = c.req.param('id');
    const stop = ready(c, projectId);
    if (stop) return stop;
    const card: Scorecard | undefined = await findings.scorecard(projectId);
    return card ? c.json(card) : problem(c, 'unavailable', 'scorecard');
  });

  app.post('/api/v1/projects/:id/tasks/draft', async (c) => {
    const req = await body(c, TaskDraftBody, BODY_BYTES);
    if (!req.ok) return req.response;
    const projectId = c.req.param('id');
    const stop = ready(c, projectId);
    if (stop) return stop;
    const drafted = findings.draft(projectId, req.data.ids, req.data.lang ?? langOf(c));
    return drafted.ok ? c.json(drafted.draft) : problem(c, 'not-found', 'finding');
  });

  app.get('/api/v1/settings', (c) => {
    const q = query(c, CommonQuery);
    if (!q.ok) return q.response;
    return c.json(findings.settings());
  });

  app.patch('/api/v1/settings', async (c) => {
    const req = await body(c, SettingsPatch, BODY_BYTES);
    if (!req.ok) return req.response;
    return c.json(findings.patchSettings(req.data));
  });
}
