// D-04 Express, Hono and Fastify (docs/10 §6.2): `app.get('/x', h)` and the other method calls on
// an app, a router or a plugin's instance, `router.route('/x').get(h)`, `app.use('/prefix', router)`
// with the router imported from another file, Fastify `register(plugin, { prefix })` and
// `route({ method, url, handler })`, Hono `app.route('/x', sub)` and `basePath`. A router or plugin
// that reaches no app keeps the path it has and is unsure.

import { endpointIssues, traceFinding } from '../../security/endpoints.ts';
import type { Detector } from '../detector.ts';
import { joinEndpoints } from './graph.ts';
import { readScript } from './script.ts';
import { hasStack, importsOther, joinUrl, scanFinding, sourceFiles } from './shape.ts';

const MINE = ['express', 'hono', 'fastify'];

export const expressDetector: Detector = {
  id: 'D-04',
  title: 'Express, Hono, Fastify',
  applies: (ctx) => hasStack(ctx, ...MINE),
  files: (ctx) => sourceFiles(ctx, ['javascript', 'typescript']),
  detect(file) {
    const scan = readScript(file);
    return [...(scan ? [scanFinding(file.rel, scan)] : []), ...traceFinding(file)];
  },
  finalize(all, ctx) {
    const joined = joinEndpoints(all, ctx, {
      join: joinUrl,
      params: 'colon',
      // A route on something this scan cannot follow: written, unsure, when the file uses one of the
      // three, or when it is on a function's first parameter that looks like an instance.
      loose: (route, scan, obj) => {
        if (importsOther(scan, MINE)) return false;
        if (scan.fw.length > 0) return true;
        return obj?.kind === 'plugin' && (obj.typed === true || (route.inline === true && (route.arity ?? 0) >= 1));
      },
      guess: (scan) => scan.fw.find((f) => MINE.includes(f)) ?? MINE.find((n) => hasStack(ctx, n)) ?? 'express',
    });
    return [...joined.findings, ...endpointIssues(all, joined.rows, 'express')];
  },
};
