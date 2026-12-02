// What the map says the project can show (docs/14 §1, §6): an app with an interface, an API, a static
// site, or nothing; the pages for the quick list and the screenshots; the endpoints of the try-out with
// a sample body when the map knows its shape; and for a project with nothing to show, how it is run.
// Read from the map's facts only (docs/10 §8): nothing is guessed.
import {
  type PreviewKind,
  type ProjectMap,
  type RunCommand,
  SHOT_PAGES_MAX,
  TRY_METHODS,
  type TryEndpoint,
} from '@seyir/core';

/** Stacks that draw an interface in a browser (docs/10 §3). */
const UI_FRAMEWORKS = new Set(['next', 'react', 'vue', 'svelte', 'angular', 'astro', 'nuxt', 'sveltekit', 'vite']);
/** Stacks that answer HTTP requests. */
const API_FRAMEWORKS = new Set(['express', 'hono', 'fastify', 'nestjs', 'fastapi', 'flask', 'django']);

const ENDPOINTS_MAX = 500;
const PAGES_MAX = 500;
const COMMANDS_MAX = 20;

export interface KindInput {
  map: ProjectMap | undefined;
  /** The root holds an `index.html` and nothing builds it (`staticSite`). */
  staticSite: boolean;
  /** The desktop app's launch file names something to run. */
  launch: boolean;
  /** `package.json` has a `dev` or `start` script. */
  scripts: boolean;
}

/** What the project can show; the map first, then what its files say when there is no map yet. */
export function previewKind(input: KindInput): PreviewKind {
  const { map } = input;
  if (map) {
    const frameworks = map.stacks.filter((s) => s.kind === 'framework').map((s) => s.name);
    if (frameworks.some((f) => UI_FRAMEWORKS.has(f)) || map.nodes.some((n) => n.kind === 'page')) return 'app';
    if (map.nodes.some((n) => n.kind === 'endpoint') || frameworks.some((f) => API_FRAMEWORKS.has(f))) return 'api';
  }
  if (input.staticSite) return 'static';
  if (input.launch || input.scripts) return 'app';
  return 'none';
}

/** Whether the map's run commands build the site or serve it: then `index.html` is not served as it is. */
export function buildsSite(map: ProjectMap | undefined): boolean {
  return (map?.runCommands ?? []).some(
    (r) => r.source === 'package.json' && (r.kind === 'build' || r.kind === 'dev' || r.kind === 'start'),
  );
}

/** Every page route the map knows, in its order, once each (docs/10 §8.3). */
export function mapPages(map: ProjectMap | undefined): string[] {
  const out = new Set<string>();
  for (const n of map?.nodes ?? []) {
    if (n.kind !== 'page' || out.size >= PAGES_MAX) continue;
    const route = n.facts.route;
    if (typeof route === 'string' && route.startsWith('/') && route.length <= 2048) out.add(route);
  }
  return [...out];
}

/** A route that can be opened as it is: no parameter (`:id`, `[id]`, `{id}`) and no wildcard. */
export const isPlainRoute = (route: string): boolean => !/[:[\]{}*?#]/.test(route) && !route.includes('//');

/** The pages shot besides the root when the person set none: the map's plain routes, at most SHOT_PAGES_MAX. */
export function defaultShotPages(map: ProjectMap | undefined): string[] {
  return mapPages(map)
    .filter((r) => r !== '/' && isPlainRoute(r))
    .slice(0, SHOT_PAGES_MAX);
}

const METHODS = new Set<string>(TRY_METHODS);
const WITH_BODY = new Set(['POST', 'PUT', 'PATCH']);

/**
 * The try-out's endpoints (docs/14 §6), from the map: `ANY` is tried as `GET`; a body method carries
 * the sample the map's facts give (`sample`, a JSON text), else `{}`.
 */
export function tryEndpoints(map: ProjectMap | undefined): TryEndpoint[] {
  const out: TryEndpoint[] = [];
  const seen = new Set<string>();
  for (const n of map?.nodes ?? []) {
    if (n.kind !== 'endpoint' || out.length >= ENDPOINTS_MAX) continue;
    const raw = typeof n.facts.method === 'string' ? n.facts.method.toUpperCase() : '';
    const method = raw === 'ANY' ? 'GET' : raw;
    const p = n.facts.path;
    if (!METHODS.has(method) || typeof p !== 'string' || !p.startsWith('/') || p.length > 2048) continue;
    const key = `${method} ${p}`;
    if (seen.has(key)) continue;
    seen.add(key);
    const params = Array.isArray(n.facts.params)
      ? n.facts.params.filter((x): x is string => typeof x === 'string').slice(0, 32)
      : [];
    const sample = typeof n.facts.sample === 'string' && n.facts.sample.length <= 16_384 ? n.facts.sample : '{}';
    out.push({ method, path: p, params, ...(WITH_BODY.has(method) ? { sample } : {}) });
  }
  return out;
}

/** How the project is run, tested and built, as its files say (D-18): for a project with nothing to show. */
export function runLines(map: ProjectMap | undefined): string[] {
  const out = new Set<string>();
  for (const r of map?.runCommands ?? []) {
    if (out.size >= COMMANDS_MAX) break;
    if (r.command !== '') out.add(r.path === '' ? r.command : `${r.command}  (${r.path})`);
  }
  return [...out];
}

/** Ports the project's own files name for its servers (a script's `--port`, the Vite config). */
export function mapPorts(map: ProjectMap | undefined): number[] {
  const out = new Set<number>();
  for (const r of map?.runCommands ?? []) if ((r.kind === 'dev' || r.kind === 'start') && r.port) out.add(r.port);
  return [...out];
}

/** The run command of a root package script, to take the port the map found for it. */
export function scriptCommand(map: ProjectMap | undefined, name: string): RunCommand | undefined {
  return map?.runCommands.find((r) => r.source === 'package.json' && r.path === '' && r.name === name);
}
