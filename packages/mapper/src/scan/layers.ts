// Layers (docs/10 §1): which box of the map a file or a library belongs in. The file's place and
// name decide first, through the same role rules the narrator uses (docs/08 §2); a plain code file
// is then placed by what it imports: a model SDK, a web server, a database client, a UI library.
import { fileRole, type LayerId } from '@seyir/core';
import { pythonModules } from '../graph/resolve.ts';
import { isAsset, LANGUAGES } from './languages.ts';

type HintLayer = 'ai' | 'api' | 'data' | 'frontend' | 'test';

/** npm names (exact, or `@scope/*`) and full import paths (`next/server`) that tell a file's layer. */
const NPM_HINTS: ReadonlyArray<readonly [HintLayer, readonly string[]]> = [
  [
    'ai',
    [
      '@anthropic-ai/sdk',
      '@anthropic-ai/claude-agent-sdk',
      'openai',
      '@google/genai',
      '@google/generative-ai',
      'ai',
      '@ai-sdk/*',
      'langchain',
      '@langchain/*',
      'llamaindex',
      'ollama',
      '@mistralai/mistralai',
      'cohere-ai',
      'groq-sdk',
    ],
  ],
  [
    'api',
    [
      'express',
      'hono',
      '@hono/*',
      'fastify',
      'koa',
      '@nestjs/core',
      '@nestjs/common',
      '@trpc/server',
      'next/server',
      'restify',
    ],
  ],
  [
    'data',
    [
      '@prisma/client',
      'drizzle-orm',
      'drizzle-orm/*',
      'pg',
      'postgres',
      'mysql2',
      'better-sqlite3',
      'sqlite3',
      'mongoose',
      'mongodb',
      'typeorm',
      'sequelize',
      'knex',
      'kysely',
      '@supabase/supabase-js',
      'redis',
      'ioredis',
    ],
  ],
  [
    'frontend',
    [
      'react',
      'react-dom',
      'react-dom/client',
      'vue',
      'svelte',
      'solid-js',
      'preact',
      '@angular/core',
      'react-router',
      'react-router-dom',
      'next/link',
      'next/navigation',
      'next/router',
      'next/image',
      'next/head',
    ],
  ],
  [
    'test',
    [
      'vitest',
      'jest',
      '@jest/globals',
      'mocha',
      'chai',
      '@playwright/test',
      'cypress',
      '@testing-library/*',
      'supertest',
    ],
  ],
];

/** Python import paths (`a` or `a.b`) that tell a file's layer. */
const PY_HINTS: ReadonlyArray<readonly [HintLayer, readonly string[]]> = [
  [
    'ai',
    [
      'anthropic',
      'claude_agent_sdk',
      'openai',
      'google.genai',
      'google.generativeai',
      'langchain',
      'langchain_core',
      'langchain_openai',
      'langchain_anthropic',
      'llama_index',
      'litellm',
      'ollama',
      'mistralai',
      'cohere',
      'groq',
    ],
  ],
  [
    'api',
    [
      'fastapi',
      'flask',
      'starlette',
      'django.urls',
      'django.http',
      'rest_framework',
      'sanic',
      'falcon',
      'litestar',
      'quart',
    ],
  ],
  [
    'data',
    [
      'sqlalchemy',
      'sqlmodel',
      'sqlite3',
      'psycopg',
      'psycopg2',
      'asyncpg',
      'pymongo',
      'motor',
      'peewee',
      'alembic',
      'redis',
      'pymysql',
      'supabase',
      'django.db',
    ],
  ],
  ['frontend', ['streamlit', 'gradio']],
  ['test', ['pytest', 'unittest', 'hypothesis']],
];

const ORDER: readonly HintLayer[] = ['ai', 'api', 'data', 'frontend', 'test'];

function npmMatch(spec: string, list: readonly string[]): boolean {
  const parts = spec.split('/');
  const root = spec.startsWith('@') ? parts.slice(0, 2).join('/') : (parts[0] ?? spec);
  return list.some((p) =>
    p.endsWith('/*') ? spec.startsWith(p.slice(0, -1)) || root === p.slice(0, -2) : p === spec || p === root,
  );
}

function pyMatch(spec: string, list: readonly string[]): boolean {
  const parts = spec.split('.');
  const one = parts[0] ?? spec;
  const two = parts.slice(0, 2).join('.');
  return list.includes(two) || list.includes(one);
}

/** The layer a set of imports points to, the strongest first (a model SDK says the most). */
export function hintOf(specs: readonly string[], python: boolean): HintLayer | undefined {
  const table = python ? PY_HINTS : NPM_HINTS;
  const hit = new Set<HintLayer>();
  for (const spec of specs) {
    if (spec.startsWith('.')) continue;
    for (const [layer, list] of table) if (python ? pyMatch(spec, list) : npmMatch(spec, list)) hit.add(layer);
  }
  return ORDER.find((l) => hit.has(l));
}

/**
 * A library's box: what it is for when the tables know it; a development tool otherwise. A Python
 * distribution is looked up by the names it is imported as (`google-genai` as `google.genai`).
 */
export function libraryLayer(name: string, ecosystem: string, dev: boolean): LayerId {
  const hint =
    ecosystem === 'npm'
      ? hintOf([name], false)
      : ecosystem === 'pypi'
        ? hintOf([...pythonModules([name]).keys()], true)
        : undefined;
  if (hint) return hint;
  return dev ? 'tooling' : 'service';
}

const TOOLING =
  /(^|\/)(scripts?|tools|bin)\/|\.(sh|bash|zsh|ps1|psm1|bat|cmd)$|(^|\/)(Makefile|GNUmakefile|makefile|justfile|Rakefile|Taskfile\.ya?ml)$/;
const DOC_NAME =
  /^(license|licence|copying|notice|authors|contributors|changelog|changes|history|readme|codeowners)(\.[a-z]+)?$/i;

/** The layer of a project-relative path, given the layer its imports point to. */
export function layerOf(rel: string, lang: string, hint?: HintLayer): LayerId {
  const role = fileRole(rel);
  if (role === 'test') return 'test';
  if (TOOLING.test(rel)) return 'tooling';
  switch (role) {
    case 'env':
    case 'deps':
    case 'config':
      return 'config';
    case 'plan':
    case 'doc':
      return 'docs';
    case 'migration':
    case 'schema':
      return 'data';
    case 'prompt':
      return 'ai';
    case 'style':
    case 'page':
    case 'component':
      return 'frontend';
    case 'api':
      return 'api';
    default:
      break;
  }
  const name = rel.slice(rel.lastIndexOf('/') + 1);
  // A doc by its name alone (`LICENSE`, `CHANGELOG`); code so named (`history.ts`) is still code.
  if (DOC_NAME.test(name) && !LANGUAGES[lang]?.code) return 'docs';
  if (lang === 'sql' || lang === 'prisma') return 'data';
  if (LANGUAGES[lang]?.code) return hint ?? 'service';
  if (isAsset(rel)) return 'frontend';
  return 'config';
}
