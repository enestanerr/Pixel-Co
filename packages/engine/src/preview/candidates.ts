// The commands that could start the project's app (docs/14 §2, decision 0030 items 4 and 18), in this
// order: the desktop app's launch file, the root `package.json`'s `dev` then `start` script (run with the
// package manager its lockfile names), a Python server the map's framework facts name (a command the
// engine writes itself, bound to 127.0.0.1), and for a static site the engine's own file server. Each is
// shown before it runs together with what it runs (`runs`: a script's body and the `pre`/`post` scripts
// the manager runs with it, or the resolved program and its arguments); one the engine will not run says
// why, and the person may run it and connect. A README's text is never a command to run. Every
// candidate's folder is inside the project.
import fs from 'node:fs';
import path from 'node:path';
import { type LaunchConfig, readLaunchFile } from '@seyir/adapters';
import {
  type MessageKey,
  type PreviewSource,
  type ProjectMap,
  redact,
  redactHead,
  visibleControls,
  withoutControls,
  withoutInvisibles,
} from '@seyir/core';
import { inside } from '../map/paths.ts';
import {
  type CommandHost,
  plainWords,
  portOfWords,
  type Runnable,
  resolveProgram,
  runnable,
  shownWord,
} from './command.ts';
import { buildsSite, scriptCommand } from './facts.ts';
import { opensToNetwork, runsInlineCode } from './risk.ts';

export interface Note {
  key: MessageKey;
  params?: Record<string, string | number>;
}

/** A candidate as the engine keeps it: the shown fields, and what runs when it is not blocked. */
export interface Candidate {
  id: string;
  source: PreviewSource;
  text: string;
  /** What it runs, to read before approving: script bodies as `name: body`, or the resolved command line. */
  runs?: string[];
  argv?: string[];
  cwd: string;
  port?: number;
  path?: string;
  blocked?: Note;
  /** How it is started; absent for `static` and when blocked. */
  run?: Extract<Runnable, { ok: true }>;
}

export interface CandidateInput {
  root: string;
  map: ProjectMap | undefined;
  host: CommandHost;
  /** The launch file's configurations; the adapter's reader when left out. */
  launch?: (root: string) => LaunchConfig[];
}

const PACKAGE_MAX = 256 * 1024;
const SMALL_MAX = 64 * 1024;
const HIDDEN = '«gizli»';
/** A script body longer than this cannot be read in full before approving: it is not run. */
const BODY_MAX = 2000;
const ID_MAX = 200;

type Obj = Record<string, unknown>;
const isObject = (v: unknown): v is Obj => typeof v === 'object' && v !== null && !Array.isArray(v);

/** The root `package.json`'s scripts, when the file is there, small and JSON. */
export function packageScripts(root: string): Record<string, string> {
  try {
    const file = path.join(root, 'package.json');
    const st = fs.lstatSync(file);
    if (!st.isFile() || st.size > PACKAGE_MAX) return {};
    const json = JSON.parse(fs.readFileSync(file, 'utf8')) as unknown;
    if (!isObject(json) || !isObject(json.scripts)) return {};
    const out: Record<string, string> = {};
    for (const [k, v] of Object.entries(json.scripts)) if (typeof v === 'string') out[k] = v;
    return out;
  } catch {
    return {};
  }
}

const exists = (file: string): boolean => {
  try {
    return fs.lstatSync(file).isFile();
  } catch {
    return false;
  }
};

/** A small regular file's text; undefined when it is missing, a link, a folder or large. */
function smallText(file: string): string | undefined {
  try {
    const st = fs.lstatSync(file);
    return st.isFile() && st.size <= SMALL_MAX ? fs.readFileSync(file, 'utf8') : undefined;
  } catch {
    return undefined;
  }
}

export type PackageManager = 'pnpm' | 'yarn' | 'bun' | 'npm';

/** The package manager the root's lockfile names (decision 0030 item 4); npm when there is none. */
export function packageManager(root: string): PackageManager {
  if (exists(path.join(root, 'pnpm-lock.yaml'))) return 'pnpm';
  if (exists(path.join(root, 'yarn.lock'))) return 'yarn';
  if (exists(path.join(root, 'bun.lock')) || exists(path.join(root, 'bun.lockb'))) return 'bun';
  return 'npm';
}

