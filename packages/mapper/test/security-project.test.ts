// group: BRM-GUVENLIK
// The security checks that look past one line (A7.3, docs/11 §3.1, decision 0025): G-06 row level
// security, G-12 storing passwords, G-20 containers, the endpoint checks G-04, G-15, G-16 and G-17
// made from D-19's joined endpoints, and the security lens over the findings. Every kind, severity,
// confidence, line and count was worked out by hand from the snippets.
import type { Finding, FindingCore, ProjectMap } from '@seyir/core';
import { SecurityLens } from '@seyir/core';
import { afterAll, describe, expect, it } from 'vitest';
import { ProjectIndex } from '../src/index/project-index.ts';
import { securityLens } from '../src/lenses/security.ts';
import { lens } from '../src/query.ts';
import { cleanup, project } from './helpers.ts';

afterAll(cleanup);

const scan = (files: Record<string, string>): Promise<ProjectMap> => new ProjectIndex(project(files)).scan();
const lines = (...l: string[]): string => `${l.join('\n')}\n`;

const of = (map: ProjectMap, rule: string): string[] =>
  (map.findings ?? [])
    .filter((f) => f.rule === rule)
    .map((f) => `${f.kind} ${f.severity} ${f.confidence} ${f.evidence[0]?.path}:${f.evidence[0]?.line}`)
    .sort();
const one = (map: ProjectMap, rule: string, kind: string): FindingCore | undefined =>
  (map.findings ?? []).find((f) => f.rule === rule && f.kind === kind);

describe('[BRM-GUVENLIK] G-06 row level security', () => {
  it('in a Supabase project a table without security or without a policy is high; one with both is a safeguard', async () => {
    const map = await scan({
      'supabase/migrations/0001_init.sql': lines(
        'create table public.notes (id uuid primary key, body text);',
        'alter table public.notes enable row level security;',
        'create policy "own notes" on public.notes for select using (auth.uid() = id);',
        'create table public.logs (id bigint primary key);',
        'create table public.drafts (id bigint primary key);',
        'alter table public.drafts enable row level security;',
      ),
    });
    expect(of(map, 'G-06')).toEqual([
      'risk high likely supabase/migrations/0001_init.sql:4',
      'risk high likely supabase/migrations/0001_init.sql:5',
      'safeguard info certain supabase/migrations/0001_init.sql:1',
    ]);
    expect(
      (map.findings ?? [])
        .filter((f) => f.rule === 'G-06' && f.kind === 'risk')
        .map((f) => f.params?.table)
        .sort(),
    ).toEqual(['drafts', 'logs']);
  });

  it('PostgreSQL without Supabase is low and unsure; SQLite has no row level security to ask for', async () => {
    const pg = await scan({
      'package.json': JSON.stringify({ name: 'api', dependencies: { pg: '8.12.0' } }),
      'db/schema.sql': lines('create table items (id serial primary key, data jsonb);'),
    });
    expect(of(pg, 'G-06')).toEqual(['risk low unsure db/schema.sql:1']);
    const lite = await scan({ 'schema.sql': lines('create table posts (id integer primary key, title text);') });
    expect(of(lite, 'G-06')).toEqual([]);
  });
});

