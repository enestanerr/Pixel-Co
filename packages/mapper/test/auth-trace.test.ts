// group: BRM-GUVENLIK
// D-19 · the caller-check trace (A7.2, docs/11 §3.2, decision 0025): each endpoint's `auth` is `yes`
// with the line of the check, `no` when the whole chain was followed and nothing on it can check the
// caller, `unsure` otherwise; `expectedOpen` marks the paths meant for anyone, the built-in list and
// the engine's `openEndpoints`. One project per framework, each answer worked out by hand.
import type { ProjectMap } from '@seyir/core';
import { afterAll, describe, expect, it } from 'vitest';
import { expectedOpen, globMatch, middlewareKind, routerLike } from '../src/detectors/endpoints/auth.ts';
import { EXTRACT_VERSION } from '../src/grammar/analyze.ts';
import { ProjectIndex } from '../src/index/project-index.ts';
import { cleanup, countingAnalyzer, project } from './helpers.ts';

afterAll(cleanup);

const scan = (files: Record<string, string>, openEndpoints?: string[]): Promise<ProjectMap> =>
  new ProjectIndex(project(files), openEndpoints ? { openEndpoints } : {}).scan();
const lines = (...l: string[]): string => `${l.join('\n')}\n`;

/** Each endpoint as `METHOD path auth [open] [check file:line]`, sorted. */
const auth = (map: ProjectMap): string[] =>
  map.nodes
    .filter((n) => n.kind === 'endpoint')
    .map((n) => {
      const f = n.facts as {
        method: string;
        path: string;
        auth?: string;
        expectedOpen?: boolean;
        authEvidence?: { path: string; line: number };
      };
      const open = f.expectedOpen ? ' open' : '';
      const ev = f.authEvidence ? ` ${f.authEvidence.path}:${f.authEvidence.line}` : '';
      return `${f.method} ${f.path} ${f.auth}${open}${ev}`;
    })
    .sort();

describe('[BRM-GUVENLIK] D-19 FastAPI', () => {
  it('a dependency on the route or the router answers yes; other dependencies no; a router no app reaches unsure', async () => {
    const map = await scan({
      'requirements.txt': lines('fastapi==0.115.0'),
      'app/main.py': lines(
        'from fastapi import APIRouter, Depends, FastAPI',
        'from app.deps import get_current_user, get_db',
        'app = FastAPI()',
        'admin = APIRouter(dependencies=[Depends(get_current_user)])',
        '@admin.get("/stats")',
        'def stats():',
        '    return {}',
        '@app.get("/items")',
        'def items(db=Depends(get_db)):',
        '    return []',
        '@app.post("/items")',
        'def add(user=Depends(get_current_user)):',
        '    return {}',
        '@app.get("/health")',
        'def health():',
        '    return {}',
        'app.include_router(admin, prefix="/admin")',
      ),
      'app/loose.py': lines(
        'from fastapi import APIRouter',
        'router = APIRouter()',
        '@router.get("/x")',
        'def x():',
        '    return 1',
      ),
    });
    expect(auth(map)).toEqual([
      'GET /admin/stats yes app/main.py:4',
      'GET /health no open',
      'GET /items no',
      'GET /x unsure',
      'POST /items yes app/main.py:12',
    ]);
  });
});

describe('[BRM-GUVENLIK] D-19 Flask', () => {
  it('@login_required answers yes; a plain view no; a before_request hook that may check anyone unsure', async () => {
    const map = await scan({
      'requirements.txt': lines('flask==3.0.0'),
      'app.py': lines(
        'from flask import Flask',
        'from flask_login import login_required',
        'app = Flask(__name__)',
        '@app.route("/dashboard")',
        '@login_required',
        'def dashboard():',
        '    return "ok"',
        '@app.route("/about")',
        'def about():',
        '    return "about"',
      ),
    });
    expect(auth(map)).toEqual(['GET /about no', 'GET /dashboard yes app.py:5']);
    const hooked = await scan({
      'requirements.txt': lines('flask==3.0.0'),
      'app.py': lines(
        'from flask import Flask',
        'app = Flask(__name__)',
        '@app.before_request',
        'def load_tenant():',
        '    pass',
        '@app.route("/x")',
        'def x():',
        '    return ""',
      ),
    });
    expect(auth(hooked)).toEqual(['GET /x unsure']);
  });
});