/**
 * Whether `<manager> run <name>` also runs `pre<name>` and `post<name>`: npm and Yarn 1 (its lockfile
 * says `yarn lockfile v1`) do; pnpm only with `enable-pre-post-scripts=true` in the root's `.npmrc` or
 * `enablePrePostScripts: true` in `pnpm-workspace.yaml`; Yarn 2 and later, and Bun, do not.
 */
export function runsPrePost(pm: PackageManager, root: string): boolean {
  if (pm === 'npm') return true;
  if (pm === 'yarn') return (smallText(path.join(root, 'yarn.lock')) ?? '').slice(0, 512).includes('yarn lockfile v1');
  if (pm === 'pnpm') {
    const npmrc = smallText(path.join(root, '.npmrc')) ?? '';
    const workspace = smallText(path.join(root, 'pnpm-workspace.yaml')) ?? '';
    return (
      /^[ \t]*enable-pre-post-scripts[ \t]*=[ \t]*true[ \t\r]*$/m.test(npmrc) ||
      /^[ \t]*enablePrePostScripts[ \t]*:[ \t]*true[ \t\r]*$/m.test(workspace)
    );
  }
  return false;
}

/** The root holds `index.html` and nothing builds or serves it: the engine's file server shows it. */
export function isStaticSite(root: string, map: ProjectMap | undefined, scripts: Record<string, string>): boolean {
  if (!exists(path.join(root, 'index.html'))) return false;
  if (buildsSite(map)) return false;
  return !['dev', 'start', 'build', 'serve'].some((s) => s in scripts);
}

/** The path to open first from a launch file's `url`: its path when it is a loopback address or a path. */
function firstPath(url: string | undefined): { path?: string; port?: number } {
  if (url === undefined) return {};
  if (url.startsWith('/') && !url.startsWith('//')) return { path: url.split('#')[0] || '/' };
  try {
    const u = new URL(url);
    if (u.protocol !== 'http:' || !['localhost', '127.0.0.1', '[::1]'].includes(u.hostname)) return {};
    const port = u.port === '' ? undefined : Number(u.port);
    return { path: `${u.pathname}${u.search}` || '/', ...(port ? { port } : {}) };
  } catch {
    return {};
  }
}

/** A shown command line whose secrets are hidden; `hidden` when the filter changed anything. */
function shown(words: readonly string[]): { text: string; argv: string[]; hidden: boolean } {
  let hidden = false;
  const argv = words.map((w) => {
    const r = redact(w);
    if (r.hits.length > 0) hidden = true;
    return r.text;
  });
  const joined = redact(words.join(' '));
  if (joined.hits.length > 0) hidden = true;
  return { text: hidden ? argv.map(shownWord).join(' ') : words.map(shownWord).join(' '), argv, hidden };
}

/** A script body as it is read before approving: one line, no control or invisible character, secrets hidden. */
function shownBody(body: string): { text: string; hidden: boolean } {
  const plain = withoutInvisibles(withoutControls(body)).replace(/\s+/g, ' ').trim();
  const r = redactHead(plain, BODY_MAX);
  return { text: r.text, hidden: r.hits.length > 0 || plain.length > BODY_MAX };
}

interface Extra {
  runs?: string[];
  /** Something it runs holds a value the filter hid, or is too long to read. */
  hidden?: boolean;
  /** Something it runs listens beyond this computer. */
  network?: boolean;
}

/** A command candidate: the program found, the line shown, what it runs, why it is blocked when it is. */
function commandCandidate(
  base: { id: string; source: PreviewSource; cwd: string; port?: number; path?: string },
  program: string,
  args: readonly string[],
  input: CandidateInput,
  extra: Extra = {},
): Candidate {
  const display = shown([program, ...args]);
  const cand: Candidate = { ...base, text: display.text, ...(extra.runs ? { runs: extra.runs } : {}) };
  if (display.hidden || extra.hidden || display.text.includes(HIDDEN) || args.some((a) => a.includes(HIDDEN)))
    return { ...cand, blocked: { key: 'preview.blocked.hidden' } };
  if (base.cwd !== input.root && !inside(input.root, base.cwd))
    return { ...cand, blocked: { key: 'preview.blocked.outside' } };
  if (runsInlineCode(program, args))
    return { ...cand, blocked: { key: 'preview.blocked.inline', params: { program } } };
  if (extra.network || opensToNetwork(args)) return { ...cand, blocked: { key: 'preview.blocked.network' } };
  const found = resolveProgram(program, base.cwd, input.root, input.host);
  if (!found.ok)
    return {
      ...cand,
      blocked:
        found.why === 'outside'
          ? { key: 'preview.blocked.outside' }
          : { key: 'preview.blocked.notFound', params: { program } },
    };
  const argv = [found.file, ...args];
  const withRuns: Candidate = { ...cand, argv: [...argv], runs: extra.runs ?? [argv.map(shownWord).join(' ')] };
  if (runsInlineCode(found.file, args))
    return { ...withRuns, blocked: { key: 'preview.blocked.inline', params: { program } } };
  const run = runnable(argv, input.host);
  if (!run.ok) return { ...withRuns, blocked: { key: 'preview.blocked.shell', params: { program } } };
  return { ...withRuns, run };
}

