// Modules to files for `finalize` (docs/10 §5, §6.2): what an import, an `include('x.urls')` or a
// `require('./routes')` names, looked up in the project's file list alone. A relative JavaScript
// import goes to the file a bundler would pick; a Python module to a file under the folder of the
// importing file's top package, a `manage.py`, a project folder or its `src/`. A package name, a
// path alias or anything else is left unresolved: the caller then says it is unsure.
import { joinRel } from '../../graph/resolve.ts';
import { baseOf, dirOf } from '../../scan/manifests.ts';
import type { ScanContext } from '../detector.ts';

export interface Modules {
  has(rel: string): boolean;
  /** The file of a Python module (`.x`, `..`, `app.routers.users`) imported from `from`. */
  py(from: string, spec: string): string | undefined;
  /** The file of a relative JavaScript import from `from`. */
  js(from: string, spec: string): string | undefined;
}

const SCRIPT_EXT = ['.ts', '.tsx', '.mts', '.cts', '.js', '.jsx', '.mjs', '.cjs'];

/** At most this many dots or parts in a module name; longer ones are not looked up. */
const MAX_PARTS = 32;

export function modulesOf(ctx: ScanContext): Modules {
  const files = new Set(ctx.files.map((f) => f.rel));
  const manageDirs = ctx.files.filter((f) => baseOf(f.rel) === 'manage.py').map((f) => dirOf(f.rel));
  let dirs: Set<string> | undefined;
  const hasDir = (d: string): boolean => {
    if (!dirs) {
      dirs = new Set<string>();
      for (const rel of files) for (let x = dirOf(rel); x !== '' && !dirs.has(x); x = dirOf(x)) dirs.add(x);
    }
    return dirs.has(d);
  };
  const at = (dir: string, name: string): string => (dir === '' ? name : `${dir}/${name}`);
  const within = (dir: string, rel: string): boolean => dir === '' || rel.startsWith(`${dir}/`);

  const pyFile = (mod: string): string | undefined => {
    if (mod !== '' && files.has(`${mod}.py`)) return `${mod}.py`;
    const init = at(mod, '__init__.py');
    return files.has(init) ? init : undefined;
  };

  const baseCache = new Map<string, string[]>();
  /** Folders an absolute Python import may start from, nearest first. */
  const pyBases = (from: string): string[] => {
    const own = dirOf(from);
    const cached = baseCache.get(own);
    if (cached) return cached;
    const out: string[] = [];
    const add = (d: string) => {
      if (!out.includes(d)) out.push(d);
    };
    // A script's folder is on the path when it is not inside a package.
    if (!files.has(at(own, '__init__.py'))) add(own);
    // The folder above the top package the file is in.
    let top = own;
    while (top !== '' && files.has(at(top, '__init__.py'))) top = dirOf(top);
    add(top);
    const nearest = (list: readonly string[]) =>
      [...list].sort((a, b) => Number(within(b, from)) - Number(within(a, from)) || b.length - a.length);
    for (const d of nearest(manageDirs)) add(d);
    for (const d of nearest(ctx.projectDirs)) {
      add(d);
      if (hasDir(at(d, 'src'))) add(at(d, 'src'));
    }
    add('');
    if (hasDir('src')) add('src');
    baseCache.set(own, out);
    return out;
  };

  const pyCache = new Map<string, string | undefined>();
  const py = (from: string, spec: string): string | undefined => {
    const key = `${dirOf(from)}\u0000${spec}`;
    if (pyCache.has(key)) return pyCache.get(key);
    let found: string | undefined;
    const parts = spec.split('.');
    if (parts.length <= MAX_PARTS + 1) {
      if (spec.startsWith('.')) {
        let dots = 0;
        while (dots < spec.length && spec[dots] === '.') dots++;
        const rest = spec.slice(dots);
        let base: string | undefined = dirOf(from);
        for (let i = 1; i < dots && base !== undefined; i++) base = base === '' ? undefined : dirOf(base);
        const mod = base === undefined ? undefined : rest === '' ? base : joinRel(base, rest.replaceAll('.', '/'));
        found = mod === undefined ? undefined : pyFile(mod);
      } else if (spec !== '' && parts.every((p) => p !== '')) {
        for (const base of pyBases(from)) {
          const mod = joinRel(base, spec.replaceAll('.', '/'));
          found = mod === undefined ? undefined : pyFile(mod);
          if (found) break;
        }
      }
    }
    pyCache.set(key, found);
    return found;
  };

  const js = (from: string, spec: string): string | undefined => {
    if (!(spec === '.' || spec === '..' || spec.startsWith('./') || spec.startsWith('../'))) return undefined;
    if (spec.split('/').length > MAX_PARTS) return undefined;
    const base = joinRel(dirOf(from), spec);
    if (base === undefined) return undefined;
    const tries = [base, ...SCRIPT_EXT.map((e) => base + e)];
    const m = /\.(m|c)?jsx?$/.exec(base);
    if (m) {
      const stem = base.slice(0, -m[0].length);
      tries.push(stem + m[0].replace('js', 'ts'), `${stem}.tsx`);
    }
    for (const e of SCRIPT_EXT) tries.push(at(base, `index${e}`));
    return tries.find((t) => t !== '' && files.has(t));
  };

  return { has: (rel) => files.has(rel), py, js };
}
