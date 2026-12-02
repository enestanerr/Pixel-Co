// group: BRM-DEDEKTOR
// D-16 (the user interface, docs/10 §7 and §8.3): pages from React Router's route objects, JSX
// routes and route config, and from Vue Router's routes, each with its full path; the dev command
// and port of a project folder; the component rule. Routes, lines and ports were worked out by
// hand from the snippets.
import type { MapNode, ProjectMap } from '@seyir/core';
import { afterAll, describe, expect, it } from 'vitest';
import { devServerOf, isComponentFile, portOfCommand, runsVite, vitePortOf } from '../src/detectors/app/ui.ts';
import { ProjectIndex } from '../src/index/project-index.ts';
import { cleanup, project } from './helpers.ts';

afterAll(cleanup);

const scan = (files: Record<string, string>) => new ProjectIndex(project(files)).scan();
const REACT = JSON.stringify({ dependencies: { react: '^19.0.0', 'react-router-dom': '^7.0.0' } });
const VUE = JSON.stringify({ dependencies: { vue: '^3.5.0', 'vue-router': '^4.4.0' } });
const byLine = (a: MapNode, b: MapNode) => (a.path ?? '').localeCompare(b.path ?? '') || (a.line ?? 0) - (b.line ?? 0);
const pages = (map: ProjectMap) =>
  map.nodes
    .filter((n) => n.kind === 'page')
    .sort(byLine)
    .map((n) => `${n.id} @${n.line}`);

