// Alerts and the demo (docs/18 §3, docs/17 §6). Open alerts per project and dismissing one; the
// demo route plays the recorded flow into this engine. All need the token like every route.
import { type AlertList, DemoRequest, type DemoStarted } from '@seyir/core';
import type { Hono } from 'hono';
import type { AlertCenter } from '../alerts/center.ts';
import type { Store } from '../store/store.ts';
import { body, problem } from './http.ts';

export const DEMO_PATH = '/api/v1/demo';

export interface AlertRoutesDeps {
  store: Store;
  alerts: AlertCenter;
}

export function mountAlerts(app: Hono, deps: AlertRoutesDeps): void {
  app.get('/api/v1/projects/:id/alerts', (c) => {
    const projectId = c.req.param('id');
    if (!deps.store.getProject(projectId)) return problem(c, 'not-found');
    const res: AlertList = { items: deps.alerts.open(projectId) };
    return c.json(res);
  });

  app.post('/api/v1/alerts/:id/dismiss', (c) => {
    const alert = deps.alerts.dismiss(c.req.param('id'));
    return alert ? c.json(alert) : problem(c, 'not-found');
  });
}

export interface DemoDeps {
  /** Starts the recorded demo; undefined when it cannot be played. */
  start: () => Promise<DemoStarted | undefined>;
}

export function mountDemo(app: Hono, deps: DemoDeps): void {
  app.post(DEMO_PATH, async (c) => {
    const req = await body(c, DemoRequest, 1024);
    if (!req.ok) return req.response;
    const started = await deps.start();
    return started ? c.json(started, 201) : problem(c, 'unavailable', 'demo');
  });
}
