// D-16 · The user interface (docs/10 §7, §8.3): the pages that the router definitions of React
// Router and Vue Router name, each with its full path (a child route under its parents). The
// pages of a file-system router (Next.js) are another detector's. Two plain rules sit here for the
// rest of the map: the dev command and port of a project folder, and whether a file is a component.
import { type Evidence, type MapNode, redactClip, withoutControls } from '@seyir/core';
import type { Node } from 'web-tree-sitter';
import { stringValue } from '../../grammar/parsers.ts';
import { baseOf, jsonKeyLines } from '../../scan/manifests.ts';
import type { Detector, Finding } from '../detector.ts';
import {
  bindingsOf,
  calleeOf,
  excerpt,
  IMPORT_TYPES,
  importsIn,
  keyName,
  Lines,
  lineOf,
  mentions,
  nodesOf,
} from './common.ts';
import { isTestFile } from './tests.ts';

const ID = 'D-16';

type Framework = 'react-router' | 'vue-router';

const ROUTER_MODULES: Readonly<Record<string, Framework>> = {
  'react-router': 'react-router',
  'react-router-dom': 'react-router',
  'react-router/dom': 'react-router',
  'react-router-native': 'react-router',
  '@react-router/dev/routes': 'react-router',
  'vue-router': 'vue-router',
  'vue-router/auto-routes': 'vue-router',
};

/** The keys a route object of each router has besides its path. */
const ROUTE_KEYS: Readonly<Record<Framework, ReadonlySet<string>>> = {
  'react-router': new Set([
    'element',
    'Component',
    'lazy',
    'children',
    'loader',
    'action',
    'errorElement',
    'ErrorBoundary',
    'index',
    'handle',
    'id',
    'shouldRevalidate',
    'HydrateFallback',
    'hydrateFallbackElement',
    'caseSensitive',
  ]),
  'vue-router': new Set([
    'component',
    'components',
    'children',
    'redirect',
    'name',
    'meta',
    'alias',
    'beforeEnter',
    'props',
  ]),
};

/** The keys that make a route render something: without one it only groups its children. */
const RENDER_KEYS: Readonly<Record<Framework, ReadonlySet<string>>> = {
  'react-router': new Set(['element', 'Component', 'lazy']),
  'vue-router': new Set(['component', 'components']),
};

/** JSX route attributes that render something (`component` and `render` are React Router 5's). */
const JSX_RENDER = new Set(['element', 'Component', 'lazy', 'component', 'render']);

const MAX_ROUTE = 200;
const MAX_DEPTH = 256;

/** A full route from its parts: an absolute part starts over, a relative one goes under the last. */
export function joinRoute(parts: readonly string[]): string {
  let out = '';
  for (const p of parts) {
    if (p.startsWith('/')) out = p;
    else if (p !== '') out = out.endsWith('/') ? `${out}${p}` : `${out}/${p}`;
  }
  let s = out.replace(/\/{2,}/g, '/');
  if (s.length > 1 && s.endsWith('/')) s = s.slice(0, -1);
  return s.startsWith('/') ? s : `/${s}`;
}

interface Route {
  /** The route's own path; `''` for an index route. */
  path: string;
  line: number;
  /** It renders a page, rather than only grouping children. */
  page: boolean;
}

/** The path, index flag and keys of an object literal, when it is a route object. */
function objectRoute(obj: Node, fw: Framework): Route | undefined {
  let path: string | undefined;
  let line = 0;
  let index = false;
  let route = false;
  let renders = false;
  for (const p of obj.namedChildren) {
    let key: string | undefined;
    if (p.type === 'pair') key = keyName(p.childForFieldName('key'));
    else if (p.type === 'shorthand_property_identifier') key = p.text;
    else if (p.type === 'method_definition') key = p.childForFieldName('name')?.text;
    if (key === undefined) continue;
    if (key === 'path' && p.type === 'pair') {
      const v = stringValue(p.childForFieldName('value'));
      if (v !== undefined) {
        path = v;
        line = lineOf(p);
      }
      continue;
    }
    if (key === 'index' && p.type === 'pair' && p.childForFieldName('value')?.type === 'true') {
      index = true;
      line ||= lineOf(p);
    }
    if (ROUTE_KEYS[fw].has(key)) route = true;
    if (RENDER_KEYS[fw].has(key)) renders = true;
  }
  if (!route || (path === undefined && !index)) return undefined;
  // A route without a component only groups its children; a Vue redirect shows no page of its own.
  return { path: path ?? '', line, page: renders };
}

