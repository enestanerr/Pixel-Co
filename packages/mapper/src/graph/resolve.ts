// Import resolution (docs/10 §5). A relative import goes to a file; a Python absolute import to a
// file under one of the project's package roots (`src/` layout included); a TypeScript path
// mapping, a workspace package and its `exports` to the file they name. What is left and whose
// root name a manifest declares goes to that library; anything else is counted as unresolved.
import type { ImportRef } from '../grammar/imports.ts';
import type { Grammar } from '../scan/languages.ts';
import { dirOf, type NpmManifest } from '../scan/manifests.ts';

export interface TsPaths {
  /** The tsconfig's folder: the mapping applies to files under it. */
  dir: string;
  /** Folder mapped paths resolve from: `baseUrl`, else the folder of the config that sets `paths`. */
  base: string;
  paths: Array<[pattern: string, targets: string[]]>;
  /** `baseUrl` alone also lets bare names resolve under it. */
  baseUrl?: string;
}

export interface ResolveIndex {
  files: ReadonlySet<string>;
  dirs: ReadonlySet<string>;
  /** Workspace packages by name. */
  workspaces: ReadonlyMap<string, NpmManifest>;
  /** Nearest first is chosen per file. */
  tsconfigs: readonly TsPaths[];
  /** Folders Python absolute imports resolve from. */
  pyRoots: readonly string[];
  /** npm package names some manifest declares. */
  npmDeps: ReadonlySet<string>;
  /** Python import names (`yaml`, `google.genai`) → the distribution that provides them. */
  pyModules: ReadonlyMap<string, string>;
}

export type Resolution =
  | { kind: 'file'; to: string }
  | { kind: 'library'; ecosystem: 'npm' | 'pypi'; name: string }
  /** Standard library, a runtime module or a URL scheme: no edge and not unresolved. */
  | { kind: 'builtin' }
  /** Resolved to something with no file of its own (a namespace package): no edge. */
  | { kind: 'none' }
  | { kind: 'unresolved' };

const NODE_BUILTINS = new Set(
  (
    'assert async_hooks buffer child_process cluster console constants crypto dgram diagnostics_channel dns ' +
    'domain events fs http http2 https inspector module net os path perf_hooks process punycode querystring ' +
    'readline repl stream string_decoder sys timers tls trace_events tty url util v8 vm wasi worker_threads zlib'
  ).split(' '),
);

/** Top-level names of the Python standard library (3.9–3.13). */
export const PY_STDLIB = new Set(
  (
    '__future__ __main__ _thread abc aifc argparse array ast asynchat asyncio asyncore atexit audioop base64 bdb ' +
    'binascii bisect builtins bz2 calendar cgi cgitb chunk cmath cmd code codecs codeop collections colorsys ' +
    'compileall concurrent configparser contextlib contextvars copy copyreg cProfile crypt csv ctypes curses ' +
    'dataclasses datetime dbm decimal difflib dis distutils doctest email encodings ensurepip enum errno ' +
    'faulthandler fcntl filecmp fileinput fnmatch fractions ftplib functools gc genericpath getopt getpass ' +
    'gettext glob graphlib grp gzip hashlib heapq hmac html http idlelib imaplib imghdr imp importlib inspect ' +
    'io ipaddress itertools json keyword lib2to3 linecache locale logging lzma mailbox mailcap marshal math ' +
    'mimetypes mmap modulefinder msilib msvcrt multiprocessing netrc nis nntplib ntpath numbers opcode operator ' +
    'optparse os ossaudiodev pathlib pdb pickle pickletools pipes pkgutil platform plistlib poplib posix ' +
    'posixpath pprint profile pstats pty pwd py_compile pyclbr pydoc pydoc_data pyexpat queue quopri random re ' +
    'readline reprlib resource rlcompleter runpy sched secrets select selectors shelve shlex shutil signal site ' +
    'smtpd smtplib sndhdr socket socketserver spwd sqlite3 sre_compile sre_constants sre_parse ssl stat ' +
    'statistics string stringprep struct subprocess sunau symtable sys sysconfig syslog tabnanny tarfile ' +
    'telnetlib tempfile termios textwrap threading time timeit tkinter token tokenize tomllib trace traceback ' +
    'tracemalloc tty turtle types typing unicodedata unittest urllib uu uuid venv warnings wave weakref ' +
    'webbrowser winreg winsound wsgiref xdrlib xml xmlrpc zipapp zipfile zipimport zlib zoneinfo'
  ).split(' '),
);