describe('[BRM-DEDEKTOR] D-16 router pages', () => {
  it('React Router route objects: children under their parents, an index route, a pathless group', async () => {
    const map = await scan({
      'package.json': REACT,
      'src/router.tsx': [
        "import { createBrowserRouter } from 'react-router-dom';",
        "import { Root, Home, About, Team, Login, Shell } from './pages';",
        '',
        'export const router = createBrowserRouter([',
        '  {',
        "    path: '/',",
        '    element: <Root />,',
        '    children: [',
        '      { index: true, element: <Home /> },',
        "      { path: 'about', element: <About />, children: [{ path: 'team', element: <Team /> }] },",
        '    ],',
        '  },',
        "  { path: '/login', Component: Login },",
        "  { path: '/app', children: [{ element: <Shell />, children: [{ path: 'inbox', lazy: () => import('./Inbox') }] }] },",
        ']);',
        '',
      ].join('\n'),
    });
    expect(pages(map)).toEqual([
      'page:src/router.tsx#/ @6',
      'page:src/router.tsx#/about @10',
      'page:src/router.tsx#/about/team @10',
      'page:src/router.tsx#/login @13',
      'page:src/router.tsx#/app/inbox @14',
    ]);
    const login = map.nodes.find((n) => n.id === 'page:src/router.tsx#/login');
    expect(login).toEqual({
      id: 'page:src/router.tsx#/login',
      kind: 'page',
      layer: 'frontend',
      title: '/login',
      path: 'src/router.tsx',
      line: 13,
      facts: { route: '/login', framework: 'react-router' },
      evidence: [{ path: 'src/router.tsx', line: 13, excerpt: "{ path: '/login', Component: Login }," }],
      confidence: 'certain',
    });
  });

  it('JSX routes under an aliased Route, and the route config of framework mode', async () => {
    const map = await scan({
      'package.json': REACT,
      'src/App.tsx': [
        "import { Routes, Route as R } from 'react-router-dom';",
        "import { Shop, Item, NotFound } from './views';",
        '',
        'export const App = () => (',
        '  <Routes>',
        '    <R path="/shop" element={<Shop />}>',
        '      <R path=":id" element={<Item />} />',
        '    </R>',
        '    <R path="*" element={<NotFound />} />',
        '  </Routes>',
        ');',
        '',
      ].join('\n'),
      'app/routes.ts': [
        "import { type RouteConfig, index, layout, prefix, route } from '@react-router/dev/routes';",
        '',
        'export default [',
        "  index('routes/home.tsx'),",
        "  route('about', 'routes/about.tsx'),",
        "  layout('routes/auth-layout.tsx', [route('login', 'routes/login.tsx')]),",
        "  ...prefix('admin', [index('routes/admin.tsx'), route('users/:id', 'routes/user.tsx')]),",
        '] satisfies RouteConfig;',
        '',
      ].join('\n'),
    });
    expect(pages(map)).toEqual([
      'page:app/routes.ts#/ @4',
      'page:app/routes.ts#/about @5',
      'page:app/routes.ts#/login @6',
      'page:app/routes.ts#/admin @7',
      'page:app/routes.ts#/admin/users/:id @7',
      'page:src/App.tsx#/shop @6',
      'page:src/App.tsx#/shop/:id @7',
      'page:src/App.tsx#/* @9',
    ]);
  });

  it('Vue Router: a child route, a lazy component, and a redirect that is no page', async () => {
    const map = await scan({
      'package.json': VUE,
      'src/router/index.ts': [
        "import { createRouter, createWebHistory } from 'vue-router';",
        "import Home from '../views/Home.vue';",
        '',
        'const routes = [',
        "  { path: '/', name: 'home', component: Home },",
        "  { path: '/old', redirect: '/' },",
        '  {',
        "    path: '/user/:id',",
        "    component: () => import('../views/User.vue'),",
        "    children: [{ path: 'posts', component: () => import('../views/Posts.vue') }],",
        '  },',
        '];',
        '',
        'export default createRouter({ history: createWebHistory(), routes });',
        '',
      ].join('\n'),
    });
    expect(pages(map)).toEqual([
      'page:src/router/index.ts#/ @5',
      'page:src/router/index.ts#/user/:id @8',
      'page:src/router/index.ts#/user/:id/posts @10',
    ]);
    expect(map.nodes.find((n) => n.kind === 'page')?.facts).toEqual({ route: '/', framework: 'vue-router' });
  });

  it('route-like objects without a router import, and an object that is no route: no page', async () => {
    const map = await scan({
      'package.json': REACT,
      'src/menu.tsx': "export const menu = [{ path: '/x', element: <b>x</b> }];\n",
      'src/files.ts':
        "import { useNavigate } from 'react-router-dom';\nexport const f = { path: './a.txt', size: 3 };\n",
    });
    expect(pages(map)).toEqual([]);
  });

  it('a deep route tree and a broken config are read in bounded time', () => {
    const open = "{ path: 'a', element: x, children: [".repeat(150);
    const close = ']}'.repeat(150);
    const started = performance.now();
    const deep = `import { createBrowserRouter } from 'react-router';\ncreateBrowserRouter([${open}${close}]);\n`;
    const config = `export default { server: { port: '${'x'.repeat(400_000)}\n/* ${'y'.repeat(400_000)}`;
    expect(vitePortOf(config)).toBeUndefined();
    expect(portOfCommand(`vite ${'--port '.repeat(50_000)}`)).toBeUndefined();
    return scan({ 'package.json': REACT, 'src/deep.tsx': deep }).then((map) => {
      // The walk up to the parents stops after 256 steps, three per level (array, `children`, object):
      // a route sees at most 85 parents, so the levels past 86 share the route of level 86.
      expect(pages(map).length).toBe(86);
      expect(performance.now() - started).toBeLessThan(20_000);
    });
  });
});

