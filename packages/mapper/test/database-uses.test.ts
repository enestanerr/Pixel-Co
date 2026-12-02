// group: BRM-DEDEKTOR
// D-21 and the join of build.ts (docs/10 §6.2, A6.6): the tables an endpoint reads and writes, from
// its handler and the functions it calls by name in its own file or in a file it imports (one step,
// not further). Per style of access (SQL strings, SQLAlchemy, Flask-SQLAlchemy, Django, Prisma,
// Drizzle, Supabase) uses that must give edges and uses that must not; method branches; an update
// that keeps the other files' facts; hostile input in bounded time. Every edge, line and limit was
// worked out by hand from the snippets.
import type { MapEdge, MapNode, ProjectMap } from '@seyir/core';
import { afterAll, describe, expect, it } from 'vitest';
import { dataEdges } from '../src/detectors/database/data-edges.ts';
import { looksLikeSql, sqlTables } from '../src/detectors/database/sql-uses.ts';
import { type FileUses, readUses } from '../src/detectors/database/uses.ts';
import { withTree } from '../src/grammar/parsers.ts';
import { ProjectIndex } from '../src/index/project-index.ts';
import { cleanup, comparable, countingAnalyzer, project, write } from './helpers.ts';

afterAll(cleanup);

const scan = (files: Record<string, string>): Promise<ProjectMap> => new ProjectIndex(project(files)).scan();
const lines = (...l: string[]): string => `${l.join('\n')}\n`;
const pkg = (deps: Record<string, string>): string =>
  JSON.stringify({ name: 'app', version: '1.0.0', dependencies: deps });

/** Each reads or writes edge as `endpoint kind table path:line`. */
const rw = (map: ProjectMap): string[] =>
  map.edges
    .filter((e) => e.kind === 'reads' || e.kind === 'writes')
    .map((e) => `${e.from} ${e.kind} ${e.to} ${e.evidence?.path}:${e.evidence?.line}`)
    .sort();

const endpointIds = (map: ProjectMap): string[] =>
  map.nodes
    .filter((n) => n.kind === 'endpoint')
    .map((n) => n.id)
    .sort();