describe('[BRM-GUVENLIK] G-12 storing passwords', () => {
  const model = lines(
    'from sqlalchemy import Column, String',
    'class User(Base):',
    '    __tablename__ = "users"',
    '    password = Column(String)',
  );

  it('a stored password field and no hashing library is one high, unsure risk for the project', async () => {
    const map = await scan({
      'app/models.py': model,
      'prisma/schema.prisma': lines('model Account {', '  id Int @id', '  password String', '}'),
      'db/init.sql': lines(
        'CREATE TABLE members (',
        '  id INTEGER PRIMARY KEY,',
        '  password_hash TEXT NOT NULL',
        ');',
      ),
    });
    expect(of(map, 'G-12')).toEqual(['risk high unsure app/models.py:4']);
    const risk = one(map, 'G-12', 'risk');
    expect(risk?.id).toBe('G-12:project');
    expect(risk?.params).toEqual({ count: 3 });
    expect(risk?.evidence.map((e) => `${e.path}:${e.line}`)).toEqual([
      'app/models.py:4',
      'db/init.sql:3',
      'prisma/schema.prisma:3',
    ]);
  });

  it('hashing anywhere is the safeguard; md5 over a password is a high, likely risk where it is; no field is neither', async () => {
    const map = await scan({
      'app/models.py': model,
      'app/auth.py': lines(
        'import hashlib',
        'from werkzeug.security import generate_password_hash',
        'def weak(password):',
        '    return hashlib.md5(password.encode()).hexdigest()',
      ),
    });
    expect(of(map, 'G-12')).toEqual(['risk high likely app/auth.py:4', 'safeguard info certain app/auth.py:2']);
    const quiet = await scan({ 'app/util.py': lines('def add(a, b):', '    return a + b') });
    expect(of(quiet, 'G-12')).toEqual([]);
  });
});

describe('[BRM-GUVENLIK] G-20 containers and deployment', () => {
  it('root by default, a secret in ENV or ARG and a written-out compose password are risks; a non-root user is a safeguard', async () => {
    const map = await scan({
      Dockerfile: lines(
        'FROM python:3.12-slim',
        'ENV API_KEY=abc123 MODE=prod',
        'ARG GITHUB_TOKEN',
        'CMD ["python", "app.py"]',
      ),
      'web/Dockerfile': lines(
        'FROM node:20 AS build',
        'RUN npm ci',
        'FROM node:20-slim',
        'USER node',
        'CMD ["node", "server.js"]',
      ),
      'worker/Dockerfile': lines('FROM node:20 AS build', 'USER node', 'FROM nginx:1.27', 'USER root'),
      'docker-compose.yml': lines(
        'services:',
        '  db:',
        '    image: postgres:16',
        '    environment:',
        '      POSTGRES_PASSWORD: example123',
        '      POSTGRES_USER: app',
        '  api:',
        '    environment:',
        // biome-ignore lint/suspicious/noTemplateCurlyInString: a compose reference, written as in the file
        '      - API_TOKEN=${API_TOKEN}',
        '      - SECRET_KEY=hardcoded',
        '    ports:',
        '      - "8000:8000"',
      ),
    });
    expect(of(map, 'G-20')).toEqual([
      'risk medium likely Dockerfile:1',
      'risk medium likely Dockerfile:2',
      'risk medium likely Dockerfile:3',
      'risk medium likely docker-compose.yml:10',
      'risk medium likely docker-compose.yml:5',
      'risk medium likely worker/Dockerfile:4',
      'safeguard info certain web/Dockerfile:4',
    ]);
    // The excerpt names the instruction and the variable, never the value.
    const env = (map.findings ?? []).find((f) => f.rule === 'G-20' && f.evidence[0]?.line === 2);
    expect(env?.evidence[0]?.excerpt).toBe('ENV API_KEY');
    const compose = (map.findings ?? []).find((f) => f.rule === 'G-20' && f.evidence[0]?.line === 5);
    expect(compose?.evidence[0]?.excerpt).toBe('POSTGRES_PASSWORD');
  });
});

