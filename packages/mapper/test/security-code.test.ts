// group: BRM-GUVENLIK
// The checks that read code (A7.3, docs/11 §3.1, decision 0025): G-05, G-07, G-08, G-09, G-10, G-11,
// G-12 (fast digests), G-13, G-18 and G-19, each with a snippet that is a risk, one that is a safeguard where the rule has
// one, and one that is neither, through a full scan. Every kind, severity, confidence and line was
// worked out by hand from the snippets; a risk in a test file is `unsure`.
import type { ProjectMap } from '@seyir/core';
import { afterAll, describe, expect, it } from 'vitest';
import { ProjectIndex } from '../src/index/project-index.ts';
import { cleanup, project } from './helpers.ts';

afterAll(cleanup);

const scan = (files: Record<string, string>): Promise<ProjectMap> => new ProjectIndex(project(files)).scan();
const lines = (...l: string[]): string => `${l.join('\n')}\n`;

/** A rule's findings as `kind severity confidence path:line`, sorted. */
const of = (map: ProjectMap, rule: string): string[] =>
  (map.findings ?? [])
    .filter((f) => f.rule === rule)
    .map((f) => `${f.kind} ${f.severity} ${f.confidence} ${f.evidence[0]?.path}:${f.evidence[0]?.line}`)
    .sort();

describe('[BRM-GUVENLIK] G-05 SQL built from values', () => {
  it('an f-string or `+` run as SQL is a risk; a fixed statement with parameters is a safeguard; a fixed one alone is neither', async () => {
    const map = await scan({
      'app/risky.py': lines(
        'def find(conn, name):',
        '    return conn.execute(f"SELECT * FROM users WHERE name = \'{name}\'")',
      ),
      'app/safe.py': lines(
        'def find(conn, name):',
        '    return conn.execute("SELECT * FROM users WHERE name = ?", (name,))',
      ),
      'app/plain.py': lines('def ping(conn):', '    return conn.execute("SELECT 1")'),
      'src/db.js': lines(
        'export const byId = (db, id) => db.query("SELECT * FROM orders WHERE id = " + id);',
        // biome-ignore lint/suspicious/noTemplateCurlyInString: a tagged template, written as in the scanned file
        'export const tagged = (sql, id) => sql`SELECT * FROM orders WHERE id = ${id}`;',
      ),
      'tests/test_db.py': lines('def test_q(conn, v):', '    conn.execute("DELETE FROM t WHERE id = %s" % v)'),
    });
    expect(of(map, 'G-05')).toEqual([
      'risk high likely app/risky.py:2',
      'risk high likely src/db.js:1',
      'risk high unsure tests/test_db.py:2',
      'safeguard info certain app/safe.py:2',
      'safeguard info certain src/db.js:2',
    ]);
    const risk = (map.findings ?? []).find((f) => f.rule === 'G-05' && f.kind === 'risk');
    expect(risk?.title).toBe('finding.G-05.risk.title');
    expect(risk?.fix).toEqual({ taskTemplate: 'finding.G-05.task', effort: 'medium' });
  });
});

describe('[BRM-GUVENLIK] G-07 secrets sent to the browser', () => {
  it('a secret name with a client prefix is a risk in code, in a Vue file and in a .env file; a public key is not', async () => {
    const map = await scan({
      'src/pay.ts': lines(
        'export const key = process.env.NEXT_PUBLIC_STRIPE_SECRET_KEY;',
        'export const anon = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;',
        'export const site = import.meta.env.VITE_SITE_URL;',
      ),
      'src/App.vue': lines('<script setup>', 'const token = import.meta.env.VITE_API_TOKEN;', '</script>'),
      '.env': lines('VITE_PRIVATE_KEY=x', 'NEXT_PUBLIC_PUBLISHABLE_KEY=y', 'DATABASE_URL=z'),
    });
    expect(of(map, 'G-07')).toEqual([
      'risk critical likely .env:1',
      'risk critical likely src/App.vue:2',
      'risk critical likely src/pay.ts:1',
    ]);
    // The `.env` evidence names the variable only.
    const env = (map.findings ?? []).find((f) => f.rule === 'G-07' && f.evidence[0]?.path === '.env');
    expect(env?.evidence[0]?.excerpt).toBe('VITE_PRIVATE_KEY');
  });
});

