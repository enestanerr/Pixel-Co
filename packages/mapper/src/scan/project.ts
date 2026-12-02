// What the project's manifests say, read once per full scan: declared dependencies with the version
// their lock file pins, npm packages and workspaces, TypeScript path mappings, Python projects and
// the subprojects of a repository with several apps (docs/10 §2.1, §3, §5, §8.1).
import { redactClip } from '@seyir/core';
import type { TsPaths } from '../graph/resolve.ts';
import { joinRel } from '../graph/resolve.ts';
import {
  baseOf,
  type Dep,
  dirOf,
  type LockVersions,
  type NpmManifest,
  normalizePy,
  packageLockVersions,
  parsePackageLock,
  parsePnpmImporters,
  pnpmLockVersions,
  readCargo,
  readComposer,
  readComposerLock,
  readCsproj,
  readGemfile,
  readGemfileLock,
  readGoMod,
  readJsonc,
  readPackageJson,
  readPipfile,
  readPipfileLock,
  readPnpmWorkspace,
  readPom,
  readPyProject,
  readRequirements,
  readTomlLock,
  readYarnLock,
} from './manifests.ts';
import type { YamlValue } from './yaml.ts';

export interface DeclaredDep extends Dep {
  /** Exact, from the nearest lock file; else absent and `spec` stands. */
  locked?: string;
}

export interface ProjectInfo {
  npm: NpmManifest[];
  deps: DeclaredDep[];
  pyScripts: Array<{ file: string; name: string; command: string }>;
  pyNames: Record<string, string>;
  tsconfigs: TsPaths[];
  workspaceGlobs: string[];
  /** Files every manifest of the project is in: the subproject test reads them. */
  manifests: string[];
  /** Scripts a page loads (`<script src>` of an `index.html`): entry points. */
  htmlEntries: string[];
}

/** Manifest names; a file of one of these makes its folder a project of its own. */
export const MANIFEST =
  /^(package\.json|pyproject\.toml|setup\.py|setup\.cfg|Pipfile|requirements\.txt|go\.mod|Cargo\.toml|Gemfile|composer\.json|pom\.xml|[^/]+\.csproj)$/;

const LOCKS = new Set([
  'pnpm-lock.yaml',
  'package-lock.json',
  'npm-shrinkwrap.json',
  'yarn.lock',
  'uv.lock',
  'poetry.lock',
  'Pipfile.lock',
  'Cargo.lock',
  'Gemfile.lock',
  'composer.lock',
]);

/** Files the project info is read from; nothing else is opened in the main thread. */
export function isProjectFile(rel: string): boolean {
  const name = baseOf(rel);
  return (
    MANIFEST.test(name) ||
    /^requirements[^/]*\.txt$/.test(name) ||
    LOCKS.has(name) ||
    name === 'pnpm-workspace.yaml' ||
    /^(tsconfig|jsconfig)[^/]*\.json$/.test(name) ||
    name === 'index.html' ||
    /^(docker-)?compose(\.[^/]+)?\.ya?ml$/i.test(name)
  );
}

export const isLockFile = (rel: string): boolean => LOCKS.has(baseOf(rel));

/** A test of folder paths, made from a workspace glob. */
export interface PathTest {
  test(path: string): boolean;
}

/** A longer workspace glob, or one with more parts, matches nothing (a manifest may be hostile). */
const MAX_GLOB_LENGTH = 512;
const MAX_GLOB_PARTS = 32;

/** Whether `name` (one path part) matches `pattern`, where `*` is any run of characters. */
function wildcard(pattern: string, name: string): boolean {
  let p = 0;
  let n = 0;
  let star = -1;
  let mark = 0;
  while (n < name.length) {
    if (p < pattern.length && pattern[p] !== '*' && pattern[p] === name[n]) {
      p++;
      n++;
    } else if (p < pattern.length && pattern[p] === '*') {
      star = p++;
      mark = n;
    } else if (star >= 0) {
      p = star + 1;
      n = ++mark;
    } else return false;
  }
  while (pattern[p] === '*') p++;
  return p === pattern.length;
}

/**
 * A glob of `apps/*` or `packages/**` as a test of folder paths: `*` stays within one folder name,
 * `**` alone between slashes stands for any number of folders. Matched part by part, never by a
 * regular expression that backtracks, so a hostile glob costs what a plain one does (decision 0022).
 */
