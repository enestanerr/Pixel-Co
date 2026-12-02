// Manifests and lock files (docs/10 §3, §8.1): what each folder declares it depends on, the exact
// version a lock file pins, the scripts it can run, the workspace it belongs to. Every reader
// is forgiving: a file it cannot read gives nothing, never an exception.
import { redactClip } from '@seyir/core';
import { parseToml, type TomlTable, type TomlValue, tomlList, tomlTable, tomlText } from './toml.ts';
import { asList, asMap, asText, parseYaml, type YamlValue } from './yaml.ts';

export type Ecosystem = 'npm' | 'pypi' | 'go' | 'cargo' | 'rubygems' | 'packagist' | 'nuget' | 'maven';

export interface Dep {
  name: string;
  ecosystem: Ecosystem;
  /** The declared range, as written; absent when the manifest names no version. */
  spec?: string;
  dev: boolean;
  /** The manifest that declares it, project-relative. */
  manifest: string;
  line: number;
  /** The declaring line, trimmed. */
  excerpt: string;
}

export interface NpmManifest {
  file: string;
  dir: string;
  name?: string;
  scripts: Record<string, string>;
  workspaces: string[];
  packageManager?: string;
  /** Entry files the manifest names (`main`, `module`, `bin`, `exports`), relative to `dir`. */
  entries: string[];
  /** `exports` as written, for resolving imports of a workspace package. */
  exports?: unknown;
  main?: string;
  module?: string;
  types?: string;
  engines?: Record<string, string>;
}

/** The folder of a project-relative path; `''` for the root. */
export const dirOf = (rel: string): string => (rel.includes('/') ? rel.slice(0, rel.lastIndexOf('/')) : '');
export const baseOf = (rel: string): string => rel.slice(rel.lastIndexOf('/') + 1);

/** 1-based line of the first line matching `test` at or after `from`, else `fallback`. */
function lineOf(lines: readonly string[], test: (l: string) => boolean, from = 0, fallback = 1): number {
  for (let i = from; i < lines.length; i++) if (test(lines[i] ?? '')) return i + 1;
  return fallback;
}

/** An evidence line: filtered (a token in a git URL or a registry line is hidden) and clipped. */
const clipLine = (s: string): string => redactClip(s.trim(), 160);

/** A JSON key and its colon; keys longer than this are not placed (their line is the section's). */
const JSON_KEY = /"((?:[^"\\\n]|\\.){0,512})"\s*:/g;

/**
 * Where each key of `section` sits: the first `"name":` line after the line that opens it, found in
 * one pass over the lines (a manifest may hold tens of thousands of keys); `fallback` for the rest.
 */
export function jsonKeyLines(lines: readonly string[], section: string): { line: (name: string) => number } {
  const open = lineOf(lines, (l) => l.includes(`"${section}"`), 0, 0);
  const at = new Map<string, number>();
  for (let i = open; i < lines.length; i++) {
    for (const m of (lines[i] ?? '').matchAll(JSON_KEY)) {
      const key = m[1];
      if (key !== undefined && !at.has(key)) at.set(key, i + 1);
    }
  }
  return { line: (name) => at.get(name) ?? (open || 1) };
}

// --- npm ------------------------------------------------------------------------------------

/** Entry paths named by `exports`, whatever its shape. */
function exportTargets(value: unknown, out: string[]): void {
  if (typeof value === 'string') out.push(value);
  else if (Array.isArray(value)) for (const v of value) exportTargets(v, out);
  else if (value && typeof value === 'object') for (const v of Object.values(value)) exportTargets(v, out);
}

const NPM_SECTIONS: ReadonlyArray<readonly [string, boolean]> = [
  ['dependencies', false],
  ['devDependencies', true],
  ['optionalDependencies', false],
];