describe('[BRM-DEDEKTOR] D-21 SQL strings in code', () => {
  it('pg in Express: SELECT … JOIN reads, INSERT and DELETE write; a built name, an unknown table, two steps give none', async () => {
    const map = await scan({
      'package.json': pkg({ express: '^4.19.0', pg: '^8.11.0' }),
      'db/schema.sql': lines(
        'CREATE TABLE users (id serial PRIMARY KEY, name text NOT NULL);',
        'CREATE TABLE notes (id serial PRIMARY KEY, body text NOT NULL, user_id integer REFERENCES users (id));',
      ),
      'server.js': lines(
        "const express = require('express');",
        "const { Pool } = require('pg');",
        '',
        'const app = express();',
        'const pool = new Pool();',
        '',
        "app.get('/notes', async (req, res) => {",
        "  const { rows } = await pool.query('SELECT n.id, n.body, u.name FROM notes n JOIN users u ON u.id = n.user_id');",
        '  res.json(rows);',
        '});',
        '',
        "app.post('/notes', async (req, res) => {",
        '  await pool.query(`INSERT INTO notes (body, user_id) VALUES ($1, $2)`, [req.body.body, req.user.id]);',
        '  res.status(201).end();',
        '});',
        '',
        "app.delete('/notes/:id', removeNote);",
        '',
        'async function removeNote(req, res) {',
        "  await pool.query('DELETE FROM notes WHERE id = $1', [req.params.id]);",
        '  res.status(204).end();',
        '}',
        '',
        "app.get('/report', async (req, res) => {",
        `  const { rows } = await pool.query(\`SELECT * FROM \${req.query.table}\`);`,
        "  const audit = await pool.query('SELECT * FROM audit_log');",
        '  res.json({ rows, audit: audit.rows });',
        '});',
        '',
        "app.get('/feed', async (req, res) => res.json(await feed()));",
        '',
        'async function feed() {',
        '  return latest();',
        '}',
        '',
        'async function latest() {',
        "  return (await pool.query('SELECT * FROM users')).rows;",
        '}',
        '',
        'app.listen(3000);',
      ),
    });
    expect(endpointIds(map)).toEqual([
      'endpoint:server.js#DELETE /notes/:id',
      'endpoint:server.js#GET /feed',
      'endpoint:server.js#GET /notes',
      'endpoint:server.js#GET /report',
      'endpoint:server.js#POST /notes',
    ]);
    // /report: a table named at run time and one no schema defines; /feed: the query is two calls away.
    expect(rw(map)).toEqual([
      'endpoint:server.js#DELETE /notes/:id writes table:notes server.js:20',
      'endpoint:server.js#GET /notes reads table:notes server.js:8',
      'endpoint:server.js#GET /notes reads table:users server.js:8',
      'endpoint:server.js#POST /notes writes table:notes server.js:13',
    ]);
    const edge = map.edges.find((e) => e.kind === 'writes' && e.from === 'endpoint:server.js#DELETE /notes/:id');
    expect(edge).toEqual({
      from: 'endpoint:server.js#DELETE /notes/:id',
      to: 'table:notes',
      kind: 'writes',
      evidence: {
        path: 'server.js',
        line: 20,
        excerpt: "await pool.query('DELETE FROM notes WHERE id = $1', [req.params.id]);",
      },
    });
  });

  it('sqlite3 in Flask: a POST branch and the rest of a GET that returns early belong to their method; English is no table', async () => {
    const map = await scan({
      'requirements.txt': 'flask\n',
      'schema.sql': lines(
        'CREATE TABLE posts (id INTEGER PRIMARY KEY, title TEXT NOT NULL);',
        'CREATE TABLE tags (name TEXT PRIMARY KEY);',
      ),
      'app.py': lines(
        'import sqlite3',
        '',
        'from flask import Flask, redirect, render_template, request',
        '',
        'app = Flask(__name__)',
        '',
        '',
        'def get_db():',
        '    return sqlite3.connect("blog.db")',
        '',
        '',
        '@app.route("/posts/new", methods=["GET", "POST"])',
        'def new_post():',
        '    db = get_db()',
        '    tags = db.execute("SELECT name FROM tags ORDER BY name").fetchall()',
        '    if request.method == "POST":',
        '        db.execute("INSERT INTO posts (title) VALUES (?)", (request.form["title"],))',
        '        db.commit()',
        '        return redirect("/")',
        '    return render_template("new.html", tags=tags)',
        '',
        '',
        '@app.route("/posts/<int:post_id>/edit", methods=["GET", "POST"])',
        'def edit_post(post_id):',
        '    db = get_db()',
        '    if request.method == "GET":',
        '        post = db.execute("SELECT * FROM posts WHERE id = ?", (post_id,)).fetchone()',
        '        return render_template("edit.html", post=post)',
        '    cur = db.cursor()',
        '    cur.execute("UPDATE posts SET title = ? WHERE id = ?", (request.form["title"], post_id))',
        '    db.commit()',
        '    return redirect("/")',
        '',
        '',
        '@app.route("/about")',
        'def about():',
        '    return render_template("about.html", hint="select one from the menu")',
      ),
    });
    expect(endpointIds(map)).toEqual([
      'endpoint:app.py#GET /about',
      'endpoint:app.py#GET /posts/<int:post_id>/edit',
      'endpoint:app.py#GET /posts/new',
      'endpoint:app.py#POST /posts/<int:post_id>/edit',
      'endpoint:app.py#POST /posts/new',
    ]);
    expect(rw(map)).toEqual([
      'endpoint:app.py#GET /posts/<int:post_id>/edit reads table:posts app.py:27',
      'endpoint:app.py#GET /posts/new reads table:tags app.py:15',
      'endpoint:app.py#POST /posts/<int:post_id>/edit writes table:posts app.py:30',
      'endpoint:app.py#POST /posts/new reads table:tags app.py:15',
      'endpoint:app.py#POST /posts/new writes table:posts app.py:17',
    ]);
  });

  it('the method tests of a Python handler: in, ==, elif, else, not in, a guard that returns; a docstring is no query', async () => {
    const text = lines(
      'from flask import request',
      '',
      '',
      'def item(db, item_id):',
      '    if request.method in ("PUT", "PATCH"):',
      '        db.execute("UPDATE items SET name = ? WHERE id = ?", ("x", item_id))',
      '    elif request.method == "DELETE":',
      '        db.execute("DELETE FROM items WHERE id = ?", (item_id,))',
      '    else:',
      '        db.execute("SELECT * FROM items WHERE id = ?", (item_id,))',
      '    if request.method not in ["GET", "HEAD"]:',
      '        db.execute("INSERT INTO audit (item) VALUES (?)", (item_id,))',
      '    if request.method == "GET":',
      '        return None',
      '    db.execute("UPDATE stats SET hits = hits + 1")',
      '',
      '',
      'def doc():',
      '    """Select from items: a docstring is not a query."""',
      '    return "DELETE FROM items"',
    );
    const got = await withTree('python', text, (root) => readUses({ rel: 'item.py', lang: 'python', text, root }));
    const uses = (got?.value?.uses ?? []).map(({ pos: _pos, excerpt: _excerpt, ...u }) => u);
    expect(uses).toEqual([
      { kind: 'writes', by: 'table', name: 'items', line: 6, only: ['PATCH', 'PUT'] },
      { kind: 'writes', by: 'table', name: 'items', line: 8, only: ['DELETE'], not: ['PATCH', 'PUT'] },
      { kind: 'reads', by: 'table', name: 'items', line: 10, not: ['DELETE', 'PATCH', 'PUT'] },
      { kind: 'writes', by: 'table', name: 'audit', line: 12, not: ['GET', 'HEAD'] },
      { kind: 'writes', by: 'table', name: 'stats', line: 15, not: ['GET'] },
      { kind: 'writes', by: 'table', name: 'items', line: 20 },
    ]);
    expect(got?.value?.uses[0]?.excerpt).toBe('db.execute("UPDATE items SET name = ? WHERE id = ?", ("x", item_id))');
  });

  it('the tables of a statement: joins, subqueries, CTEs, DELETE … USING, UPDATE … FROM, a set-returning function', () => {
    const r = (key: string) => ({ key, kind: 'reads' });
    const w = (key: string) => ({ key, kind: 'writes' });
    expect(
      sqlTables('SELECT n.id FROM notes n JOIN users u ON u.id = n.user_id WHERE n.id IN (SELECT note_id FROM likes)'),
    ).toEqual([r('notes'), r('users'), r('likes')]);
    expect(
      sqlTables(
        'WITH recent AS (SELECT * FROM notes ORDER BY id DESC LIMIT 5) INSERT INTO archive (id) SELECT id FROM recent',
      ),
    ).toEqual([w('archive'), r('notes')]);
    expect(sqlTables('DELETE FROM public.sessions USING users WHERE sessions.user_id = users.id')).toEqual([
      w('sessions'),
      r('users'),
    ]);
    expect(
      sqlTables('UPDATE "Accounts" SET balance = balance - 1 FROM transfers t WHERE t.account_id = "Accounts".id'),
    ).toEqual([w('accounts'), r('transfers')]);
    expect(
      sqlTables(
        'INSERT INTO notes (body) VALUES ($1) ON CONFLICT (id) DO UPDATE SET body = EXCLUDED.body RETURNING id',
      ),
    ).toEqual([w('notes')]);
    expect(sqlTables('SELECT EXTRACT(YEAR FROM created) AS y FROM posts')).toEqual([r('posts')]);
    expect(sqlTables('select a from t1, t2 as x, t3 where a > 1')).toEqual([r('t1'), r('t2'), r('t3')]);
    expect(sqlTables('TRUNCATE TABLE logs')).toEqual([w('logs')]);
    expect(sqlTables('SELECT * FROM generate_series(1, 10) AS g')).toEqual([]);
    expect(sqlTables('SELECT 1')).toEqual([]);
    expect(['SELECT * FROM t', ' (select 1)', 'DELETE\nFROM t', 'SELECT*FROM t'].map(looksLikeSql)).toEqual([
      true,
      true,
      true,
      true,
    ]);
    expect(['Selected rows', 'update', 'insertion point', 'from users', ''].map(looksLikeSql)).toEqual([
      false,
      false,
      false,
      false,
      false,
    ]);
  });
});

