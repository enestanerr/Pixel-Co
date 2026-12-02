// The API lens (docs/10 §6.2): each endpoint with the file that answers it, the tables it reads and
// writes and the test files that import that file. Rows are in id order; `reads` and `writes` in id
// order, `tests` in path order, each once. `notRead` names what holds endpoints no detector reads.
import type { ApiLens, ApiRow, MapNode, ProjectMap } from '@seyir/core';
import {
  EdgeIndex,
  GENERAL_PURPOSE_LANGUAGES,
  type LensReads,
  nodesOf,
  notReadOf,
  text,
  texts,
  withNotRead,
} from './common.ts';

/**
 * The endpoint detectors (docs/10 §6.1): D-01 FastAPI, D-02 Flask, D-03 Django (and Django REST
 * framework), D-04 Express, Hono and Fastify, D-05 Next.js route handlers, D-06 NestJS, D-20 the
 * functions of Supabase. A route lives in a general-purpose language's code; Vue, Svelte and
 * Astro components, notebooks and shell scripts answer none (a SvelteKit or Astro route is a
 * `.ts` file). Nuxt, SvelteKit and Astro have server routes of their own that none of them reads;
 * the libraries are the web frameworks of the other ecosystems and the ones of JavaScript and
 * Python that have no detector.
 */
export const API_READS: LensReads = {
  reads: ['fastapi', 'flask', 'django', 'express', 'hono', 'fastify', 'next', 'nestjs', 'supabase'],
  unreadLanguages: GENERAL_PURPOSE_LANGUAGES,
  unreadStacks: ['nuxt', 'sveltekit', 'astro'],
  unreadLibraries: [
    'npm:koa',
    'npm:@koa/router',
    'npm:@hapi/hapi',
    'npm:restify',
    'npm:elysia',
    'npm:@adonisjs/core',
    'pypi:aiohttp',
    'pypi:bottle',
    'pypi:falcon',
    'pypi:litestar',
    'pypi:pyramid',
    'pypi:quart',
    'pypi:sanic',
    'pypi:starlette',
    'pypi:tornado',
    'go:github.com/gin-gonic/gin',
    'go:github.com/labstack/echo',
    'go:github.com/gofiber/fiber',
    'go:github.com/go-chi/chi',
    'go:github.com/gorilla/mux',
    'rubygems:rails',
    'rubygems:sinatra',
    'rubygems:grape',
    'rubygems:hanami',
    'packagist:laravel/framework',
    'packagist:slim/slim',
    'packagist:symfony/framework-bundle',
    'cargo:actix-web',
    'cargo:axum',
    'cargo:rocket',
    'cargo:warp',
    'maven:org.springframework.boot:spring-boot-starter-web',
    'maven:io.javalin:javalin',
  ],
};

function apiRow(n: MapNode, ix: EdgeIndex): ApiRow {
  const f = n.facts;
  const handlerFile = ix.handlerFile(n.id);
  // D-19 (A7) writes the guard; until then a value other than these three is no answer.
  const auth = f.auth === 'yes' || f.auth === 'no' || f.auth === 'unsure' ? f.auth : undefined;
  return {
    id: n.id,
    method: text(f.method),
    path: text(f.path),
    handler: text(f.handler),
    framework: text(f.framework),
    ...(typeof f.router === 'string' ? { router: f.router } : {}),
    params: texts(f.params),
    file: n.path ?? '',
    ...(n.line !== undefined ? { line: n.line } : {}),
    ...(handlerFile !== undefined ? { handlerFile } : {}),
    ...(auth !== undefined ? { auth } : {}),
    reads: ix.refs(ix.targets('reads', n.id)),
    writes: ix.refs(ix.targets('writes', n.id)),
    tests: handlerFile === undefined ? [] : ix.testers(handlerFile),
    confidence: n.confidence,
  };
}

export function apiLens(map: ProjectMap): ApiLens {
  const ix = new EdgeIndex(map, ['handles', 'reads', 'writes', 'tests']);
  return {
    lens: 'api',
    items: nodesOf(map, 'endpoint').map((n) => apiRow(n, ix)),
    ...withNotRead(notReadOf(map, API_READS)),
  };
}
