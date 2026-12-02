// group: BRM-DEDEKTOR
// D-04 Express, Hono, Fastify and D-06 NestJS (docs/10 §6.2, A6.1–A6.2): routes found in projects
// written for the test, through a full scan, and calls that look like routes but are not. Routers
// and plugins get their prefixes from mounts in other files; one that reaches no app keeps the path
// it has and is unsure. Every path, line and handler was worked out by hand from the snippets.
import type { ProjectMap } from '@seyir/core';
import { afterAll, describe, expect, it } from 'vitest';
import { ProjectIndex } from '../src/index/project-index.ts';
import { cleanup, project } from './helpers.ts';

afterAll(cleanup);

const scan = (files: Record<string, string>): Promise<ProjectMap> => new ProjectIndex(project(files)).scan();
const lines = (...l: string[]): string => `${l.join('\n')}\n`;
const pkg = (deps: Record<string, string>): string =>
  JSON.stringify({ name: 'app', version: '1.0.0', dependencies: deps });

interface Facts {
  method: string;
  path: string;
  handler: string;
  router?: string;
  framework: string;
  params: string[];
}

/** Each endpoint as `METHOD path confidence file:line handler` (`-` for a handler written in place). */
const endpoints = (map: ProjectMap): string[] =>
  map.nodes
    .filter((n) => n.kind === 'endpoint')
    .map((n) => {
      const f = n.facts as unknown as Facts;
      return `${f.method} ${f.path} ${n.confidence} ${n.path}:${n.line} ${f.handler || '-'}`;
    })
    .sort();

const facts = (map: ProjectMap, id: string): Facts | undefined =>
  map.nodes.find((n) => n.id === id)?.facts as unknown as Facts | undefined;

const handles = (map: ProjectMap): string[] =>
  map.edges
    .filter((e) => e.kind === 'handles')
    .map((e) => `${e.from} -> ${e.to}`)
    .sort();