describe('[BRM-DEDEKTOR] D-21 SQLAlchemy and Flask-SQLAlchemy', () => {
  it('FastAPI: select, db.get, query().delete(), add of a new object, a loaded object changed and committed; Depends; one step', async () => {
    const map = await scan({
      'requirements.txt': 'fastapi\nsqlalchemy\n',
      'app/__init__.py': '',
      'app/models.py': lines(
        'from sqlalchemy import ForeignKey',
        'from sqlalchemy.orm import DeclarativeBase, Mapped, mapped_column',
        '',
        '',
        'class Base(DeclarativeBase):',
        '    pass',
        '',
        '',
        'class Product(Base):',
        '    __tablename__ = "products"',
        '    id: Mapped[int] = mapped_column(primary_key=True)',
        '    stock: Mapped[int]',
        '',
        '',
        'class Order(Base):',
        '    __tablename__ = "orders"',
        '    id: Mapped[int] = mapped_column(primary_key=True)',
        '    product_id: Mapped[int] = mapped_column(ForeignKey("products.id"))',
        '',
        '',
        'class User(Base):',
        '    __tablename__ = "users"',
        '    id: Mapped[int] = mapped_column(primary_key=True)',
        '    name: Mapped[str]',
      ),
      'app/crud.py': lines(
        'from sqlalchemy import select',
        'from sqlalchemy.orm import Session',
        '',
        'from .models import Product, User',
        '',
        '',
        'def get_product(db: Session, product_id: int):',
        '    return db.get(Product, product_id)',
        '',
        '',
        'def list_users(db: Session):',
        '    return db.scalars(select(User).order_by(User.name)).all()',
        '',
        '',
        'def audit(db: Session):',
        '    return list_users(db)',
      ),
      'app/main.py': lines(
        'from fastapi import Depends, FastAPI',
        'from sqlalchemy import select',
        'from sqlalchemy.orm import Session',
        '',
        'from . import crud',
        'from .crud import get_product',
        'from .models import Order, Product, User',
        '',
        'app = FastAPI()',
        '',
        '',
        'def get_db():',
        '    yield Session()',
        '',
        '',
        'def current_user(db: Session = Depends(get_db)):',
        '    return db.get(User, 1)',
        '',
        '',
        '@app.get("/products")',
        'def products(db: Session = Depends(get_db)):',
        '    return db.scalars(select(Product)).all()',
        '',
        '',
        '@app.get("/products/{product_id}")',
        'def product(product_id: int, db: Session = Depends(get_db)):',
        '    return get_product(db, product_id)',
        '',
        '',
        '@app.post("/orders")',
        'def place_order(product_id: int, db: Session = Depends(get_db), user=Depends(current_user)):',
        '    product = db.get(Product, product_id)',
        '    product.stock -= 1',
        '    db.add(Order(product_id=product.id))',
        '    db.commit()',
        '    return {"ok": True}',
        '',
        '',
        '@app.get("/users")',
        'def users(db: Session = Depends(get_db)):',
        '    return crud.list_users(db)',
        '',
        '',
        '@app.get("/stats")',
        'def stats(db: Session = Depends(get_db)):',
        '    draft = Order(product_id=0)',
        '    draft.product_id = 1',
        '    return {"draft": draft.product_id, "audit": crud.audit(db)}',
        '',
        '',
        '@app.delete("/users/{user_id}")',
        'def delete_user(user_id: int, db: Session = Depends(get_db)):',
        '    db.query(User).filter(User.id == user_id).delete()',
        '    db.commit()',
      ),
    });
    expect(endpointIds(map)).toEqual([
      'endpoint:app/main.py#DELETE /users/{user_id}',
      'endpoint:app/main.py#GET /products',
      'endpoint:app/main.py#GET /products/{product_id}',
      'endpoint:app/main.py#GET /stats',
      'endpoint:app/main.py#GET /users',
      'endpoint:app/main.py#POST /orders',
    ]);
    // /stats: an order built and never saved; `crud.audit` reads nothing itself, `list_users` is two calls away.
    expect(rw(map)).toEqual([
      'endpoint:app/main.py#DELETE /users/{user_id} writes table:users app/main.py:53',
      'endpoint:app/main.py#GET /products reads table:products app/main.py:22',
      'endpoint:app/main.py#GET /products/{product_id} reads table:products app/crud.py:8',
      'endpoint:app/main.py#GET /users reads table:users app/crud.py:12',
      'endpoint:app/main.py#POST /orders reads table:products app/main.py:32',
      'endpoint:app/main.py#POST /orders reads table:users app/main.py:17',
      'endpoint:app/main.py#POST /orders writes table:orders app/main.py:34',
      'endpoint:app/main.py#POST /orders writes table:products app/main.py:33',
    ]);
  });

  it('Flask-SQLAlchemy: M.query reads, M.query….delete() and a new object added write; a change never committed does not', async () => {
    const map = await scan({
      'requirements.txt': 'flask\nflask-sqlalchemy\n',
      'app.py': lines(
        'from flask import Flask, request',
        'from flask_sqlalchemy import SQLAlchemy',
        '',
        'app = Flask(__name__)',
        'db = SQLAlchemy(app)',
        '',
        '',
        'class Post(db.Model):',
        '    id = db.Column(db.Integer, primary_key=True)',
        '    title = db.Column(db.String(80))',
        '',
        '',
        'class Tag(db.Model):',
        '    __tablename__ = "tags"',
        '    id = db.Column(db.Integer, primary_key=True)',
        '',
        '',
        '@app.get("/posts")',
        'def list_posts():',
        '    return {"posts": [p.title for p in Post.query.order_by(Post.id).all()]}',
        '',
        '',
        '@app.post("/posts")',
        'def create_post():',
        '    post = Post(title=request.json["title"])',
        '    db.session.add(post)',
        '    db.session.commit()',
        '    return {"id": post.id}',
        '',
        '',
        '@app.delete("/posts/<int:post_id>")',
        'def delete_post(post_id):',
        '    Post.query.filter_by(id=post_id).delete()',
        '    db.session.commit()',
        '    return ""',
        '',
        '',
        '@app.get("/tags/<int:tag_id>")',
        'def tag(tag_id):',
        '    return {"id": db.get_or_404(Tag, tag_id).id}',
        '',
        '',
        '@app.put("/tags/<int:tag_id>")',
        'def rename_tag(tag_id):',
        '    t = db.session.get(Tag, tag_id)',
        '    t.id = tag_id',
        '    return ""',
      ),
    });
    expect(endpointIds(map)).toEqual([
      'endpoint:app.py#DELETE /posts/<int:post_id>',
      'endpoint:app.py#GET /posts',
      'endpoint:app.py#GET /tags/<int:tag_id>',
      'endpoint:app.py#POST /posts',
      'endpoint:app.py#PUT /tags/<int:tag_id>',
    ]);
    expect(rw(map)).toEqual([
      'endpoint:app.py#DELETE /posts/<int:post_id> writes table:post app.py:33',
      'endpoint:app.py#GET /posts reads table:post app.py:20',
      'endpoint:app.py#GET /tags/<int:tag_id> reads table:tags app.py:40',
      'endpoint:app.py#POST /posts writes table:post app.py:25',
      'endpoint:app.py#PUT /tags/<int:tag_id> reads table:tags app.py:45',
    ]);
  });
});

