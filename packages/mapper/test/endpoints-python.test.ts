// group: BRM-DEDEKTOR
// D-01 FastAPI, D-02 Flask and D-03 Django (docs/10 §6.2, A6.1–A6.2): each framework with two
// projects whose routes must be found and code whose routes must not, through a full scan. The
// prefixes a router gets in another file are joined in `finalize`; a router that reaches no app
// keeps the path it has and is unsure. Every path, line and handler was worked out by hand from the
// snippets.
import type { MapNode, ProjectMap } from '@seyir/core';
import { afterAll, describe, expect, it } from 'vitest';
import { ProjectIndex } from '../src/index/project-index.ts';
import { cleanup, project } from './helpers.ts';

afterAll(cleanup);

const scan = (files: Record<string, string>): Promise<ProjectMap> => new ProjectIndex(project(files)).scan();
const lines = (...l: string[]): string => `${l.join('\n')}\n`;

interface Facts {
  method: string;
  path: string;
  handler: string;
  router?: string;
  framework: string;
  params: string[];
  dependencies?: string[];
}

const endpointNodes = (map: ProjectMap): MapNode[] => map.nodes.filter((n) => n.kind === 'endpoint');

/** Each endpoint as `METHOD path confidence file:line handler` (`-` for a handler written in place). */
const endpoints = (map: ProjectMap): string[] =>
  endpointNodes(map)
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