describe('[BRM-DEDEKTOR] D-04 Express', () => {
  it('routes on the app: methods, all(), route() chains; a setting read is not a route', async () => {
    const map = await scan({
      'package.json': pkg({ express: '^4.19.0' }),
      'server.js': lines(
        "const express = require('express');",
        'const app = express();',
        '',
        "app.get('/health', (req, res) => res.send('ok'));",
        "app.post('/orders/:orderId/items', addItem);",
        "app.route('/books').get(listBooks).put(updateBook);",
        "app.all('/any', handler);",
        "const env = app.get('env');",
        '',
        'function addItem(req, res) {}',
        'function listBooks(req, res) {}',
        'function updateBook(req, res) {}',
        'function handler(req, res) {}',
        'app.listen(3000);',
      ),
    });
    expect(endpoints(map)).toEqual([
      'ANY /any certain server.js:7 handler',
      'GET /books certain server.js:6 listBooks',
      'GET /health certain server.js:4 -',
      'POST /orders/:orderId/items certain server.js:5 addItem',
      'PUT /books certain server.js:6 updateBook',
    ]);
    expect(facts(map, 'endpoint:server.js#POST /orders/:orderId/items')).toEqual({
      method: 'POST',
      path: '/orders/:orderId/items',
      handler: 'addItem',
      framework: 'express',
      params: ['orderId'],
      // D-19 (A7): nothing on the app or the route checks the caller.
      auth: 'no',
    });
  });

  it('app.use with routers from other files: ESM default and named imports, require(), a nested router', async () => {
    const map = await scan({
      'package.json': pkg({ express: '^4.19.0' }),
      'src/app.ts': lines(
        "import express from 'express';",
        "import usersRouter from './routes/users';",
        "import { router as adminRouter } from './routes/admin';",
        "import { requireAuth } from './auth';",
        '',
        'const app = express();',
        'app.use(express.json());',
        "app.use('/api/users', usersRouter);",
        "app.use('/admin', requireAuth, adminRouter);",
        "app.use('/v1', require('./routes/v1'));",
        'export default app;',
      ),
      'src/auth.ts': 'export function requireAuth(req: unknown, res: unknown, next: () => void) { next(); }\n',
      'src/routes/users.ts': lines(
        "import { Router } from 'express';",
        "import * as ctrl from '../controllers/users';",
        '',
        'const router = Router();',
        "router.get('/', ctrl.list);",
        "router.get('/:id', ctrl.show);",
        'export default router;',
      ),
      'src/controllers/users.ts': 'export const list = () => {};\nexport const show = () => {};\n',
      'src/routes/admin.ts': lines(
        "import express from 'express';",
        'export const router = express.Router();',
        "router.delete('/cache', (req, res) => res.end());",
      ),
      'src/routes/v1/index.js': lines(
        "const router = require('express').Router();",
        "router.use('/items', require('./items'));",
        'module.exports = router;',
      ),
      'src/routes/v1/items.js': lines(
        "const express = require('express');",
        'const router = express.Router();',
        "router.get('/', function list(req, res) {});",
        'module.exports = router;',
      ),
    });
    expect(endpoints(map)).toEqual([
      'DELETE /admin/cache certain src/routes/admin.ts:3 -',
      'GET /api/users certain src/routes/users.ts:5 ctrl.list',
      'GET /api/users/:id certain src/routes/users.ts:6 ctrl.show',
      'GET /v1/items certain src/routes/v1/items.js:3 -',
    ]);
    expect(facts(map, 'endpoint:src/routes/users.ts#GET /api/users/:id')).toEqual({
      method: 'GET',
      path: '/api/users/:id',
      handler: 'ctrl.show',
      router: 'router',
      framework: 'express',
      params: ['id'],
      // D-19 (A7): `requireAuth` is used under `/admin` only; `express.json()` checks nobody.
      auth: 'no',
    });
    expect(handles(map)).toEqual([
      'endpoint:src/routes/admin.ts#DELETE /admin/cache -> file:src/routes/admin.ts',
      'endpoint:src/routes/users.ts#GET /api/users -> file:src/controllers/users.ts',
      'endpoint:src/routes/users.ts#GET /api/users/:id -> file:src/controllers/users.ts',
      'endpoint:src/routes/v1/items.js#GET /v1/items -> file:src/routes/v1/items.js',
    ]);
    const nested = map.nodes.find((n) => n.id === 'endpoint:src/routes/v1/items.js#GET /v1/items');
    expect(nested?.evidence.map((e) => `${e.path}:${e.line}`)).toEqual([
      'src/routes/v1/items.js:3',
      'src/routes/v1/index.js:2',
      'src/app.ts:10',
    ]);
  });

  it('a router nothing mounts and a receiver from an unresolved alias are unsure; HTTP clients and maps are not routes', async () => {
    const map = await scan({
      'package.json': pkg({ express: '^4.19.0', axios: '^1.7.0' }),
      'routes/orphan.js': lines(
        "const { Router } = require('express');",
        'const router = Router();',
        "router.get('/lonely', (req, res) => {});",
        'module.exports = router;',
      ),
      'routes/alias.ts': lines(
        "import { api } from '@/server/api';",
        "import express from 'express';",
        "api.post('/aliased', (req, res) => {});",
      ),
      'client/fetch.ts': lines(
        "import axios from 'axios';",
        "axios.get('/api/users', { params: { a: 1 } });",
        "axios.post('/api/users', (x: unknown) => x);",
        'const m = new Map<string, number>();',
        "m.get('/x');",
        "cache.get('/y', fallback);",
      ),
    });
    expect(endpoints(map)).toEqual([
      'GET /lonely unsure routes/orphan.js:3 -',
      'POST /aliased unsure routes/alias.ts:3 -',
    ]);
  });
});