describe('[BRM-DEDEKTOR] D-21 Django', () => {
  it('objects reads and create writes, get_object_or_404, a loaded object saved, a class-based view; an unknown model', async () => {
    const map = await scan({
      'requirements.txt': 'django\n',
      'manage.py': 'import os\n',
      'mysite/__init__.py': '',
      'mysite/settings.py': 'ROOT_URLCONF = "mysite.urls"\n',
      'mysite/urls.py': lines(
        'from django.urls import include, path',
        '',
        'urlpatterns = [path("blog/", include("blog.urls"))]',
      ),
      'blog/__init__.py': '',
      'blog/models.py': lines(
        'from django.db import models',
        '',
        '',
        'class Post(models.Model):',
        '    title = models.CharField(max_length=200)',
        '    published = models.BooleanField(default=False)',
        '',
        '',
        'class Comment(models.Model):',
        '    post = models.ForeignKey(Post, on_delete=models.CASCADE)',
        '    body = models.TextField()',
      ),
      'blog/urls.py': lines(
        'from django.urls import path',
        '',
        'from . import views',
        '',
        'urlpatterns = [',
        '    path("", views.post_list),',
        '    path("<int:pk>/", views.PostDetail.as_view()),',
        '    path("<int:pk>/publish/", views.publish),',
        '    path("<int:pk>/comment/", views.add_comment),',
        '    path("drafts/", views.drafts),',
        ']',
      ),
      'blog/views.py': lines(
        'from django.shortcuts import get_object_or_404, redirect, render',
        'from django.views import View',
        '',
        'from .models import Comment, Post',
        '',
        '',
        'def post_list(request):',
        '    posts = Post.objects.filter(published=True).order_by("-id")',
        '    return render(request, "list.html", {"posts": posts})',
        '',
        '',
        'class PostDetail(View):',
        '    def get(self, request, pk):',
        '        post = get_object_or_404(Post, pk=pk)',
        '        return render(request, "detail.html", {"post": post, "comments": self.comments(post)})',
        '',
        '    def comments(self, post):',
        '        return Comment.objects.filter(post=post)',
        '',
        '',
        'def publish(request, pk):',
        '    post = Post.objects.get(pk=pk)',
        '    post.published = True',
        '    post.save()',
        '    return redirect("/blog/")',
        '',
        '',
        'def add_comment(request, pk):',
        '    Comment.objects.create(post_id=pk, body=request.POST["body"])',
        '    return redirect("/blog/")',
        '',
        '',
        'def drafts(request):',
        '    return render(request, "drafts.html", {"drafts": Draft.objects.all()})',
      ),
    });
    expect(endpointIds(map)).toEqual([
      'endpoint:blog/urls.py#ANY /blog/',
      'endpoint:blog/urls.py#ANY /blog/<int:pk>/',
      'endpoint:blog/urls.py#ANY /blog/<int:pk>/comment/',
      'endpoint:blog/urls.py#ANY /blog/<int:pk>/publish/',
      'endpoint:blog/urls.py#ANY /blog/drafts/',
    ]);
    // /drafts/: `Draft` is no model of the project.
    expect(rw(map)).toEqual([
      'endpoint:blog/urls.py#ANY /blog/ reads table:blog_post blog/views.py:8',
      'endpoint:blog/urls.py#ANY /blog/<int:pk>/ reads table:blog_comment blog/views.py:18',
      'endpoint:blog/urls.py#ANY /blog/<int:pk>/ reads table:blog_post blog/views.py:14',
      'endpoint:blog/urls.py#ANY /blog/<int:pk>/comment/ writes table:blog_comment blog/views.py:29',
      'endpoint:blog/urls.py#ANY /blog/<int:pk>/publish/ reads table:blog_post blog/views.py:22',
      'endpoint:blog/urls.py#ANY /blog/<int:pk>/publish/ writes table:blog_post blog/views.py:23',
    ]);
  });
});