describe('[BRM-DEDEKTOR] D-01 FastAPI', () => {
  it('routes on the app: path parameters, methods of api_route, Depends names', async () => {
    const map = await scan({
      'requirements.txt': 'fastapi==0.110.0\n',
      'main.py': lines(
        'from fastapi import Depends, FastAPI',
        '',
        'app = FastAPI()',
        '',
        '',
        'def get_db():',
        '    yield None',
        '',
        '',
        '@app.get("/items/{item_id}")',
        'async def read_item(item_id: int, db=Depends(get_db)):',
        '    return {}',
        '',
        '',
        '@app.api_route("/ping", methods=["GET", "POST"])',
        'def ping():',
        '    return "pong"',
      ),
    });
    expect(endpoints(map)).toEqual([
      'GET /items/{item_id} certain main.py:10 read_item',
      'GET /ping certain main.py:15 ping',
      'POST /ping certain main.py:15 ping',
    ]);
    expect(facts(map, 'endpoint:main.py#GET /items/{item_id}')).toEqual({
      method: 'GET',
      path: '/items/{item_id}',
      handler: 'read_item',
      framework: 'fastapi',
      params: ['item_id'],
      dependencies: ['get_db'],
      // D-19 (A7): `get_db` names no check and the app is the whole chain.
      auth: 'no',
    });
    const node = map.nodes.find((n) => n.id === 'endpoint:main.py#GET /items/{item_id}');
    expect(node?.layer).toBe('api');
    expect(node?.title).toBe('GET /items/{item_id}');
    expect(node?.evidence).toEqual([{ path: 'main.py', line: 10, excerpt: '@app.get("/items/{item_id}")' }]);
    expect(node?.facts).not.toHaveProperty('authEvidence');
    expect(handles(map)).toEqual([
      'endpoint:main.py#GET /items/{item_id} -> file:main.py',
      'endpoint:main.py#GET /ping -> file:main.py',
      'endpoint:main.py#POST /ping -> file:main.py',
    ]);
  });

  it('include_router in another file: its prefix, the router’s own prefix and the mount’s dependencies', async () => {
    const map = await scan({
      'requirements.txt': 'fastapi>=0.110\n',
      'app/__init__.py': '',
      'app/main.py': lines(
        'from fastapi import Depends, FastAPI',
        'from app.routers import users',
        'from .routers.items import router as items_router',
        'from .auth import verify_token',
        '',
        'app = FastAPI()',
        'app.include_router(users.router, prefix="/api")',
        'app.include_router(items_router, prefix="/api/items", dependencies=[Depends(verify_token)])',
      ),
      'app/auth.py': 'def verify_token():\n    pass\n',
      'app/routers/__init__.py': '',
      'app/routers/users.py': lines(
        'from fastapi import APIRouter',
        '',
        'router = APIRouter(prefix="/users", tags=["users"])',
        '',
        '',
        '@router.get("/")',
        'def list_users():',
        '    return []',
        '',
        '',
        '@router.get("/{user_id}")',
        'def get_user(user_id: int):',
        '    return {}',
      ),
      'app/routers/items.py': lines(
        'from fastapi import APIRouter',
        '',
        'router = APIRouter()',
        '',
        '',
        '@router.post("")',
        'def create_item():',
        '    return {}',
      ),
    });
    expect(endpoints(map)).toEqual([
      'GET /api/users/ certain app/routers/users.py:6 list_users',
      'GET /api/users/{user_id} certain app/routers/users.py:11 get_user',
      'POST /api/items certain app/routers/items.py:6 create_item',
    ]);
    expect(facts(map, 'endpoint:app/routers/items.py#POST /api/items')).toEqual({
      method: 'POST',
      path: '/api/items',
      handler: 'create_item',
      router: 'router',
      framework: 'fastapi',
      params: [],
      dependencies: ['verify_token'],
      // D-19 (A7): the mount's `Depends(verify_token)`.
      auth: 'yes',
      authEvidence: {
        path: 'app/main.py',
        line: 8,
        excerpt: 'app.include_router(items_router, prefix="/api/items", dependencies=[Depends(verify_token)])',
      },
    });
    // The route's own line first, then where its prefix comes from.
    const users = map.nodes.find((n) => n.id === 'endpoint:app/routers/users.py#GET /api/users/');
    expect(users?.evidence.map((e) => `${e.path}:${e.line}`)).toEqual([
      'app/routers/users.py:6',
      'app/main.py:7',
      'app/routers/users.py:3',
    ]);
  });

  it('a router no app includes, and one imported from outside the project: as found, unsure; no route from other decorators, a computed path or a test', async () => {
    const map = await scan({
      'requirements.txt': 'fastapi\n',
      'api/orphan.py': lines(
        'from fastapi import APIRouter',
        '',
        'router = APIRouter(prefix="/orphans")',
        '',
        '',
        '@router.get("/{oid}")',
        'def get_orphan(oid: str):',
        '    return {}',
      ),
      'api/ext.py': lines(
        'from shared_lib.web import shared_router',
        '',
        '',
        '@shared_router.get("/ext")',
        'def ext():',
        '    return {}',
      ),
      'api/misc.py': lines(
        'import requests',
        'from fastapi import FastAPI',
        '',
        'app = FastAPI()',
        'PATH = "/dyn"',
        '',
        '',
        '@app.middleware("http")',
        'async def mw(request, call_next):',
        '    return await call_next(request)',
        '',
        '',
        '@app.get(PATH)',
        'def dynamic():',
        '    return requests.get("/not-a-route")',
      ),
      'tests/test_api.py': lines(
        'from fastapi import FastAPI',
        'app = FastAPI()',
        '',
        '',
        '@app.get("/only-in-tests")',
        'def t():',
        '    pass',
      ),
    });
    expect(endpoints(map)).toEqual([
      'GET /ext unsure api/ext.py:4 ext',
      'GET /orphans/{oid} unsure api/orphan.py:6 get_orphan',
    ]);
    expect(facts(map, 'endpoint:api/orphan.py#GET /orphans/{oid}')?.router).toBe('router');
  });
});