export function globTest(glob: string): PathTest {
  const g = glob.replace(/^\.\//, '').replace(/\/+$/, '');
  const raw = g === '' ? [] : g.split('/');
  if (g.length > MAX_GLOB_LENGTH || raw.length > MAX_GLOB_PARTS) return { test: () => false };
  const parts = raw.filter((p, i) => !(p === '**' && raw[i - 1] === '**'));
  return {
    test(path) {
      const names = path === '' ? [] : path.split('/');
      // reach[j]: the parts so far match the first j names.
      let reach: boolean[] = names.map(() => false);
      reach.push(false);
      reach[0] = true;
      for (const part of parts) {
        const next: boolean[] = reach.map(() => false);
        if (part === '**') {
          let any = false;
          for (let j = 0; j < reach.length; j++) {
            any ||= reach[j] === true;
            next[j] = any;
          }
        } else {
          for (let j = 0; j < names.length; j++) if (reach[j] && wildcard(part, names[j] ?? '')) next[j + 1] = true;
        }
        reach = next;
      }
      return reach[names.length] === true;
    },
  };
}

type Read = (rel: string, lock: boolean) => Promise<string | undefined>;

function nearestLock(dir: string, names: readonly string[], files: ReadonlySet<string>): string | undefined {
  let d = dir;
  for (;;) {
    for (const n of names) {
      const rel = d === '' ? n : `${d}/${n}`;
      if (files.has(rel)) return rel;
    }
    if (d === '') return undefined;
    d = dirOf(d);
  }
}

const rel = (from: string, to: string): string => (from === '' ? to : to === from ? '' : to.slice(from.length + 1));

export async function readProjectInfo(files: ReadonlySet<string>, read: Read): Promise<ProjectInfo> {
  const sorted = [...files].filter(isProjectFile).sort();
  const npm: NpmManifest[] = [];
  const deps: DeclaredDep[] = [];
  const pyScripts: ProjectInfo['pyScripts'] = [];
  const pyNames: Record<string, string> = {};
  const workspaceGlobs: string[] = [];
  const manifests: string[] = [];
  const htmlEntries: string[] = [];
  const configs = new Map<string, Record<string, unknown>>();

  for (const file of sorted) {
    const name = baseOf(file);
    if (isLockFile(file)) continue;
    const text = await read(file, false);
    if (text === undefined) continue;
    if (MANIFEST.test(name) || /^requirements[^/]*\.txt$/.test(name)) manifests.push(file);
    if (name === 'package.json') {
      const r = readPackageJson(file, text);
      if (r.manifest) {
        npm.push(r.manifest);
        if (r.manifest.dir === '') workspaceGlobs.push(...r.manifest.workspaces);
      }
      deps.push(...r.deps);
    } else if (name === 'pnpm-workspace.yaml' && dirOf(file) === '') {
      workspaceGlobs.push(...readPnpmWorkspace(text));
    } else if (name === 'pyproject.toml') {
      const p = readPyProject(file, text);
      deps.push(...p.deps);
      for (const s of p.scripts) pyScripts.push({ file, name: s.name, command: s.command });
      if (p.name) pyNames[dirOf(file)] = p.name;
    } else if (/^requirements[^/]*\.txt$/.test(name)) deps.push(...readRequirements(file, text));
    else if (name === 'Pipfile') deps.push(...readPipfile(file, text));
    else if (name === 'go.mod') deps.push(...readGoMod(file, text));
    else if (name === 'Cargo.toml') deps.push(...readCargo(file, text));
    else if (name === 'Gemfile') deps.push(...readGemfile(file, text));
    else if (name === 'composer.json') deps.push(...readComposer(file, text));
    else if (name.endsWith('.csproj')) deps.push(...readCsproj(file, text));
    else if (name === 'pom.xml') deps.push(...readPom(file, text));
    else if (/^(tsconfig|jsconfig)[^/]*\.json$/.test(name)) {
      const json = readJsonc(text);
      if (json && typeof json === 'object' && !Array.isArray(json)) configs.set(file, json as Record<string, unknown>);
    } else if (name === 'index.html') {
      for (const m of text.matchAll(/<script\b[^>]*\bsrc=["']([^"']+)["']/gi)) {
        const src = m[1] ?? '';
        if (/^[a-z]+:|^\/\//i.test(src)) continue;
        const target = src.startsWith('/') ? joinRel(dirOf(file), src.slice(1)) : joinRel(dirOf(file), src);
        if (target !== undefined) htmlEntries.push(target);
      }
    }
  }

  // Exact versions from the nearest lock file of the dependency's ecosystem. Each lock file is read
  // and parsed once, however many folders it serves (a monorepo's lock may be 16 MiB).
  const cache = new Map<string, LockVersions | Map<string, string>>();
  const parsed = new Map<
    string,
    { kind: 'pnpm'; doc: YamlValue } | { kind: 'npm'; doc: unknown } | Map<string, string>
  >();
  const lockFor = async (lock: string, importer: string): Promise<LockVersions | Map<string, string>> => {
    const key = `${lock}\u0000${importer}`;
    const had = cache.get(key);
    if (had) return had;
    let p = parsed.get(lock);
    if (p === undefined) {
      const text = (await read(lock, true)) ?? '';
      const name = baseOf(lock);
      p =
        name === 'pnpm-lock.yaml'
          ? { kind: 'pnpm', doc: parsePnpmImporters(text) }
          : name === 'package-lock.json' || name === 'npm-shrinkwrap.json'
            ? { kind: 'npm', doc: parsePackageLock(text) }
            : name === 'yarn.lock'
              ? readYarnLock(text)
              : name === 'uv.lock' || name === 'poetry.lock'
                ? readTomlLock(text, true)
                : name === 'Pipfile.lock'
                  ? readPipfileLock(text)
                  : name === 'Cargo.lock'
                    ? readTomlLock(text, false)
                    : name === 'Gemfile.lock'
                      ? readGemfileLock(text)
                      : readComposerLock(text);
      parsed.set(lock, p);
    }
    const v =
      p instanceof Map
        ? p
        : p.kind === 'pnpm'
          ? pnpmLockVersions(p.doc, importer)
          : packageLockVersions(p.doc, importer);
    cache.set(key, v);
    return v;
  };
  const LOCK_NAMES: Readonly<Record<string, readonly string[]>> = {
    npm: ['pnpm-lock.yaml', 'package-lock.json', 'npm-shrinkwrap.json', 'yarn.lock'],
    pypi: ['uv.lock', 'poetry.lock', 'Pipfile.lock'],
    cargo: ['Cargo.lock'],
    rubygems: ['Gemfile.lock'],
    packagist: ['composer.lock'],
  };
  for (const d of deps) {
    const names = LOCK_NAMES[d.ecosystem];
    if (!names) continue;
    const dir = dirOf(d.manifest);
    const lock = nearestLock(dir, names, files);
    if (!lock) continue;
    const versions = await lockFor(lock, rel(dirOf(lock), dir));
    const v =
      baseOf(lock) === 'yarn.lock'
        ? versions.get(`${d.name}@${d.spec ?? ''}`)
        : versions.get(d.ecosystem === 'pypi' ? normalizePy(d.name) : d.name);
    if (v) d.locked = v;
  }
  // A range can be a git URL with a token in it; what leaves this function is filtered.
  for (const d of deps) {
    if (d.spec !== undefined) d.spec = redactClip(d.spec, 200);
    if (d.locked !== undefined) d.locked = redactClip(d.locked, 200);
  }

  return { npm, deps, pyScripts, pyNames, tsconfigs: tsPaths(configs), workspaceGlobs, manifests, htmlEntries };
}

/** Effective `paths` and `baseUrl` of each `tsconfig.json`, following `extends` inside the project. */
function tsPaths(configs: ReadonlyMap<string, Record<string, unknown>>): TsPaths[] {
  const out: TsPaths[] = [];
  const opts = (c: Record<string, unknown>) =>
    c.compilerOptions && typeof c.compilerOptions === 'object' ? (c.compilerOptions as Record<string, unknown>) : {};
  for (const file of configs.keys()) {
    const name = baseOf(file);
    if (name !== 'tsconfig.json' && name !== 'jsconfig.json') continue;
    let paths: { value: Record<string, unknown>; dir: string } | undefined;
    let baseUrl: string | undefined;
    const seen = new Set<string>();
    for (let at: string | undefined = file; at && !seen.has(at); ) {
      seen.add(at);
      const c = configs.get(at);
      if (!c) break;
      const o = opts(c);
      if (!paths && o.paths && typeof o.paths === 'object')
        paths = { value: o.paths as Record<string, unknown>, dir: dirOf(at) };
      if (baseUrl === undefined && typeof o.baseUrl === 'string') baseUrl = joinRel(dirOf(at), o.baseUrl);
      const ext = typeof c.extends === 'string' ? c.extends : undefined;
      if (!ext?.startsWith('.')) break;
      const target = joinRel(dirOf(at), ext);
      at = target === undefined ? undefined : target.endsWith('.json') ? target : `${target}.json`;
    }
    if (!paths && baseUrl === undefined) continue;
    const entries: Array<[string, string[]]> = Object.entries(paths?.value ?? {}).map(([k, v]) => [
      k,
      Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : [],
    ]);
    const t: TsPaths = { dir: dirOf(file), base: baseUrl ?? paths?.dir ?? dirOf(file), paths: entries };
    if (baseUrl !== undefined) t.baseUrl = baseUrl;
    out.push(t);
  }
  return out;
}
