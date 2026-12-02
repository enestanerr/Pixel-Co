// Stack detection (docs/10 §3): languages, frameworks, package managers, runtimes, containers,
// data tools, CI and hosting, each from a file that says so. Nothing is guessed.
import type { Evidence, Stack } from '@seyir/core';
import type { Dep, NpmManifest } from './manifests.ts';
import { baseOf, dirOf, normalizePy } from './manifests.ts';
import { asList, asMap, asText, parseYaml } from './yaml.ts';

/** npm packages that name a framework (docs/10 §3). */
const NPM_FRAMEWORKS: Readonly<Record<string, string>> = {
  next: 'next',
  react: 'react',
  vue: 'vue',
  svelte: 'svelte',
  '@angular/core': 'angular',
  astro: 'astro',
  nuxt: 'nuxt',
  '@sveltejs/kit': 'sveltekit',
  express: 'express',
  hono: 'hono',
  fastify: 'fastify',
  '@nestjs/core': 'nestjs',
  vite: 'vite',
};

/** Python distributions that name a framework or a data tool (docs/10 §3), by PEP 503 name. */
const PY_STACKS: Readonly<Record<string, readonly ['framework' | 'data-tool', string]>> = {
  fastapi: ['framework', 'fastapi'],
  flask: ['framework', 'flask'],
  django: ['framework', 'django'],
  pytest: ['framework', 'pytest'],
  sqlalchemy: ['data-tool', 'sqlalchemy'],
  alembic: ['data-tool', 'alembic'],
};

export interface StackInput {
  files: ReadonlyArray<{ rel: string }>;
  npm: readonly NpmManifest[];
  deps: readonly Dep[];
  /** Text of the small files stacks read (compose files), by path. */
  text: (rel: string) => string | undefined;
}

const ev = (path: string, line = 1, excerpt = ''): Evidence => ({ path, line, excerpt });

/** The folder that holds the first folder named `folder` on `rel`'s way, or undefined when none. */
function holder(rel: string, folder: string): string | undefined {
  const parts = rel.split('/');
  const at = parts.indexOf(folder);
  return at < 0 || at === parts.length - 1 ? undefined : parts.slice(0, at).join('/');
}

/** The lock file names and the package manager each means. */
const NPM_LOCKS: ReadonlyArray<readonly [string, string]> = [
  ['pnpm-lock.yaml', 'pnpm'],
  ['package-lock.json', 'npm'],
  ['npm-shrinkwrap.json', 'npm'],
  ['yarn.lock', 'yarn'],
  ['bun.lockb', 'bun'],
  ['bun.lock', 'bun'],
];