describe('[BRM-DEDEKTOR] D-21 Prisma and Drizzle', () => {
  it('Prisma in Next.js: findMany and count read, create writes, by the client name; a helper imported; no model, no edge', async () => {
    const map = await scan({
      'package.json': pkg({ next: '14.2.0', '@prisma/client': '5.14.0' }),
      'prisma/schema.prisma': lines(
        'datasource db {',
        '  provider = "postgresql"',
        '  url      = env("DATABASE_URL")',
        '}',
        '',
        'model User {',
        '  id    Int    @id @default(autoincrement())',
        '  email String @unique',
        '  posts Post[]',
        '}',
        '',
        'model Post {',
        '  id       Int    @id @default(autoincrement())',
        '  title    String',
        '  author   User   @relation(fields: [authorId], references: [id])',
        '  authorId Int',
        '',
        '  @@map("posts")',
        '}',
        '',
        'model AuditEntry {',
        '  id     Int    @id @default(autoincrement())',
        '  action String',
        '}',
      ),
      'lib/db.ts': lines("import { PrismaClient } from '@prisma/client';", '', 'export const db = new PrismaClient();'),
      'lib/notify.ts': lines(
        "import { db } from './db';",
        '',
        'export async function notifyAuthor(authorId: number) {',
        '  const author = await db.user.findUnique({ where: { id: authorId } });',
        '  return author?.email;',
        '}',
      ),
      'app/api/posts/route.ts': lines(
        "import { db } from '../../../lib/db';",
        "import { notifyAuthor } from '../../../lib/notify';",
        '',
        'export async function GET() {',
        '  const posts = await db.post.findMany({ include: { author: true } });',
        '  const total = await db.post.count();',
        '  return Response.json({ posts, total });',
        '}',
        '',
        'export async function POST(req: Request) {',
        '  const body = await req.json();',
        '  const post = await db.post.create({ data: { title: body.title, authorId: body.authorId } });',
        "  await db.auditEntry.create({ data: { action: 'post' } });",
        '  await notifyAuthor(post.authorId);',
        '  return Response.json(post, { status: 201 });',
        '}',
      ),
      'app/api/health/route.ts': lines(
        "import { db } from '../../../lib/db';",
        '',
        'export async function GET() {',
        '  await db.$queryRaw`SELECT 1`;',
        '  const sessions = await db.session.count();',
        '  return Response.json({ ok: true, sessions });',
        '}',
      ),
    });
    expect(endpointIds(map)).toEqual([
      'endpoint:app/api/health/route.ts#GET /api/health',
      'endpoint:app/api/posts/route.ts#GET /api/posts',
      'endpoint:app/api/posts/route.ts#POST /api/posts',
    ]);
    // `db.post` is the model `Post` mapped to `posts`; `db.auditEntry` is `AuditEntry`; no model is `Session`.
    expect(rw(map)).toEqual([
      'endpoint:app/api/posts/route.ts#GET /api/posts reads table:posts app/api/posts/route.ts:5',
      'endpoint:app/api/posts/route.ts#POST /api/posts reads table:user lib/notify.ts:4',
      'endpoint:app/api/posts/route.ts#POST /api/posts writes table:auditentry app/api/posts/route.ts:13',
      'endpoint:app/api/posts/route.ts#POST /api/posts writes table:posts app/api/posts/route.ts:12',
    ]);
  });

  it('Drizzle in Express: select().from().leftJoin() reads, insert and delete write; a Map’s delete is no table', async () => {
    const map = await scan({
      'package.json': pkg({ express: '^4.19.0', 'drizzle-orm': '^0.30.0' }),
      'src/db/schema.ts': lines(
        "import { integer, pgTable, serial, text } from 'drizzle-orm/pg-core';",
        '',
        "export const users = pgTable('users', { id: serial('id').primaryKey(), name: text('name') });",
        "export const posts = pgTable('posts', { id: serial('id').primaryKey(), authorId: integer('author_id') });",
      ),
      'src/db/index.ts': lines(
        "import { drizzle } from 'drizzle-orm/node-postgres';",
        '',
        'export const db = drizzle();',
      ),
      'src/server.ts': lines(
        "import express from 'express';",
        "import { eq } from 'drizzle-orm';",
        "import { db } from './db';",
        "import { posts, users } from './db/schema';",
        '',
        'const app = express();',
        'const cache = new Map<string, string>();',
        '',
        "app.get('/users', async (_req, res) => {",
        '  res.json(await db.select().from(users).leftJoin(posts, eq(posts.authorId, users.id)));',
        '});',
        '',
        "app.post('/users', async (req, res) => {",
        '  await db.insert(users).values({ name: req.body.name });',
        '  res.status(201).end();',
        '});',
        '',
        "app.delete('/posts/:id', async (req, res) => {",
        '  await db.delete(posts).where(eq(posts.id, Number(req.params.id)));',
        '  res.status(204).end();',
        '});',
        '',
        "app.delete('/cache/:key', (req, res) => {",
        '  const key = req.params.key;',
        '  cache.delete(key);',
        '  res.status(204).end();',
        '});',
        '',
        'app.listen(3000);',
      ),
    });
    expect(endpointIds(map)).toEqual([
      'endpoint:src/server.ts#DELETE /cache/:key',
      'endpoint:src/server.ts#DELETE /posts/:id',
      'endpoint:src/server.ts#GET /users',
      'endpoint:src/server.ts#POST /users',
    ]);
    expect(rw(map)).toEqual([
      'endpoint:src/server.ts#DELETE /posts/:id writes table:posts src/server.ts:19',
      'endpoint:src/server.ts#GET /users reads table:posts src/server.ts:10',
      'endpoint:src/server.ts#GET /users reads table:users src/server.ts:10',
      'endpoint:src/server.ts#POST /users writes table:users src/server.ts:14',
    ]);
  });
});