describe('[BRM-DEDEKTOR] D-02 Flask', () => {
  it('routes on the app: methods=, rule converters, method decorators', async () => {
    const map = await scan({
      'requirements.txt': 'flask\n',
      'app.py': lines(
        'from flask import Flask',
        'app = Flask(__name__)',
        '',
        '',
        '@app.route("/")',
        'def index():',
        '    return "hi"',
        '',
        '',
        '@app.route("/users/<int:user_id>", methods=["GET", "POST"])',
        'def user(user_id):',
        '    return ""',
        '',
        '',
        '@app.get("/health")',
        'def health():',
        '    return "ok"',
      ),
    });
    expect(endpoints(map)).toEqual([
      'GET / certain app.py:5 index',
      'GET /health certain app.py:15 health',
      'GET /users/<int:user_id> certain app.py:10 user',
      'POST /users/<int:user_id> certain app.py:10 user',
    ]);
    expect(facts(map, 'endpoint:app.py#POST /users/<int:user_id>')).toEqual({
      method: 'POST',
      path: '/users/<int:user_id>',
      handler: 'user',
      framework: 'flask',
      params: ['user_id'],
      // D-19 (A7): no decorator, hook or blueprint above it checks the caller.
      auth: 'no',
    });
  });

  it('register_blueprint in an app factory, url_prefix at registration and on the blueprint, init_app(app)', async () => {
    const map = await scan({
      'requirements.txt': 'Flask==3.0.0\n',
      'shop/__init__.py': lines(
        'from flask import Flask',
        'from .views.admin import admin_bp',
        'from shop.views import api',
        'from .routes import init_app',
        '',
        '',
        'def create_app():',
        '    app = Flask(__name__)',
        '    app.register_blueprint(admin_bp, url_prefix="/admin")',
        '    app.register_blueprint(api.bp)',
        '    init_app(app)',
        '    return app',
      ),
      'shop/views/__init__.py': '',
      'shop/views/admin.py': lines(
        'from flask import Blueprint',
        'admin_bp = Blueprint("admin", __name__)',
        '',
        '',
        '@admin_bp.route("/dashboard")',
        'def dashboard():',
        '    return ""',
      ),
      'shop/views/api.py': lines(
        'from flask import Blueprint',
        'bp = Blueprint("api", __name__, url_prefix="/api/v1")',
        '',
        '',
        '@bp.post("/orders")',
        'def create_order():',
        '    return ""',
        '',
        '',
        '@bp.route("")',
        'def api_root():',
        '    return ""',
      ),
      'shop/routes.py': lines(
        'def init_app(app):',
        '    @app.route("/about")',
        '    def about():',
        '        return ""',
      ),
    });
    expect(endpoints(map)).toEqual([
      'GET /about certain shop/routes.py:2 about',
      'GET /admin/dashboard certain shop/views/admin.py:5 dashboard',
      'GET /api/v1 certain shop/views/api.py:10 api_root',
      'POST /api/v1/orders certain shop/views/api.py:5 create_order',
    ]);
    expect(facts(map, 'endpoint:shop/views/admin.py#GET /admin/dashboard')?.router).toBe('admin_bp');
    expect(handles(map)).toContain('endpoint:shop/views/api.py#POST /api/v1/orders -> file:shop/views/api.py');
  });

  it('a blueprint no app registers is unsure; error handlers, hooks and a computed rule are not routes', async () => {
    const map = await scan({
      'requirements.txt': 'flask\n',
      'loose.py': lines(
        'from flask import Blueprint',
        'bp = Blueprint("loose", __name__, url_prefix="/loose")',
        '',
        '',
        '@bp.route("/<slug>")',
        'def page(slug):',
        '    return ""',
      ),
      'app.py': lines(
        'from flask import Flask',
        'app = Flask(__name__)',
        'RULE = "/x"',
        '',
        '',
        '@app.errorhandler(404)',
        'def missing(e):',
        '    return ""',
        '',
        '',
        '@app.before_request',
        'def hook():',
        '    pass',
        '',
        '',
        '@app.route(RULE)',
        'def computed():',
        '    return ""',
      ),
    });
    expect(endpoints(map)).toEqual(['GET /loose/<slug> unsure loose.py:5 page']);
  });
});