describe('[BRM-GUVENLIK] D-19 Django', () => {
  const base = {
    'requirements.txt': lines('Django>=4.2'),
    'manage.py': lines('import os'),
    'mysite/__init__.py': '',
    'mysite/urls.py': lines(
      'from django.urls import path',
      'from shop import views',
      'urlpatterns = [',
      '    path("orders/", views.orders),',
      '    path("about/", views.about),',
      '    path("panel/", views.Panel.as_view()),',
      ']',
    ),
    'shop/__init__.py': '',
    'shop/views.py': lines(
      'from django.contrib.auth.decorators import login_required',
      'from django.contrib.auth.mixins import LoginRequiredMixin',
      'from django.views import View',
      '@login_required',
      'def orders(request):',
      '    return None',
      'def about(request):',
      '    return None',
      'class Panel(LoginRequiredMixin, View):',
      '    pass',
    ),
  };

  it('@login_required and LoginRequiredMixin answer yes; a plain view no', async () => {
    const map = await scan({ ...base, 'mysite/settings.py': lines('ROOT_URLCONF = "mysite.urls"') });
    expect(auth(map)).toEqual([
      'ANY /about/ no',
      'ANY /orders/ yes shop/views.py:4',
      'ANY /panel/ yes shop/views.py:9',
    ]);
  });

  it('a middleware that may check anyone makes the plain view unsure', async () => {
    const map = await scan({
      ...base,
      'mysite/settings.py': lines(
        'ROOT_URLCONF = "mysite.urls"',
        'MIDDLEWARE = [',
        '    "django.middleware.security.SecurityMiddleware",',
        '    "tenants.middleware.TenantMiddleware",',
        ']',
      ),
    });
    expect(auth(map)).toContain('ANY /about/ unsure');
  });
});

describe('[BRM-GUVENLIK] D-19 Express', () => {
  it('a check on the route or on a prefix above it answers yes; a known parser no; an unknown middleware unsure', async () => {
    const map = await scan({
      'package.json': JSON.stringify({ name: 'api', dependencies: { express: '4.21.0' } }),
      'server.js': lines(
        "import express from 'express';",
        "import { requireAuth } from './auth.js';",
        "import { tenantContext } from './tenant.js';",
        'const app = express();',
        'app.use(express.json());',
        "app.get('/public', (req, res) => res.send('hi'));",
        "app.post('/orders', requireAuth, (req, res) => res.send('ok'));",
        "app.use('/admin', requireAuth);",
        "app.get('/admin/stats', (req, res) => res.send('s'));",
        "app.get('/late', (req, res) => res.send('l'));",
        'app.use(tenantContext);',
        "app.get('/after', (req, res) => res.send('a'));",
      ),
      'auth.js': lines('export const requireAuth = (req, res, next) => next();'),
      'tenant.js': lines('export const tenantContext = (req, res, next) => next();'),
    });
    expect(auth(map)).toEqual([
      'GET /admin/stats yes server.js:8',
      'GET /after unsure',
      'GET /late no',
      'GET /public no',
      'POST /orders yes server.js:7',
    ]);
  });
});

describe('[BRM-GUVENLIK] D-19 NestJS', () => {
  const controller = lines(
    "import { Controller, Get, Post, UseGuards } from '@nestjs/common';",
    "import { AuthGuard } from '@nestjs/passport';",
    "@Controller('cats')",
    'export class CatsController {',
    '  @Get()',
    '  list() { return []; }',
    '  @Post()',
    "  @UseGuards(AuthGuard('jwt'))",
    '  create() { return {}; }',
    '}',
  );
  const pkg = JSON.stringify({ name: 'api', dependencies: { '@nestjs/core': '10.0.0', '@nestjs/common': '10.0.0' } });

  it('@UseGuards answers yes; a route without one no; a global guard covers every route', async () => {
    const map = await scan({ 'package.json': pkg, 'src/cats.controller.ts': controller });
    expect(auth(map)).toEqual(['GET /cats no', 'POST /cats yes src/cats.controller.ts:8']);
    const global = await scan({
      'package.json': pkg,
      'src/cats.controller.ts': controller,
      'src/main.ts': lines(
        "import { NestFactory } from '@nestjs/core';",
        "import { JwtAuthGuard } from './jwt.guard';",
        'async function boot() {',
        '  const app = await NestFactory.create(AppModule);',
        '  app.useGlobalGuards(new JwtAuthGuard());',
        '}',
      ),
    });
    expect(auth(global)).toEqual(['GET /cats yes src/main.ts:5', 'POST /cats yes src/cats.controller.ts:8']);
  });
});