export function readPackageJson(file: string, text: string): { manifest?: NpmManifest; deps: Dep[] } {
  let json: Record<string, unknown>;
  try {
    const parsed: unknown = JSON.parse(text);
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return { deps: [] };
    json = parsed as Record<string, unknown>;
  } catch {
    return { deps: [] };
  }
  const lines = text.split(/\r?\n/);
  const dir = dirOf(file);
  const deps: Dep[] = [];
  for (const [section, dev] of NPM_SECTIONS) {
    const block = json[section];
    if (!block || typeof block !== 'object') continue;
    const where = jsonKeyLines(lines, section);
    for (const [name, spec] of Object.entries(block as Record<string, unknown>)) {
      if (typeof spec !== 'string') continue;
      const line = where.line(name);
      deps.push({ name, ecosystem: 'npm', spec, dev, manifest: file, line, excerpt: clipLine(lines[line - 1] ?? '') });
    }
  }
  const scripts: Record<string, string> = {};
  if (json.scripts && typeof json.scripts === 'object') {
    for (const [k, v] of Object.entries(json.scripts as Record<string, unknown>))
      if (typeof v === 'string') scripts[k] = v;
  }
  const ws = json.workspaces;
  const workspaces = Array.isArray(ws)
    ? ws.filter((w): w is string => typeof w === 'string')
    : ws && typeof ws === 'object' && Array.isArray((ws as { packages?: unknown }).packages)
      ? ((ws as { packages: unknown[] }).packages.filter((w) => typeof w === 'string') as string[])
      : [];
  const entries: string[] = [];
  for (const k of ['main', 'module', 'browser'] as const)
    if (typeof json[k] === 'string') entries.push(json[k] as string);
  if (typeof json.bin === 'string') entries.push(json.bin);
  else if (json.bin && typeof json.bin === 'object') exportTargets(json.bin, entries);
  exportTargets(json.exports, entries);
  const str = (k: string) => (typeof json[k] === 'string' ? (json[k] as string) : undefined);
  const engines =
    json.engines && typeof json.engines === 'object'
      ? Object.fromEntries(
          Object.entries(json.engines as Record<string, unknown>).filter(([, v]) => typeof v === 'string'),
        )
      : undefined;
  const manifest: NpmManifest = { file, dir, scripts, workspaces, entries: entries.map(normalizeEntry) };
  const name = str('name');
  if (name) manifest.name = name;
  const pm = str('packageManager');
  if (pm) manifest.packageManager = pm;
  if (json.exports !== undefined) manifest.exports = json.exports;
  const main = str('main');
  if (main) manifest.main = main;
  const mod = str('module');
  if (mod) manifest.module = mod;
  const types = str('types') ?? str('typings');
  if (types) manifest.types = types;
  if (engines && Object.keys(engines).length > 0) manifest.engines = engines as Record<string, string>;
  return { manifest, deps };
}

