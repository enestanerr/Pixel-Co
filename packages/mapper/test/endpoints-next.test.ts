// group: BRM-DEDEKTOR
// D-05 Next.js (docs/10 §6.2, A6.2): route handlers, API routes and pages at the route their path
// gives, through a full scan: route groups dropped, dynamic segments kept, private and intercepting
// folders and special files left out, `src/` read only without a root `app` or `pages`, a literal
// `basePath` first. Every route and line was worked out by hand from the snippets.
import type { ProjectMap } from '@seyir/core';
import { afterAll, describe, expect, it } from 'vitest';
import { ProjectIndex } from '../src/index/project-index.ts';
import { cleanup, project } from './helpers.ts';

afterAll(cleanup);

const scan = (files: Record<string, string>): Promise<ProjectMap> => new ProjectIndex(project(files)).scan();
const lines = (...l: string[]): string => `${l.join('\n')}\n`;
const pkg = (deps: Record<string, string>): string =>
  JSON.stringify({ name: 'web', version: '1.0.0', dependencies: deps });
const page = (name: string): string => `export default function ${name}() {\n  return null;\n}\n`;

/** Each endpoint as `METHOD path confidence file:line handler`. */
const endpoints = (map: ProjectMap): string[] =>
  map.nodes
    .filter((n) => n.kind === 'endpoint')
    .map((n) => {
      const f = n.facts as { method: string; path: string; handler: string };
      return `${f.method} ${f.path} ${n.confidence} ${n.path}:${n.line} ${f.handler || '-'}`;
    })
    .sort();

/** Each page as `route confidence file:line`. */
const pages = (map: ProjectMap): string[] =>
  map.nodes
    .filter((n) => n.kind === 'page')
    .map((n) => `${(n.facts as { route: string }).route} ${n.confidence} ${n.path}:${n.line}`)
    .sort();

describe('[BRM-DEDEKTOR] D-05 Next.js', () => {
  it('app router and pages router under a basePath: groups, dynamic and catch-all segments, special files', async () => {
    const map = await scan({
      'package.json': pkg({ next: '14.2.0', react: '18.3.1' }),
      'next.config.mjs': "const nextConfig = { basePath: '/docs' };\nexport default nextConfig;\n",
      'app/page.tsx': page('Home'),
      'app/(marketing)/about/page.tsx': page('About'),
      'app/blog/[slug]/page.tsx': page('Post'),
      'app/api/users/[id]/route.ts': lines(
        'export async function GET(request: Request) {',
        '  return Response.json({});',
        '}',
        'export const DELETE = async () => new Response(null);',
        "export const dynamic = 'force-dynamic';",
      ),
      'app/api/auth/[...nextauth]/route.ts': lines(
        "import { handlers } from '@/auth';",
        'export const { GET, POST } = handlers;',
      ),
      'app/_components/page.tsx': page('Hidden'),
      'app/@modal/(.)photo/page.tsx': page('Modal'),
      'app/layout.tsx': page('Layout'),
      'pages/api/legacy.ts': 'export default function handler(req, res) {\n  res.end();\n}\n',
      'pages/old/index.tsx': page('Old'),
      'pages/_app.tsx': page('App'),
      'src/app/ignored/page.tsx': page('Ignored'),
    });
    expect(endpoints(map)).toEqual([
      'ANY /docs/api/legacy certain pages/api/legacy.ts:1 handler',
      'DELETE /docs/api/users/[id] certain app/api/users/[id]/route.ts:4 DELETE',
      'GET /docs/api/auth/[...nextauth] certain app/api/auth/[...nextauth]/route.ts:2 GET',
      'GET /docs/api/users/[id] certain app/api/users/[id]/route.ts:1 GET',
      'POST /docs/api/auth/[...nextauth] certain app/api/auth/[...nextauth]/route.ts:2 POST',
    ]);
    expect(pages(map)).toEqual([
      '/docs certain app/page.tsx:1',
      '/docs/about certain app/(marketing)/about/page.tsx:1',
      '/docs/blog/[slug] certain app/blog/[slug]/page.tsx:1',
      '/docs/old certain pages/old/index.tsx:1',
    ]);
    const get = map.nodes.find((n) => n.id === 'endpoint:app/api/users/[id]/route.ts#GET /docs/api/users/[id]');
    expect(get?.facts).toEqual({
      method: 'GET',
      path: '/docs/api/users/[id]',
      handler: 'GET',
      framework: 'next',
      params: ['id'],
      // D-19 (A7): no session read and no middleware.ts. `docs` is only the basePath the whole site
      // sits under; the route itself (`/api/users/[id]`) names nothing expected to answer anyone, so
      // it is not marked open (decision 0026) and G-04 may count it.
      auth: 'no',
    });
    const del = map.nodes.find((n) => n.id === 'endpoint:app/api/users/[id]/route.ts#DELETE /docs/api/users/[id]');
    expect(del?.facts.expectedOpen).toBeUndefined();
    const post = map.nodes.find((n) => n.id === 'page:app/blog/[slug]/page.tsx#/docs/blog/[slug]');
    expect(post).toMatchObject({ kind: 'page', layer: 'frontend', title: '/docs/blog/[slug]' });
    expect(post?.facts).toEqual({ route: '/docs/blog/[slug]', framework: 'next' });
    expect(map.edges.filter((e) => e.kind === 'handles' && e.from.includes('[...nextauth]')).map((e) => e.to)).toEqual([
      'file:app/api/auth/[...nextauth]/route.ts',
      'file:app/api/auth/[...nextauth]/route.ts',
    ]);
  });

  it('an app in a subfolder with only src/app and src/pages', async () => {
    const map = await scan({
      'web/package.json': pkg({ next: '15.0.0' }),
      'web/src/app/dashboard/page.tsx': page('Dashboard'),
      'web/src/app/api/health/route.js': 'export function GET() {\n  return new Response("ok");\n}\n',
      'web/src/pages/api/old.js': 'export default (req, res) => res.end();\n',
    });
    expect(endpoints(map)).toEqual([
      'ANY /api/old certain web/src/pages/api/old.js:1 default',
      'GET /api/health certain web/src/app/api/health/route.js:1 GET',
    ]);
    expect(pages(map)).toEqual(['/dashboard certain web/src/app/dashboard/page.tsx:1']);
    // Without a basePath the route is the path: `health` marks it as expected to answer anyone.
    const health = map.nodes.find((n) => n.id === 'endpoint:web/src/app/api/health/route.js#GET /api/health');
    expect(health?.facts.expectedOpen).toBe(true);
  });

  it('a basePath that is not a literal makes every route unsure; without Next.js an app folder is not routes', async () => {
    const open = await scan({
      'package.json': pkg({ next: '14.2.0' }),
      'next.config.js': 'module.exports = { basePath: process.env.BASE_PATH };\n',
      'app/page.tsx': page('Home'),
      'app/api/ping/route.ts': 'export const GET = () => new Response("pong");\n',
    });
    expect(endpoints(open)).toEqual(['GET /api/ping unsure app/api/ping/route.ts:1 GET']);
    expect(pages(open)).toEqual(['/ unsure app/page.tsx:1']);

    const plain = await scan({
      'package.json': pkg({ react: '18.3.1' }),
      'app/page.tsx': page('Home'),
      'app/api/ping/route.ts': 'export const GET = () => new Response("pong");\n',
    });
    expect(endpoints(plain)).toEqual([]);
    expect(pages(plain)).toEqual([]);
  });
});