/** The name an opening JSX tag has. */
const tagName = (tag: Node): string | undefined => tag.childForFieldName('name')?.text;

/** The path, index flag and render attributes of a `<Route>` tag; `isRoute` tells a nested `<Route>`. */
function jsxRoute(tag: Node, element: Node | null, isRoute: (n: Node) => boolean): Route | undefined {
  let path: string | undefined;
  let line = lineOf(tag);
  let index = false;
  let renders = false;
  for (const a of tag.namedChildren) {
    if (a.type !== 'jsx_attribute') continue;
    const name = a.namedChildren[0];
    const value = a.namedChildren[1];
    if (!name) continue;
    if (name.text === 'path') {
      const v = stringValue(value?.type === 'jsx_expression' ? value.namedChildren[0] : value);
      if (v !== undefined) {
        path = v;
        line = lineOf(a);
      }
    } else if (name.text === 'index' && (value === undefined || value.text === '{true}')) {
      index = true;
      line = lineOf(a);
    } else if (JSX_RENDER.has(name.text)) renders = true;
  }
  if (path === undefined && !index) return undefined;
  // React Router 5 renders the children of a `<Route>`; nested `<Route>` tags only group.
  if (!renders && element)
    renders = element.namedChildren.some(
      (c) =>
        (c.type === 'jsx_element' || c.type === 'jsx_self_closing_element' || c.type === 'jsx_expression') &&
        !isRoute(c),
    );
  return { path: path ?? '', line, page: renders };
}

export interface Page {
  route: string;
  framework: Framework;
  line: number;
}

/** The pages a router file names, with their full routes, in source order. */
export function pagesOf(root: Node): Page[] {
  const sites = importsIn(nodesOf(root, new Set(IMPORT_TYPES.script)), false);
  let fw: Framework | undefined;
  for (const s of sites) {
    fw = ROUTER_MODULES[s.module];
    if (fw) break;
  }
  if (!fw) return [];
  const framework = fw;
  const bindings = bindingsOf(sites);
  const routeTag = (name: string | undefined): boolean => {
    if (name === undefined) return false;
    const b = bindings.get(name);
    return b !== undefined && b.member === 'Route' && ROUTER_MODULES[b.module] !== undefined;
  };
  /** A JSX child that is itself a `<Route>`. */
  const isRoute = (n: Node): boolean => {
    if (n.type === 'jsx_self_closing_element') return routeTag(tagName(n));
    const open = n.type === 'jsx_element' ? n.childForFieldName('open_tag') : null;
    return open ? routeTag(tagName(open)) : false;
  };
  /** `route()`, `index()`, `layout()`, `prefix()` of React Router's route config. */
  const configCall = (n: Node): string | undefined => {
    if (n.type !== 'call_expression') return undefined;
    const c = calleeOf(n, false);
    const b = c?.root === undefined || c.names.length > 0 ? undefined : bindings.get(c.root);
    return b?.module === '@react-router/dev/routes' ? b.member : undefined;
  };

  /** A route node's own route, or undefined. */
  const own = (n: Node): Route | undefined => {
    if (n.type === 'object') return objectRoute(n, framework);
    if (n.type === 'jsx_self_closing_element') return routeTag(tagName(n)) ? jsxRoute(n, null, isRoute) : undefined;
    if (n.type === 'jsx_element') {
      const open = n.childForFieldName('open_tag');
      return open && routeTag(tagName(open)) ? jsxRoute(open, n, isRoute) : undefined;
    }
    const kind = configCall(n);
    if (kind === 'route' || kind === 'prefix') {
      const first = n.childForFieldName('arguments')?.namedChildren[0];
      const v = stringValue(first);
      return v === undefined || !first ? undefined : { path: v, line: lineOf(first), page: kind === 'route' };
    }
    if (kind === 'index') return { path: '', line: lineOf(n), page: true };
    if (kind === 'layout') return { path: '', line: lineOf(n), page: false };
    return undefined;
  };

  /** The routes above `n`: parent objects reached through `children`, parent tags, parent config calls. */
  const parents = (n: Node): string[] => {
    const out: string[] = [];
    let prev = n;
    let cur = n.parent;
    let viaChildren = false;
    for (let depth = 0; cur && depth < MAX_DEPTH; depth++) {
      if (cur.type === 'pair' && keyName(cur.childForFieldName('key')) === 'children') viaChildren = true;
      else if (cur.type === 'object') {
        if (viaChildren) {
          const r = objectRoute(cur, framework);
          if (r) out.push(r.path);
        }
        viaChildren = false;
      } else if (cur.type === 'jsx_element') {
        const open = cur.childForFieldName('open_tag');
        if (open && !open.equals(prev) && routeTag(tagName(open))) {
          const r = jsxRoute(open, cur, isRoute);
          if (r) out.push(r.path);
        }
      } else if (cur.type === 'call_expression') {
        const r = configCall(cur) ? own(cur) : undefined;
        if (r) out.push(r.path);
      }
      prev = cur;
      cur = cur.parent;
    }
    return out.reverse();
  };

  const pages: Page[] = [];
  const seen = new Set<string>();
  for (const n of nodesOf(root, ROUTE_NODE_TYPES)) {
    const r = own(n);
    if (!r?.page) continue;
    const route = redactClip(withoutControls(joinRoute([...parents(n), r.path])), MAX_ROUTE);
    if (seen.has(route)) continue;
    seen.add(route);
    pages.push({ route, framework, line: r.line });
  }
  return pages;
}