describe('[BRM-GUVENLIK] D-19 Next.js', () => {
  it('a session read in the handler or a middleware whose matcher covers the route answers yes; neither no', async () => {
    const map = await scan({
      'package.json': JSON.stringify({ name: 'web', dependencies: { next: '15.0.0', react: '19.0.0' } }),
      'middleware.ts': lines(
        "export { auth as middleware } from './auth';",
        "export const config = { matcher: ['/api/admin/:path*'] };",
      ),
      'app/api/me/route.ts': lines(
        "import { auth } from '../../../auth';",
        'export async function GET() {',
        '  const session = await auth();',
        '  return Response.json(session);',
        '}',
      ),
      'app/api/posts/route.ts': lines('export async function GET() {', '  return Response.json([]);', '}'),
      'app/api/admin/users/route.ts': lines('export async function GET() {', '  return Response.json([]);', '}'),
      'auth.ts': lines('export const auth = async () => null;'),
    });
    expect(auth(map)).toEqual([
      'GET /api/admin/users yes middleware.ts:1',
      'GET /api/me yes app/api/me/route.ts:3',
      'GET /api/posts no',
    ]);
  });
});

describe('[BRM-GUVENLIK] D-19 the endpoints meant for anyone', () => {
  /** `METHOD path` → whether it is expected open with no patterns. */
  const open = (route: string): boolean => {
    const [method = '', path = ''] = route.split(' ');
    return expectedOpen(method, path, undefined);
  };

  it('docs, health and static files are open for reading only', () => {
    for (const r of [
      'GET /health',
      'GET /api/healthz',
      'HEAD /health',
      'GET /docs',
      'OPTIONS /docs',
      'GET /redoc',
      'GET /openapi.json',
      'GET /static/app.css',
      'GET /favicon.ico',
      'get /health',
    ])
      expect(open(r), r).toBe(true);
    // A write under one of these parts changes something: it needs a check like any other.
    for (const r of ['DELETE /api/docs/{id}', 'POST /static/upload', 'PUT /health', 'ANY /docs', 'POST /favicon.ico'])
      expect(open(r), r).toBe(false);
  });

  it('a sign-in, sign-up or token word is open for any method only as the last part before the first parameter', () => {
    for (const r of [
      'POST /login',
      'DELETE /login',
      'GET /login/',
      'POST /auth/signin',
      'POST /register',
      'POST /signup',
      'POST /oauth/token',
      'ANY /api/token/',
      'GET /auth/login/{provider}',
      'POST /auth/login/:provider',
    ])
      expect(open(r), r).toBe(true);
    for (const r of [
      // The word is not the last static part: the route acts on something under it.
      'POST /auth/login/history',
      'POST /auth/login/callback',
      // A parameter comes first: the static head ends at `users`, at `t`.
      'POST /users/{id}/token',
      'POST /t/{tenant}/login',
    ])
      expect(open(r), r).toBe(false);
  });

  it('a webhook part is open for any method; other paths are not', () => {
    for (const r of ['POST /webhooks/stripe', 'ANY /api/webhook', 'DELETE /hooks/webhook-github'])
      expect(open(r), r).toBe(true);
    for (const r of ['GET /items', 'GET /api/logins-report', 'GET /author', 'GET /api/users/:id', 'GET /'])
      expect(open(r), r).toBe(false);
  });

  it('a base the whole site sits under is not looked at for the words; the patterns still match the full path', () => {
    // Next.js `basePath: '/docs'`: the route is `/api/users`, the path `/docs/api/users` (decision 0026).
    expect(expectedOpen('GET', '/docs/api/users', undefined, '/api/users')).toBe(false);
    expect(expectedOpen('GET', '/docs/api/health', undefined, '/api/health')).toBe(true);
    expect(expectedOpen('GET', '/docs/api/users', ['/docs/*'], '/api/users')).toBe(true);
    expect(expectedOpen('DELETE', '/docs/api/users', ['/docs/*'], '/api/users')).toBe(true);
  });

  it('openEndpoints adds patterns where * stands for any characters, for any method', async () => {
    expect(expectedOpen('GET', '/public/feed', ['/public/*'])).toBe(true);
    expect(expectedOpen('POST', '/public/feed', ['/public/*'])).toBe(true);
    expect(expectedOpen('GET', '/api/v1/status', ['/api/*/status'])).toBe(true);
    expect(expectedOpen('GET', '/api/v1/orders', ['/api/*/status'])).toBe(false);
    expect(globMatch('/A*', '/a/b')).toBe(true);
    const map = await scan(
      {
        'package.json': JSON.stringify({ name: 'api', dependencies: { express: '4.21.0' } }),
        'server.js': lines(
          "import express from 'express';",
          'const app = express();',
          "app.get('/public/feed', (req, res) => res.send(''));",
          "app.get('/private', (req, res) => res.send(''));",
        ),
      },
      ['/public/*'],
    );
    expect(auth(map)).toEqual(['GET /private no', 'GET /public/feed no open']);
  });

  it('the middleware known to check nobody, a check by its words, and the rest unknown', () => {
    expect(
      ['cors', 'express.json', 'helmet', 'morgan', 'bodyParser.urlencoded', 'cookieParser'].map(middlewareKind),
    ).toEqual(Array(6).fill('safe'));
    expect(
      ['requireAuth', 'passport.authenticate', 'verifyToken', 'isLoggedIn', 'protect', 'JWTAuth'].map(middlewareKind),
    ).toEqual(Array(6).fill('auth'));
    expect(['tenantContext', 'upload.single', 'limiter', 'authorRoutes'].map(middlewareKind)).toEqual(
      Array(4).fill('unknown'),
    );
  });

  it('the framework built-ins decision 0026 adds check nobody', () => {
    const names = [
      'compress',
      'gzip',
      'serveStatic',
      'favicon',
      'express.raw',
      'bodyParser.text',
      'session',
      'logger',
      'passport.initialize',
      'passport.session',
      'secureHeaders',
      'poweredBy',
      'etag',
      'timing',
      'requestId',
      'prettyJSON',
      'trustedHost',
      'httpsRedirect',
    ];
    for (const n of names) expect(middlewareKind(n), n).toBe('safe');
  });

  it('a long path or name is read in bounded time', () => {
    const path = '/x'.repeat(300_000);
    const name = 'auth'.repeat(250_000);
    const t0 = performance.now();
    expect(expectedOpen('POST', path, [...Array(5000).fill('*y*z*'), '/*'.repeat(10_000)], path)).toBe(false);
    expect(routerLike(name)).toBe(false);
    expect(middlewareKind(name)).toBe('auth');
    expect(performance.now() - t0).toBeLessThan(500);
  });
});