describe('[BRM-DEDEKTOR] D-04 Fastify and Hono', () => {
  it('Fastify register() with a prefix: an imported plugin, import(), a plugin written in place; route({ method, url })', async () => {
    const map = await scan({
      'package.json': pkg({ fastify: '^4.26.0' }),
      'src/server.ts': lines(
        "import Fastify from 'fastify';",
        "import userRoutes from './routes/users';",
        '',
        'const app = Fastify({ logger: true });',
        "app.register(userRoutes, { prefix: '/api/users' });",
        "app.register(import('./routes/status'), { prefix: '/status' });",
        'app.register(async (v2) => {',
        "  v2.get('/ping', async () => 'pong');",
        "}, { prefix: '/v2' });",
      ),
      'src/routes/users.ts': lines(
        "import type { FastifyInstance } from 'fastify';",
        '',
        'export default async function userRoutes(app: FastifyInstance) {',
        "  app.get('/:id', async (request) => ({ id: 1 }));",
        '  app.route({',
        "    method: ['POST', 'PUT'],",
        "    url: '/',",
        '    handler: saveUser,',
        '  });',
        '}',
        '',
        'async function saveUser() {}',
      ),
      'src/routes/status.js': lines(
        'module.exports = async function (fastify, opts) {',
        "  fastify.get('/', async (request, reply) => ({ ok: true }));",
        '};',
      ),
    });
    expect(endpoints(map)).toEqual([
      'GET /api/users/:id certain src/routes/users.ts:4 -',
      'GET /status certain src/routes/status.js:2 -',
      'GET /v2/ping certain src/server.ts:8 -',
      'POST /api/users certain src/routes/users.ts:5 saveUser',
      'PUT /api/users certain src/routes/users.ts:5 saveUser',
    ]);
    expect(facts(map, 'endpoint:src/routes/users.ts#GET /api/users/:id')).toEqual({
      method: 'GET',
      path: '/api/users/:id',
      handler: '',
      router: 'userRoutes',
      framework: 'fastify',
      params: ['id'],
      // D-19 (A7): no hook on the app or the plugin.
      auth: 'no',
    });
  });

  it('a Fastify plugin nothing registers is unsure', async () => {
    const map = await scan({
      'package.json': pkg({ fastify: '^4.26.0' }),
      'plugins/health.ts': lines(
        "import type { FastifyInstance } from 'fastify';",
        'export async function health(app: FastifyInstance) {',
        "  app.get('/healthz', async () => 'ok');",
        '}',
      ),
    });
    expect(endpoints(map)).toEqual(['GET /healthz unsure plugins/health.ts:3 -']);
    expect(facts(map, 'endpoint:plugins/health.ts#GET /healthz')?.framework).toBe('fastify');
  });

  it('Hono: basePath, route() of an app from another file, chained methods, on() with several methods', async () => {
    const map = await scan({
      'package.json': pkg({ hono: '^4.4.0' }),
      'src/index.ts': lines(
        "import { Hono } from 'hono';",
        "import books from './books';",
        '',
        "const app = new Hono().basePath('/api');",
        "app.get('/', (c) => c.text('root'));",
        "app.route('/books', books);",
        'export default app;',
      ),
      'src/books.ts': lines(
        "import { Hono } from 'hono';",
        'const books = new Hono();',
        "books.get('/', (c) => c.json([])).post('/', (c) => c.json({}, 201));",
        "books.on(['PUT', 'PATCH'], '/:id', (c) => c.text('ok'));",
        'export default books;',
      ),
    });
    expect(endpoints(map)).toEqual([
      'GET /api certain src/index.ts:5 -',
      'GET /api/books certain src/books.ts:3 -',
      'PATCH /api/books/:id certain src/books.ts:4 -',
      'POST /api/books certain src/books.ts:3 -',
      'PUT /api/books/:id certain src/books.ts:4 -',
    ]);
    expect(facts(map, 'endpoint:src/books.ts#PUT /api/books/:id')?.framework).toBe('hono');
  });
});

