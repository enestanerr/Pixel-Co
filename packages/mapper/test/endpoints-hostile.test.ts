// group: BRM-DEDEKTOR
// The endpoint detectors against hostile files (docs/10 §6.2, shared rule on scanned code): tens of
// thousands of routes in one file, a megabyte on one line, mount chains, cycles and fan-outs between
// files, deep nesting, `export *` loops and lattices, Django include cycles and lattices. Each reader
// and each `finalize` must finish in bounded time and keep a bounded amount of data; expected counts
// follow from the caps in `shape.ts`, `graph.ts` and `django.ts`, and from the files as written.
import type { Stack } from '@seyir/core';
import { describe, expect, it } from 'vitest';
import type { Detector, Finding, ScanContext } from '../src/detectors/detector.ts';
import { djangoDetector } from '../src/detectors/endpoints/django.ts';
import { expressDetector } from '../src/detectors/endpoints/express.ts';
import { fastapiDetector } from '../src/detectors/endpoints/fastapi.ts';
import { flaskDetector } from '../src/detectors/endpoints/flask.ts';
import { nestDetector } from '../src/detectors/endpoints/nest.ts';
import { nextDetector } from '../src/detectors/endpoints/next.ts';
import { withTree } from '../src/grammar/parsers.ts';
import { grammarOf, languageOf } from '../src/scan/languages.ts';

const stack = (name: string): Stack => ({ kind: 'framework', name, path: '', evidence: [] });

/** Runs one detector over `files` as a scan would: `detect` per file, then `finalize`. */
async function run(
  d: Detector,
  files: Record<string, string>,
  stacks: Stack[],
): Promise<{ found: Finding[]; detectMs: number; finalizeMs: number }> {
  const ctx: ScanContext = {
    files: Object.keys(files).map((rel) => ({ rel, lang: languageOf(rel) })),
    stacks,
    packageManagers: {},
    projectDirs: [''],
  };
  const all: Finding[] = [];
  let detectMs = 0;
  for (const [rel, text] of Object.entries(files)) {
    const lang = languageOf(rel);
    const g = grammarOf(rel, lang);
    if (!g || !d.files(ctx).includes(rel)) continue;
    const parsed = await withTree(g, text, (root) => {
      const t0 = performance.now();
      const out = d.detect({ rel, lang, text, root }, ctx);
      detectMs += performance.now() - t0;
      return out;
    });
    all.push(...(parsed?.value ?? []));
  }
  const t1 = performance.now();
  const found = d.finalize ? d.finalize(all, ctx) : all;
  return { found, detectMs, finalizeMs: performance.now() - t1 };
}

const endpointsOf = (found: Finding[]) =>
  found.flatMap((f) => (f.type === 'node' && f.node.kind === 'endpoint' ? [f.node] : []));

/** Each endpoint as `id confidence`, sorted. */
const idsOf = (found: Finding[]): string[] =>
  endpointsOf(found)
    .map((e) => `${e.id} ${e.confidence}`)
    .sort();

const lines = (...l: string[]): string => `${l.join('\n')}\n`;
const ROUTES_JS = lines(
  "import { Router } from 'express';",
  'export const r = Router();',
  "r.get('/items', (req, res) => {});",
);