describe('[BRM-GUVENLIK] D-19 Django REST framework', () => {
  const files = {
    'requirements.txt': lines('Django>=4.2', 'djangorestframework>=3.15'),
    'manage.py': lines('import os'),
    'mysite/__init__.py': '',
    'mysite/urls.py': lines(
      'from django.urls import path',
      'from api import views',
      'urlpatterns = [',
      '    path("orders/", views.Orders.as_view()),',
      '    path("ping/", views.Ping.as_view()),',
      '    path("items/", views.Items.as_view()),',
      ']',
    ),
    'api/__init__.py': '',
    'api/views.py': lines(
      'from rest_framework.views import APIView',
      'from rest_framework.permissions import AllowAny, IsAuthenticated',
      'class Orders(APIView):',
      '    permission_classes = [IsAuthenticated]',
      'class Ping(APIView):',
      '    permission_classes = [AllowAny]',
      'class Items(APIView):',
      '    pass',
    ),
  };

  it("permission_classes answers yes, AllowAny no; a view without its own list takes DRF's default, AllowAny", async () => {
    const map = await scan({ ...files, 'mysite/settings.py': lines('ROOT_URLCONF = "mysite.urls"') });
    expect(auth(map)).toEqual(['ANY /items/ no', 'ANY /orders/ yes api/views.py:4', 'ANY /ping/ no']);
  });

  it('a DEFAULT_PERMISSION_CLASSES that checks makes a view without its own list unsure', async () => {
    const map = await scan({
      ...files,
      'mysite/settings.py': lines(
        'ROOT_URLCONF = "mysite.urls"',
        'REST_FRAMEWORK = {',
        '    "DEFAULT_PERMISSION_CLASSES": ["rest_framework.permissions.IsAuthenticated"],',
        '}',
      ),
    });
    // `Ping` sets its own list, so the default does not reach it.
    expect(auth(map)).toEqual(['ANY /items/ unsure', 'ANY /orders/ yes api/views.py:4', 'ANY /ping/ no']);
  });
});