describe('[BRM-GUVENLIK] G-08 CORS open to every site', () => {
  it('every origin with credentials is high, without them medium; a written list is a safeguard', async () => {
    const map = await scan({
      'api/main.py': lines(
        'from fastapi import FastAPI',
        'from fastapi.middleware.cors import CORSMiddleware',
        'app = FastAPI()',
        'app.add_middleware(CORSMiddleware, allow_origins=["*"], allow_credentials=True)',
      ),
      'api/other.py': lines(
        'from fastapi import FastAPI',
        'from fastapi.middleware.cors import CORSMiddleware',
        'app = FastAPI()',
        'app.add_middleware(CORSMiddleware, allow_origins=["https://shop.example"])',
      ),
      'web/server.js': lines(
        "import cors from 'cors';",
        "import express from 'express';",
        'const app = express();',
        'app.use(cors());',
      ),
      'web/plain.js': lines("import express from 'express';", 'export const app = express();'),
    });
    expect(of(map, 'G-08')).toEqual([
      'risk high likely api/main.py:4',
      'risk medium likely web/server.js:4',
      'safeguard info certain api/other.py:4',
    ]);
  });
});

describe('[BRM-GUVENLIK] G-09 debug mode', () => {
  it('debug on in code or source maps in production is a risk; debug read from the environment is a safeguard', async () => {
    const map = await scan({
      'app.py': lines('from flask import Flask', 'app = Flask(__name__)', 'app.run(debug=True)'),
      'settings.py': lines('import os', 'DEBUG = os.environ.get("DJANGO_DEBUG") == "1"'),
      'next.config.js': lines('module.exports = {', '  productionBrowserSourceMaps: true,', '};'),
      'quiet.py': lines('from flask import Flask', 'app = Flask(__name__)', 'app.run()'),
      // Debug tied to a setting named after the environment, read elsewhere (decision 0026).
      'api/main.py': lines(
        'from fastapi import FastAPI',
        'from api.config import APP_ENV',
        'app = FastAPI(debug=APP_ENV == "development")',
      ),
    });
    expect(of(map, 'G-09')).toEqual([
      'risk medium likely app.py:3',
      'risk medium likely next.config.js:2',
      'safeguard info certain api/main.py:3',
      'safeguard info certain settings.py:2',
    ]);
  });
});

describe('[BRM-GUVENLIK] G-10 code or commands run from values', () => {
  it('eval of a value, a shell command, pickle and an unsafe yaml load are risks; literals and the safe loader are not', async () => {
    const map = await scan({
      'tools/run.py': lines(
        'import pickle',
        'import subprocess',
        'import yaml',
        'def go(expr, cmd, blob, text):',
        '    eval(expr)',
        '    subprocess.run(cmd, shell=True)',
        '    pickle.loads(blob)',
        '    yaml.load(text)',
        '    eval("1 + 1")',
        '    subprocess.run(["ls", cmd])',
        '    yaml.load(text, Loader=yaml.SafeLoader)',
      ),
      // biome-ignore lint/suspicious/noTemplateCurlyInString: a template literal, written as in the scanned file
      'tools/run.js': lines("import { exec } from 'child_process';", 'export const ls = (dir) => exec(`ls ${dir}`);'),
    });
    expect(of(map, 'G-10')).toEqual([
      'risk high likely tools/run.js:2',
      'risk high likely tools/run.py:5',
      'risk high likely tools/run.py:6',
      'risk high likely tools/run.py:7',
      'risk high likely tools/run.py:8',
    ]);
  });
});