/** An id or a line of a launch entry whose text hides or reorders characters: each one written out. */
const visible = (s: string): string => redact(visibleControls(s)).text;

function launchCandidates(input: CandidateInput): Candidate[] {
  const configs = (input.launch ?? readLaunchFile)(input.root);
  return configs.map((c) => {
    if (c.unreadable)
      return {
        id: `launch:${visible(c.name)}`.slice(0, ID_MAX),
        source: 'launch',
        text: visible([c.runtimeExecutable, ...c.runtimeArgs].join(' ')),
        cwd: input.root,
        blocked: { key: 'preview.blocked.unreadable' },
      };
    const cwd = c.cwd === undefined ? input.root : path.resolve(input.root, c.cwd);
    const first = firstPath(c.url);
    const port = c.port ?? first.port;
    return commandCandidate(
      {
        id: `launch:${c.name}`,
        source: 'launch',
        cwd,
        ...(port !== undefined ? { port } : {}),
        ...(first.path !== undefined ? { path: first.path } : {}),
      },
      c.runtimeExecutable,
      c.runtimeArgs,
      input,
    );
  });
}

function scriptCandidates(input: CandidateInput, scripts: Record<string, string>): Candidate[] {
  const pm = packageManager(input.root);
  const prePost = runsPrePost(pm, input.root);
  const out: Candidate[] = [];
  for (const name of ['dev', 'start']) {
    const script = scripts[name];
    if (script === undefined) continue;
    const runs: string[] = [];
    let hidden = false;
    let network = false;
    for (const part of prePost ? [`pre${name}`, name, `post${name}`] : [name]) {
      const body = scripts[part];
      if (body === undefined) continue;
      const s = shownBody(body);
      runs.push(`${part}: ${s.text}`);
      if (s.hidden) hidden = true;
      if (opensToNetwork(body.trim().split(/\s+/))) network = true;
    }
    const words = plainWords(script);
    const port = scriptCommand(input.map, name)?.port ?? (words ? portOfWords(words) : undefined);
    out.push(
      commandCandidate(
        { id: `script:${name}`, source: 'script', cwd: input.root, ...(port !== undefined ? { port } : {}) },
        pm,
        ['run', name],
        input,
        { runs, hidden, network },
      ),
    );
  }
  return out;
}

// --- Python, from the map's framework facts --------------------------------------------------------

type PythonTool = 'uvicorn' | 'flask' | 'django';
const PYTHON_PORT: Readonly<Record<PythonTool, number>> = { uvicorn: 8000, flask: 5000, django: 8000 };
const IDENT = /^[A-Za-z_][A-Za-z0-9_]*$/;