describe('[BRM-DEDEKTOR] D-21 Supabase', () => {
  it('edge functions: from().insert() writes, from().select() reads, PostgREST fetch by method; storage and rpc are no tables', async () => {
    const map = await scan({
      'supabase/migrations/20240101000000_init.sql': lines(
        'create table public.todos (id bigint generated always as identity primary key, title text not null);',
        'create table public.profiles (id uuid primary key, name text);',
      ),
      'supabase/functions/todos/index.ts': lines(
        "import { createClient } from 'npm:@supabase/supabase-js@2';",
        '',
        "const supabase = createClient(Deno.env.get('SUPABASE_URL') ?? '', Deno.env.get('SUPABASE_ANON_KEY') ?? '');",
        '',
        'Deno.serve(async (req) => {',
        "  if (req.method === 'POST') {",
        '    const { title } = await req.json();',
        "    const { data } = await supabase.from('todos').insert({ title }).select().single();",
        '    return Response.json(data, { status: 201 });',
        '  }',
        "  const { data } = await supabase.from('todos').select('id, title').order('id');",
        "  const files = await supabase.storage.from('avatars').list();",
        '  return Response.json({ todos: data, files });',
        '});',
      ),
      'supabase/functions/profile/index.ts': lines(
        'Deno.serve(async (req) => {',
        "  const base = Deno.env.get('SUPABASE_URL');",
        `  const me = await fetch(\`\${base}/rest/v1/profiles?select=name\`, { headers: { accept: 'application/json' } });`,
        `  await fetch(\`\${base}/rest/v1/profiles?id=eq.1\`, { method: 'PATCH', body: await req.text() });`,
        `  await fetch(\`\${base}/rest/v1/rpc/touch\`, { method: 'POST' });`,
        '  return new Response(await me.text());',
        '});',
      ),
    });
    expect(endpointIds(map)).toEqual([
      'endpoint:supabase/functions/profile/index.ts#ANY /functions/v1/profile',
      'endpoint:supabase/functions/todos/index.ts#ANY /functions/v1/todos',
    ]);
    expect(rw(map)).toEqual([
      'endpoint:supabase/functions/profile/index.ts#ANY /functions/v1/profile reads table:profiles supabase/functions/profile/index.ts:3',
      'endpoint:supabase/functions/profile/index.ts#ANY /functions/v1/profile writes table:profiles supabase/functions/profile/index.ts:4',
      'endpoint:supabase/functions/todos/index.ts#ANY /functions/v1/todos reads table:todos supabase/functions/todos/index.ts:11',
      'endpoint:supabase/functions/todos/index.ts#ANY /functions/v1/todos writes table:todos supabase/functions/todos/index.ts:8',
    ]);
  });
});