describe('[BRM-DEDEKTOR] D-03 Django', () => {
  it('from ROOT_URLCONF through include() in other files, re_path, as_view(), a DRF router and admin.site.urls', async () => {
    const map = await scan({
      'requirements.txt': 'Django>=4.2\ndjangorestframework\n',
      'manage.py': 'import os\n',
      'mysite/__init__.py': '',
      'mysite/settings.py': lines('ROOT_URLCONF = "mysite.urls"', 'DEBUG = True'),
      'mysite/urls.py': lines(
        'from django.contrib import admin',
        'from django.urls import include, path',
        '',
        'urlpatterns = [',
        '    path("admin/", admin.site.urls),',
        '    path("blog/", include("blog.urls")),',
        '    path("api/", include("api.urls")),',
        ']',
      ),
      'blog/__init__.py': '',
      'blog/views.py': lines('def index(request):', '    pass', '', '', 'class DetailView:', '    pass'),
      'blog/urls.py': lines(
        'from django.urls import path, re_path',
        '',
        'from . import views',
        '',
        'urlpatterns = [',
        '    path("", views.index, name="index"),',
        '    path("<int:pk>/", views.DetailView.as_view(), name="detail"),',
        '    re_path(r"^archive/(?P<year>[0-9]{4})/$", views.index),',
        ']',
      ),
      'api/__init__.py': '',
      'api/views.py': lines('class UserViewSet:', '    pass'),
      'api/urls.py': lines(
        'from django.urls import include, path',
        'from rest_framework.routers import DefaultRouter',
        '',
        'from .views import UserViewSet',
        '',
        'router = DefaultRouter()',
        'router.register(r"users", UserViewSet, basename="user")',
        '',
        'urlpatterns = [',
        '    path("", include(router.urls)),',
        ']',
      ),
    });
    expect(endpoints(map)).toEqual([
      'ANY /admin/ likely mysite/urls.py:5 admin.site.urls',
      'ANY /api/users/ certain api/urls.py:7 UserViewSet',
      'ANY /blog/ certain blog/urls.py:6 views.index',
      'ANY /blog/<int:pk>/ certain blog/urls.py:7 views.DetailView',
      'ANY /blog/archive/(?P<year>[0-9]{4})/ certain blog/urls.py:8 views.index',
    ]);
    expect(facts(map, 'endpoint:blog/urls.py#ANY /blog/<int:pk>/')).toEqual({
      method: 'ANY',
      path: '/blog/<int:pk>/',
      handler: 'views.DetailView',
      framework: 'django',
      params: ['pk'],
      // D-19 (A7): `class DetailView:` has no view base class, so the view is not known.
      auth: 'unsure',
    });
    expect(facts(map, 'endpoint:blog/urls.py#ANY /blog/archive/(?P<year>[0-9]{4})/')?.params).toEqual(['year']);
    expect(facts(map, 'endpoint:api/urls.py#ANY /api/users/')?.router).toBe('router');
    expect(handles(map)).toEqual([
      'endpoint:api/urls.py#ANY /api/users/ -> file:api/views.py',
      'endpoint:blog/urls.py#ANY /blog/ -> file:blog/views.py',
      'endpoint:blog/urls.py#ANY /blog/<int:pk>/ -> file:blog/views.py',
      'endpoint:blog/urls.py#ANY /blog/archive/(?P<year>[0-9]{4})/ -> file:blog/views.py',
      'endpoint:mysite/urls.py#ANY /admin/ -> file:mysite/urls.py',
    ]);
  });

  it('include of a (module, app_name) pair, of a list of the same file and of a list written in place; urlpatterns +=', async () => {
    const map = await scan({
      'requirements.txt': 'django\n',
      'config/__init__.py': '',
      'config/settings/__init__.py': '',
      'config/settings/base.py': "ROOT_URLCONF = 'config.urls'\n",
      'config/urls.py': lines(
        'from django.urls import include, path',
        '',
        'from accounts import views as account_views',
        '',
        'extra = [',
        '    path("profile/", account_views.profile),',
        ']',
        '',
        'urlpatterns = [',
        '    path("accounts/", include(("accounts.urls", "accounts"), namespace="accounts")),',
        '    path("me/", include(extra)),',
        ']',
        'urlpatterns += [path("v2/", include([path("ping/", account_views.ping)]))]',
      ),
      'accounts/__init__.py': '',
      'accounts/views.py': lines(
        'def login(r):',
        '    pass',
        'def profile(r):',
        '    pass',
        'def ping(r):',
        '    pass',
      ),
      'accounts/urls.py': lines(
        'from django.urls import path',
        'from . import views',
        'urlpatterns = [path("login/", views.login)]',
      ),
    });
    expect(endpoints(map)).toEqual([
      'ANY /accounts/login/ certain accounts/urls.py:3 views.login',
      'ANY /me/profile/ certain config/urls.py:6 account_views.profile',
      'ANY /v2/ping/ certain config/urls.py:13 account_views.ping',
    ]);
    expect(handles(map)).toContain('endpoint:config/urls.py#ANY /me/profile/ -> file:accounts/views.py');
  });

  it('a URLconf no root reaches is unsure; a list of strings named urlpatterns and pathlib’s path are not routes', async () => {
    const map = await scan({
      'requirements.txt': 'django\n',
      'shop/urls.py': lines(
        'from django.urls import path',
        'from shop import views',
        '',
        'urlpatterns = [',
        '    path("cart/", views.cart),',
        ']',
      ),
      'shop/views.py': 'def cart(request):\n    pass\n',
      'tools/paths.py': lines(
        'from pathlib import Path as path',
        '',
        'urlpatterns = ["not", "routes"]',
        'here = path("x/")',
      ),
    });
    expect(endpoints(map)).toEqual(['ANY /cart/ unsure shop/urls.py:5 views.cart']);
    expect(handles(map)).toEqual(['endpoint:shop/urls.py#ANY /cart/ -> file:shop/views.py']);
  });
});
