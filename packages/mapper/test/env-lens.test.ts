// group: BRM-DEDEKTOR
// The environment lens (docs/10 §8.2): `missingFromExample` read in the code but named in no
// example file; `unusedInCode` named in an example file but read nowhere, a name only in `.env`,
// docker-compose or CI staying out; `exposedSecrets` handed to the browser by a client prefix at
// the start of the name while the name reads like a secret. Example files are `.env.example`,
// `.env.sample`, `.env.template`, `.env.ornek`, `.env.dist` and `.env.defaults`. Every list below
// was worked out by hand from those rules and the variables each test sets up.
import type { MapNode, ProjectMap } from '@seyir/core';
import { afterAll, describe, expect, it } from 'vitest';
import { clientExposed, type DeclSource, secretLike } from '../src/detectors/env-vars.ts';
import { ProjectIndex } from '../src/index/project-index.ts';
import { lens } from '../src/query.ts';
import { cleanup, project } from './helpers.ts';

afterAll(cleanup);

/** A variable as the detector leaves it, written by hand. */
function envVar(
  name: string,
  { used = [], declared = [], client = false }: { used?: string[]; declared?: DeclSource[]; client?: boolean },
): MapNode {
  const files: Record<DeclSource, string> = {
    example: '.env.example',
    env: '.env',
    compose: 'docker-compose.yml',
    ci: '.github/workflows/ci.yml',
  };
  const usedIn = used.map((path) => ({ path, line: 1 }));
  const declaredIn = declared.map((source) => ({ path: files[source], line: 1, source }));
  const first = usedIn[0] ?? declaredIn[0] ?? { path: '.env.example', line: 1 };
  return {
    id: `env-var:${name}`,
    kind: 'env-var',
    layer: 'config',
    title: name,
    facts: { name, usedIn, declaredIn, hasDefault: false, clientExposed: client },
    evidence: [{ path: first.path, line: first.line, excerpt: name }],
    confidence: 'certain',
  };
}

function mapOf(nodes: MapNode[]): ProjectMap {
  return {
    root: '/demo',
    generatedAt: 1,
    stacks: [],
    layers: [],
    nodes,
    edges: [],
    runCommands: [],
    subprojects: [],
    stats: { files: 0, lines: 0, byLanguage: {}, skipped: 0, links: 0 },
    coverage: { languages: [], unresolvedImports: 0, partiallyParsed: [], detectorsRun: [], detectorsSkipped: [] },
  };
}

interface Lists {
  missingFromExample: string[];
  unusedInCode: string[];
  exposedSecrets: string[];
}

function listsOf(map: ProjectMap): Lists {
  const view = lens(map, 'env');
  if (!('missingFromExample' in view)) throw new Error('not the env lens');
  return {
    missingFromExample: [...view.missingFromExample].sort(),
    unusedInCode: [...view.unusedInCode].sort(),
    exposedSecrets: [...view.exposedSecrets].sort(),
  };
}