describe('[BRM-GUVENLIK] G-11 HTML written from values', () => {
  it('raw HTML from a value in React, the DOM and templates is a risk; a fixed string and an escaped value are not', async () => {
    const map = await scan({
      'src/Post.jsx': lines(
        'export const Post = ({ html }) => <div dangerouslySetInnerHTML={{ __html: html }} />;',
        'export const Clean = ({ html }) => <div dangerouslySetInnerHTML={{ __html: DOMPurify.sanitize(html) }} />;',
      ),
      'src/note.js': lines(
        'export function show(el, msg) {',
        '  el.innerHTML = msg;',
        "  el.innerHTML = '<b>fixed</b>';",
        '}',
      ),
      'templates/post.html': lines('<article>', '  {{ post.body|safe }}', '  {{ post.title }}', '</article>'),
      'src/Raw.vue': lines('<template>', '  <div v-html="raw"></div>', '</template>'),
    });
    expect(of(map, 'G-11')).toEqual([
      'risk medium likely src/Post.jsx:1',
      'risk medium likely src/Raw.vue:2',
      'risk medium likely src/note.js:2',
      'risk medium likely templates/post.html:2',
    ]);
  });
});

describe('[BRM-GUVENLIK] G-12 a password through a fast digest', () => {
  it('md5 or sha1 in a function named for passwords is a risk where it is; the same digest of a file is not', async () => {
    const map = await scan({
      'app/hashing.py': lines(
        'import hashlib',
        'def hash_password(plain):',
        '    return hashlib.md5(plain.encode()).hexdigest()',
        'def checksum(blob):',
        '    return hashlib.md5(blob).hexdigest()',
      ),
      'src/hash.js': lines(
        "import crypto from 'crypto';",
        "export const hashPassword = (p) => crypto.createHash('sha1').update(p).digest('hex');",
        "export const etag = (body) => crypto.createHash('md5').update(body).digest('hex');",
      ),
    });
    // No password field is stored and no hashing library is used: only the digests count.
    expect(of(map, 'G-12')).toEqual(['risk high likely app/hashing.py:3', 'risk high likely src/hash.js:2']);
  });
});