const ROUTE_NODE_TYPES = new Set(['object', 'jsx_element', 'jsx_self_closing_element', 'call_expression']);

export const uiRoutes: Detector = {
  id: ID,
  title: 'Pages of React Router and Vue Router',
  applies: (ctx) => ctx.stacks.some((s) => s.kind === 'framework' && (s.name === 'react' || s.name === 'vue')),
  files: (ctx) => ctx.files.filter((f) => f.lang === 'javascript' || f.lang === 'typescript').map((f) => f.rel),
  detect(file) {
    if (!file.root || !mentions(file.text, ['react-router', 'vue-router'])) return [];
    const lines = new Lines(file.text);
    return pagesOf(file.root).map((p): Finding => {
      const node: MapNode = {
        id: `page:${file.rel}#${p.route}`,
        kind: 'page',
        layer: 'frontend',
        title: p.route,
        path: file.rel,
        line: p.line,
        facts: { route: p.route, framework: p.framework },
        evidence: [lines.evidence(file.rel, p.line)],
        confidence: 'certain',
      };
      return { type: 'node', node };
    });
  },
};

// --- The dev command and port ----------------------------------------------------------------

const MAX_COMMAND = 1000;

/** A port number at the start of `s`: one to five digits, 1–65535. */
function portAt(s: string): number | undefined {
  let end = 0;
  while (end < s.length && end < 6 && s.charCodeAt(end) >= 48 && s.charCodeAt(end) <= 57) end++;
  if (end === 0 || end > 5) return undefined;
  const n = Number(s.slice(0, end));
  return n >= 1 && n <= 65535 ? n : undefined;
}

/** The port a command line sets: `PORT=3001`, `--port 5174`, `--port=5174`, `-p 4000`. */
export function portOfCommand(command: string): number | undefined {
  const words = command.slice(0, MAX_COMMAND).split(/\s+/);
  for (let i = 0; i < words.length; i++) {
    const w = words[i] ?? '';
    let port: number | undefined;
    if (w.startsWith('PORT=')) port = portAt(w.slice(5));
    else if (w.startsWith('--port=')) port = portAt(w.slice(7));
    else if (w === '--port' || w === '-p') port = portAt(words[i + 1] ?? '');
    if (port !== undefined) return port;
  }
  return undefined;
}

const MAX_CONFIG = 256 * 1024;

const isIdentStart = (c: number): boolean => (c >= 65 && c <= 90) || (c >= 97 && c <= 122) || c === 95 || c === 36;
const isDigit = (c: number): boolean => c >= 48 && c <= 57;

