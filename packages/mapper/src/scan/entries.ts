// Entry points: files something starts or loads by convention, not by an import (docs/10 §5). A
// code file nobody imports is an orphan only when it is none of these; even then it may be loaded
// in a way the map cannot see, so orphans are listed as "unsure".
import { joinRel, type ResolveIndex, sourceOf } from '../graph/resolve.ts';
import { dirOf } from './manifests.ts';
import type { ProjectInfo } from './project.ts';

export interface EntryInput {
  files: ReadonlySet<string>;
  info: ProjectInfo;
  idx: ResolveIndex;
  /** Python files with `if __name__ == "__main__":`. */
  mainGuards: readonly string[];
  /** Command lines the project documents (README, Makefile, compose), run in `dir`. */
  commands: ReadonlyArray<{ dir: string; command: string }>;
  /** `package.json` script bodies, run in the manifest's folder. */
  scripts: ReadonlyArray<{ dir: string; command: string }>;
}

/** Files loaded by name: frameworks, tools and test runners find them, nothing imports them. */
const CONVENTION = new RegExp(
  [
    // Next.js: app router files, the pages router, middleware and instrumentation.
    String.raw`(^|/)app/(.*/)?(page|layout|route|loading|error|global-error|not-found|template|default|head|opengraph-image|sitemap|robots)\.[jt]sx?$`,
    String.raw`(^|/)pages/.*\.[jt]sx?$`,
    String.raw`(^|/)(src/)?(middleware|instrumentation)\.[jt]s$`,
    // Supabase edge functions, Storybook stories, type declarations, tool configs.
    String.raw`(^|/)supabase/functions/[^/]+/index\.[jt]s$`,
    String.raw`\.stories\.[jt]sx?$`,
    String.raw`\.d\.[mc]?ts$`,
    String.raw`(^|/)[^/]+\.config\.[mc]?[jt]s$`,
    // Python: run as programs or loaded by Django, Alembic, pytest and packaging.
    String.raw`(^|/)(__main__|manage|wsgi|asgi|conftest|setup|noxfile|fabfile)\.py$`,
    String.raw`(^|/)(settings|urls|apps|admin)\.py$`,
    String.raw`(^|/)migrations/[^/]+\.py$`,
    String.raw`(^|/)alembic/(env\.py|versions/[^/]+\.py)$`,
  ].join('|'),
);

const CODE_TOKEN = /^[\w@.\-/]+\.(m?[jt]sx?|c[jt]s|py)$/;
const PY_TARGET = /^([A-Za-z_]\w*(?:\.[A-Za-z_]\w*)*):[A-Za-z_]\w*$/;
const PY_MODULE = /^[A-Za-z_]\w*(?:\.[A-Za-z_]\w*)*$/;

function pyModuleFile(mod: string, dir: string, idx: ResolveIndex): string | undefined {
  const path = mod.replaceAll('.', '/');
  for (const root of [dir, ...idx.pyRoots]) {
    for (const c of [`${path}.py`, `${path}/__init__.py`]) {
      const rel = joinRel(root, c);
      if (rel !== undefined && idx.files.has(rel)) return rel;
    }
  }
  return undefined;
}

/** Files a command line names: `node server.js`, `tsx src/index.ts`, `uvicorn app.main:app`, `python -m app`. */
function fromCommand(command: string, dir: string, idx: ResolveIndex, out: Set<string>): void {
  const words = command.split(/[\s;&|()'"`]+/).filter((w) => w !== '');
  words.forEach((w, i) => {
    if (CODE_TOKEN.test(w)) {
      const rel = joinRel(dir, w.replace(/^\.\//, ''));
      if (rel !== undefined && idx.files.has(rel)) out.add(rel);
      return;
    }
    const target = PY_TARGET.exec(w);
    if (target?.[1]) {
      const file = pyModuleFile(target[1], dir, idx);
      if (file) out.add(file);
      return;
    }
    if (words[i - 1] === '-m' && PY_MODULE.test(w)) {
      const file = pyModuleFile(w, dir, idx);
      if (file) out.add(file);
    }
  });
}

export function entryPoints(input: EntryInput): Set<string> {
  const { idx, info } = input;
  const out = new Set<string>();
  for (const m of info.npm) {
    for (const e of m.entries) {
      const file = sourceOf(m.dir, e, idx);
      if (file) out.add(file);
    }
  }
  for (const s of [...input.scripts, ...input.commands]) fromCommand(s.command, s.dir, idx, out);
  for (const s of info.pyScripts) {
    const target = PY_TARGET.exec(s.command.trim());
    const file = target?.[1] ? pyModuleFile(target[1], dirOf(s.file), idx) : undefined;
    if (file) out.add(file);
  }
  for (const h of info.htmlEntries) {
    const file = sourceOf('', h, idx);
    if (file) out.add(file);
  }
  for (const rel of input.mainGuards) out.add(rel);
  for (const rel of input.files) if (CONVENTION.test(rel)) out.add(rel);
  return out;
}