/** Joins and normalizes a project-relative path; `undefined` when it climbs out of the project. */
export function joinRel(dir: string, spec: string): string | undefined {
  const out: string[] = dir === '' ? [] : dir.split('/');
  for (const part of spec.split('/')) {
    if (part === '' || part === '.') continue;
    if (part === '..') {
      if (out.length === 0) return undefined;
      out.pop();
    } else out.push(part);
  }
  return out.join('/');
}

const SCRIPT_EXT = ['.ts', '.tsx', '.mts', '.cts', '.d.ts', '.js', '.jsx', '.mjs', '.cjs', '.json'];

/** The files an import of `base` may mean, in the order a bundler tries them. */
function scriptCandidates(base: string): string[] {
  const out = [base];
  for (const ext of SCRIPT_EXT) out.push(base + ext);
  const m = /\.(m|c)?jsx?$/.exec(base);
  if (m) {
    const stem = base.slice(0, -m[0].length);
    const ts = m[0].replace('js', 'ts');
    out.push(stem + ts, `${stem}.tsx`, `${stem}.d.ts`);
  }
  for (const ext of SCRIPT_EXT) out.push(base === '' ? `index${ext}` : `${base}/index${ext}`);
  return out;
}

function firstScript(base: string | undefined, idx: ResolveIndex): string | undefined {
  if (base === undefined) return undefined;
  return scriptCandidates(base).find((c) => idx.files.has(c));
}