describe('[BRM-GUVENLIK] D-19 NestJS guards for a whole controller or app', () => {
  const pkg = JSON.stringify({ name: 'api', dependencies: { '@nestjs/core': '10.0.0', '@nestjs/common': '10.0.0' } });

  it('@UseGuards on the controller covers each of its routes', async () => {
    const map = await scan({
      'package.json': pkg,
      'src/admin.controller.ts': lines(
        "import { Controller, Get, Post, UseGuards } from '@nestjs/common';",
        "import { JwtAuthGuard } from './jwt.guard';",
        "@Controller('admin')",
        '@UseGuards(JwtAuthGuard)',
        'export class AdminController {',
        '  @Get()',
        '  list() { return []; }',
        "  @Post('users')",
        '  add() { return {}; }',
        '}',
      ),
    });
    expect(auth(map)).toEqual([
      'GET /admin yes src/admin.controller.ts:4',
      'POST /admin/users yes src/admin.controller.ts:4',
    ]);
  });

  it('an APP_GUARD provider covers every route that has no guard of its own', async () => {
    const map = await scan({
      'package.json': pkg,
      'src/app.module.ts': lines(
        "import { Module } from '@nestjs/common';",
        "import { APP_GUARD } from '@nestjs/core';",
        "import { JwtAuthGuard } from './jwt.guard';",
        "import { CatsController } from './cats.controller';",
        '@Module({',
        '  controllers: [CatsController],',
        '  providers: [{ provide: APP_GUARD, useClass: JwtAuthGuard }],',
        '})',
        'export class AppModule {}',
      ),
      'src/cats.controller.ts': lines(
        "import { Controller, Get } from '@nestjs/common';",
        "@Controller('cats')",
        'export class CatsController {',
        '  @Get()',
        '  list() { return []; }',
        '}',
      ),
    });
    expect(auth(map)).toEqual(['GET /cats yes src/app.module.ts:7']);
  });
});

describe('[BRM-GUVENLIK] D-19 FastAPI Security and app-wide dependencies', () => {
  it('Security(…) checks the caller whatever it calls; a plain route no', async () => {
    const map = await scan({
      'requirements.txt': lines('fastapi==0.115.0'),
      'app/main.py': lines(
        'from fastapi import FastAPI, Security',
        'from app.deps import load_scopes',
        'app = FastAPI()',
        '@app.get("/me")',
        'def me(scopes=Security(load_scopes)):',
        '    return {}',
        '@app.get("/feed")',
        'def feed():',
        '    return []',
      ),
    });
    expect(auth(map)).toEqual(['GET /feed no', 'GET /me yes app/main.py:5']);
  });

  it('FastAPI(dependencies=[…]) with a check covers every route of the app', async () => {
    const map = await scan({
      'requirements.txt': lines('fastapi==0.115.0'),
      'app/main.py': lines(
        'from fastapi import Depends, FastAPI',
        'from app.deps import verify_api_key',
        'app = FastAPI(dependencies=[Depends(verify_api_key)])',
        '@app.get("/feed")',
        'def feed():',
        '    return []',
      ),
    });
    expect(auth(map)).toEqual(['GET /feed yes app/main.py:3']);
  });
});