describe('[BRM-DEDEKTOR] endpoint detectors on hostile input', () => {
  it('50,000 decorated routes in one Python file: read up to the cap, quickly', async () => {
    const n = 50_000;
    const body = Array.from({ length: n }, (_, i) => `@app.get("/r${i}")\ndef r${i}():\n    pass\n`).join('');
    const files = { 'main.py': `from fastapi import FastAPI\napp = FastAPI()\n${body}` };
    const { found, detectMs, finalizeMs } = await run(fastapiDetector, files, [stack('fastapi')]);
    expect(endpointsOf(found)).toHaveLength(2000);
    expect(detectMs).toBeLessThan(8000);
    expect(finalizeMs).toBeLessThan(3000);
  });

  it('a route path of a megabyte and a line of 300,000 braces are clipped, not scanned whole', async () => {
    const huge = `/${'{p}'.repeat(350_000)}`;
    const files = {
      'main.py': `from fastapi import FastAPI\napp = FastAPI()\n@app.get("/ok/{a}")\ndef ok(a):\n    pass\n@app.get("${huge}")\ndef big():\n    pass\n`,
      'server.ts': `import express from 'express';\nconst app = express();\napp.get('${'/:x'.repeat(250_000)}', h);\napp.get('/fine/:id', h);\n`,
    };
    const py = await run(fastapiDetector, files, [stack('fastapi')]);
    const js = await run(expressDetector, files, [stack('express')]);
    expect(endpointsOf(py.found).map((e) => e.title)).toEqual(['GET /ok/{a}']);
    expect(endpointsOf(js.found).map((e) => e.title)).toEqual(['GET /fine/:id']);
    expect(py.detectMs + js.detectMs).toBeLessThan(3000);
  });

  it('a chain of 400 routers in 400 files, a cycle and a router mounted under 500 prefixes', async () => {
    const files: Record<string, string> = {};
    const k = 400;
    for (let i = 0; i < k; i++) {
      const next = i + 1 < k ? `import next from './r${i + 1}';\nrouter.use('/p${i}', next);\n` : '';
      files[`r${i}.ts`] =
        `import { Router } from 'express';\nconst router = Router();\n${next}router.get('/leaf${i}', (req, res) => {});\nexport default router;\n`;
    }
    files['app.ts'] =
      "import express from 'express';\nimport r0 from './r0';\nconst app = express();\napp.use('/root', r0);\n";
    files['a.ts'] =
      "import { Router } from 'express';\nimport b from './b';\nconst router = Router();\nrouter.use('/a', b);\nrouter.get('/x', (req, res) => {});\nexport default router;\n";
    files['b.ts'] =
      "import { Router } from 'express';\nimport a from './a';\nconst router = Router();\nrouter.use('/b', a);\nrouter.get('/y', (req, res) => {});\nexport default router;\n";
    const many = Array.from({ length: 500 }, (_, i) => `app.use('/m${i}', shared);`).join('\n');
    files['fan.ts'] =
      `import express, { Router } from 'express';\nconst app = express();\nconst shared = Router();\nshared.get('/s', (req, res) => {});\n${many}\n`;
    const { found, finalizeMs } = await run(expressDetector, files, [stack('express')]);
    const eps = endpointsOf(found);
    // The first routers of the chain reach the app; past the mount depth the path is as found.
    expect(eps.find((e) => e.id === 'endpoint:r0.ts#GET /root/leaf0')?.confidence).toBe('certain');
    expect(eps.find((e) => e.id === 'endpoint:r3.ts#GET /root/p0/p1/p2/leaf3')?.confidence).toBe('certain');
    expect(eps.some((e) => e.path === 'r399.ts' && e.confidence === 'unsure')).toBe(true);
    // A cycle with no app: each route once per prefix it was given, unsure.
    expect(eps.filter((e) => e.path === 'a.ts' || e.path === 'b.ts').every((e) => e.confidence === 'unsure')).toBe(
      true,
    );
    // A fan-out keeps at most 16 prefixes for one router.
    expect(eps.filter((e) => e.path === 'fan.ts')).toHaveLength(16);
    expect(finalizeMs).toBeLessThan(5000);
  });

  it('nesting 3,000 deep and 20,000 calls of one statement do not stack-overflow or stall the readers', async () => {
    const deepPy = `x = ${'['.repeat(3000)}${']'.repeat(3000)}\nurlpatterns = [${Array.from({ length: 20_000 }, (_, i) => `path("p${i}/", v)`).join(', ')}]\n`;
    const calls = Array.from({ length: 20_000 }, (_, i) => `app.get('/g${i}', h)`);
    const deepJs = `const x = ${'('.repeat(3000)}1${')'.repeat(3000)};\n${calls.join(';')};\n`;
    const files = {
      'urls.py': deepPy,
      'deep.js': `const express = require('express');\nconst app = express();\n${deepJs}`,
      'ctl.ts': `@Controller('c')\nclass C {\n${Array.from({ length: 5000 }, (_, i) => `  @Get('m${i}')\n  m${i}() {}`).join('\n')}\n}\n`,
      'app/x/route.ts': Array.from({ length: 5000 }, (_, i) => `export const GET${i} = 1;`).join('\n'),
    };
    const t0 = performance.now();
    const dj = await run(djangoDetector, files, [stack('django')]);
    const ex = await run(expressDetector, files, [stack('express')]);
    const ne = await run(nestDetector, files, [stack('nestjs')]);
    const nx = await run(nextDetector, files, [stack('next')]);
    const fl = await run(flaskDetector, files, [stack('flask')]);
    expect(endpointsOf(dj.found)).toHaveLength(2000);
    expect(endpointsOf(ex.found)).toHaveLength(2000);
    expect(endpointsOf(ne.found)).toHaveLength(2000);
    expect(endpointsOf(nx.found)).toHaveLength(0);
    expect(endpointsOf(fl.found)).toHaveLength(0);
    expect(performance.now() - t0).toBeLessThan(20_000);
  });
});