describe('[BRM-DEDEKTOR] D-16 dev command and port', () => {
  it('a Vite dev script takes server.port from the config, past a commented-out one', () => {
    const pkg = '{\n  "scripts": {\n    "dev": "vite",\n    "build": "vite build"\n  }\n}\n';
    const vite = [
      "import { defineConfig } from 'vite';",
      '',
      'export default defineConfig({',
      '  // server: { port: 1111 },',
      '  server: {',
      '    host: true,',
      '    port: 5174,',
      '  },',
      '});',
      '',
    ].join('\n');
    expect(
      devServerOf({
        packageJson: { rel: 'web/package.json', text: pkg },
        packageManager: 'pnpm',
        viteConfig: { rel: 'web/vite.config.ts', text: vite },
      }),
    ).toEqual({
      devCommand: 'pnpm run dev',
      devPort: 5174,
      evidence: [
        { path: 'web/package.json', line: 3, excerpt: '"dev": "vite",' },
        { path: 'web/vite.config.ts', line: 7, excerpt: 'port: 5174,' },
      ],
    });
  });

  it('only a script that starts Vite’s dev server takes server.port: not vite preview, build or optimize', () => {
    const config = { rel: 'vite.config.ts', text: 'export default {\n  server: { port: 5174 },\n};\n' };
    const devOf = (script: string) =>
      devServerOf({
        packageJson: { rel: 'package.json', text: JSON.stringify({ scripts: { dev: script } }) },
        viteConfig: config,
      });
    // `vite`, `vite --host`, `vite dev`, `vite serve`, `vite <root>` and flags with values start the dev server.
    for (const script of [
      'vite',
      'vite --host',
      'cross-env X=1 vite dev',
      'vite serve --open',
      'vite ./site',
      'vite --mode staging',
      'vite build && vite',
    ])
      expect(devOf(script)?.devPort, script).toBe(5174);
    // `preview` serves on `preview.port` (never assumed); `build` and `optimize` start no server.
    for (const script of [
      'vite preview',
      'vite build',
      'vite optimize',
      'vite --mode production build',
      'tsc && vite build',
    ])
      expect(devOf(script)?.devPort, script).toBeUndefined();
    expect(devOf('vite preview')).toEqual({
      devCommand: 'npm run dev',
      evidence: [{ path: 'package.json', line: 1, excerpt: '{"scripts":{"dev":"vite preview"}}' }],
    });
    // A hostile script: only its first 1,000 characters are read; the flags fill them, `build` is past them.
    const started = performance.now();
    expect(runsVite(`vite ${'--host '.repeat(500_000)}build`)).toBe(true);
    expect(runsVite(`vite ${'-'.repeat(2_000_000)} build`)).toBe(true);
    expect(performance.now() - started).toBeLessThan(1000);
  });

  it('a port the script sets: next dev -p, PORT=, --port=', () => {
    const next = devServerOf({ packageJson: { rel: 'package.json', text: '{"scripts":{"dev":"next dev -p 4000"}}' } });
    expect(next).toMatchObject({ devCommand: 'npm run dev', devPort: 4000 });
    const cra = devServerOf({
      packageJson: { rel: 'package.json', text: '{"scripts":{"start":"cross-env PORT=3001 react-scripts start"}}' },
      packageManager: 'yarn',
    });
    expect(cra).toMatchObject({ devCommand: 'yarn run start', devPort: 3001 });
    expect(portOfCommand('uvicorn app:app --reload --port=8001')).toBe(8001);
  });

  it('no dev or start script, a -p that is no port, a computed port: nothing invented', () => {
    expect(devServerOf({ packageJson: { rel: 'package.json', text: '{"scripts":{"build":"tsc"}}' } })).toBeUndefined();
    expect(devServerOf({})).toBeUndefined();
    const tsc = devServerOf({
      packageJson: { rel: 'package.json', text: '{"scripts":{"dev":"tsc -p tsconfig.json -w"}}' },
    });
    expect(tsc).toEqual({
      devCommand: 'npm run dev',
      evidence: [{ path: 'package.json', line: 1, excerpt: '{"scripts":{"dev":"tsc -p tsconfig.json -w"}}' }],
    });
    expect(vitePortOf('export default { server: { port: Number(process.env.PORT) || 5173 } }')).toBeUndefined();
    expect(vitePortOf('export default { preview: { port: 4173 } }')).toBeUndefined();
    expect(portOfCommand('vite --port 99999')).toBeUndefined();
  });
});

describe('[BRM-DEDEKTOR] D-16 component files', () => {
  it('components by folder, by a PascalCase name, by a single-file-component extension', () => {
    for (const rel of [
      'src/components/button.tsx',
      'src/Header.tsx',
      'src/Header/index.tsx',
      'src/lib/Card.svelte',
      'src/views/Home.vue',
      'src/pages/About.tsx',
    ])
      expect(isComponentFile(rel), rel).toBe(true);
  });

  it('tests, stories, scripts, framework entries and file-router pages are not components', () => {
    for (const rel of [
      'src/utils.ts',
      'src/main.tsx',
      'src/App.test.tsx',
      'src/Button.stories.tsx',
      'src/routes/+page.svelte',
      'pages/_app.tsx',
    ])
      expect(isComponentFile(rel), rel).toBe(false);
    expect(isComponentFile('src/pages/About.tsx', { fileRouter: true })).toBe(false);
    expect(isComponentFile('app/dashboard/page.tsx', { fileRouter: true })).toBe(false);
    expect(isComponentFile('app/components/Nav.tsx', { fileRouter: true })).toBe(true);
  });
});