export function detectStacks(input: StackInput): { stacks: Stack[]; packageManagers: Record<string, string> } {
  const out: Stack[] = [];
  const seen = new Set<string>();
  const add = (s: Stack) => {
    const key = `${s.kind}|${s.name}|${s.path}`;
    if (seen.has(key)) return;
    seen.add(key);
    out.push(s);
  };
  const files = new Set(input.files.map((f) => f.rel));
  const at = (dir: string, name: string) => (dir === '' ? name : `${dir}/${name}`);
  const packageManagers: Record<string, string> = {};

  // Node: one entry per package.json folder.
  for (const m of input.npm) {
    const dir = m.dir;
    const ts =
      files.has(at(dir, 'tsconfig.json')) || input.deps.some((d) => d.manifest === m.file && d.name === 'typescript');
    add({
      kind: 'language',
      name: ts ? 'typescript' : 'javascript',
      path: dir,
      evidence: [ev(ts && files.has(at(dir, 'tsconfig.json')) ? at(dir, 'tsconfig.json') : m.file)],
    });
    add({
      kind: 'runtime',
      name: 'node',
      path: dir,
      evidence: [ev(m.file)],
      ...(m.engines?.node ? { version: m.engines.node } : {}),
    });
    const declared = m.packageManager ? /^([a-z]+)@?([^+\s]*)/.exec(m.packageManager) : null;
    let pm: string | undefined = declared?.[1];
    let pmEvidence = m.file;
    if (!pm) {
      for (const [lock, name] of NPM_LOCKS) {
        if (files.has(at(dir, lock))) {
          pm = name;
          pmEvidence = at(dir, lock);
          break;
        }
      }
    }
    if (pm) {
      packageManagers[dir] = pm;
      add({
        kind: 'package-manager',
        name: pm,
        path: dir,
        evidence: [ev(pmEvidence)],
        ...(declared?.[2] ? { version: declared[2] } : {}),
      });
    }
    for (const d of input.deps) {
      if (d.manifest !== m.file) continue;
      const fw = NPM_FRAMEWORKS[d.name];
      if (fw)
        add({
          kind: 'framework',
          name: fw,
          path: dir,
          evidence: [ev(d.manifest, d.line, d.excerpt)],
          ...(d.spec ? { version: d.spec } : {}),
        });
    }
  }

  // Python and the other ecosystems: by the manifest file.
  const pyManifest = /^(pyproject\.toml|uv\.lock|Pipfile|setup\.py|setup\.cfg|requirements[^/]*\.txt)$/;
  const requirements = /^requirements[^/]*\.txt$/;
  for (const rel of [...files].sort()) {
    const name = baseOf(rel);
    const dir = dirOf(rel);
    // A requirements file kept in a `requirements/` folder belongs to the project above that folder.
    const pyDir = requirements.test(name) && baseOf(dir) === 'requirements' ? dirOf(dir) : dir;
    if (pyManifest.test(name)) add({ kind: 'language', name: 'python', path: pyDir, evidence: [ev(rel)] });
    const other: Readonly<Record<string, string>> = {
      'go.mod': 'go',
      'Cargo.toml': 'rust',
      Gemfile: 'ruby',
      'composer.json': 'php',
      'pom.xml': 'java',
      'build.gradle': 'java',
      'build.gradle.kts': 'kotlin',
      'deno.json': 'typescript',
      'deno.jsonc': 'typescript',
    };
    const lang = other[name] ?? (name.endsWith('.csproj') ? 'csharp' : undefined);
    if (lang) add({ kind: 'language', name: lang, path: dir, evidence: [ev(rel)] });
    if (name === 'deno.json' || name === 'deno.jsonc')
      add({ kind: 'runtime', name: 'deno', path: dir, evidence: [ev(rel)] });
    if (name === 'uv.lock') add({ kind: 'package-manager', name: 'uv', path: dir, evidence: [ev(rel)] });
    if (name === 'poetry.lock') add({ kind: 'package-manager', name: 'poetry', path: dir, evidence: [ev(rel)] });
    if (name === 'Pipfile') add({ kind: 'package-manager', name: 'pipenv', path: dir, evidence: [ev(rel)] });
    if (requirements.test(name) && !files.has(at(pyDir, 'uv.lock')) && !files.has(at(pyDir, 'poetry.lock')))
      add({ kind: 'package-manager', name: 'pip', path: pyDir, evidence: [ev(rel)] });

    // Containers, data tools, CI and hosting.
    if (/^Dockerfile(\..+)?$/.test(name)) add({ kind: 'container', name: 'docker', path: dir, evidence: [ev(rel)] });
    if (/^(docker-)?compose(\.[^/]+)?\.ya?ml$/i.test(name)) {
      const services: Array<{ name: string; ports: string[] }> = [];
      for (const [svc, body] of Object.entries(asMap(asMap(parseYaml(input.text(rel) ?? '')).services))) {
        const ports = asList(asMap(body).ports)
          .map((p) => asText(p) ?? asText(asMap(p).published))
          .filter((p): p is string => p !== undefined);
        services.push({ name: svc, ports });
      }
      add({ kind: 'container', name: 'docker-compose', path: dir, evidence: [ev(rel)], facts: { services } });
    }
    // The tool belongs to the project that holds its folder: `apps/web/prisma/…` is `apps/web`'s.
    const prisma = holder(rel, 'prisma') ?? (name === 'schema.prisma' ? dir : undefined);
    if (prisma !== undefined) add({ kind: 'data-tool', name: 'prisma', path: prisma, evidence: [ev(rel)] });
    const supabase = holder(rel, 'supabase');
    if (supabase !== undefined) add({ kind: 'data-tool', name: 'supabase', path: supabase, evidence: [ev(rel)] });
    if (/^drizzle\.config\.[a-z]+$/.test(name))
      add({ kind: 'data-tool', name: 'drizzle', path: dir, evidence: [ev(rel)] });
    if (name === 'alembic.ini') add({ kind: 'data-tool', name: 'alembic', path: dir, evidence: [ev(rel)] });
    if (/(^|\/)\.github\/workflows\/[^/]+\.ya?ml$/.test(rel))
      add({ kind: 'ci', name: 'github-actions', path: '', evidence: [ev(rel)] });
    if (name === '.gitlab-ci.yml') add({ kind: 'ci', name: 'gitlab-ci', path: '', evidence: [ev(rel)] });
    const hosting: Readonly<Record<string, string>> = {
      'vercel.json': 'vercel',
      'netlify.toml': 'netlify',
      'fly.toml': 'fly',
      'render.yaml': 'render',
    };
    const host = hosting[name];
    if (host) add({ kind: 'hosting', name: host, path: dir, evidence: [ev(rel)] });
  }

  for (const d of input.deps) {
    if (d.ecosystem !== 'pypi') continue;
    const hit = PY_STACKS[normalizePy(d.name)];
    if (hit)
      add({
        kind: hit[0],
        name: hit[1],
        path: dirOf(d.manifest),
        evidence: [ev(d.manifest, d.line, d.excerpt)],
        ...(d.spec ? { version: d.spec } : {}),
      });
  }

  const kindOrder = ['language', 'framework', 'package-manager', 'runtime', 'container', 'data-tool', 'ci', 'hosting'];
  out.sort(
    (a, b) =>
      kindOrder.indexOf(a.kind) - kindOrder.indexOf(b.kind) ||
      (a.path < b.path ? -1 : a.path > b.path ? 1 : 0) ||
      (a.name < b.name ? -1 : a.name > b.name ? 1 : 0),
  );
  return { stacks: out, packageManagers };
}