/** The object a route line is declared on: `@app.get("/")`, `app.add_api_route(…)`, `@app.route(…)`. */
function objectOf(excerpt: string): string | undefined {
  return /^\s*@?([A-Za-z_][A-Za-z0-9_]*)\.[A-Za-z_]+\(/.exec(excerpt)?.[1];
}

/** `app/main.py` under the folder `base` as a module, `app.main`; undefined when a part is not a Python name. */
function moduleOf(rel: string, base: string): string | undefined {
  if (!rel.endsWith('.py')) return undefined;
  const under = base === '' ? rel : rel.startsWith(`${base}/`) ? rel.slice(base.length + 1) : undefined;
  if (under === undefined) return undefined;
  const parts = under.slice(0, -3).split('/');
  if (parts[parts.length - 1] === '__init__') parts.pop();
  return parts.length > 0 && parts.every((p) => IDENT.test(p)) ? parts.join('.') : undefined;
}

/**
 * `<module>:<object>` of the app a framework's routes are declared on, from the map: an endpoint of that
 * framework declared on the app itself (no `router` fact), its file and the object its line names.
 */
function appOf(map: ProjectMap, framework: 'fastapi' | 'flask', base: string): string | undefined {
  for (const n of map.nodes) {
    if (n.kind !== 'endpoint' || n.facts.framework !== framework || n.facts.router !== undefined) continue;
    const rel = n.path ?? n.evidence[0]?.path;
    const object = objectOf(n.evidence[0]?.excerpt ?? '');
    const module = rel === undefined ? undefined : moduleOf(rel, base);
    if (object !== undefined && module !== undefined) return `${module}:${object}`;
  }
  return undefined;
}

/** The Python to run with, as written: the project's own environment first, then the one on PATH. */
function pythonProgram(cwd: string, root: string, host: CommandHost): string {
  const win = host.platform === 'win32';
  const inVenv = win ? ['Scripts', 'python.exe'] : ['bin', 'python'];
  for (const dir of cwd === root ? [cwd] : [cwd, root]) {
    for (const venv of ['.venv', 'venv']) {
      const rel = path.relative(cwd, path.join(dir, venv, ...inVenv));
      if (resolveProgram(rel, cwd, root, host).ok) return rel;
    }
  }
  const names = win ? ['python', 'py'] : ['python3', 'python'];
  return names.find((n) => resolveProgram(n, cwd, root, host).ok) ?? (names[0] as string);
}

const folderOf = (root: string, rel: string): string => (rel === '' ? root : path.join(root, ...rel.split('/')));

/** The framework's folders in the map, then the project root. */
function bases(map: ProjectMap, framework: string): string[] {
  const out = map.stacks.filter((s) => s.kind === 'framework' && s.name === framework).map((s) => s.path);
  return out.length === 0 ? [] : [...new Set([...out, ''])];
}

/**
 * The Python servers the map's facts name, each as a command the engine writes, listening on 127.0.0.1
 * only: `python -m uvicorn <module>:<app> --host 127.0.0.1 --port 8000` for FastAPI, `python -m flask
 * --app <module>:<app> run --host 127.0.0.1 --port 5000` for Flask, `python manage.py runserver
 * 127.0.0.1:8000` for Django where `manage.py` is. A server whose app the facts do not name is left out.
 */
function pythonCandidates(input: CandidateInput): Candidate[] {
  const map = input.map;
  if (!map) return [];
  const out: Candidate[] = [];
  const add = (tool: PythonTool, cwd: string, args: (port: number) => string[]) => {
    const port = PYTHON_PORT[tool];
    out.push(
      commandCandidate(
        { id: `python:${tool}`, source: 'python', cwd, port },
        pythonProgram(cwd, input.root, input.host),
        args(port),
        input,
      ),
    );
  };
  for (const base of bases(map, 'fastapi')) {
    const app = appOf(map, 'fastapi', base);
    if (app === undefined) continue;
    add('uvicorn', folderOf(input.root, base), (p) => [
      '-m',
      'uvicorn',
      app,
      '--host',
      '127.0.0.1',
      '--port',
      String(p),
    ]);
    break;
  }
  for (const base of bases(map, 'flask')) {
    const app = appOf(map, 'flask', base);
    if (app === undefined) continue;
    add('flask', folderOf(input.root, base), (p) => [
      '-m',
      'flask',
      '--app',
      app,
      'run',
      '--host',
      '127.0.0.1',
      '--port',
      String(p),
    ]);
    break;
  }
  for (const base of bases(map, 'django')) {
    const cwd = folderOf(input.root, base);
    if (!exists(path.join(cwd, 'manage.py'))) continue;
    add('django', cwd, (p) => ['manage.py', 'runserver', `127.0.0.1:${p}`]);
    break;
  }
  return out;
}

/** Every candidate of the project, in the order of decision 0030 item 4; ids are unique. */
export function gatherCandidates(input: CandidateInput): Candidate[] {
  const scripts = packageScripts(input.root);
  const all = [...launchCandidates(input), ...scriptCandidates(input, scripts), ...pythonCandidates(input)];
  if (isStaticSite(input.root, input.map, scripts))
    all.push({ id: 'static', source: 'static', text: input.root, cwd: input.root });
  const out: Candidate[] = [];
  const ids = new Set<string>();
  for (const c of all) {
    if (ids.has(c.id)) continue;
    ids.add(c.id);
    out.push(c);
  }
  return out;
}