describe('[BRM-GUVENLIK] D-19 Next.js session reads and a middleware without a matcher', () => {
  const pkg = JSON.stringify({ name: 'web', dependencies: { next: '15.0.0', react: '19.0.0' } });
  const plain = lines('export async function GET() {', '  return Response.json([]);', '}');

  it('getServerSession(), currentUser() and cookies() in the handler answer yes at their line', async () => {
    const map = await scan({
      'package.json': pkg,
      'app/api/a/route.ts': lines(
        "import { getServerSession } from 'next-auth';",
        "import { options } from '../../../lib/options';",
        'export async function GET() {',
        '  const session = await getServerSession(options);',
        '  return Response.json(session);',
        '}',
      ),
      'app/api/b/route.ts': lines(
        "import { currentUser } from '@clerk/nextjs/server';",
        'export async function GET() {',
        '  const user = await currentUser();',
        '  return Response.json(user);',
        '}',
      ),
      'app/api/c/route.ts': lines(
        "import { cookies } from 'next/headers';",
        'export async function POST() {',
        '  const jar = await cookies();',
        "  return Response.json(jar.get('sid'));",
        '}',
      ),
      'app/api/d/route.ts': plain,
    });
    expect(auth(map)).toEqual([
      'GET /api/a yes app/api/a/route.ts:4',
      'GET /api/b yes app/api/b/route.ts:3',
      'GET /api/d no',
      'POST /api/c yes app/api/c/route.ts:3',
    ]);
  });

  it('a middleware with no matcher runs for every route: a session read in it answers yes, else unsure', async () => {
    const checked = await scan({
      'package.json': pkg,
      'middleware.ts': lines(
        "import { NextResponse } from 'next/server';",
        'export function middleware(request) {',
        "  if (!request.cookies.has('session')) return NextResponse.redirect(new URL('/signin', request.url));",
        '  return NextResponse.next();',
        '}',
      ),
      'app/api/posts/route.ts': plain,
    });
    expect(auth(checked)).toEqual(['GET /api/posts yes middleware.ts:2']);
    const other = await scan({
      'package.json': pkg,
      'middleware.ts': lines(
        "import { NextResponse } from 'next/server';",
        'export function middleware(request) {',
        "  return NextResponse.rewrite(new URL('/v2' + request.nextUrl.pathname, request.url));",
        '}',
      ),
      'app/api/posts/route.ts': plain,
    });
    expect(auth(other)).toEqual(['GET /api/posts unsure']);
  });
});

describe('[BRM-GUVENLIK] D-19 Hono and Fastify', () => {
  it('Hono: bearerAuth and jwt under a prefix answer yes there; built-ins check nobody; an unknown one before a route unsure', async () => {
    const map = await scan({
      'package.json': JSON.stringify({ name: 'api', dependencies: { hono: '4.6.0' } }),
      'src/index.ts': lines(
        "import { Hono } from 'hono';",
        "import { bearerAuth } from 'hono/bearer-auth';",
        "import { jwt } from 'hono/jwt';",
        "import { logger } from 'hono/logger';",
        "import { secureHeaders } from 'hono/secure-headers';",
        "import { check, key, tenant } from './setup';",
        'const app = new Hono();',
        'app.use(logger());',
        "app.use('*', secureHeaders());",
        "app.use('/api/*', bearerAuth({ verifyToken: check }));",
        "app.use('/admin/*', jwt({ secret: key }));",
        "app.get('/api/items', (c) => c.json([]));",
        "app.get('/admin/users', (c) => c.json([]));",
        "app.get('/', (c) => c.text('hi'));",
        'app.use(tenant());',
        "app.get('/after', (c) => c.text('a'));",
        'export default app;',
      ),
    });
    expect(auth(map)).toEqual([
      'GET / no',
      'GET /admin/users yes src/index.ts:11',
      'GET /after unsure',
      'GET /api/items yes src/index.ts:10',
    ]);
  });

  it('Fastify: a route preHandler answers yes at the route; an onRequest hook covers routes written before it', async () => {
    const pkg = JSON.stringify({ name: 'api', dependencies: { fastify: '5.0.0' } });
    const routes = await scan({
      'package.json': pkg,
      'server.js': lines(
        "import Fastify from 'fastify';",
        'const app = Fastify();',
        "app.get('/ping', async () => 'pong');",
        "app.get('/me', { preHandler: [app.authenticate] }, async (req) => req.user);",
      ),
    });
    expect(auth(routes)).toEqual(['GET /me yes server.js:4', 'GET /ping no']);
    const hooked = await scan({
      'package.json': pkg,
      'server.js': lines(
        "import Fastify from 'fastify';",
        'const app = Fastify();',
        "app.get('/orders', async () => []);",
        "app.addHook('onRequest', async (req) => {",
        '  await req.jwtVerify();',
        '});',
      ),
    });
    expect(auth(hooked)).toEqual(['GET /orders yes server.js:4']);
  });
});

