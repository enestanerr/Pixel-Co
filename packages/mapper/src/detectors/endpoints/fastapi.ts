// D-01 FastAPI (docs/10 §6.2): route decorators on an app or an `APIRouter` (`@app.get`,
// `@router.post`, `@router.api_route(methods=[…])`), `add_api_route`, the router's own
// `prefix=`, `include_router(…, prefix=…)` and `mount(…)` in any file, and the `Depends(…)` and
// `Security(…)` names of the route, its router and the mounts above it. A router that reaches no
// app keeps the path it has and is unsure.

import { endpointIssues, traceFinding } from '../../security/endpoints.ts';
import type { Detector } from '../detector.ts';
import { joinEndpoints } from './graph.ts';
import { type PyFramework, readPython } from './python.ts';
import { hasStack, importsOther, scanFinding, sourceFiles } from './shape.ts';

const FASTAPI: PyFramework = {
  fw: 'fastapi',
  module: 'fastapi',
  ctors: { FastAPI: 'app', APIRouter: 'router' },
  prefixKw: 'prefix',
  methods: {
    get: 'GET',
    post: 'POST',
    put: 'PUT',
    delete: 'DELETE',
    patch: 'PATCH',
    options: 'OPTIONS',
    head: 'HEAD',
    trace: 'TRACE',
    api_route: null,
  },
  routeCall: 'add_api_route',
  mounts: { include_router: 'include', mount: 'mount' },
  depends: true,
};

/** FastAPI builds on Starlette; a file importing it is still FastAPI's. */
const MINE = ['fastapi', 'starlette'];

export const fastapiDetector: Detector = {
  id: 'D-01',
  title: 'FastAPI',
  applies: (ctx) => hasStack(ctx, 'fastapi'),
  files: (ctx) => sourceFiles(ctx, ['python']),
  detect(file) {
    const scan = readPython(file, FASTAPI);
    return [...(scan ? [scanFinding(file.rel, scan)] : []), ...traceFinding(file)];
  },
  finalize(all, ctx) {
    const joined = joinEndpoints(all, ctx, {
      // FastAPI joins by plain concatenation: `prefix='/users'` and `'/'` answer `/users/`.
      join: (prefix, path) => prefix + path,
      params: 'brace',
      deps: true,
      // A route on a router this scan cannot follow: written, unsure, when nothing says it is another framework's.
      loose: (route, scan) =>
        scan.fw.includes('fastapi') ||
        (!importsOther(scan, MINE) && !hasStack(ctx, 'flask') && route.paths.every((p) => p.startsWith('/'))),
      guess: () => 'fastapi',
    });
    return [...joined.findings, ...endpointIssues(all, joined.rows, 'fastapi')];
  },
};