describe('[BRM-DEDEKTOR] D-06 NestJS', () => {
  it('controllers and their method decorators under the global prefix; a class without @Controller is not one', async () => {
    const map = await scan({
      'package.json': pkg({ '@nestjs/core': '^10.0.0', '@nestjs/common': '^10.0.0' }),
      'src/main.ts': lines(
        "import { NestFactory } from '@nestjs/core';",
        "import { AppModule } from './app.module';",
        'async function bootstrap() {',
        '  const app = await NestFactory.create(AppModule);',
        "  app.setGlobalPrefix('api');",
        '  await app.listen(3000);',
        '}',
        'bootstrap();',
      ),
      'src/cats/cats.controller.ts': lines(
        "import { Body, Controller, Get, Param, Post } from '@nestjs/common';",
        '',
        "@Controller('cats')",
        'export class CatsController {',
        '  @Get()',
        '  findAll() {',
        '    return [];',
        '  }',
        '',
        "  @Get(':id')",
        "  findOne(@Param('id') id: string) {",
        '    return id;',
        '  }',
        '',
        '  @Post()',
        '  create(@Body() dto: unknown) {}',
        '}',
      ),
      'src/health.controller.ts': lines(
        "import { All, Controller } from '@nestjs/common';",
        '@Controller()',
        'export class HealthController {',
        "  @All('health')",
        '  check() {}',
        '}',
      ),
      'src/helper.ts': lines(
        "import { Get, Injectable } from '@nestjs/common';",
        '@Injectable()',
        'export class Helper {',
        "  @Get('nope')",
        '  run() {}',
        '}',
      ),
    });
    expect(endpoints(map)).toEqual([
      'ANY /api/health certain src/health.controller.ts:4 check',
      'GET /api/cats certain src/cats/cats.controller.ts:5 findAll',
      'GET /api/cats/:id certain src/cats/cats.controller.ts:10 findOne',
      'POST /api/cats certain src/cats/cats.controller.ts:15 create',
    ]);
    expect(facts(map, 'endpoint:src/cats/cats.controller.ts#GET /api/cats/:id')).toEqual({
      method: 'GET',
      path: '/api/cats/:id',
      handler: 'findOne',
      router: 'CatsController',
      framework: 'nestjs',
      params: ['id'],
      // D-19 (A7): no guard on the method, the controller or the app.
      auth: 'no',
    });
    expect(handles(map)).toContain(
      'endpoint:src/cats/cats.controller.ts#POST /api/cats -> file:src/cats/cats.controller.ts',
    );
  });

  it('URI versioning: the controller’s version and @Version; a global prefix that is not a literal makes them unsure', async () => {
    const map = await scan({
      'package.json': pkg({ '@nestjs/core': '^10.0.0', '@nestjs/common': '^10.0.0' }),
      'src/main.ts': lines(
        "import { NestFactory } from '@nestjs/core';",
        "import { VersioningType } from '@nestjs/common';",
        'async function bootstrap() {',
        '  const app = await NestFactory.create(AppModule);',
        '  app.setGlobalPrefix(process.env.PREFIX);',
        '  app.enableVersioning({ type: VersioningType.URI });',
        '}',
      ),
      'src/dogs.controller.ts': lines(
        "import { Controller, Get, Version } from '@nestjs/common';",
        "@Controller({ path: 'dogs', version: '1' })",
        'export class DogsController {',
        '  @Get()',
        '  list() {}',
        "  @Version('2')",
        "  @Get(':name')",
        '  one() {}',
        '}',
      ),
    });
    expect(endpoints(map)).toEqual([
      'GET /v1/dogs unsure src/dogs.controller.ts:4 list',
      'GET /v2/dogs/:name unsure src/dogs.controller.ts:7 one',
    ]);
  });

  // Decision 0024 §4: `RouterModule` prefixes go by module and are not followed, so every endpoint of
  // that project folder keeps its path as found and is unsure; another project folder is not touched.
  const nestPkg = pkg({ '@nestjs/core': '^10.0.0', '@nestjs/common': '^10.0.0' });
  const main = lines(
    "import { NestFactory } from '@nestjs/core';",
    "import { AppModule } from './app.module';",
    'async function bootstrap() {',
    '  const app = await NestFactory.create(AppModule);',
    "  app.setGlobalPrefix('api');",
    '}',
  );
  const users = lines(
    "import { Controller, Get } from '@nestjs/common';",
    "@Controller('users')",
    'export class UsersController {',
    '  @Get()',
    '  list() {}',
    '}',
  );

  it('RouterModule.register in a project folder makes its endpoints unsure; another folder stays certain', async () => {
    const map = await scan({
      'apps/admin/package.json': nestPkg,
      'apps/admin/src/main.ts': main,
      'apps/admin/src/app.module.ts': lines(
        "import { Module } from '@nestjs/common';",
        "import { RouterModule } from '@nestjs/core';",
        "import { UsersModule } from './users/users.module';",
        '@Module({',
        "  imports: [UsersModule, RouterModule.register([{ path: 'admin', module: UsersModule }])],",
        '})',
        'export class AppModule {}',
      ),
      'apps/admin/src/users/users.controller.ts': users,
      'apps/shop/package.json': nestPkg,
      'apps/shop/src/main.ts': main,
      'apps/shop/src/users/users.controller.ts': users,
    });
    // The `admin` prefix of the module is not followed: the path as found, with the global prefix.
    expect(endpoints(map)).toEqual([
      'GET /api/users certain apps/shop/src/users/users.controller.ts:4 list',
      'GET /api/users unsure apps/admin/src/users/users.controller.ts:4 list',
    ]);
  });

  it('RouterModule only imported, and register() of other modules, change nothing', async () => {
    const map = await scan({
      'package.json': nestPkg,
      'src/main.ts': main,
      'src/app.module.ts': lines(
        "import { Module } from '@nestjs/common';",
        "import { RouterModule } from '@nestjs/core';",
        "import { ConfigModule } from '@nestjs/config';",
        "import { JwtModule } from '@nestjs/jwt';",
        '// RouterModule.register([{ path: "admin", module: AdminModule }]) comes later',
        '@Module({',
        '  imports: [ConfigModule.forRoot(), JwtModule.register({ global: true })],',
        '  exports: [RouterModule],',
        '})',
        'export class AppModule {}',
      ),
      'src/users/users.controller.ts': users,
    });
    expect(endpoints(map)).toEqual(['GET /api/users certain src/users/users.controller.ts:4 list']);
  });
});