/**
 * `server.port` of a Vite config, read in one pass: strings and comments are skipped, every `{`
 * remembers the key it opens, and a number right after `port:` inside `server: {…}` is the port.
 * A port computed at run time (`Number(process.env.PORT)`) is not guessed.
 */
export function vitePortOf(text: string): { port: number; line: number } | undefined {
  const src = text.length > MAX_CONFIG ? text.slice(0, MAX_CONFIG) : text;
  const keys: string[] = [];
  let line = 1;
  let word: string | undefined;
  let key: string | undefined;
  let i = 0;
  while (i < src.length) {
    const c = src.charCodeAt(i);
    if (c === 10) {
      line++;
      i++;
    } else if (c === 47 && src.charCodeAt(i + 1) === 47) {
      const end = src.indexOf('\n', i);
      i = end < 0 ? src.length : end;
    } else if (c === 47 && src.charCodeAt(i + 1) === 42) {
      const end = src.indexOf('*/', i + 2);
      const stop = end < 0 ? src.length : end + 2;
      for (let k = i; k < stop; k++) if (src.charCodeAt(k) === 10) line++;
      i = stop;
    } else if (c === 34 || c === 39 || c === 96) {
      let k = i + 1;
      while (k < src.length && src.charCodeAt(k) !== c) {
        if (src.charCodeAt(k) === 92) k++;
        else if (src.charCodeAt(k) === 10) line++;
        k++;
      }
      word = src.slice(i + 1, Math.min(k, i + 65));
      i = k + 1;
    } else if (isIdentStart(c)) {
      let k = i + 1;
      while (k < src.length && (isIdentStart(src.charCodeAt(k)) || isDigit(src.charCodeAt(k)))) k++;
      if (key !== undefined) key = undefined; // a value that is a name: computed, not a literal
      word = src.slice(i, Math.min(k, i + 64));
      i = k;
    } else if (isDigit(c)) {
      let k = i;
      while (k < src.length && (isDigit(src.charCodeAt(k)) || src.charCodeAt(k) === 46)) k++;
      const token = src.slice(i, Math.min(k, i + 16));
      const after = src.slice(k, k + 64).trimStart();
      if (
        key === 'port' &&
        keys[keys.length - 1] === 'server' &&
        /^\d{1,5}$/.test(token) &&
        !/^[-+*/?|&]/.test(after)
      ) {
        const port = portAt(token);
        if (port !== undefined) return { port, line };
      }
      key = undefined;
      word = undefined;
      i = k;
    } else {
      if (c === 58) key = word;
      else if (c === 123) {
        keys.push(key ?? '');
        key = undefined;
      } else if (c === 125) keys.pop();
      else if (c === 44 || c === 59 || c === 40 || c === 41) key = undefined;
      if (c !== 32 && c !== 9 && c !== 13) word = undefined;
      i++;
    }
  }
  return undefined;
}

export interface DevServer {
  /** What to type in the folder: `pnpm run dev`. */
  devCommand: string;
  devPort?: number;
  evidence: Evidence[];
}

/** Vite's commands that start no dev server: `preview` serves the build on `preview.port`, the others none. */
const VITE_NOT_DEV = new Set(['preview', 'build', 'optimize']);
/** Vite flags whose value follows as the next word. */
const VITE_VALUE_FLAGS = new Set(['-c', '--config', '-m', '--mode', '--base', '-l', '--logLevel', '--port', '-f']);
/** Words that end one command of a script line. */
const SHELL_ENDS = new Set(['&&', '||', ';', '|', '&']);

/**
 * Whether a script starts Vite's dev server, which takes `server.port`: `vite`, `vite --host`,
 * `vite dev`, `vite serve`, `vite <root>`, `cross-env X=1 vite`. The word after `vite`, past its
 * flags, decides: `vite preview`, `vite build` and `vite optimize` start no dev server.
 */
export function runsVite(script: string): boolean {
  const words = script.slice(0, MAX_COMMAND).split(/\s+/);
  for (let i = 0; i < words.length; i++) {
    if (words[i] !== 'vite') continue;
    let k = i + 1;
    for (; k < words.length; k++) {
      const w = words[k] ?? '';
      if (!w.startsWith('-')) break;
      if (VITE_VALUE_FLAGS.has(w)) k++;
    }
    const next = words[k];
    if (next === undefined || next === '' || SHELL_ENDS.has(next) || !VITE_NOT_DEV.has(next)) return true;
  }
  return false;
}