describe('[BRM-GUVENLIK] G-13 token signing secrets', () => {
  it('a written-out secret or a turned-off check is a risk; a secret read from the environment is a safeguard', async () => {
    const map = await scan({
      'auth/tokens.py': lines(
        'import os',
        'import jwt',
        'def make(payload):',
        '    return jwt.encode(payload, "s3cr3t-signing-value", algorithm="HS256")',
        'def make_safe(payload):',
        '    return jwt.encode(payload, os.environ["JWT_SECRET"], algorithm="HS256")',
      ),
      // The secret from the app's settings, which read the environment (decision 0026). A file
      // counts its safeguard once, so this one has a file of its own.
      'auth/session.py': lines(
        'import jwt',
        'from auth.config import get_settings',
        'def make(payload):',
        '    return jwt.encode(payload, get_settings().jwt_key, algorithm="HS256")',
      ),
      'auth/check.js': lines(
        "import jwt from 'jsonwebtoken';",
        "export const read = (t, k) => jwt.verify(t, k, { algorithms: ['none'] });",
      ),
      'auth/quiet.js': lines("export const name = 'jwt';"),
    });
    expect(of(map, 'G-13')).toEqual([
      'risk critical likely auth/check.js:2',
      'risk critical likely auth/tokens.py:4',
      'safeguard info certain auth/session.py:4',
      'safeguard info certain auth/tokens.py:6',
    ]);
    // One line, one finding: the signing secret is G-13's, not G-01's as well.
    expect(of(map, 'G-01')).toEqual([]);
  });

  it('the excerpt of a written-out secret never holds it: positional, keyword, jwt.sign, TextEncoder', async () => {
    // Built from pieces, one per file, so each can be looked for in the whole map.
    const v = (i: number): string => ['s3', 'cr3t', `sig${i}`, 'Xq7Lp'].join('-');
    const map = await scan({
      'auth/pos.py': lines(
        'import jwt',
        'def make(payload):',
        `    return jwt.encode(payload, "${v(1)}", algorithm="HS256")`,
      ),
      'auth/kw.py': lines(
        'import jwt',
        'def make(payload):',
        `    return jwt.encode(payload=payload, key="${v(2)}", algorithm="HS256")`,
      ),
      'auth/sign.js': lines("import jwt from 'jsonwebtoken';", `export const make = (p) => jwt.sign(p, '${v(3)}');`),
      'auth/jose.js': lines(
        "import { jwtVerify } from 'jose';",
        `export const check = (t) => jwtVerify(t, new TextEncoder().encode('${v(4)}'));`,
      ),
    });
    expect(of(map, 'G-13')).toEqual([
      'risk critical likely auth/jose.js:2',
      'risk critical likely auth/kw.py:3',
      'risk critical likely auth/pos.py:3',
      'risk critical likely auth/sign.js:2',
    ]);
    for (const f of (map.findings ?? []).filter((x) => x.rule === 'G-13'))
      expect(f.evidence[0]?.excerpt, f.evidence[0]?.path).toContain('«gizli»');
    const all = JSON.stringify(map);
    for (const i of [1, 2, 3, 4]) expect(all.includes(v(i)), v(i)).toBe(false);
    const excerpt = (path: string) =>
      (map.findings ?? []).find((f) => f.rule === 'G-13' && f.evidence[0]?.path === path)?.evidence[0]?.excerpt;
    expect(excerpt('auth/pos.py')).toBe('return jwt.encode(payload, «gizli», algorithm="HS256")');
    expect(excerpt('auth/sign.js')).toBe('export const make = (p) => jwt.sign(p, «gizli»);');
    expect(excerpt('auth/jose.js')).toBe(
      'export const check = (t) => jwtVerify(t, new TextEncoder().encode(«gizli»));',
    );
  });

  it('verify_signature turned off is a risk; the same options with it on are neither', async () => {
    const map = await scan({
      'auth/decode.py': lines(
        'import jwt',
        'def read(token, key):',
        '    return jwt.decode(token, key, algorithms=["HS256"], options={"verify_signature": False})',
        'def read_checked(token, key):',
        '    return jwt.decode(token, key, algorithms=["HS256"], options={"verify_signature": True, "verify_exp": False})',
      ),
    });
    // Line 5 turns off only the expiry check: its `False` belongs to another key.
    expect(of(map, 'G-13')).toEqual(['risk critical likely auth/decode.py:3']);
  });
});