describe('[BRM-DEDEKTOR] D-21 the join', () => {
  it('a use limited to POST counts on POST and ANY, not GET; of two functions named alike, the first after the route', () => {
    const file: FileUses = {
      rel: 'a.py',
      scopes: [
        { name: 'h', line: 2, from: 0, to: 50 },
        { name: 'h', line: 12, from: 100, to: 150 },
      ],
      uses: [
        { kind: 'reads', by: 'model', name: 'T', pos: 10, line: 3, excerpt: 'first' },
        { kind: 'writes', by: 'table', name: 't', pos: 110, line: 13, excerpt: 'second', only: ['POST'] },
      ],
      calls: [],
      imports: [],
    };
    const eps = [
      endpointOf('/x', 'h', 'GET', 11),
      endpointOf('/x', 'h', 'POST', 11),
      endpointOf('/x', 'h', 'ANY', 11),
      endpointOf('/y', 'h', 'PUT', 1),
    ];
    const got = dataEdges([tableOf(), ...eps], handledBy(eps), [file], new Map());
    expect(got).toEqual([
      {
        from: 'endpoint:a.py#ANY /x',
        to: 'table:t',
        kind: 'writes',
        evidence: { path: 'a.py', line: 13, excerpt: 'second' },
      },
      {
        from: 'endpoint:a.py#POST /x',
        to: 'table:t',
        kind: 'writes',
        evidence: { path: 'a.py', line: 13, excerpt: 'second' },
      },
      {
        from: 'endpoint:a.py#PUT /y',
        to: 'table:t',
        kind: 'reads',
        evidence: { path: 'a.py', line: 3, excerpt: 'first' },
      },
    ]);
  });

  it('an update reads only the changed file again and gives the edges a full scan gives', async () => {
    const notes = (...body: string[]) =>
      lines(
        "const { Pool } = require('pg');",
        '',
        'const pool = new Pool();',
        '',
        'async function listNotes() {',
        ...body,
        '}',
        '',
        'module.exports = { listNotes };',
      );
    const root = project({
      'package.json': pkg({ express: '^4.19.0', pg: '^8.11.0' }),
      'db/schema.sql': 'CREATE TABLE notes (id serial PRIMARY KEY, body text);\n',
      'server.js': lines(
        "const express = require('express');",
        "const { listNotes } = require('./notes');",
        '',
        'const app = express();',
        "app.get('/notes', async (req, res) => res.json(await listNotes()));",
        'app.listen(3000);',
      ),
      'notes.js': notes("  return (await pool.query('SELECT * FROM notes')).rows;"),
    });
    const counting = countingAnalyzer();
    const index = new ProjectIndex(root, { analyzer: counting });
    expect(rw(await index.scan())).toEqual(['endpoint:server.js#GET /notes reads table:notes notes.js:6']);
    counting.asked.length = 0;
    write(
      root,
      'notes.js',
      notes(
        "  await pool.query('DELETE FROM notes WHERE body IS NULL');",
        "  return (await pool.query('SELECT * FROM notes')).rows;",
      ),
    );
    await index.update([{ kind: 'change', rel: 'notes.js' }]);
    expect(counting.asked).toEqual(['notes.js']);
    const after = index.map;
    expect(after && rw(after)).toEqual([
      'endpoint:server.js#GET /notes reads table:notes notes.js:7',
      'endpoint:server.js#GET /notes writes table:notes notes.js:6',
    ]);
    const fresh = await new ProjectIndex(root).scan();
    expect(after && comparable(after)).toEqual(comparable(fresh));
  });
});