describe('[BRM-DEDEKTOR] export * walks and the shared step budget of finalize', () => {
  it('2,000 `export *` lines of a file into itself: each module and name is looked up once', async () => {
    // 1,999 spellings of i.js itself (`./d0/../i.js`, …) and, in the middle, the module that has `r`.
    const stars = Array.from({ length: 2000 }, (_, n) =>
      n === 1000 ? "export * from './routes.js';" : `export * from './d${n}/../i.js';`,
    );
    const files = {
      'i.js': lines(...stars),
      'routes.js': ROUTES_JS,
      'app.js': lines(
        "import express from 'express';",
        "import { r, ghost } from './i.js';",
        'const app = express();',
        "app.use('/api', r);",
        "app.use('/ghost', ghost);",
        "ghost.get('/lost', (req, res) => {});",
        "app.get('/health', (req, res) => {});",
      ),
    };
    const { found, finalizeMs } = await run(expressDetector, files, [stack('express')]);
    // `r` is found through the star; `ghost` is exported by nothing, so its route is the path as found.
    expect(idsOf(found)).toEqual([
      'endpoint:app.js#GET /health certain',
      'endpoint:app.js#GET /lost unsure',
      'endpoint:routes.js#GET /api/items certain',
    ]);
    expect(finalizeMs).toBeLessThan(1000);
  });

  it('two files that `export *` each other 1,000 times, and a named re-export cycle', async () => {
    const toB = Array.from({ length: 1000 }, (_, n) => `export * from './e${n}/../b.js';`);
    const toA = Array.from({ length: 1000 }, (_, n) => `export * from './e${n}/../a.js';`);
    const files = {
      'a.js': lines(...toB, "export { loop } from './b.js';"),
      'b.js': lines(...toA, "export * from './routes.js';", "export { loop } from './a.js';"),
      'routes.js': ROUTES_JS,
      'app.js': lines(
        "import express from 'express';",
        "import { r } from './a.js';",
        "import { loop } from './b.js';",
        'const app = express();',
        "app.use('/api', r);",
        "loop.get('/l', (req, res) => {});",
        "app.get('/health', (req, res) => {});",
      ),
    };
    const { found, finalizeMs } = await run(expressDetector, files, [stack('express')]);
    // a → b → routes.js gives `r`; `loop` goes a → b → a and is no object: unsure, as found.
    expect(idsOf(found)).toEqual([
      'endpoint:app.js#GET /health certain',
      'endpoint:app.js#GET /l unsure',
      'endpoint:routes.js#GET /api/items certain',
    ]);
    expect(finalizeMs).toBeLessThan(1000);
  });

  // The lattice is large on purpose: two scans spend the whole step budget. Alone it takes about
  // 1.5 s; with coverage on and every file in parallel it took 5.3 s, past the 5 s default.
  it('when the budget runs out, a mount it could not follow leaves every app unsure, never wrongly certain', {
    timeout: 30_000,
  }, async () => {
    // 300 files that each `export *` all 300: a name none exports costs 300 × 300 steps to look up.
    const n = 300;
    const lattice: Record<string, string> = {};
    for (let i = 0; i < n; i++)
      lattice[`l${i}.js`] = lines(...Array.from({ length: n }, (_, j) => `export * from './l${j}.js';`));
    const sub = lines(
      "import express from 'express';",
      'export const sub = express();',
      "sub.get('/ping', (req, res) => {});",
    );
    const app = (lookups: number) =>
      lines(
        "import express from 'express';",
        `import { ${Array.from({ length: 8 }, (_, k) => `x${k}`).join(', ')} } from './l0.js';`,
        "import { sub } from './sub.js';",
        'const app = express();',
        ...Array.from({ length: lookups }, (_, k) => `app.use(x${k});`),
        "app.use('/sub', sub);",
        "app.get('/health', (req, res) => {});",
      );
    // Without the lookups the sub-app is mounted under /sub, and both apps are sure.
    const plain = await run(expressDetector, { ...lattice, 'sub.js': sub, 'app.js': app(0) }, [stack('express')]);
    expect(idsOf(plain.found)).toEqual([
      'endpoint:app.js#GET /health certain',
      'endpoint:sub.js#GET /sub/ping certain',
    ]);
    // Eight lookups of names nothing exports spend the budget before `app.use('/sub', sub)` is read:
    // the sub-app looks like an app of its own, which may be wrong, so it is unsure and so is the root.
    const starved = await run(expressDetector, { ...lattice, 'sub.js': sub, 'app.js': app(8) }, [stack('express')]);
    expect(idsOf(starved.found)).toEqual(['endpoint:app.js#GET /health unsure', 'endpoint:sub.js#GET /ping unsure']);
    expect(starved.finalizeMs).toBeLessThan(1000);
  });
});

