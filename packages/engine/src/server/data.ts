// `POST /api/v1/data/export` (docs/18, docs/20 §5, decision 0034): what was recorded, every project's
// or one project's, as a file to save where the person chooses; the engine writes nothing. It needs
// the token as every route does. Deleting has no route: it runs from the command line with the engine
// stopped (runtime/data.ts). The file is written a page at a time so a large store does not hold the
// engine's other requests up.
import { brand, DATA_EXPORT_PATH, DATA_FILE_NAME, DataExportRequest } from '@seyir/core';
import type { Hono } from 'hono';
import { exportFileName, exportStream } from '../runtime/data.ts';
import type { Store } from '../store/store.ts';
import { body, problem } from './http.ts';

export interface DataRoutesDeps {
  store: Store;
  now: () => number;
  version: string;
}

const BODY_BYTES = 1024;

export function mountData(app: Hono, deps: DataRoutesDeps): void {
  app.post(DATA_EXPORT_PATH, async (c) => {
    const req = await body(c, DataExportRequest, BODY_BYTES);
    if (!req.ok) return req.response;
    const now = deps.now();
    const made = exportStream(deps.store, {
      ...(req.data.project === undefined ? {} : { projectId: req.data.project }),
      now,
      version: deps.version,
    });
    if (!made) return problem(c, 'not-found');
    const fileName = exportFileName(now, made.project);
    const name = DATA_FILE_NAME.test(fileName) ? fileName : `${brand.cli}-data.json`;
    // Streamed a page at a time (G7): the length is not known until the last page is written.
    const chunks = made.chunks;
    const encoder = new TextEncoder();
    const stream = new ReadableStream<Uint8Array>({
      async pull(ctl) {
        try {
          const next = await chunks.next();
          if (next.done) ctl.close();
          else ctl.enqueue(encoder.encode(next.value));
        } catch (err) {
          ctl.error(err);
        }
      },
      async cancel() {
        await chunks.return(undefined);
      },
    });
    return new Response(stream, {
      status: 200,
      headers: {
        'content-type': 'application/json; charset=utf-8',
        'content-disposition': `attachment; filename="${name}"`,
        'x-content-type-options': 'nosniff',
        'cache-control': 'no-store',
      },
    });
  });
}
