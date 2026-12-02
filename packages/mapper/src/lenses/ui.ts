// The UI lens (docs/10 §8.3): the pages, the component files and the commands that start the app for
// a preview. Pages are in id order; components in path order, at most `UI_COMPONENTS_MAX` of them
// with the count of all; the `dev` and `start` commands in the map's order (by folder, then source,
// then where they are written). `notRead` names what holds pages no detector reads.
import { type MapNode, type PageRow, type ProjectMap, UI_COMPONENTS_MAX, type UiLens } from '@seyir/core';
import { isComponentFile } from '../detectors/app/ui.ts';
import { byText, GENERAL_PURPOSE_LANGUAGES, type LensReads, nodesOf, notReadOf, text, withNotRead } from './common.ts';

/** Stacks that route by file: in their folder a file under `pages/` or `routes/`, or an `app/` route file, is no component. */
const FILE_ROUTERS: ReadonlySet<string> = new Set(['next', 'nuxt', 'sveltekit', 'astro']);

/**
 * The page detectors (docs/10 §6.1, §8.3): D-05 the file-system routers of Next.js, Nuxt,
 * SvelteKit and Astro, D-16 the route definitions of React Router and Vue Router and the dev port
 * of Vite. Vue, Svelte and Astro files are counted only in the coverage, yet the lens lists them as
 * components by their place. A page lives in a general-purpose language's code (a Rails or a
 * Flutter app); a notebook or a shell script serves none. Angular's router, Svelte without
 * SvelteKit, and the templates Flask and Django render are read by none of them; the libraries are
 * other routers and template engines.
 */
export const UI_READS: LensReads = {
  reads: ['next', 'nuxt', 'sveltekit', 'astro', 'react', 'vue', 'vite'],
  unreadLanguages: GENERAL_PURPOSE_LANGUAGES,
  unreadStacks: ['angular', 'svelte', 'flask', 'django'],
  coveredBy: { svelte: 'sveltekit' },
  unreadLibraries: [
    'npm:@tanstack/react-router',
    'npm:wouter',
    'npm:@remix-run/react',
    'npm:@react-router/fs-routes',
    'npm:gatsby',
    'npm:@solidjs/router',
    'npm:@solidjs/start',
    'npm:preact-router',
    'npm:preact-iso',
    'npm:@builder.io/qwik-city',
    'npm:ejs',
    'npm:pug',
    'npm:express-handlebars',
    'npm:hbs',
    'npm:nunjucks',
    'pypi:jinja2',
    'rubygems:rails',
    'packagist:laravel/framework',
  ],
};

const within = (path: string, folder: string): boolean => folder === '' || path.startsWith(`${folder}/`);

function pageRow(n: MapNode): PageRow {
  return {
    id: n.id,
    route: text(n.facts.route, n.title),
    framework: text(n.facts.framework),
    file: n.path ?? '',
    ...(n.line !== undefined ? { line: n.line } : {}),
    confidence: n.confidence,
  };
}

export function uiLens(map: ProjectMap): UiLens {
  const routed = [...new Set(map.stacks.filter((s) => FILE_ROUTERS.has(s.name)).map((s) => s.path))];
  const paths = new Set<string>();
  for (const n of map.nodes) if (n.kind === 'file' && n.path) paths.add(n.path);
  const components = [...paths]
    .filter((p) => isComponentFile(p, { fileRouter: routed.some((folder) => within(p, folder)) }))
    .sort(byText);
  return {
    lens: 'ui',
    ...withNotRead(notReadOf(map, UI_READS)),
    pages: nodesOf(map, 'page').map(pageRow),
    components: components.slice(0, UI_COMPONENTS_MAX),
    componentsTotal: components.length,
    devServers: map.runCommands.filter((c) => c.kind === 'dev' || c.kind === 'start'),
  };
}