describe('[BRM-GUVENLIK] G-04, G-15, G-16 and G-17 from the endpoints', () => {
  it('FastAPI: open endpoints, a sign-in endpoint with no limit, a raw body and an unchecked upload', async () => {
    const map = await scan({
      'requirements.txt': lines('fastapi==0.115.0'),
      'app/main.py': lines(
        'from fastapi import Depends, FastAPI',
        'from app.users import router',
        'app = FastAPI()',
        'def current_user():',
        '    return 1',
        '@app.get("/health")',
        'def health():',
        '    return {}',
        '@app.post("/items")',
        'def add(name: str, user=Depends(current_user)):',
        '    return name',
        '@app.get("/items")',
        'def items():',
        '    return []',
        'app.include_router(router)',
      ),
      'app/users.py': lines(
        'from fastapi import APIRouter, Request, UploadFile',
        'router = APIRouter()',
        '@router.post("/login")',
        'async def login(request: Request):',
        '    return await request.json()',
        '@router.post("/upload")',
        'async def upload(file: UploadFile):',
        '    return {}',
      ),
    });
    // GET /health and POST /login are meant for anyone; POST /items asks for the user.
    expect(of(map, 'G-04')).toEqual([
      'risk high likely app/users.py:6',
      'risk medium likely app/main.py:12',
      'safeguard info certain app/main.py:10',
    ]);
    expect(one(map, 'G-04', 'safeguard')?.id).toBe('G-04:project-fastapi');
    expect(one(map, 'G-04', 'safeguard')?.params).toEqual({ count: 1 });
    expect(
      (map.findings ?? [])
        .filter((f) => f.rule === 'G-04' && f.kind === 'risk')
        .map((f) => f.params?.endpoint)
        .sort(),
    ).toEqual(['GET /items', 'POST /upload']);
    expect(of(map, 'G-15')).toEqual(['risk medium unsure app/users.py:3']);
    // POST /items and POST /upload take typed parameters; POST /login reads the raw request.
    expect(of(map, 'G-16')).toEqual(['risk medium unsure app/users.py:3', 'safeguard info certain app/main.py:9']);
    expect(one(map, 'G-16', 'safeguard')?.params).toEqual({ count: 2 });
    expect(of(map, 'G-17')).toEqual(['risk medium unsure app/users.py:1']);
  });

  it('Express: a rate limit and an upload with a size and a type check are safeguards; no schema is a risk', async () => {
    const map = await scan({
      'package.json': JSON.stringify({ name: 'api', dependencies: { express: '4.21.0', multer: '1.4.5' } }),
      'server.js': lines(
        "import express from 'express';",
        "import multer from 'multer';",
        "import rateLimit from 'express-rate-limit';",
        'const app = express();',
        "const upload = multer({ limits: { fileSize: 1000000 }, fileFilter: (req, file, cb) => cb(null, file.mimetype === 'image/png') });",
        'const limiter = rateLimit({ windowMs: 60000, max: 5 });',
        "app.post('/api/signup', limiter, (req, res) => res.json(req.body));",
        "app.post('/api/avatar', upload.single('file'), (req, res) => res.json({}));",
        'app.listen(3000);',
      ),
    });
    // The limiter and the upload middleware are not known to check who calls: unsure, no G-04.
    expect(of(map, 'G-04')).toEqual([]);
    expect(of(map, 'G-15')).toEqual(['safeguard info certain server.js:3']);
    expect(of(map, 'G-16')).toEqual(['risk medium unsure server.js:7']);
    expect(one(map, 'G-16', 'risk')?.params).toEqual({ count: 2 });
    expect(of(map, 'G-17')).toEqual(['safeguard info certain server.js:2']);
  });

  it('G-17: a size check alone or a type check alone is still a risk', async () => {
    const pkg = JSON.stringify({ name: 'api', dependencies: { express: '4.21.0', multer: '1.4.5' } });
    const head = ["import express from 'express';", "import multer from 'multer';", 'const app = express();'];
    const route = "app.post('/avatar', upload.single('file'), (req, res) => res.json({}));";
    const sized = await scan({
      'package.json': pkg,
      'server.js': lines(...head, 'const upload = multer({ limits: { fileSize: 1000000 } });', route),
    });
    // The upload's place is the first multer line, the import.
    expect(of(sized, 'G-17')).toEqual(['risk medium unsure server.js:2']);
    const typed = await scan({
      'package.json': pkg,
      'server.js': lines(
        ...head,
        "const upload = multer({ fileFilter: (req, file, cb) => cb(null, file.mimetype === 'image/png') });",
        route,
      ),
    });
    expect(of(typed, 'G-17')).toEqual(['risk medium unsure server.js:2']);
  });

  it("G-17: a type check with Flask's MAX_CONTENT_LENGTH for the whole app is a safeguard; without it a risk", async () => {
    const app = lines(
      'from flask import Flask, request',
      'app = Flask(__name__)',
      'app.config.from_pyfile("config.py")',
      'ALLOWED_EXTENSIONS = {"png", "jpg"}',
      '@app.route("/upload", methods=["POST"])',
      'def upload():',
      '    f = request.files["file"]',
      '    return f.filename',
    );
    const base = { 'requirements.txt': lines('flask==3.0.0'), 'app.py': app };
    const limited = await scan({ ...base, 'config.py': lines('MAX_CONTENT_LENGTH = 2 * 1024 * 1024') });
    expect(of(limited, 'G-17')).toEqual(['safeguard info certain app.py:7']);
    const open = await scan(base);
    expect(of(open, 'G-17')).toEqual(['risk medium unsure app.py:7']);
  });

  it('G-17: a bound of its own (MAX_UPLOAD_BYTES) is the size check (decision 0026)', async () => {
    const req = lines('fastapi==0.115.0');
    const bounded = await scan({
      'requirements.txt': req,
      'app/files.py': lines(
        'from fastapi import FastAPI, HTTPException, UploadFile',
        'app = FastAPI()',
        'MAX_UPLOAD_BYTES = 5_000_000',
        '@app.post("/files")',
        'async def put(file: UploadFile):',
        '    data = await file.read(MAX_UPLOAD_BYTES + 1)',
        '    if len(data) > MAX_UPLOAD_BYTES or file.content_type != "image/png":',
        '        raise HTTPException(413)',
        '    return {}',
      ),
    });
    expect(of(bounded, 'G-17')).toEqual(['safeguard info certain app/files.py:1']);
    const unbounded = await scan({
      'requirements.txt': req,
      'app/files.py': lines(
        'from fastapi import FastAPI, HTTPException, UploadFile',
        'app = FastAPI()',
        '@app.post("/files")',
        'async def put(file: UploadFile):',
        '    if file.content_type != "image/png":',
        '        raise HTTPException(415)',
        '    return {}',
      ),
    });
    expect(of(unbounded, 'G-17')).toEqual(['risk medium unsure app/files.py:1']);
  });

  it("G-15: the safeguard's evidence is the limit in the sign-in endpoint's own file (decision 0026)", async () => {
    const map = await scan({
      'package.json': JSON.stringify({
        name: 'api',
        dependencies: { express: '4.21.0', 'express-rate-limit': '7.0.0' },
      }),
      'src/admin.js': lines(
        "import rateLimit from 'express-rate-limit';",
        'export const adminLimit = rateLimit({ max: 100 });',
      ),
      'src/server.js': lines(
        "import express from 'express';",
        "import { rateLimit } from 'express-rate-limit';",
        'const app = express();',
        'const loginLimit = rateLimit({ windowMs: 60000, max: 5 });',
        "app.post('/login', loginLimit, (req, res) => res.json({}));",
      ),
    });
    // `src/admin.js` has a limit too, and comes first; the one that covers POST /login is in its file.
    expect(of(map, 'G-15')).toEqual(['safeguard info certain src/server.js:2']);
  });
});