// Decision 0024: the pages of the other file-system routers are D-05's too, from their paths alone,
// written as Next.js's are (`index` is its folder, groups dropped, `[param]` kept as written).
describe('[BRM-DEDEKTOR] D-05 Nuxt, SvelteKit and Astro pages', () => {
  const sfc = '<template>\n  <h1>Page</h1>\n</template>\n';

  it('Nuxt: pages/**/*.vue under app.baseURL; a part starting with - is no page', async () => {
    const map = await scan({
      'package.json': pkg({ nuxt: '3.13.0', vue: '3.5.0' }),
      // `runtimeConfig.public.baseURL` is another key path: only `app.baseURL` is the base.
      'nuxt.config.ts': lines(
        'export default defineNuxtConfig({',
        '  runtimeConfig: { public: { baseURL: process.env.API_URL } },',
        "  app: { baseURL: '/shop/' },",
        '});',
      ),
      'pages/index.vue': sfc,
      'pages/about.vue': '\n\n<script setup lang="ts">\nconst x = 1;\n</script>\n',
      'pages/users/index.vue': sfc,
      'pages/users/[id].vue': sfc,
      'pages/(marketing)/pricing.vue': sfc,
      'pages/blog/[...slug].vue': sfc,
      'pages/-draft.vue': sfc,
      'pages/-old/legacy.vue': sfc,
      'components/Card.vue': sfc,
    });
    expect(pages(map)).toEqual([
      '/shop/ certain pages/index.vue:1',
      '/shop/about certain pages/about.vue:3',
      '/shop/blog/[...slug] certain pages/blog/[...slug].vue:1',
      '/shop/pricing certain pages/(marketing)/pricing.vue:1',
      '/shop/users certain pages/users/index.vue:1',
      '/shop/users/[id] certain pages/users/[id].vue:1',
    ]);
    const user = map.nodes.find((n) => n.id === 'page:pages/users/[id].vue#/shop/users/[id]');
    expect(user).toMatchObject({ kind: 'page', layer: 'frontend', title: '/shop/users/[id]' });
    expect(user?.facts).toEqual({ route: '/shop/users/[id]', framework: 'nuxt' });
    expect(user?.evidence).toEqual([{ path: 'pages/users/[id].vue', line: 1, excerpt: '<template>' }]);
    expect(endpoints(map)).toEqual([]);
  });

  it('SvelteKit: src/routes/**/+page.svelte under kit.paths.base; groups dropped, other route files no pages', async () => {
    const map = await scan({
      'package.json': pkg({ '@sveltejs/kit': '2.8.0', svelte: '5.0.0' }),
      // `kit.alias.base` is not the base path.
      'svelte.config.js': lines(
        'const config = {',
        "  kit: { alias: { base: './src/base' }, paths: { base: '/app' } },",
        '};',
        'export default config;',
      ),
      'src/routes/+page.svelte': '<h1>Home</h1>\n',
      'src/routes/+layout.svelte': '<slot />\n',
      'src/routes/(auth)/login/+page.svelte': '<form></form>\n',
      'src/routes/blog/[slug]/+page.svelte': '<article></article>\n',
      'src/routes/blog/[slug]/+page.ts': 'export const load = () => ({});\n',
      'src/routes/docs/[[lang]]/[...rest]/+page@.svelte': '<main></main>\n',
      'src/routes/items/[id=integer]/+page.svelte': '<p></p>\n',
      'src/routes/api/+server.ts': 'export const GET = () => new Response("ok");\n',
      'src/lib/Card.svelte': '<div></div>\n',
    });
    expect(pages(map)).toEqual([
      '/app certain src/routes/+page.svelte:1',
      '/app/blog/[slug] certain src/routes/blog/[slug]/+page.svelte:1',
      '/app/docs/[[lang]]/[...rest] certain src/routes/docs/[[lang]]/[...rest]/+page@.svelte:1',
      '/app/items/[id=integer] certain src/routes/items/[id=integer]/+page.svelte:1',
      '/app/login certain src/routes/(auth)/login/+page.svelte:1',
    ]);
    expect(map.nodes.find((n) => n.id === 'page:src/routes/+page.svelte#/app')?.facts).toEqual({
      route: '/app',
      framework: 'sveltekit',
    });
  });

  it('Astro: src/pages/**/*.astro|.md|.mdx; a literal base in one package, a base that is not one in another', async () => {
    const map = await scan({
      'site/package.json': pkg({ astro: '4.16.0' }),
      'site/astro.config.mjs': lines(
        "import { defineConfig } from 'astro/config';",
        'export default defineConfig({',
        "  vite: { base: '/v' },",
        '  base: process.env.BASE_PATH,',
        '});',
      ),
      'site/src/pages/index.astro': '---\nconst title = "Home";\n---\n<h1>{title}</h1>\n',
      'site/src/pages/blog/[slug].astro': '---\n---\n<article />\n',
      'site/src/pages/posts/index.mdx': '# Posts\n',
      'site/src/pages/posts/hello.md': '# Hello\n',
      'site/src/pages/_hidden.astro': '<p />\n',
      'site/src/pages/_parts/footer.astro': '<footer />\n',
      'site/src/pages/api/data.json.ts': 'export const GET = () => new Response("{}");\n',
      'site/src/components/Card.astro': '<div />\n',
      'docs/package.json': pkg({ astro: '4.16.0' }),
      'docs/astro.config.mjs':
        "import { defineConfig } from 'astro/config';\nexport default defineConfig({ base: '/docs' });\n",
      'docs/src/pages/index.md': '# Docs\n',
      'docs/src/pages/guide/setup.md': '# Setup\n',
    });
    expect(pages(map)).toEqual([
      '/ unsure site/src/pages/index.astro:1',
      '/blog/[slug] unsure site/src/pages/blog/[slug].astro:1',
      '/docs certain docs/src/pages/index.md:1',
      '/docs/guide/setup certain docs/src/pages/guide/setup.md:1',
      '/posts unsure site/src/pages/posts/index.mdx:1',
      '/posts/hello unsure site/src/pages/posts/hello.md:1',
    ]);
    expect(map.nodes.find((n) => n.id === 'page:docs/src/pages/index.md#/docs')?.facts).toEqual({
      route: '/docs',
      framework: 'astro',
    });
  });

  it('the same folders without the framework in their package are no pages; Nuxt reads app/pages without pages/', async () => {
    const map = await scan({
      'package.json': pkg({ vue: '3.5.0', svelte: '5.0.0' }),
      'pages/index.vue': sfc,
      'src/routes/+page.svelte': '<h1>Home</h1>\n',
      'src/pages/index.astro': '<h1>Home</h1>\n',
      'src/pages/about.md': '# About\n',
      'web/package.json': pkg({ nuxt: '4.0.0' }),
      'web/app/app.vue': '<NuxtPage />\n',
      'web/app/pages/settings.vue': sfc,
    });
    expect(pages(map)).toEqual(['/settings certain web/app/pages/settings.vue:1']);
  });
});