describe('[BRM-DEDEKTOR] env lens: the three lists of docs/10 §8.2', () => {
  const map = mapOf([
    envVar('DATABASE_URL', { used: ['app/db.py'], declared: ['example'] }),
    envVar('REDIS_URL', { used: ['app/cache.py'] }),
    envVar('SMTP_HOST', { used: ['app/mail.py'], declared: ['env'] }),
    envVar('QUEUE_NAME', { used: ['app/jobs.py'], declared: ['compose'] }),
    envVar('DEPLOY_REGION', { used: ['app/deploy.py'], declared: ['ci'] }),
    envVar('LEGACY_FLAG', { declared: ['example'] }),
    envVar('OLD_API_URL', { declared: ['example', 'env'] }),
    envVar('LOCAL_ONLY', { declared: ['env'] }),
    envVar('COMPOSE_ONLY', { declared: ['compose'] }),
    envVar('CI_TOKEN', { declared: ['ci'] }),
    envVar('NEXT_PUBLIC_APP_URL', { used: ['web/app.ts'], declared: ['example'], client: true }),
    envVar('STRIPE_SECRET_KEY', { used: ['app/pay.py'], declared: ['example'] }),
    envVar('NEXT_PUBLIC_STRIPE_SECRET_KEY', { used: ['web/pay.ts'], declared: ['example'], client: true }),
    envVar('VITE_OPENAI_API_KEY', { used: ['web/chat.ts'], client: true }),
    envVar('EXPO_PUBLIC_TOKEN', { declared: ['example'], client: true }),
    envVar('MY_VITE_SECRET', { used: ['web/x.ts'], declared: ['example'] }),
  ]);

  it('lists by hand: read without an example, an example nobody reads, a secret handed to the browser', () => {
    expect(listsOf(map)).toEqual({
      missingFromExample: ['DEPLOY_REGION', 'QUEUE_NAME', 'REDIS_URL', 'SMTP_HOST', 'VITE_OPENAI_API_KEY'],
      unusedInCode: ['EXPO_PUBLIC_TOKEN', 'LEGACY_FLAG', 'OLD_API_URL'],
      exposedSecrets: ['EXPO_PUBLIC_TOKEN', 'NEXT_PUBLIC_STRIPE_SECRET_KEY', 'VITE_OPENAI_API_KEY'],
    });
  });

  it('not exposed: a client name that is no secret, a secret no client sees', () => {
    const { exposedSecrets } = listsOf(map);
    expect(exposedSecrets).not.toContain('NEXT_PUBLIC_APP_URL');
    expect(exposedSecrets).not.toContain('STRIPE_SECRET_KEY');
    expect(exposedSecrets).not.toContain('MY_VITE_SECRET');
  });

  it('not unused: a name only in .env, docker-compose or CI', () => {
    const { unusedInCode } = listsOf(map);
    for (const name of ['LOCAL_ONLY', 'COMPOSE_ONLY', 'CI_TOKEN']) expect(unusedInCode).not.toContain(name);
  });

  it('every row says whether its name reads like a secret', () => {
    const view = lens(map, 'env');
    const rows = 'items' in view && view.lens === 'env' ? view.items : [];
    const secret = Object.fromEntries(rows.map((r) => [r.name, r.secretLike]));
    expect(secret).toMatchObject({
      CI_TOKEN: true,
      DATABASE_URL: false,
      MY_VITE_SECRET: true,
      NEXT_PUBLIC_APP_URL: false,
      STRIPE_SECRET_KEY: true,
    });
  });

  it('a map without variables gives empty lists', () => {
    expect(listsOf(mapOf([]))).toEqual({ missingFromExample: [], unusedInCode: [], exposedSecrets: [] });
  });
});

describe('[BRM-DEDEKTOR] env lens over a scanned project: declarations and reads joined first', () => {
  it('the same three lists from .env files, docker-compose, CI and the code', async () => {
    const map = await new ProjectIndex(
      project({
        '.env.example': [
          'DATABASE_URL=',
          'LEGACY_FLAG=',
          'NEXT_PUBLIC_APP_URL=',
          'STRIPE_SECRET_KEY=',
          'NEXT_PUBLIC_STRIPE_SECRET_KEY=',
          'EXPO_PUBLIC_TOKEN=',
          '',
        ].join('\n'),
        '.env': 'LOCAL_ONLY=1\nSMTP_HOST=1\n',
        'docker-compose.yml':
          'services:\n  api:\n    image: demo\n    environment:\n      COMPOSE_ONLY: "1"\n      QUEUE_NAME: jobs\n',
        '.github/workflows/ci.yml': 'name: ci\nenv:\n  CI_TOKEN: x\njobs:\n  t:\n    runs-on: ubuntu-latest\n',
        'app/main.py': [
          'import os',
          'os.getenv("DATABASE_URL")',
          'os.getenv("REDIS_URL")',
          'os.getenv("SMTP_HOST")',
          'os.getenv("QUEUE_NAME")',
          'os.getenv("STRIPE_SECRET_KEY")',
          '',
        ].join('\n'),
        'web/app.ts': [
          'export const a = process.env.NEXT_PUBLIC_APP_URL;',
          'export const b = process.env.NEXT_PUBLIC_STRIPE_SECRET_KEY;',
          'export const c = import.meta.env.VITE_OPENAI_API_KEY;',
          '',
        ].join('\n'),
      }),
    ).scan();
    expect(listsOf(map)).toEqual({
      missingFromExample: ['QUEUE_NAME', 'REDIS_URL', 'SMTP_HOST', 'VITE_OPENAI_API_KEY'],
      unusedInCode: ['EXPO_PUBLIC_TOKEN', 'LEGACY_FLAG'],
      exposedSecrets: ['EXPO_PUBLIC_TOKEN', 'NEXT_PUBLIC_STRIPE_SECRET_KEY', 'VITE_OPENAI_API_KEY'],
    });
  });

  it('each example file name counts as an example; .env.local and .env.production do not', async () => {
    const map = await new ProjectIndex(
      project({
        '.env.example': 'FROM_EXAMPLE=\n',
        '.env.sample': 'FROM_SAMPLE=\n',
        '.env.template': 'FROM_TEMPLATE=\n',
        '.env.ornek': 'FROM_ORNEK=\n',
        '.env.dist': 'FROM_DIST=\n',
        '.env.defaults': 'FROM_DEFAULTS=\n',
        '.env.local': 'FROM_LOCAL=1\n',
        '.env.production': 'FROM_PRODUCTION=1\n',
      }),
    ).scan();
    expect(listsOf(map).unusedInCode).toEqual([
      'FROM_DEFAULTS',
      'FROM_DIST',
      'FROM_EXAMPLE',
      'FROM_ORNEK',
      'FROM_SAMPLE',
      'FROM_TEMPLATE',
    ]);
  });

  it('a client prefix at the start of a secret-looking name, each prefix; not one in the middle', async () => {
    const names = [
      'NEXT_PUBLIC_API_TOKEN',
      'VITE_API_TOKEN',
      'PUBLIC_API_TOKEN',
      'REACT_APP_API_TOKEN',
      'EXPO_PUBLIC_API_TOKEN',
      'NUXT_PUBLIC_API_TOKEN',
      'MY_VITE_API_TOKEN',
      'MY_NEXT_PUBLIC_API_TOKEN',
    ];
    const map = await new ProjectIndex(project({ '.env.example': names.map((n) => `${n}=\n`).join('') })).scan();
    expect(listsOf(map).exposedSecrets).toEqual([
      'EXPO_PUBLIC_API_TOKEN',
      'NEXT_PUBLIC_API_TOKEN',
      'NUXT_PUBLIC_API_TOKEN',
      'PUBLIC_API_TOKEN',
      'REACT_APP_API_TOKEN',
      'VITE_API_TOKEN',
    ]);
  });
});

