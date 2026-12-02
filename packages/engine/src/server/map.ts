// Map routes (docs/18 §4): the summary the layer boxes are drawn from, pages of items, one item
// with its edges, lens views, impact, a new scan, a file's lines, the heat and trail map, and what a
// session changed. Everything comes from the map service; only the file and diff routes read the
// disk, and only files of the map, filtered for secrets.
import {
  CommonQuery,
  DiffQuery,
  FileQuery,
  type Finding,
  HeatQuery,
  ImpactQuery,
  LENS_IDS,
  type LensId,
  type MapNode,
  MapNodesQuery,
  type ScanAccepted,
} from '@seyir/core';
import type { Hono } from 'hono';
import type { DiffService } from '../map/diff.ts';
import type { HeatService } from '../map/heat.ts';
import { cleanRel, type MapService } from '../map/service.ts';
import type { Store } from '../store/store.ts';
import { problem, query } from './http.ts';

export interface MapRoutesDeps {
  store: Store;
  maps: MapService;
  /** Live heat and session trails; left out, there is no heat route. */
  heat?: HeatService;
  /** What sessions changed; left out, there is no diff route. */
  diffs?: DiffService;
  /** The open findings of an item (decision 0025); left out, an item has none to show. */
  findings?: { forNode(projectId: string, node: MapNode): Finding[] | undefined };
}

const isLens = (v: string): v is LensId => (LENS_IDS as readonly string[]).includes(v);

/** Map routes answer `409 map-not-ready` while a known project has no map yet. */
export const MAP_NOT_READY = 'map-not-ready';
/** A scan asked for a folder the root guard refuses (decision 0022): `409 root-refused`. */
export const ROOT_REFUSED = 'root-refused';

export function mountMap(app: Hono, deps: MapRoutesDeps): void {
  const { store, maps } = deps;

  app.get('/api/v1/projects/:id/map', (c) => {
    const q = query(c, CommonQuery);
    if (!q.ok) return q.response;
    const summary = maps.summary(c.req.param('id'));
    return summary ? c.json(summary) : problem(c, 'not-found');
  });

  app.get('/api/v1/projects/:id/map/nodes', (c) => {
    const q = query(c, MapNodesQuery);
    if (!q.ok) return q.response;
    const projectId = c.req.param('id');
    if (!store.getProject(projectId)) return problem(c, 'not-found');
    const { layer, kind, q: text, offset, limit } = q.data;
    const page = maps.nodes(projectId, {
      offset,
      limit,
      ...(layer === undefined ? {} : { layer }),
      ...(kind === undefined ? {} : { kind }),
      ...(text === undefined || text === '' ? {} : { q: text }),
    });
    return page ? c.json(page) : problem(c, 'conflict', MAP_NOT_READY);
  });

  app.get('/api/v1/projects/:id/map/nodes/:nodeId', (c) => {
    const q = query(c, CommonQuery);
    if (!q.ok) return q.response;
    const projectId = c.req.param('id');
    if (!store.getProject(projectId)) return problem(c, 'not-found');
    if (!maps.current(projectId)) return problem(c, 'conflict', MAP_NOT_READY);
    const detail = maps.node(projectId, c.req.param('nodeId'));
    if (!detail) return problem(c, 'not-found', 'node');
    const heat = deps.heat?.nodeHeat(projectId, detail.node.id);
    const findings = deps.findings?.forNode(projectId, detail.node);
    return c.json({ ...detail, ...(heat ? { heat } : {}), ...(findings ? { findings } : {}) });
  });

  app.get('/api/v1/projects/:id/map/lens/:lens', (c) => {
    const q = query(c, CommonQuery);
    if (!q.ok) return q.response;
    const projectId = c.req.param('id');
    if (!store.getProject(projectId)) return problem(c, 'not-found');
    const id = c.req.param('lens');
    if (!isLens(id)) return problem(c, 'not-found', 'lens');
    const view = maps.lens(projectId, id);
    return view ? c.json(view) : problem(c, 'conflict', MAP_NOT_READY);
  });

  app.get('/api/v1/projects/:id/map/impact', (c) => {
    const q = query(c, ImpactQuery);
    if (!q.ok) return q.response;
    const projectId = c.req.param('id');
    if (!store.getProject(projectId)) return problem(c, 'not-found');
    const rel = cleanRel(q.data.path);
    if (rel === undefined) return problem(c, 'outside-project', 'path');
    const map = maps.current(projectId);
    if (!map) return problem(c, 'conflict', MAP_NOT_READY);
    if (!map.nodes.some((n) => n.kind === 'file' && n.path === rel)) return problem(c, 'not-found', 'path');
    const impact = maps.impact(projectId, rel);
    return impact ? c.json(impact) : problem(c, 'not-found', 'path');
  });

  app.post('/api/v1/projects/:id/scan', (c) => {
    const projectId = c.req.param('id');
    const started = maps.scan(projectId);
    if (started === undefined) return problem(c, 'not-found');
    if (started === 'refused') return problem(c, 'conflict', ROOT_REFUSED);
    const body: ScanAccepted = { projectId, scanning: true };
    return c.json(body, 202);
  });

  app.get('/api/v1/projects/:id/file', async (c) => {
    const q = query(c, FileQuery);
    if (!q.ok) return q.response;
    const projectId = c.req.param('id');
    if (!store.getProject(projectId)) return problem(c, 'not-found');
    if (!maps.current(projectId)) return problem(c, 'conflict', MAP_NOT_READY);
    const { path, from, to } = q.data;
    const slice = await maps.file(projectId, path, from, to);
    if (!slice) return problem(c, 'not-found');
    if (!('refused' in slice)) return c.json(slice);
    if (slice.refused === 'not-found') return problem(c, 'not-found', 'path');
    return problem(c, slice.refused, slice.reason);
  });

  const { heat, diffs } = deps;
  if (heat) {
    // The heat now, or with `session=` where that session went (its trail map).
    app.get('/api/v1/projects/:id/map/heat', (c) => {
      const q = query(c, HeatQuery);
      if (!q.ok) return q.response;
      const projectId = c.req.param('id');
      if (!store.getProject(projectId)) return problem(c, 'not-found');
      if (!maps.target(projectId)?.locator) return problem(c, 'conflict', MAP_NOT_READY);
      const { session } = q.data;
      if (session === undefined) return c.json(heat.snapshot(projectId));
      const trail = heat.trail(projectId, session);
      return trail ? c.json(trail) : problem(c, 'not-found', 'session');
    });
  }

  if (diffs) {
    // What the session's writes changed, from the last commit to the disk now. Two checkpoints have
    // their own route (`/checkpoints/:from/diff/:to`): this one refuses `from=&to=` by name (`422`,
    // `detail: from`).
    app.get('/api/v1/projects/:id/diff', async (c) => {
      const q = query(c, DiffQuery);
      if (!q.ok) return q.response;
      const projectId = c.req.param('id');
      if (!store.getProject(projectId)) return problem(c, 'not-found');
      const diff = await diffs.session(projectId, q.data.session, q.data.path);
      if (!('miss' in diff)) return c.json(diff);
      switch (diff.miss) {
        case 'map':
          return problem(c, 'conflict', MAP_NOT_READY);
        case 'session':
          return problem(c, 'not-found', 'session');
        case 'path-outside':
          return problem(c, 'outside-project', 'path');
        case 'path-unknown':
          return problem(c, 'not-found', 'path');
      }
    });
  }
}