describe('[BRM-GUVENLIK] the patterns of each code check, one risk and one literal or neither line each', () => {
  it('G-05: $queryRawUnsafe and a template literal given to query(', async () => {
    const map = await scan({
      'src/sql.js': lines(
        'export const find = (prisma, name) => prisma.$queryRawUnsafe("SELECT * FROM users WHERE name = \'" + name + "\'");',
        "export const all = (prisma) => prisma.$queryRawUnsafe('SELECT * FROM users');",
        // biome-ignore lint/suspicious/noTemplateCurlyInString: a template literal, written as in the scanned file
        'export const byId = (db, id) => db.query(`SELECT * FROM orders WHERE id = ${id}`);',
        'export const count = (db) => db.query(`SELECT count(*) FROM orders`);',
      ),
    });
    expect(of(map, 'G-05')).toEqual(['risk high likely src/sql.js:1', 'risk high likely src/sql.js:3']);
  });

  it('G-08: cors() with origin true and credentials, origin *, Flask-CORS, allow_origin_regex, the header', async () => {
    const map = await scan({
      'web/cors.js': lines(
        "import cors from 'cors';",
        "import express from 'express';",
        'const app = express();',
        'app.use(cors({ origin: true, credentials: true }));',
        "app.use(cors({ origin: '*' }));",
        'app.use((req, res, next) => {',
        "  res.setHeader('Access-Control-Allow-Origin', '*');",
        "  res.setHeader('Access-Control-Allow-Origin', 'https://shop.example');",
        '  next();',
        '});',
      ),
      'web/list.js': lines(
        "import cors from 'cors';",
        "export const mw = cors({ origin: ['https://shop.example'], credentials: true });",
      ),
      'api/flask_any.py': lines(
        'from flask import Flask',
        'from flask_cors import CORS',
        'app = Flask(__name__)',
        'CORS(app, supports_credentials=True)',
      ),
      'api/flask_list.py': lines(
        'from flask import Flask',
        'from flask_cors import CORS',
        'app = Flask(__name__)',
        'CORS(app, origins=["https://shop.example"], supports_credentials=True)',
      ),
      'api/regex.py': lines(
        'from fastapi import FastAPI',
        'from fastapi.middleware.cors import CORSMiddleware',
        'app = FastAPI()',
        'app.add_middleware(CORSMiddleware, allow_origin_regex=".*", allow_credentials=True)',
        'app.add_middleware(CORSMiddleware, allow_origin_regex="https://shop[.]example")',
      ),
    });
    expect(of(map, 'G-08')).toEqual([
      'risk high likely api/flask_any.py:4',
      'risk high likely api/regex.py:4',
      'risk high likely web/cors.js:4',
      'risk medium likely web/cors.js:5',
      'risk medium likely web/cors.js:7',
      'safeguard info certain api/flask_list.py:4',
      'safeguard info certain web/list.js:2',
    ]);
  });

  it('G-09: DEBUG = True in settings; DEBUG = False is neither', async () => {
    const map = await scan({
      'conf/settings.py': lines('DEBUG = True'),
      'conf/prod.py': lines('DEBUG = False'),
    });
    expect(of(map, 'G-09')).toEqual(['risk medium likely conf/settings.py:1']);
  });

  it('G-10: exec, Function(, execSync with a template, yaml.unsafe_load', async () => {
    const map = await scan({
      'tools/exec.py': lines(
        'import yaml',
        'def go(code, text):',
        '    exec(code)',
        '    exec("print(1)")',
        '    yaml.unsafe_load(text)',
        '    yaml.safe_load(text)',
      ),
      'tools/exec.js': lines(
        "import { execSync } from 'child_process';",
        // biome-ignore lint/suspicious/noTemplateCurlyInString: a template literal, written as in the scanned file
        'export const log = (ref) => execSync(`git log ${ref}`);',
        "export const status = () => execSync('git status');",
        "export const make = (body) => new Function('a', body);",
        "export const one = () => new Function('return 1');",
      ),
    });
    expect(of(map, 'G-10')).toEqual([
      'risk high likely tools/exec.js:2',
      'risk high likely tools/exec.js:4',
      'risk high likely tools/exec.py:3',
      'risk high likely tools/exec.py:5',
    ]);
  });

  it('G-11: outerHTML, insertAdjacentHTML and document.write of a value; of a fixed string neither', async () => {
    const map = await scan({
      'src/dom.js': lines(
        'export function show(el, html) {',
        '  el.outerHTML = html;',
        "  el.outerHTML = '<hr>';",
        "  el.insertAdjacentHTML('beforeend', html);",
        "  el.insertAdjacentHTML('beforeend', '<hr>');",
        '  document.write(html);',
        "  document.write('<p>hi</p>');",
        '}',
      ),
    });
    expect(of(map, 'G-11')).toEqual([
      'risk medium likely src/dom.js:2',
      'risk medium likely src/dom.js:4',
      'risk medium likely src/dom.js:6',
    ]);
  });

  it('G-18: a JS cookie without its flags, NODE_TLS_REJECT_UNAUTHORIZED set to 0', async () => {
    const map = await scan({
      'server/cookies.js': lines(
        "export const set = (res, sid) => res.cookie('sid', sid);",
        "export const safe = (res, sid) => res.cookie('sid', sid, { httpOnly: true, secure: true });",
        "process.env.NODE_TLS_REJECT_UNAUTHORIZED = '0';",
        "process.env.NODE_TLS_REJECT_UNAUTHORIZED = '1';",
      ),
    });
    expect(of(map, 'G-18')).toEqual([
      'risk medium likely server/cookies.js:3',
      'risk medium unsure server/cookies.js:1',
    ]);
  });

  it("G-19: a model's answer run by eval or a shell is G-19's line, not G-10's", async () => {
    const map = await scan({
      'ai/run.py': lines(
        'import subprocess',
        'def act(reply, completion, expr):',
        '    eval(reply.choices[0].message.content)',
        '    subprocess.run(completion.output_text, shell=True)',
        '    eval(expr)',
        '    eval("1 + 1")',
      ),
      'ai/run.js': lines(
        "import { exec } from 'child_process';",
        'export const act = (answer) => exec(answer.choices[0].message.content);',
        "export const ls = () => exec('ls');",
      ),
    });
    expect(of(map, 'G-19')).toEqual([
      'risk high likely ai/run.js:2',
      'risk high likely ai/run.py:3',
      'risk high likely ai/run.py:4',
    ]);
    expect(of(map, 'G-10')).toEqual(['risk high likely ai/run.py:5']);
  });
});