describe('[BRM-DEDEKTOR] clientExposed: a bundler prefix at the start of the name', () => {
  it.each([
    ['NEXT_PUBLIC_', 'NEXT_PUBLIC_APP_URL'],
    ['VITE_', 'VITE_API_URL'],
    ['PUBLIC_', 'PUBLIC_SITE_URL'],
    ['REACT_APP_', 'REACT_APP_TITLE'],
    ['EXPO_PUBLIC_', 'EXPO_PUBLIC_API_URL'],
    ['NUXT_PUBLIC_', 'NUXT_PUBLIC_API_BASE'],
  ])('%s: %s', (_prefix, name) => {
    expect(clientExposed(name)).toBe(true);
  });

  it.each(['MY_VITE_X', 'MY_NEXT_PUBLIC_X', 'APP_PUBLIC_URL', 'NEXT_PUBLICX', 'VITE', 'API_URL'])(
    'not %s: the prefix is not at the start, or not whole',
    (name) => {
      expect(clientExposed(name)).toBe(false);
    },
  );
});

describe('[BRM-DEDEKTOR] secretLike: one of the words of docs/10 §8.2, in any case', () => {
  it.each([
    ['SECRET', 'JWT_SECRET'],
    ['PRIVATE', 'SSH_PRIVATE_PATH'],
    ['PASSWORD', 'DB_PASSWORD'],
    ['PASSWD', 'SMTP_PASSWD'],
    ['TOKEN', 'GITHUB_TOKEN'],
    ['APIKEY', 'OPENAI_APIKEY'],
    ['API_KEY', 'STRIPE_API_KEY'],
    ['ACCESSKEY', 'AWS_ACCESSKEY'],
    ['ACCESS_KEY', 'AWS_ACCESS_KEY_ID'],
    ['SERVICEROLE', 'SUPABASE_SERVICEROLE'],
    ['SERVICE_ROLE', 'SUPABASE_SERVICE_ROLE'],
    ['CREDENTIAL', 'GOOGLE_APPLICATION_CREDENTIALS'],
    ['AUTHKEY', 'NGROK_AUTHKEY'],
    ['AUTH_KEY', 'TAILSCALE_AUTH_KEY'],
    ['SIGNING', 'COOKIE_SIGNING_SALT'],
    ['password in lower case', 'db_password'],
    ['Api_Key in mixed case', 'Openai_Api_Key'],
  ])('%s: %s', (_word, name) => {
    expect(secretLike(name)).toBe(true);
  });

  it.each(['DATABASE_URL', 'PORT', 'NODE_ENV', 'CACHE_KEY_PREFIX', 'AUTHOR_NAME', 'PRIVACY_URL', 'SIGNUP_URL'])(
    'not %s: no such word in it',
    (name) => {
      expect(secretLike(name)).toBe(false);
    },
  );
});
