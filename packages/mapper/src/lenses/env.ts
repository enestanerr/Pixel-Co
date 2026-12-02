// The environment lens (docs/10 §8.2): each variable with where the code reads it and where the
// project declares it, and the three lists: read but in no example, in an example but read nowhere,
// handed to the browser while the name reads like a secret. Values are never read. Rows are in the
// map's order. `notRead` names what reads or declares variables that D-15 does not read.
import type { EnvLens, EnvRow, MapNode, ProjectMap } from '@seyir/core';
import { type EnvVarFacts, secretLike } from '../detectors/env-vars.ts';
import { GENERAL_PURPOSE_LANGUAGES, type LensReads, notReadOf, text, withNotRead } from './common.ts';

/**
 * D-15 (docs/10 §8.2) reads `process.env`, `import.meta.env`, `os.environ`, `os.getenv`, settings
 * classes and `Deno.env.get` in Python, JavaScript and TypeScript, and the names `.env` files,
 * docker-compose files and GitHub Actions workflows declare. A Dockerfile's `ENV` and `ARG`, GitLab
 * CI's `variables` and the `env` tables of hosting files declare names it does not read; the
 * libraries read variables by a name passed as a string. Code that only counts reads variables
 * D-15 does not see: a general-purpose language, a notebook's cells, a shell or PowerShell script,
 * a Vue, Svelte or Astro component's `import.meta.env`, and Prisma's `env("…")` (D-15 opens no
 * Prisma file). SQL reads none.
 */
export const ENV_READS: LensReads = {
  reads: ['node', 'deno', 'python', 'docker-compose', 'github-actions'],
  unreadLanguages: [
    ...GENERAL_PURPOSE_LANGUAGES,
    'notebook',
    'shell',
    'powershell',
    'vue',
    'svelte',
    'astro',
    'prisma',
  ],
  unreadStacks: ['docker', 'gitlab-ci', 'fly', 'render', 'netlify'],
  unreadLibraries: ['npm:envalid', 'pypi:python-decouple', 'pypi:environs', 'pypi:django-environ'],
};

function envRow(n: MapNode): EnvRow {
  const f = n.facts as Partial<EnvVarFacts>;
  const name = text(f.name, n.title);
  return {
    id: n.id,
    name,
    usedIn: Array.isArray(f.usedIn) ? f.usedIn.map((u) => ({ path: u.path, line: u.line })) : [],
    declaredIn: Array.isArray(f.declaredIn)
      ? f.declaredIn.map((d) => ({ path: d.path, line: d.line, source: d.source }))
      : [],
    hasDefault: f.hasDefault === true,
    clientExposed: f.clientExposed === true,
    secretLike: secretLike(name),
  };
}

export function envLens(map: ProjectMap): EnvLens {
  const items = map.nodes.filter((n) => n.kind === 'env-var').map(envRow);
  return {
    lens: 'env',
    ...withNotRead(notReadOf(map, ENV_READS)),
    items,
    missingFromExample: items
      .filter((r) => r.usedIn.length > 0 && !r.declaredIn.some((d) => d.source === 'example'))
      .map((r) => r.name),
    unusedInCode: items
      .filter((r) => r.usedIn.length === 0 && r.declaredIn.some((d) => d.source === 'example'))
      .map((r) => r.name),
    exposedSecrets: items.filter((r) => r.clientExposed && r.secretLike).map((r) => r.name),
  };
}