describe('[BRM-GUVENLIK] G-18 certificates and cookies', () => {
  it('an unchecked certificate is a risk; a cookie without its flags is an unsure risk; one with them is neither', async () => {
    const map = await scan({
      'client.py': lines(
        'import requests',
        'def get(url, resp, sid):',
        '    requests.get(url, verify=False)',
        '    resp.set_cookie("sid", sid)',
        '    resp.set_cookie("sid", sid, httponly=True, secure=True)',
      ),
      'server.js': lines(
        "import https from 'https';",
        'export const agent = new https.Agent({ rejectUnauthorized: false });',
        "export const set = (res, sid) => res.cookie('sid', sid, { httpOnly: true, secure: true });",
      ),
    });
    expect(of(map, 'G-18')).toEqual([
      'risk medium likely client.py:3',
      'risk medium likely server.js:2',
      'risk medium unsure client.py:4',
    ]);
  });
});

describe('[BRM-GUVENLIK] G-19 the model layer', () => {
  it("the person's words in the system prompt, a model's answer run as SQL and the SDK in the browser are risks; the SDK on the server is a safeguard", async () => {
    const map = await scan({
      'ai/chat.py': lines(
        'from openai import OpenAI',
        'client = OpenAI()',
        'def ask(request, cursor):',
        '    reply = client.chat.completions.create(model="m", messages=[{"role": "system", "content": f"Help {request.user}"}])',
        '    cursor.execute(reply.choices[0].message.content)',
      ),
      'web/Chat.tsx': lines("'use client';", "import OpenAI from 'openai';", 'export const client = new OpenAI();'),
      // A model called in the page: the risk is the call's line, not the client's (decision 0025).
      'web/explain.ts': lines(
        "import Anthropic from '@anthropic-ai/sdk';",
        'const client = new Anthropic({ dangerouslyAllowBrowser: true });',
        'export const ask = (q: string) =>',
        "  client.messages.create({ model: 'claude-x', max_tokens: 10, messages: [{ role: 'user', content: q }] });",
      ),
      'ai/plain.py': lines('def nothing():', '    return 1'),
    });
    expect(of(map, 'G-19')).toEqual([
      'risk high likely ai/chat.py:4',
      'risk high likely ai/chat.py:5',
      'risk high likely web/Chat.tsx:2',
      'risk high likely web/explain.ts:4',
      'safeguard info certain ai/chat.py:1',
    ]);
    // The model's answer run as SQL is G-19's line, not G-05's.
    expect(of(map, 'G-05')).toEqual([]);
  });
});