describe('[BRM-DEDEKTOR] D-21 on hostile input', () => {
  async function timed(lang: 'python' | 'typescript', text: string): Promise<{ ms: number; got?: FileUses }> {
    const t0 = performance.now();
    const rel = lang === 'python' ? 'big.py' : 'big.ts';
    const out = await withTree(lang, text, (root) => readUses({ rel, lang, text, root }));
    return { ms: performance.now() - t0, got: out?.value };
  }
  const brief = (u: { kind: string; name: string; line: number } | undefined) => u && `${u.kind} ${u.name} ${u.line}`;

  it('statements: a long table list, CTEs past the cap, open parentheses and an unclosed body are read in bounded time', () => {
    const t0 = performance.now();
    const names = Array.from({ length: 5000 }, (_, i) => `t${i}`).join(', ');
    expect(sqlTables(`SELECT * FROM ${names}`)).toEqual(
      Array.from({ length: 64 }, (_, i) => ({ key: `t${i}`, kind: 'reads' })),
    );
    expect(sqlTables(`WITH ${'x AS (SELECT 1), '.repeat(20_000)}y AS (SELECT 1) DELETE FROM logs`)).toEqual([]);
    expect(sqlTables(`SELECT ${'('.repeat(100_000)}`)).toEqual([]);
    expect(sqlTables(`SELECT * FROM a WHERE b = $$${'x'.repeat(100_000)}`)).toEqual([{ key: 'a', kind: 'reads' }]);
    expect(sqlTables(`DELETE FROM a ${'JOIN b '.repeat(50_000)}`)).toEqual([
      { key: 'a', kind: 'writes' },
      { key: 'b', kind: 'reads' },
    ]);
    expect(performance.now() - t0).toBeLessThan(2000);
  });

  it('Python: more functions and queries than kept, one change resolved through 3000 models, chains and nesting', async () => {
    // 2500 functions of two tables each: 4000 uses are read, the first 2000 kept (f0 … f999).
    const many = ['from flask import request', ''];
    for (let i = 0; i < 2500; i++)
      many.push(`def f${i}(db):`, `    db.execute("SELECT * FROM t${i} JOIN u${i} ON 1 = 1")`);
    const a = await timed('python', lines(...many));
    expect(a.ms).toBeLessThan(3000);
    expect(a.got?.uses).toHaveLength(2000);
    expect([brief(a.got?.uses[0]), brief(a.got?.uses[1]), brief(a.got?.uses[1999])]).toEqual([
      'reads t0 4',
      'reads u0 4',
      'reads u999 2002',
    ]);
    expect(a.got?.scopes).toHaveLength(1000);

    // An object loaded from a list of 3000 models, changed 2000 times and saved: one read, one write.
    const changes = [
      'def many(db):',
      `    x = [${Array.from({ length: 3000 }, () => 'Post.objects.get(pk=1)').join(', ')}]`,
    ];
    for (let i = 0; i < 2000; i++) changes.push(`    x.f${i} = 1`);
    changes.push('    x.save()');
    const b = await timed('python', lines(...changes));
    expect(b.ms).toBeLessThan(3000);
    expect(b.got?.uses.map(brief)).toEqual(['reads Post 2', 'writes Post 3']);

    // A chain of 3000 links, a string longer than a statement is read, 60 nested method tests.
    const odd = ['from flask import request', '', 'def chain(session):'];
    odd.push(`    session.query(User)${'.filter(x)'.repeat(3000)}.delete()`);
    odd.push('def long():', `    return "SELECT ${'a, '.repeat(50_000)}a FROM t"`);
    odd.push('def nested(db):');
    for (let i = 0; i < 60; i++) odd.push(`${'    '.repeat(i + 1)}if request.method == "POST":`);
    odd.push(`${'    '.repeat(61)}db.execute("DELETE FROM t0")`);
    const c = await timed('python', lines(...odd));
    expect(c.ms).toBeLessThan(3000);
    const used = c.got?.uses ?? [];
    expect(used.filter((u) => u.line === 4).every((u) => u.name === 'User')).toBe(true);
    expect(used.some((u) => u.name === 't' && u.line === 6)).toBe(false);
    expect(used.filter((u) => u.line === 68).map((u) => ({ kind: u.kind, name: u.name, only: u.only }))).toEqual([
      { kind: 'writes', name: 't0', only: ['POST'] },
    ]);
  });

  it('TypeScript: 2500 handlers, a chain of 3000 links, a template of 5000 holes and a path too long', async () => {
    const js = ["import express from 'express';", 'const app = express();'];
    for (let i = 0; i < 2500; i++) js.push(`app.get('/r${i}', async () => db.select().from(t${i}));`);
    js.push(`const deep = supabase${".from('todos')".repeat(3000)}.select();`);
    js.push(`const text = \`SELECT ${`\${x}, `.repeat(5000)} FROM notes\`;`);
    js.push(`fetch(\`/rest/v1/${'a'.repeat(5000)}\`, { method: 'POST' });`);
    const d = await timed('typescript', lines(...js));
    expect(d.ms).toBeLessThan(3000);
    const uses = d.got?.uses ?? [];
    expect(uses).toHaveLength(2000);
    expect([brief(uses[0]), brief(uses[1999])]).toEqual(['reads t0 3', 'reads t1999 2002']);
    expect(d.got?.scopes).toHaveLength(2000);
    expect(d.got?.calls.map((c) => c.name)).toEqual(['express']);
  });

  it('the join: 5000 endpoints each find their own function; 20000 on one name crowded with calls stop in bounded time', () => {
    const pad = (i: number) => String(i).padStart(5, '0');
    const plain = Array.from({ length: 5000 }, (_, i) => endpointOf(`/e${pad(i)}`, `h${i}`));
    const file: FileUses = {
      rel: 'a.py',
      scopes: Array.from({ length: 5000 }, (_, i) => ({ name: `h${i}`, line: i + 1, from: i * 100, to: i * 100 + 99 })),
      uses: Array.from({ length: 5000 }, (_, i) => ({
        kind: 'reads' as const,
        by: 'model' as const,
        name: 'T',
        pos: i * 100 + 10,
        line: i + 1,
        excerpt: 'T.select()',
      })),
      calls: [],
      imports: [],
    };
    let t0 = performance.now();
    const all = dataEdges([tableOf(), ...plain], handledBy(plain), [file], new Map());
    expect(performance.now() - t0).toBeLessThan(3000);
    expect(all).toHaveLength(5000);
    expect(all[4999]).toEqual({
      from: 'endpoint:a.py#GET /e04999',
      to: 'table:t',
      kind: 'reads',
      evidence: { path: 'a.py', line: 5000, excerpt: 'T.select()' },
    });

    // Every endpoint names `h`; 2000 functions are named `h`, each holding 4000 calls of `h` and 2000 uses.
    const crowd = Array.from({ length: 20_000 }, (_, i) => endpointOf(`/c${pad(i)}`, 'h'));
    const hostile: FileUses = {
      rel: 'a.py',
      scopes: Array.from({ length: 2000 }, (_, i) => ({ name: 'h', line: i + 1, from: i, to: 10_000_000 })),
      calls: Array.from({ length: 4000 }, (_, i) => ({ name: 'h', pos: 2000 + i })),
      uses: Array.from({ length: 2000 }, (_, i) => ({
        kind: 'reads' as const,
        by: 'model' as const,
        name: 'T',
        pos: 10_000 + i,
        line: 1,
        excerpt: '',
      })),
      imports: [],
    };
    t0 = performance.now();
    const some = dataEdges([tableOf(), ...crowd], handledBy(crowd), [hostile], new Map());
    expect(performance.now() - t0).toBeLessThan(3000);
    expect(some.length).toBeGreaterThan(0);
    expect(some.length).toBeLessThan(crowd.length);
    expect(some.every((e) => e.kind === 'reads' && e.to === 'table:t')).toBe(true);
  });
});

function tableOf(): MapNode {
  return {
    id: 'table:t',
    kind: 'table',
    layer: 'data',
    title: 't',
    path: 'schema.sql',
    line: 1,
    facts: { models: ['T'] },
    evidence: [{ path: 'schema.sql', line: 1, excerpt: '' }],
    confidence: 'certain',
  };
}

function endpointOf(path: string, handler: string, method = 'GET', line = 1): MapNode {
  return {
    id: `endpoint:a.py#${method} ${path}`,
    kind: 'endpoint',
    layer: 'api',
    title: `${method} ${path}`,
    path: 'a.py',
    line,
    facts: { method, path, handler },
    evidence: [{ path: 'a.py', line, excerpt: '' }],
    confidence: 'certain',
  };
}

function handledBy(eps: readonly MapNode[]): MapEdge[] {
  return eps.map((n) => ({ from: n.id, to: 'file:a.py', kind: 'handles' }));
}
