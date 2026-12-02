// File roles (docs/08 §2): what a path is for, from its shape. The first matching rule wins.
// Once the map exists the engine asks it first (`roleOf`); the path patterns are the fallback.
import type { LayerId } from '../map-model/model.ts';

export const FILE_ROLES = [
  'env',
  'plan',
  'test',
  'migration',
  'schema',
  'deps',
  'doc',
  'prompt',
  'style',
  'api',
  'page',
  'component',
  'config',
  'code',
] as const;
export type FileRole = (typeof FILE_ROLES)[number];

/** A page: a file of a page folder with a page extension; two checks, so no `.*` runs over the path (G2). */
const PAGE_DIR = /(^|\/)(pages|app|views|screens|templates)\//;
const PAGE_EXT = /\.(tsx|jsx|vue|svelte|astro|html)$/;
const page = { test: (p: string) => (PAGE_DIR.test(p) && PAGE_EXT.test(p)) || /(^|\/)index\.html$/.test(p) };

/** Longer paths are read from their end: the folders near the file and its name tell its role. */
const MAX_PATH = 1024;

/**
 * A secret settings file; its example copy holds no secret and is a settings file like any other,
 * as the secret filter says too (`isSensitivePath`; T8, A3 audit).
 */
const ENV = /(^|\/)\.env(\.[^/]+)?$/;
const ENV_EXAMPLE = /\.env\.(example|sample|template|ornek)$/i;
const env = { test: (p: string) => ENV.test(p) && !ENV_EXAMPLE.test(p) };

const ROLE_RULES: ReadonlyArray<readonly [FileRole, { test: (p: string) => boolean }]> = [
  ['env', env],
  ['plan', /(^|\/)(PLAN|ILERLEME|PROGRESS|TODO|ROADMAP|tasks)\.md$/i],
  ['test', /(^|\/)(tests?|__tests__|spec|e2e)\/|(\.|_)(test|spec)\.[a-z]+$|(^|\/)test_[^/]+\.py$|(^|\/)conftest\.py$/],
  // A migration folder, or a numbered SQL file (`0004_refunds.sql`, `V4__refunds.sql`); any other
  // `.sql` is a query or a script (T8, A3 audit).
  [
    'migration',
    /(^|\/)(migrations?|alembic\/versions|gocler|supabase\/migrations|drizzle)\/|(^|\/)(V\d+__|\d+[_-])[^/]*\.sql$/,
  ],
  [
    'schema',
    /(^|\/)(schema\.prisma|schema\.sql|models?\.py|schema\.[tj]s|entities\/[^/]+)$|(^|\/)models?\/[^/]+\.(py|ts|js)$/,
  ],
  [
    'deps',
    /(^|\/)(package\.json|pnpm-lock\.yaml|package-lock\.json|yarn\.lock|bun\.lockb?|pyproject\.toml|uv\.lock|requirements[^/]*\.txt|poetry\.lock|Pipfile(\.lock)?|go\.(mod|sum)|Cargo\.(toml|lock)|Gemfile(\.lock)?|composer\.(json|lock))$/,
  ],
  // Before `doc`: a prompt folder says more than the `.md` or `.txt` its files usually have.
  ['prompt', /(^|\/)(prompts?|istemler)\/|\.prompt(\.[a-z]+)?$/i],
  ['doc', /\.(md|mdx|rst|txt|adoc)$|(^|\/)docs?\//i],
  ['style', /\.(css|scss|sass|less|styl)$|(^|\/)tailwind\.config\.[a-z]+$/],
  ['api', /(^|\/)(api|routes?|routers?|controllers?|endpoints?|handlers?)\/|(^|\/)route\.[tj]sx?$|(^|\/)urls\.py$/],
  ['page', page],
  ['component', /(^|\/)components?\/|\.(tsx|jsx|vue|svelte)$/],
  [
    'config',
    /(^|\/)(\.env\.(example|sample|template|ornek)|\.[^/]+rc(\.[a-z]+)?|[^/]+\.config\.[a-z]+|tsconfig[^/]*\.json|Dockerfile[^/]*|docker-compose[^/]*\.ya?ml|Makefile|\.gitignore|[^/]+\.(ya?ml|toml|ini))$|(^|\/)\.github\//,
  ],
];

export function fileRole(path: string): FileRole {
  const p = (path.length > MAX_PATH ? path.slice(-MAX_PATH) : path).replaceAll('\\', '/');
  for (const [role, re] of ROLE_RULES) if (re.test(p)) return role;
  return 'code';
}

/**
 * The role the map's layer gives a file of code (docs/08 §2, docs/10 §3). The map knows what the
 * code imports, so its layer outranks a folder name: a file of the `api` layer is server side
 * whatever its path says. The layer only refines code; a path that already names what the file is
 * (secrets, a plan, a test, a migration, a schema, dependencies, a document, a prompt, a style, a
 * setting) keeps that role. Layers no sentence speaks of (`service`, `data`, `ai`, `external`,
 * `tooling`) leave the path pattern to answer.
 */
const LAYER_ROLES: Readonly<Partial<Record<LayerId, FileRole>>> = {
  api: 'api',
  frontend: 'component',
  test: 'test',
  docs: 'doc',
  config: 'config',
};

/** The roles a path pattern gives code, which the layer may correct. */
const CODE_ROLES: ReadonlySet<FileRole> = new Set<FileRole>(['api', 'page', 'component', 'code']);

/** The file's role: the map's layer first, when the caller has one for it; the path pattern otherwise. */
export function roleOf(path: string, layer?: LayerId): FileRole {
  const role = fileRole(path);
  if (layer === undefined || !CODE_ROLES.has(role)) return role;
  // A screen of the interface stays a screen; any other code of it is a piece of the interface.
  if (layer === 'frontend' && role === 'page') return role;
  return LAYER_ROLES[layer] ?? role;
}

/** The last segment of a path, with either slash. */
export function baseName(path: string): string {
  return (
    path
      .replaceAll('\\', '/')
      .split('/')
      .filter((s) => s.length > 0)
      .pop() ?? path
  );
}