describe('[BRM-GUVENLIK] the security lens', () => {
  const at = (
    rule: string,
    kind: 'risk' | 'safeguard',
    severity: FindingCore['severity'],
    extra: Partial<Finding> = {},
  ): Finding => ({
    id: `${rule}:${kind}:${severity}:${extra.fix?.effort ?? '-'}:${extra.state ?? 'open'}`,
    rule,
    kind,
    severity,
    confidence: 'likely',
    title: `finding.${rule}.${kind}.title`,
    why: `finding.${rule}.${kind}.why`,
    evidence: [{ path: 'a.py', line: 1, excerpt: 'x' }],
    nodes: [],
    state: 'open',
    firstSeen: 1,
    lastSeen: 1,
    ...extra,
  });

  it('sorts risks most severe first, then least work; keeps closed ones apart; counts open risks; says what it could not check', async () => {
    const map = await scan({ 'a.py': lines('print(1)') });
    const fix = (effort: 'small' | 'medium' | 'large') => ({ fix: { taskTemplate: 't', effort } });
    const findings: Finding[] = [
      at('G-15', 'risk', 'medium', fix('small')),
      at('G-12', 'risk', 'high', fix('medium')),
      at('G-04', 'risk', 'high', fix('small')),
      at('G-04', 'risk', 'critical', fix('large')),
      at('G-04', 'safeguard', 'info'),
      at('G-01', 'risk', 'critical', {
        ...fix('small'),
        state: 'dismissed',
        dismissed: { at: 2, reason: 'a test key' },
      }),
      at('G-02', 'risk', 'critical', { ...fix('small'), state: 'resolved', resolved: { at: 2 } }),
      at('G-05', 'risk', 'low', fix('small')),
    ];
    const view = SecurityLens.parse(securityLens(map, findings, { outbound: false, noGit: true }));
    expect(view.areas.map((a) => a.id)).toEqual(['secrets', 'auth', 'data', 'io', 'network', 'dependencies', 'ai']);
    const auth = view.areas[1];
    expect(auth?.risks.map((f) => `${f.rule} ${f.severity} ${f.fix?.effort}`)).toEqual([
      'G-04 critical large',
      'G-04 high small',
      'G-12 high medium',
      'G-15 medium small',
    ]);
    expect(auth?.safeguards.map((f) => f.rule)).toEqual(['G-04']);
    expect(view.dismissed.map((f) => f.rule)).toEqual(['G-01']);
    expect(view.open).toEqual({ critical: 1, high: 2, medium: 1, low: 1 });
    // A G-02 finding exists (resolved), so "no git" is not said; outside requests are off.
    expect(view.areas.flatMap((a) => a.notChecked)).toEqual([{ rule: 'G-14', why: 'outbound-off' }]);
    const bare = securityLens(map, [], { outbound: true, noGit: true });
    expect(bare.areas.flatMap((a) => a.notChecked)).toEqual([{ rule: 'G-02', why: 'no-git' }]);
  });

  it("the map's own lens: its findings open, endpoints with an unsure check and tables with unknown security not checked", async () => {
    const map = await scan({
      'package.json': JSON.stringify({ name: 'api', dependencies: { express: '4.21.0' } }),
      'server.js': lines(
        "import express from 'express';",
        "import { check } from './check.js';",
        'const app = express();',
        'app.use(check);',
        "app.get('/api/me', (req, res) => res.json({}));",
        "app.post('/api/notes', (req, res) => res.json(req.body));",
      ),
      'check.js': lines('export const check = (req, res, next) => next();'),
      'prisma/schema.prisma': lines('model Note {', '  id Int @id', '}'),
    });
    const view = lens(map, 'security');
    expect('areas' in view).toBe(true);
    if (!('areas' in view)) return;
    expect(view.areas.flatMap((a) => a.notChecked)).toEqual([
      { rule: 'G-04', why: 'auth-unsure', count: 2 },
      { rule: 'G-06', why: 'rls-unknown', count: 1 },
      { rule: 'G-14', why: 'outbound-off' },
    ]);
    expect(view.areas.find((a) => a.id === 'io')?.risks.map((f) => f.rule)).toEqual(['G-16']);
    expect(view.areas.flatMap((a) => a.risks).every((f) => f.state === 'open' && f.firstSeen === map.generatedAt)).toBe(
      true,
    );
  });
});