/** A built package path (`dist/index.js`) whose source sits next to it (`src/index.ts`). */
export function sourceOf(dir: string, target: string, idx: ResolveIndex): string | undefined {
  const t = target.replace(/^\.\//, '');
  const direct = firstScript(joinRel(dir, t), idx);
  if (direct) return direct;
  const m = /^(dist|build|lib|out)\/(.*)$/.exec(t);
  if (!m) return undefined;
  const stem = (m[2] ?? '').replace(/\.(d\.)?(m|c)?[jt]sx?$/, '');
  return firstScript(joinRel(dir, `src/${stem}`), idx);
}

/** The first string an `exports` condition tree yields, preferring how source is imported. */
function pickCondition(value: unknown): string | undefined {
  if (typeof value === 'string') return value;
  if (Array.isArray(value)) {
    for (const v of value) {
      const s = pickCondition(v);
      if (s) return s;
    }
    return undefined;
  }
  if (value && typeof value === 'object') {
    const obj = value as Record<string, unknown>;
    for (const k of ['source', 'import', 'module', 'default', 'require', 'node', 'types']) {
      const s = pickCondition(obj[k]);
      if (s) return s;
    }
    for (const v of Object.values(obj)) {
      const s = pickCondition(v);
      if (s) return s;
    }
  }
  return undefined;
}

/** What `exports` maps `sub` (`.` or `./x`) to, patterns with one `*` included. */
function exportFor(exports: unknown, sub: string): string | undefined {
  if (typeof exports === 'string' || Array.isArray(exports)) return sub === '.' ? pickCondition(exports) : undefined;
  if (!exports || typeof exports !== 'object') return undefined;
  const obj = exports as Record<string, unknown>;
  const keys = Object.keys(obj);
  if (!keys.some((k) => k.startsWith('.'))) return sub === '.' ? pickCondition(obj) : undefined;
  if (sub in obj) return pickCondition(obj[sub]);
  for (const k of keys) {
    const star = k.indexOf('*');
    if (star < 0) continue;
    const head = k.slice(0, star);
    const tail = k.slice(star + 1);
    if (sub.startsWith(head) && sub.endsWith(tail) && sub.length >= head.length + tail.length) {
      const hit = sub.slice(head.length, sub.length - tail.length);
      return pickCondition(obj[k])?.replaceAll('*', hit);
    }
  }
  return undefined;
}

function workspaceImport(spec: string, idx: ResolveIndex): Resolution | undefined {
  const parts = spec.split('/');
  const name = spec.startsWith('@') ? parts.slice(0, 2).join('/') : (parts[0] ?? '');
  const pkg = idx.workspaces.get(name);
  if (!pkg) return undefined;
  const rest = spec.slice(name.length);
  const sub = rest === '' ? '.' : `.${rest}`;
  if (pkg.exports !== undefined) {
    const target = exportFor(pkg.exports, sub);
    const file = target === undefined ? undefined : sourceOf(pkg.dir, target, idx);
    return file ? { kind: 'file', to: file } : { kind: 'unresolved' };
  }
  if (sub === '.') {
    for (const t of [pkg.module, pkg.main, pkg.types, 'index', 'src/index']) {
      if (t === undefined) continue;
      const file = sourceOf(pkg.dir, t, idx);
      if (file) return { kind: 'file', to: file };
    }
    return { kind: 'unresolved' };
  }
  const file = firstScript(joinRel(pkg.dir, rest.slice(1)), idx) ?? sourceOf(pkg.dir, rest.slice(1), idx);
  return file ? { kind: 'file', to: file } : { kind: 'unresolved' };
}

const within = (dir: string, rel: string): boolean => dir === '' || rel === dir || rel.startsWith(`${dir}/`);

/** The deepest tsconfig whose folder holds `from`. */
function tsconfigFor(from: string, idx: ResolveIndex): TsPaths | undefined {
  let best: TsPaths | undefined;
  for (const t of idx.tsconfigs) {
    if (within(t.dir, from) && (!best || t.dir.length > best.dir.length)) best = t;
  }
  return best;
}

function mappedImport(spec: string, ts: TsPaths, idx: ResolveIndex): string | undefined {
  // TypeScript picks the pattern with the longest prefix before the `*`.
  const matches = ts.paths
    .map(([pattern, targets]) => {
      const star = pattern.indexOf('*');
      if (star < 0) return pattern === spec ? { prefix: pattern.length, hit: '', targets } : undefined;
      const head = pattern.slice(0, star);
      const tail = pattern.slice(star + 1);
      if (!spec.startsWith(head) || !spec.endsWith(tail) || spec.length < head.length + tail.length) return undefined;
      return { prefix: head.length, hit: spec.slice(head.length, spec.length - tail.length), targets };
    })
    .filter((m): m is NonNullable<typeof m> => m !== undefined)
    .sort((a, b) => b.prefix - a.prefix);
  for (const m of matches) {
    for (const target of m.targets) {
      const file = firstScript(joinRel(ts.base, target.replaceAll('*', m.hit)), idx);
      if (file) return file;
    }
  }
  if (ts.baseUrl !== undefined) return firstScript(joinRel(ts.baseUrl, spec), idx);
  return undefined;
}

/** The folder of the nearest `package.json` at or above `from`'s folder. */
function packageDirOf(from: string, idx: ResolveIndex): string {
  let dir = dirOf(from);
  for (;;) {
    if (idx.files.has(dir === '' ? 'package.json' : `${dir}/package.json`)) return dir;
    if (dir === '') return '';
    dir = dirOf(dir);
  }
}

function resolveScript(from: string, spec: string, idx: ResolveIndex): Resolution {
  if (spec.startsWith('node:') || /^[a-z][a-z0-9+.-]*:/i.test(spec)) return { kind: 'builtin' };
  if (spec.startsWith('.') || spec.startsWith('/')) {
    const base = spec.startsWith('/') ? joinRel(packageDirOf(from, idx), spec.slice(1)) : joinRel(dirOf(from), spec);
    const file = firstScript(base, idx);
    return file ? { kind: 'file', to: file } : { kind: 'unresolved' };
  }
  const ts = tsconfigFor(from, idx);
  if (ts) {
    const file = mappedImport(spec, ts, idx);
    if (file) return { kind: 'file', to: file };
  }
  const ws = workspaceImport(spec, idx);
  if (ws) return ws;
  const parts = spec.split('/');
  const root = spec.startsWith('@') ? parts.slice(0, 2).join('/') : (parts[0] ?? spec);
  if (NODE_BUILTINS.has(root)) return { kind: 'builtin' };
  if (idx.npmDeps.has(root)) return { kind: 'library', ecosystem: 'npm', name: root };
  return { kind: 'unresolved' };
}

const pyFile = (mod: string, idx: ResolveIndex): string | undefined => {
  for (const c of [mod === '' ? undefined : `${mod}.py`, mod === '' ? '__init__.py' : `${mod}/__init__.py`]) {
    if (c !== undefined && idx.files.has(c)) return c;
  }
  return undefined;
};

/** A module path's file, and for `from mod import a, b` each name that is a submodule. */
function pyModule(mod: string, names: readonly string[] | undefined, idx: ResolveIndex): Resolution[] | undefined {
  const out: Resolution[] = [];
  let needModule = names === undefined || names.length === 0;
  for (const name of names ?? []) {
    if (name === '*') {
      needModule = true;
      continue;
    }
    const sub = mod === '' ? name : `${mod}/${name}`;
    const file = pyFile(sub, idx);
    if (file) out.push({ kind: 'file', to: file });
    else needModule = true;
  }
  if (needModule) {
    const file = pyFile(mod, idx);
    if (file) out.push({ kind: 'file', to: file });
    else if (out.length === 0 && !(mod === '' || idx.dirs.has(mod))) return undefined;
    else if (out.length === 0) out.push({ kind: 'none' });
  }
  return out;
}

function resolvePython(from: string, ref: ImportRef, idx: ResolveIndex): Resolution[] {
  const spec = ref.spec;
  if (spec.startsWith('.')) {
    const dots = /^\.+/.exec(spec)?.[0].length ?? 1;
    let base: string | undefined = dirOf(from);
    for (let i = 1; i < dots && base !== undefined; i++) base = base === '' ? undefined : dirOf(base);
    if (base === undefined) return [{ kind: 'unresolved' }];
    const rest = spec.slice(dots);
    const mod = rest === '' ? base : (joinRel(base, rest.replaceAll('.', '/')) ?? '');
    return pyModule(mod, ref.names, idx) ?? [{ kind: 'unresolved' }];
  }
  const own = dirOf(from);
  const roots = [
    ...(idx.files.has(own === '' ? '__init__.py' : `${own}/__init__.py`) ? [] : [own]),
    ...[...idx.pyRoots].sort((a, b) => Number(within(b, from)) - Number(within(a, from)) || b.length - a.length),
  ];
  const path = spec.replaceAll('.', '/');
  const top = spec.split('.')[0] ?? spec;
  // A folder without __init__.py is only a namespace portion: a module or a regular package
  // found anywhere on the path, an installed one or the standard library's included, comes
  // first (PEP 420). `alembic/env.py` importing `alembic` reads the library, not its own folder,
  // and so does `import alembic.env` beside a project `alembic/` folder: the portion's files are
  // not looked at when the standard library or a declared distribution has the first name.
  const installed = PY_STDLIB.has(top) || idx.pyModules.has(top);
  let namespace = false;
  for (const root of new Set(roots)) {
    const mod = joinRel(root, path);
    if (mod === undefined) continue;
    const first = joinRel(root, top);
    if (installed && first !== undefined && idx.dirs.has(first) && pyFile(first, idx) === undefined) {
      namespace = true;
      continue;
    }
    const hit = pyModule(mod, ref.names, idx);
    if (!hit) continue;
    if (hit.every((h) => h.kind === 'none')) {
      namespace = true;
      continue;
    }
    return hit;
  }
  if (PY_STDLIB.has(top)) return [{ kind: 'builtin' }];
  const two = spec.split('.').slice(0, 2).join('.');
  const dist = idx.pyModules.get(two) ?? idx.pyModules.get(top);
  if (dist) return [{ kind: 'library', ecosystem: 'pypi', name: dist }];
  return [{ kind: namespace ? 'none' : 'unresolved' }];
}

/** Where one import of `from` leads. A Python `from` import may lead to several files. */
export function resolveImport(from: string, grammar: Grammar, ref: ImportRef, idx: ResolveIndex): Resolution[] {
  return grammar === 'python' ? resolvePython(from, ref, idx) : [resolveScript(from, ref.spec, idx)];
}

/** Python import names a distribution provides, where they differ from its name. */
const PY_ALIASES: Readonly<Record<string, readonly string[]>> = {
  pyyaml: ['yaml'],
  beautifulsoup4: ['bs4'],
  pillow: ['PIL'],
  'scikit-learn': ['sklearn'],
  'python-dotenv': ['dotenv'],
  'opencv-python': ['cv2'],
  'opencv-python-headless': ['cv2'],
  'psycopg2-binary': ['psycopg2'],
  'psycopg-binary': ['psycopg'],
  'python-jose': ['jose'],
  'pydantic-settings': ['pydantic_settings'],
  'python-multipart': ['multipart'],
  attrs: ['attr', 'attrs'],
  protobuf: ['google.protobuf'],
  'typing-extensions': ['typing_extensions'],
  'python-dateutil': ['dateutil'],
  pyjwt: ['jwt'],
  'ruamel-yaml': ['ruamel'],
  'faiss-cpu': ['faiss'],
  pymysql: ['pymysql'],
  mysqlclient: ['MySQLdb'],
  pycryptodome: ['Crypto'],
  pyserial: ['serial'],
  'discord-py': ['discord'],
  'google-genai': ['google.genai'],
  'google-generativeai': ['google.generativeai'],
  'google-cloud-storage': ['google.cloud'],
  'llama-index': ['llama_index'],
  'claude-agent-sdk': ['claude_agent_sdk'],
  'flask-sqlalchemy': ['flask_sqlalchemy'],
  'flask-cors': ['flask_cors'],
  'django-rest-framework': ['rest_framework'],
  djangorestframework: ['rest_framework'],
  'msgpack-python': ['msgpack'],
  'python-telegram-bot': ['telegram'],
  'email-validator': ['email_validator'],
};

/** Import names for each declared Python distribution (PEP 503 names in, import names out). */
export function pythonModules(dists: Iterable<string>): Map<string, string> {
  const out = new Map<string, string>();
  for (const dist of dists) {
    for (const mod of PY_ALIASES[dist] ?? [dist.replaceAll('-', '_')]) if (!out.has(mod)) out.set(mod, dist);
  }
  return out;
}

/** Folders Python absolute imports start from: the root and each Python project, with their `src/`. */
export function pythonRoots(manifests: Iterable<string>, dirs: ReadonlySet<string>): string[] {
  const out = new Set<string>(['']);
  if (dirs.has('src')) out.add('src');
  for (const m of manifests) {
    const dir = dirOf(m);
    out.add(dir);
    const src = dir === '' ? 'src' : `${dir}/src`;
    if (dirs.has(src)) out.add(src);
  }
  return [...out].sort();
}