describe('[BRM-DEDEKTOR] Django include() walks on hostile URLconfs', () => {
  const ROOT = { 'settings.py': 'ROOT_URLCONF = "urls"\n' };
  const conf = (...entries: string[]): string =>
    lines('from django.urls import include, path', 'urlpatterns = [', ...entries.map((e) => `    ${e},`), ']');

  it('an include cycle: a includes b includes a; each walked once on the way, then cut', async () => {
    const files = {
      ...ROOT,
      'urls.py': conf('path("a/", include("a.urls"))'),
      'a/urls.py': conf('path("x/", x)', 'path("b/", include("b.urls"))'),
      'b/urls.py': conf('path("y/", y)', 'path("a/", include("a.urls"))'),
    };
    const { found, finalizeMs } = await run(djangoDetector, files, [stack('django')]);
    // root → a/ (x) → a/b/ (y) → a again: on the walk already, so it stops there.
    expect(idsOf(found)).toEqual(['endpoint:a/urls.py#ANY /a/x/ certain', 'endpoint:b/urls.py#ANY /a/b/y/ certain']);
    expect(finalizeMs).toBeLessThan(1000);
  });

  it('a lattice 2 wide and 12 deep: every one of the 4,096 paths is an endpoint, all certain', async () => {
    const depth = 12;
    const files: Record<string, string> = {
      ...ROOT,
      'urls.py': conf('path("a/", include("l1a.urls"))', 'path("b/", include("l1b.urls"))'),
    };
    for (let i = 1; i <= depth; i++) {
      for (const side of ['a', 'b']) {
        files[`l${i}${side}/urls.py`] =
          i < depth
            ? conf(`path("a/", include("l${i + 1}a.urls"))`, `path("b/", include("l${i + 1}b.urls"))`)
            : conf('path("end/", end)');
      }
    }
    const { found, finalizeMs } = await run(djangoDetector, files, [stack('django')]);
    // Twelve choices of a/ or b/; the last one names the leaf file the view is in.
    const expected: string[] = [];
    for (let m = 0; m < 2 ** depth; m++) {
      const choices = Array.from({ length: depth }, (_, k) => ((m >> (depth - 1 - k)) & 1 ? 'b' : 'a'));
      expected.push(`endpoint:l${depth}${choices.at(-1)}/urls.py#ANY /${choices.join('/')}/end/ certain`);
    }
    expect(idsOf(found)).toEqual(expected.sort());
    expect(finalizeMs).toBeLessThan(1000);
  });

  it('a lattice 8 wide and 12 deep (8^12 paths, one route each) stops at the step budget', async () => {
    const depth = 12;
    const width = 8;
    const all = (i: number) => Array.from({ length: width }, (_, k) => `path("", include("m${i}_${k}.urls"))`);
    const files: Record<string, string> = { ...ROOT, 'urls.py': conf('path("health/", health)', ...all(1)) };
    for (let i = 1; i <= depth; i++)
      for (let k = 0; k < width; k++)
        files[`m${i}_${k}/urls.py`] = i < depth ? conf(...all(i + 1)) : conf('path("end/", end)');
    const { found, finalizeMs } = await run(djangoDetector, files, [stack('django')]);
    // Every include adds nothing to the path, so each of the 8 leaves answers at /end/; the first
    // descent reaches all 8 in a few dozen steps, and the rest of the paths only repeat them.
    expect(idsOf(found)).toEqual([
      ...Array.from({ length: width }, (_, k) => `endpoint:m${depth}_${k}/urls.py#ANY /end/ certain`),
      'endpoint:urls.py#ANY /health/ certain',
    ]);
    expect(finalizeMs).toBeLessThan(1000);
  });
});