const normalizeEntry = (p: string): string => p.replace(/^\.\//, '');

/** `pnpm-workspace.yaml`: its `packages` globs. */
export function readPnpmWorkspace(text: string): string[] {
  return asList(asMap(parseYaml(text)).packages)
    .map(asText)
    .filter((p): p is string => p !== undefined);
}

/** Lock file versions for one folder's declarations: name → exact version. */
export type LockVersions = Map<string, string>;

/** `package-lock.json`: v2 and v3 `packages`, v1 `dependencies`. `importer` is the manifest's folder,
 * relative to the lock file's folder. */
export function readPackageLock(text: string, importer: string): LockVersions {
  return packageLockVersions(parsePackageLock(text), importer);
}

/** A `package-lock.json` parsed once, for every folder it serves; undefined when it is not JSON. */
export function parsePackageLock(text: string): unknown {
  try {
    return JSON.parse(text) as unknown;
  } catch {
    return undefined;
  }
}

export function packageLockVersions(parsed: unknown, importer: string): LockVersions {
  const out: LockVersions = new Map();
  if (!parsed || typeof parsed !== 'object') return out;
  const json = parsed as {
    packages?: Record<string, { version?: unknown }>;
    dependencies?: Record<string, { version?: unknown }>;
  };
  const pkgs = json.packages;
  if (pkgs && typeof pkgs === 'object') {
    const local = importer === '' ? 'node_modules/' : `${importer}/node_modules/`;
    for (const [key, entry] of Object.entries(pkgs)) {
      const version = typeof entry?.version === 'string' ? entry.version : undefined;
      if (!version) continue;
      for (const prefix of [local, 'node_modules/']) {
        if (!key.startsWith(prefix)) continue;
        const name = key.slice(prefix.length);
        if (name.includes('/node_modules/')) continue;
        if (prefix === local || !out.has(name)) out.set(name, version);
      }
    }
  } else if (json.dependencies && typeof json.dependencies === 'object') {
    for (const [name, entry] of Object.entries(json.dependencies)) {
      if (typeof entry?.version === 'string') out.set(name, entry.version);
    }
  }
  return out;
}

/**
 * `pnpm-lock.yaml` v5–v9: `importers.<folder>.<section>.<name>.version`, v5 with a bare string; a lock
 * of one project without workspaces (v5, v6) keeps the sections of `.` at its top level.
 */
export function readPnpmLock(text: string, importer: string): LockVersions {
  return pnpmLockVersions(parsePnpmImporters(text), importer);
}

/** A section of a pnpm lock longer than this is not read: exact versions then come from no lock. */
export const MAX_PNPM_IMPORTERS_BYTES = 4 * 1024 * 1024;

const PNPM_SECTIONS = ['dependencies', 'devDependencies', 'optionalDependencies'] as const;

/** The text of a top-level section of a YAML file after its `name:` line, up to the next top-level key. */
function topSection(text: string, name: string): string | undefined {
  const start = new RegExp(`^${name}:[ \\t]*(?:#[^\\n]*)?\\r?$`, 'm').exec(text);
  if (!start) return undefined;
  const rest = text.slice(start.index + start[0].length);
  const end = /\n(?=[^\s#])/.exec(rest);
  return end ? rest.slice(0, end.index) : rest;
}

/**
 * The importers of a pnpm lock, parsed alone and once for every folder they serve: the `packages:`
 * and `snapshots:` after them are most of the file and say nothing the map uses.
 */
export function parsePnpmImporters(text: string): YamlValue {
  const importers = topSection(text, 'importers');
  if (importers !== undefined) {
    if (importers.length > MAX_PNPM_IMPORTERS_BYTES) return {};
    return asMap(parseYaml(`importers:${importers}`)).importers ?? {};
  }
  const root: { [key: string]: YamlValue } = {};
  for (const section of PNPM_SECTIONS) {
    const body = topSection(text, section);
    if (body === undefined || body.length > MAX_PNPM_IMPORTERS_BYTES) continue;
    root[section] = asMap(parseYaml(`${section}:${body}`))[section] ?? {};
  }
  return Object.keys(root).length > 0 ? { '.': root } : {};
}

export function pnpmLockVersions(importersSection: YamlValue, importer: string): LockVersions {
  const out: LockVersions = new Map();
  const importers = asMap(importersSection);
  const at = asMap(importers[importer === '' ? '.' : importer]);
  for (const section of PNPM_SECTIONS) {
    for (const [name, entry] of Object.entries(asMap(at[section]))) {
      const raw = typeof entry === 'string' ? entry : asText(asMap(entry).version);
      if (!raw || raw.startsWith('link:') || raw.startsWith('file:')) continue;
      // Peers after the version: `(react@19.0.0)` since v6, `_react@18.2.0` in v5.
      out.set(name, raw.replace(/\(.*$/, '').replace(/^(\d[^_]*)_.*$/, '$1'));
    }
  }
  return out;
}

/** `yarn.lock`, classic and berry: `name@range` → version. */
export function readYarnLock(text: string): Map<string, string> {
  const out = new Map<string, string>();
  let heads: string[] = [];
  for (const line of text.split(/\r?\n/)) {
    if (line === '' || line.startsWith('#')) continue;
    if (!line.startsWith(' ')) {
      heads = line
        .replace(/:$/, '')
        .split(/,\s*/)
        .map((h) => h.trim().replace(/^"|"$/g, ''));
      continue;
    }
    const m = /^\s+version:?\s+"?([^"\s]+)"?/.exec(line);
    if (m?.[1]) {
      for (const h of heads) out.set(h.replace('@npm:', '@'), m[1]);
      heads = [];
    }
  }
  return out;
}

// --- Python ---------------------------------------------------------------------------------

/** PEP 503: lower case, runs of `-`, `_` and `.` as one `-`. */
export const normalizePy = (name: string): string => name.toLowerCase().replace(/[-_.]+/g, '-');

/** A PEP 508 requirement: `name[extra] >=1.0 ; python_version < "3.12"`. */
export function pep508(req: string): { name: string; spec?: string } | undefined {
  const m = /^\s*([A-Za-z0-9][A-Za-z0-9._-]*)\s*(\[[^\]]*\])?\s*(\(?[^;@]*\)?)?/.exec(req);
  if (!m?.[1]) return undefined;
  const spec = (m[3] ?? '').replace(/[()\s]/g, '');
  return spec ? { name: m[1], spec } : { name: m[1] };
}

const DEV_GROUP = /^(dev|devel|develop|development|test|tests|testing|lint|docs?|typing|ci)$/i;

/** A Python manifest's lines and, found in one pass, the line that declares each name. */
interface PyText {
  lines: readonly string[];
  declared: Map<string, number>;
}

/** Whether the array under `key` in `table` lists requirements (what `readPyProject` reads). */
function requirementArray(table: string, key: string): boolean {
  return (
    (table === 'project' && (key === 'dependencies' || key === 'optional-dependencies')) ||
    table === 'project.optional-dependencies' ||
    table === 'dependency-groups' ||
    (table === '' && key === 'dependency-groups') ||
    (table === 'tool.uv' && key === 'dev-dependencies')
  );
}

/** Tables whose keys are requirements: Poetry's and a Pipfile's. */
const REQUIREMENT_TABLE =
  /^(?:tool\.poetry\.(?:dependencies|dev-dependencies|group\.[^.]+\.dependencies)|packages|dev-packages)$/;

/** `[`s less `]`s on a line, outside quoted text and comments: how far it opens or closes arrays. */
function bracketChange(line: string): number {
  let change = 0;
  let quote = '';
  for (let i = 0; i < line.length; i++) {
    const c = line[i];
    if (quote !== '') {
      if (c === '\\' && quote === '"') i++;
      else if (c === quote) quote = '';
    } else if (c === '"' || c === "'") quote = c;
    else if (c === '#') break;
    else if (c === '[') change++;
    else if (c === ']') change--;
  }
  return change;
}

/** The table a header line opens (`[tool.poetry.dependencies]`, `[[x]]`), or undefined. */
function tableHeader(line: string): string | undefined {
  const t = line.trim();
  const end = t.indexOf(']');
  if (!t.startsWith('[') || end < 0) return undefined;
  return t
    .slice(t.startsWith('[[') ? 2 : 1, end)
    .split('.')
    .map((p) => p.trim().replace(/^["']|["']$/g, ''))
    .join('.');
}

const QUOTED_ITEM = /(?:^|[[,])\s*["']([A-Za-z0-9][A-Za-z0-9._-]*)/g;

/**
 * The first line that declares each name: a quoted item (`"name…"` at the line start or after `[`
 * or `,`) of an array that lists requirements, or a key (`name = …`) of a table of requirements; the
 * name ends there. Not `keywords = ["fastapi"]`, not a description that names it, not the
 * `pytest-cov` line for `pytest`. One pass over the file, however many names it declares.
 */
function pyText(text: string): PyText {
  const lines = text.split(/\r?\n/);
  const declared = new Map<string, number>();
  const note = (name: string | undefined, i: number) => {
    const key = name?.toLowerCase();
    if (key && !declared.has(key)) declared.set(key, i + 1);
  };
  const items = (part: string, i: number) => {
    for (const m of part.matchAll(QUOTED_ITEM)) note(m[1], i);
  };
  let table = '';
  let open = 0; // brackets still open in the array being read
  let listing = false; // whether that array lists requirements
  lines.forEach((l, i) => {
    if (open > 0) {
      if (listing) items(l, i);
      open = Math.max(0, open + bracketChange(l));
      return;
    }
    const header = tableHeader(l);
    if (header !== undefined) {
      table = header;
      return;
    }
    const key = /^\s*["']?([A-Za-z0-9][A-Za-z0-9._-]*)["']?\s*=/.exec(l)?.[1];
    if (key === undefined) return;
    if (REQUIREMENT_TABLE.test(table)) note(key, i);
    const value = l.slice(l.indexOf('=') + 1);
    listing = requirementArray(table, key);
    if (listing) items(value, i);
    open = Math.max(0, bracketChange(value));
  });
  return { lines, declared };
}

function pyDep(out: Dep[], src: PyText, file: string, raw: string, dev: boolean, spec?: string): void {
  const parsed = spec === undefined ? pep508(raw) : { name: raw, spec };
  if (!parsed || normalizePy(parsed.name) === 'python') return;
  const line = src.declared.get(parsed.name.toLowerCase()) ?? 1;
  const dep: Dep = {
    name: parsed.name,
    ecosystem: 'pypi',
    dev,
    manifest: file,
    line,
    excerpt: clipLine(src.lines[line - 1] ?? ''),
  };
  if (parsed.spec) dep.spec = parsed.spec;
  out.push(dep);
}

const strings = (v: TomlValue | undefined): string[] =>
  tomlList(v)
    .map(tomlText)
    .filter((s): s is string => s !== undefined);

export interface PyProject {
  deps: Dep[];
  /** `[project.scripts]` and the like: name → what it runs. */
  scripts: Array<{ name: string; command: string; runner: 'console' | 'pdm' | 'taskipy' | 'hatch' | 'poetry' }>;
  name?: string;
  usesPoetry: boolean;
  usesUv: boolean;
}

export function readPyProject(file: string, text: string): PyProject {
  const t = parseToml(text);
  const src = pyText(text);
  const deps: Dep[] = [];
  const project = tomlTable(t.project);
  for (const req of strings(project.dependencies)) pyDep(deps, src, file, req, false);
  for (const [group, reqs] of Object.entries(tomlTable(project['optional-dependencies'])))
    for (const req of strings(reqs)) pyDep(deps, src, file, req, DEV_GROUP.test(group));
  for (const [group, reqs] of Object.entries(tomlTable(t['dependency-groups'])))
    for (const req of strings(reqs)) pyDep(deps, src, file, req, DEV_GROUP.test(group) || group !== 'main');
  const tool = tomlTable(t.tool);
  for (const req of strings(tomlTable(tool.uv)['dev-dependencies'])) pyDep(deps, src, file, req, true);
  const poetry = tomlTable(tool.poetry);
  const poetryDeps = (table: TomlTable, dev: boolean) => {
    for (const [name, v] of Object.entries(table)) {
      // `*` names no version, as in a Pipfile.
      const spec = tomlText(v) ?? tomlText(tomlTable(v).version) ?? '';
      pyDep(deps, src, file, name, dev, spec === '*' ? '' : spec);
    }
  };
  poetryDeps(tomlTable(poetry.dependencies), false);
  poetryDeps(tomlTable(poetry['dev-dependencies']), true);
  for (const [group, g] of Object.entries(tomlTable(poetry.group)))
    poetryDeps(tomlTable(tomlTable(g).dependencies), group !== 'main');

  const scripts: PyProject['scripts'] = [];
  const add = (table: TomlValue | undefined, runner: PyProject['scripts'][number]['runner']) => {
    for (const [name, v] of Object.entries(tomlTable(table))) {
      const command =
        tomlText(v) ??
        tomlText(tomlTable(v).cmd) ??
        tomlText(tomlTable(v).shell) ??
        strings(tomlTable(v).cmd).join(' ');
      if (command) scripts.push({ name, command, runner });
    }
  };
  add(project.scripts, 'console');
  add(poetry.scripts, 'poetry');
  add(tomlTable(tool.pdm).scripts, 'pdm');
  add(tomlTable(tool.taskipy).tasks, 'taskipy');
  add(tomlTable(tomlTable(tomlTable(tool.hatch).envs).default).scripts, 'hatch');
  const out: PyProject = { deps, scripts, usesPoetry: Object.keys(poetry).length > 0, usesUv: 'uv' in tool };
  const name = tomlText(project.name) ?? tomlText(poetry.name);
  if (name) out.name = name;
  return out;
}

/** `requirements*.txt`: one requirement a line; options, includes and editable installs skipped. */
export function readRequirements(file: string, text: string): Dep[] {
  const deps: Dep[] = [];
  const dev = /(dev|test|lint|docs)/i.test(baseOf(file)) || /(^|\/)requirements\/(dev|test)/i.test(file);
  const lines = text.split(/\r?\n/);
  lines.forEach((raw, i) => {
    // A comment after a space is dropped, and a line that ends in `\` goes on in the next one, where
    // pip-compile puts its `--hash` options; both cut by position, never by a pattern that backtracks.
    const hash = raw.search(/\s#/);
    let line = (hash >= 0 ? raw.slice(0, hash) : raw).trim();
    if (line.endsWith('\\')) line = line.slice(0, -1).trimEnd();
    if (line === '' || line.startsWith('#') || line.startsWith('-') || /^[a-z+]+:\/\//i.test(line)) return;
    const p = pep508(line);
    if (!p) return;
    const dep: Dep = { name: p.name, ecosystem: 'pypi', dev, manifest: file, line: i + 1, excerpt: clipLine(raw) };
    if (p.spec) dep.spec = p.spec;
    deps.push(dep);
  });
  return deps;
}

/** `Pipfile`: `[packages]` and `[dev-packages]`. */
export function readPipfile(file: string, text: string): Dep[] {
  const t = parseToml(text);
  const src = pyText(text);
  const deps: Dep[] = [];
  for (const [section, dev] of [
    ['packages', false],
    ['dev-packages', true],
  ] as const) {
    for (const [name, v] of Object.entries(tomlTable(t[section]))) {
      const spec = tomlText(v) ?? tomlText(tomlTable(v).version) ?? '';
      pyDep(deps, src, file, name, dev, spec === '*' ? '' : spec);
    }
  }
  return deps;
}

/** `uv.lock`, `poetry.lock`, `Cargo.lock`: `[[package]]` tables; names normalized for Python. */
export function readTomlLock(text: string, python: boolean): LockVersions {
  const out: LockVersions = new Map();
  for (const p of tomlList(parseToml(text).package)) {
    const name = tomlText(tomlTable(p).name);
    const version = tomlText(tomlTable(p).version);
    if (name && version) out.set(python ? normalizePy(name) : name, version);
  }
  return out;
}

/** `Pipfile.lock`: `default` and `develop` with `==1.2.3` pins. */
export function readPipfileLock(text: string): LockVersions {
  const out: LockVersions = new Map();
  try {
    const json = JSON.parse(text) as Record<string, Record<string, { version?: unknown }>>;
    for (const section of ['default', 'develop']) {
      for (const [name, v] of Object.entries(json[section] ?? {})) {
        if (typeof v?.version === 'string') out.set(normalizePy(name), v.version.replace(/^==/, ''));
      }
    }
  } catch {
    // unreadable lock: declared ranges stand
  }
  return out;
}

// --- Other ecosystems: inventory and libraries only (docs/10 §3) ----------------------------

export function readGoMod(file: string, text: string): Dep[] {
  const deps: Dep[] = [];
  const lines = text.split(/\r?\n/);
  let inBlock = false;
  lines.forEach((raw, i) => {
    const line = raw.trim();
    if (/^require\s*\($/.test(line)) {
      inBlock = true;
      return;
    }
    if (inBlock && line === ')') {
      inBlock = false;
      return;
    }
    const m = inBlock ? /^(\S+)\s+(v\S+)(.*)$/.exec(line) : /^require\s+(\S+)\s+(v\S+)(.*)$/.exec(line);
    if (!m?.[1] || !m[2] || /\/\/\s*indirect/.test(m[3] ?? '')) return;
    deps.push({
      name: m[1],
      ecosystem: 'go',
      spec: m[2],
      dev: false,
      manifest: file,
      line: i + 1,
      excerpt: clipLine(raw),
    });
  });
  return deps;
}

/**
 * The line of each dependency of a `Cargo.toml`, in one pass: its key in a dependency table (also a
 * dotted one, `serde.workspace = true`) or the header of its own table (`[dependencies.serde]`).
 * Keys of other tables are not taken for one.
 */
function cargoLines(lines: readonly string[]): Map<string, number> {
  const first = new Map<string, number>();
  const note = (name: string | undefined, i: number) => {
    if (name && !first.has(name)) first.set(name, i + 1);
  };
  let inDeps = false;
  lines.forEach((l, i) => {
    const t = l.trim();
    if (t.startsWith('[')) {
      const header = (t.replace(/^\[+\s*/, '').split(']')[0] ?? '').trim();
      inDeps = /^(?:dev-|build-)?dependencies$/.test(header);
      note(/^(?:dev-|build-)?dependencies\.["']?([A-Za-z0-9_-]+)["']?$/.exec(header)?.[1], i);
      return;
    }
    if (inDeps) note(/^["']?([A-Za-z0-9_-]+)["']?\s*(?:\.[^=]*)?=/.exec(t)?.[1], i);
  });
  return first;
}

export function readCargo(file: string, text: string): Dep[] {
  const t = parseToml(text);
  const lines = text.split(/\r?\n/);
  const where = cargoLines(lines);
  const deps: Dep[] = [];
  for (const [section, dev] of [
    ['dependencies', false],
    ['dev-dependencies', true],
    ['build-dependencies', true],
  ] as const) {
    for (const [name, v] of Object.entries(tomlTable(t[section]))) {
      // A crate of this project (`path = "../core"`), like a `workspace:` package, is not a library.
      if (tomlText(tomlTable(v).path) !== undefined) continue;
      const spec = tomlText(v) ?? tomlText(tomlTable(v).version);
      const at = where.get(name);
      const dep: Dep = {
        name,
        ecosystem: 'cargo',
        dev,
        manifest: file,
        line: at ?? 1,
        excerpt: clipLine(at === undefined ? '' : (lines[at - 1] ?? '')),
      };
      if (spec) dep.spec = spec;
      deps.push(dep);
    }
  }
  return deps;
}

/** The quoted constraints after a gem's name (`, '>= 7.0', '< 8'`), up to the first other argument. */
function gemConstraints(rest: string): string[] {
  const out: string[] = [];
  const next = /\s*,\s*(['"])([^'"]*)\1/y;
  for (let m = next.exec(rest); m; m = next.exec(rest)) if (m[2]) out.push(m[2]);
  return out;
}

export function readGemfile(file: string, text: string): Dep[] {
  const deps: Dep[] = [];
  // One entry per open `do` block: whether it, or a block around it, is a development group.
  const blocks: boolean[] = [];
  text.split(/\r?\n/).forEach((raw, i) => {
    const line = raw.trim();
    // The code before a comment, found by position (a block line holds no `#` in a string).
    const hash = line.search(/(^|\s)#/);
    const code = (hash >= 0 ? line.slice(0, hash) : line).trimEnd();
    const inDev = blocks.length > 0 && (blocks[blocks.length - 1] ?? false);
    if (code === 'end') {
      blocks.pop();
      return;
    }
    // A block opens on `do` or `do |x|` at the line's end: `group :development, :test do`, `platforms :mri do`.
    if (/\bdo$/.test(code) || /\bdo\s*\|[^|]*\|$/.test(code)) {
      const devGroup = /^group\s/.test(code) && /[:'"](?:development|test)\b/.test(code);
      blocks.push(inDev || devGroup);
      return;
    }
    const m = /^gem\s+(['"])([^'"]+)\1/.exec(line);
    if (!m?.[2]) return;
    const dev = inDev || /group:\s*\[?:?(development|test)/.test(line);
    const dep: Dep = { name: m[2], ecosystem: 'rubygems', dev, manifest: file, line: i + 1, excerpt: clipLine(raw) };
    const spec = gemConstraints(line.slice(m[0].length)).join(', ');
    if (spec) dep.spec = spec;
    deps.push(dep);
  });
  return deps;
}

export function readComposer(file: string, text: string): Dep[] {
  const deps: Dep[] = [];
  let json: Record<string, unknown>;
  try {
    json = JSON.parse(text) as Record<string, unknown>;
  } catch {
    return deps;
  }
  const lines = text.split(/\r?\n/);
  for (const [section, dev] of [
    ['require', false],
    ['require-dev', true],
  ] as const) {
    const block = json[section];
    if (!block || typeof block !== 'object') continue;
    const where = jsonKeyLines(lines, section);
    for (const [name, spec] of Object.entries(block as Record<string, unknown>)) {
      if (name === 'php' || name.startsWith('ext-') || typeof spec !== 'string') continue;
      const line = where.line(name);
      deps.push({
        name,
        ecosystem: 'packagist',
        spec,
        dev,
        manifest: file,
        line,
        excerpt: clipLine(lines[line - 1] ?? ''),
      });
    }
  }
  return deps;
}

const CS_INCLUDE = /\bInclude\s*=\s*"([^"]*)"/i;
const CS_VERSION = /\bVersion\s*=\s*"([^"]*)"/i;

/** The text of `<tag>…</tag>` on one line (`lower` is the line in lower case), found by position. */
function tagOnLine(line: string, lower: string, tag: string): string | undefined {
  const start = lower.indexOf(`<${tag}>`);
  if (start < 0) return undefined;
  const from = start + tag.length + 2;
  const end = lower.indexOf(`</${tag}>`, from);
  const value = end < 0 ? '' : line.slice(from, end).trim();
  return value === '' ? undefined : value;
}

/** `*.csproj`: package references, the version an attribute or a `<Version>` child. */
export function readCsproj(file: string, text: string): Dep[] {
  const deps: Dep[] = [];
  // A reference left open (`<PackageReference Include="X">`) takes its version from a child line.
  let open: Dep | undefined;
  text.split(/\r?\n/).forEach((raw, i) => {
    const lower = raw.toLowerCase();
    const at = lower.indexOf('<packagereference');
    if (open) {
      if (open.spec === undefined) {
        const child = tagOnLine(raw, lower, 'version');
        if (child) open.spec = child;
      }
      if (lower.includes('</packagereference>') || at >= 0) open = undefined;
    }
    if (at < 0) return;
    const tag = raw.slice(at);
    const name = CS_INCLUDE.exec(tag)?.[1]?.trim();
    if (!name) return;
    const dep: Dep = { name, ecosystem: 'nuget', dev: false, manifest: file, line: i + 1, excerpt: clipLine(raw) };
    const version = CS_VERSION.exec(tag)?.[1]?.trim() || tagOnLine(raw, lower, 'version');
    if (version) dep.spec = version;
    deps.push(dep);
    // Without `/>` and without its closing tag on this line, the children follow.
    const close = raw.indexOf('>', at);
    if (close > 0 && raw[close - 1] !== '/' && !lower.includes('</packagereference>', at)) open = dep;
  });
  return deps;
}

export function readPom(file: string, text: string): Dep[] {
  const deps: Dep[] = [];
  const lines = text.split(/\r?\n/);
  // Each `<dependency>` block found by position and its line counted on from the block before: one
  // pass over the file, however many blocks it has.
  const OPEN = '<dependency>';
  const CLOSE = '</dependency>';
  let at = 1;
  let counted = 0;
  for (let start = text.indexOf(OPEN), end = 0; start >= 0; start = text.indexOf(OPEN, end + CLOSE.length)) {
    end = text.indexOf(CLOSE, start);
    if (end < 0) break;
    const body = text.slice(start + OPEN.length, end);
    for (; counted < start; counted++) if (text.charCodeAt(counted) === 10) at++;
    const tag = (t: string): string | undefined => {
      const from = body.indexOf(`<${t}>`);
      if (from < 0) return undefined;
      const close = body.indexOf(`</${t}>`, from);
      const v = close < 0 ? '' : body.slice(from + t.length + 2, close).trim();
      return v === '' || v.includes('<') ? undefined : v;
    };
    const group = tag('groupId');
    const artifact = tag('artifactId');
    if (!group || !artifact) continue;
    const version = tag('version');
    const dep: Dep = {
      name: `${group}:${artifact}`,
      ecosystem: 'maven',
      dev: tag('scope') === 'test',
      manifest: file,
      line: at,
      excerpt: clipLine(lines[at - 1] ?? ''),
    };
    if (version && !version.startsWith('${')) dep.spec = version;
    deps.push(dep);
  }
  return deps;
}

export function readGemfileLock(text: string): LockVersions {
  const out: LockVersions = new Map();
  for (const line of text.split(/\r?\n/)) {
    const m = /^ {4}([A-Za-z0-9_.-]+) \(([^)\s]+)\)$/.exec(line);
    if (m?.[1] && m[2]) out.set(m[1], m[2]);
  }
  return out;
}

export function readComposerLock(text: string): LockVersions {
  const out: LockVersions = new Map();
  try {
    const json = JSON.parse(text) as Record<string, Array<{ name?: unknown; version?: unknown }>>;
    for (const section of ['packages', 'packages-dev']) {
      for (const p of json[section] ?? []) {
        if (typeof p.name === 'string' && typeof p.version === 'string') out.set(p.name, p.version.replace(/^v/, ''));
      }
    }
  } catch {
    // unreadable lock
  }
  return out;
}

/** `tsconfig.json` is JSON with comments and trailing commas. */
export function readJsonc(text: string): unknown {
  let out = '';
  let quote = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    const n = text[i + 1];
    if (quote) {
      out += c;
      if (c === '\\') {
        out += n ?? '';
        i++;
      } else if (c === '"') quote = false;
      continue;
    }
    if (c === '"') {
      quote = true;
      out += c;
    } else if (c === '/' && n === '/') {
      while (i < text.length && text[i] !== '\n') i++;
      out += '\n';
    } else if (c === '/' && n === '*') {
      i += 2;
      while (i < text.length && !(text[i] === '*' && text[i + 1] === '/')) i++;
      i++;
    } else out += c;
  }
  try {
    return JSON.parse(out.replace(/,(\s*[}\]])/g, '$1'));
  } catch {
    return undefined;
  }
}