describe('[BRM-GUVENLIK] D-19 a router the map cannot follow', () => {
  it("an auth word in a router's name says what it serves, not that it checks the prefix: unsure", async () => {
    const map = await scan({
      'package.json': JSON.stringify({ name: 'api', dependencies: { express: '4.21.0', 'auth-kit': '1.0.0' } }),
      'server.js': lines(
        "import express from 'express';",
        "import authRouter from 'auth-kit';",
        "import { requireAuth } from './auth.js';",
        'const app = express();',
        "app.use('/api', authRouter);",
        "app.get('/api/orders', (req, res) => res.send([]));",
        "app.use('/admin', requireAuth);",
        "app.get('/admin/stats', (req, res) => res.send({}));",
        "app.get('/ping', (req, res) => res.send('ok'));",
      ),
      'auth.js': lines('export const requireAuth = (req, res, next) => next();'),
    });
    expect(auth(map)).toEqual(['GET /admin/stats yes server.js:7', 'GET /api/orders unsure', 'GET /ping no']);
    expect(['authRouter', 'auth_routes', 'routes.authApi', 'requireAuth', 'authMiddleware'].map(routerLike)).toEqual([
      true,
      true,
      true,
      false,
      false,
    ]);
  });
});

describe('[BRM-GUVENLIK] D-19 facts kept from an older extraction', () => {
  it('a file whose stored facts come from extraction version 1 is read again; the same version is not', async () => {
    const root = project({
      'package.json': JSON.stringify({ name: 'api', dependencies: { express: '4.21.0' } }),
      'server.js': lines(
        "import express from 'express';",
        "import { requireAuth } from './auth.js';",
        'const app = express();',
        "app.get('/orders', requireAuth, (req, res) => res.send([]));",
      ),
      'auth.js': lines('export const requireAuth = (req, res, next) => next();'),
    });
    const first = new ProjectIndex(root, { analyzer: countingAnalyzer() });
    await first.scan();
    const rows = first.files();
    const head = `${EXTRACT_VERSION}|`;
    const row = rows.find((r) => r.path === 'server.js');
    expect(row?.facts.v.startsWith(head)).toBe(true);
    // The row as version 1 stored it: an older version string and none of the D-19 facts.
    const stale = rows.map((r) => {
      if (r.path !== 'server.js') return r;
      const { findings: _dropped, ...rest } = r.facts;
      return { ...r, facts: { ...rest, v: `${EXTRACT_VERSION - 1}|${r.facts.v.slice(head.length)}` } };
    });
    const again = countingAnalyzer();
    const map = await new ProjectIndex(root, { analyzer: again, known: stale }).scan();
    expect(again.asked).toEqual(['server.js']);
    expect(auth(map)).toEqual(['GET /orders yes server.js:4']);
    const kept = countingAnalyzer();
    const same = await new ProjectIndex(root, { analyzer: kept, known: rows }).scan();
    expect(kept.asked).toEqual([]);
    expect(auth(same)).toEqual(['GET /orders yes server.js:4']);
  });
});