/**
 * A project folder's dev server: its `dev` script (else `start`), run by the folder's package
 * manager, and the port the script sets or, for a script that runs Vite, the config's
 * `server.port`. No default port is assumed.
 */
export function devServerOf(input: {
  packageJson?: { rel: string; text: string };
  packageManager?: string;
  viteConfig?: { rel: string; text: string };
}): DevServer | undefined {
  const pkg = input.packageJson;
  if (!pkg) return undefined;
  let json: unknown;
  try {
    json = JSON.parse(pkg.text);
  } catch {
    return undefined;
  }
  const scripts = (json as { scripts?: unknown } | null)?.scripts;
  if (!scripts || typeof scripts !== 'object') return undefined;
  const table = scripts as Record<string, unknown>;
  const name = typeof table.dev === 'string' ? 'dev' : typeof table.start === 'string' ? 'start' : undefined;
  const script = name === undefined ? undefined : table[name];
  if (name === undefined || typeof script !== 'string') return undefined;
  const lines = pkg.text.split(/\r?\n/);
  const at = jsonKeyLines(lines, 'scripts').line(name);
  const evidence: Evidence[] = [{ path: pkg.rel, line: at, excerpt: excerpt(lines[at - 1] ?? '') }];
  const devCommand = `${input.packageManager ?? 'npm'} run ${name}`;
  const port = portOfCommand(script);
  if (port !== undefined) return { devCommand, devPort: port, evidence };
  const vite = input.viteConfig && runsVite(script) ? vitePortOf(input.viteConfig.text) : undefined;
  if (vite && input.viteConfig) {
    const configLines = new Lines(input.viteConfig.text);
    return {
      devCommand,
      devPort: vite.port,
      evidence: [...evidence, configLines.evidence(input.viteConfig.rel, vite.line)],
    };
  }
  return { devCommand, evidence };
}

// --- Component files -------------------------------------------------------------------------

const COMPONENT_EXTS = ['.tsx', '.jsx', '.vue', '.svelte', '.astro'];
/** The special files of Next.js's app router: a route's parts, not components. */
const NEXT_SPECIAL = new Set([
  'page',
  'layout',
  'template',
  'loading',
  'error',
  'not-found',
  'global-error',
  'default',
  'route',
  'middleware',
]);
const COMPONENT_DIRS = new Set(['components', 'component', 'ui']);

/**
 * Whether a file is a UI component: a `.tsx`/`.jsx` file with a PascalCase name (or an `index`
 * in a PascalCase folder), any file under `components/` or `ui/`, a Vue, Svelte or Astro file. A
 * test, a story, a framework's special file (`_app`, `+page`) is not one; with `fileRouter` (a
 * Next.js, Nuxt, SvelteKit or Astro project), neither is a file under `pages/`, `routes/` or an
 * `app/` route file.
 */
export function isComponentFile(rel: string, opts: { fileRouter?: boolean } = {}): boolean {
  const base = baseOf(rel);
  const lower = base.toLowerCase();
  const ext = COMPONENT_EXTS.find((e) => lower.endsWith(e));
  if (!ext || lower.length === ext.length || isTestFile(rel)) return false;
  if (lower.includes('.stories.') || lower.includes('.story.')) return false;
  const stem = base.slice(0, base.length - ext.length);
  if (stem.startsWith('+') || stem.startsWith('_')) return false;
  const dirs = rel.split('/').slice(0, -1);
  const lowerDirs = dirs.map((d) => d.toLowerCase());
  if (opts.fileRouter) {
    if (lowerDirs.includes('pages') || lowerDirs.includes('routes')) return false;
    if (lowerDirs.includes('app') && NEXT_SPECIAL.has(stem.toLowerCase())) return false;
  }
  if (lowerDirs.some((d) => COMPONENT_DIRS.has(d))) return true;
  if (ext !== '.tsx' && ext !== '.jsx') return true;
  const name = stem.split('.')[0] ?? stem;
  if (/^[A-Z][A-Za-z0-9]{0,200}$/.test(name)) return true;
  return name === 'index' && /^[A-Z]/.test(dirs[dirs.length - 1] ?? '');
}
