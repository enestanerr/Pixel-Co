// Engine control (decision 0009): `seyir stop` asks the engine to stop, `seyir import` asks it to
// read session logs itself, so the live session state and the database stay one. Both need the
// token like every route; neither is called by the engine on its own.
import { type EngineStopping, ImportRequest, type ImportResult } from '@seyir/core';
import type { Hono } from 'hono';
import { body, problem } from './http.ts';

export const ENGINE_STOP_PATH = '/api/v1/engine/stop';
export const IMPORT_PATH = '/api/v1/import';

export interface ControlDeps {
  /** Begins a graceful stop after this answer has gone out. */
  stop: () => void;
  /** Runs one import; undefined while another import is running. */
  importNow: (dir: string | undefined) => Promise<ImportResult | undefined>;
}

export function mountControl(app: Hono, deps: ControlDeps): void {
  app.post(ENGINE_STOP_PATH, (c) => {
    deps.stop();
    const res: EngineStopping = { stopping: true };
    return c.json(res, 202);
  });

  app.post(IMPORT_PATH, async (c) => {
    const req = await body(c, ImportRequest, 8192);
    if (!req.ok) return req.response;
    const result = await deps.importNow(req.data.dir);
    return result ? c.json(result) : problem(c, 'conflict', 'import');
  });
}
