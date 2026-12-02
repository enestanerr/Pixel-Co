// `GET /api/v1/health` (docs/18 §3, docs/04 §11): the engine's version and uptime, the newest
// event per channel, the queue, the store size, the format guard and the agent versions its
// data reported. Behind the token like every API route; never cached.
import type { Clock, Health } from '@seyir/core';
import type { Hono } from 'hono';
import type { FormatGuard } from '../health/guard.ts';

export const HEALTH_PATH = '/api/v1/health';

export interface HealthDeps {
  version: string;
  startedAt: number;
  clock: Clock;
  guard: FormatGuard;
  queue: () => number;
  dropped: () => number;
  storeBytes: () => number;
}

export function healthOf(deps: HealthDeps): Health {
  return {
    version: deps.version,
    startedAt: deps.startedAt,
    uptimeMs: Math.max(0, deps.clock.now() - deps.startedAt),
    lastEventAt: deps.guard.lastEventAt(),
    queue: deps.queue(),
    dropped: deps.dropped(),
    storeBytes: deps.storeBytes(),
    format: deps.guard.report(),
    agents: deps.guard.agents(),
  };
}

export function mountHealth(app: Hono, deps: HealthDeps): void {
  app.get(HEALTH_PATH, (c) => {
    c.header('cache-control', 'no-store');
    return c.json(healthOf(deps));
  });
}
