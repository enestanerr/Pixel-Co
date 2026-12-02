// D-02 Flask (docs/10 §6.2): `@app.route(…, methods=[…])`, `@bp.get(…)` and the other method
// decorators, `add_url_rule`, a blueprint's own `url_prefix=` and `register_blueprint(bp,
// url_prefix=…)` in any file, including a blueprint registered on another blueprint and an app
// handed to `init_app(app)`. A blueprint that reaches no app keeps the path it has and is unsure.

import { endpointIssues, traceFinding } from '../../security/endpoints.ts';
import type { Detector } from '../detector.ts';
import { joinEndpoints } from './graph.ts';
import { type PyFramework, readPython } from './python.ts';
import { flaskJoin, hasStack, importsOther, scanFinding, sourceFiles } from './shape.ts';

const FLASK: PyFramework = {
  fw: 'flask',
  module: 'flask',
  ctors: { Flask: 'app', Blueprint: 'router' },
  prefixKw: 'url_prefix',
  methods: { get: 'GET', post: 'POST', put: 'PUT', delete: 'DELETE', patch: 'PATCH', route: null },
  routeCall: 'add_url_rule',
  mounts: { register_blueprint: 'blueprint' },
  depends: false,
};

const MINE = ['flask'];

export const flaskDetector: Detector = {
  id: 'D-02',
  title: 'Flask',
  applies: (ctx) => hasStack(ctx, 'flask'),
  files: (ctx) => sourceFiles(ctx, ['python']),
  detect(file) {
    const scan = readPython(file, FLASK);
    return [...(scan ? [scanFinding(file.rel, scan)] : []), ...traceFinding(file)];
  },
  finalize(all, ctx) {
    const joined = joinEndpoints(all, ctx, {
      join: flaskJoin,
      params: 'angle',
      loose: (route, scan) =>
        scan.fw.includes('flask') ||
        (!importsOther(scan, MINE) && !hasStack(ctx, 'fastapi') && route.paths.every((p) => p.startsWith('/'))),
      guess: () => 'flask',
    });
    return [...joined.findings, ...endpointIssues(all, joined.rows, 'flask')];
  },
};
