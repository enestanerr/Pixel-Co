// D-19 · The caller-check trace (docs/11 §3.2, decision 0025). Each endpoint detector notes, while it
// reads a file, the places that may check who calls: a dependency, a decorator, a guard, a middleware
// on the route or on a router above it, a session read in the handler. `finalize` follows the same
// chains the prefixes come from and gives each endpoint `auth`: `yes` with the line of the check,
// `no` when the whole chain was followed and nothing on it can be a check, `unsure` otherwise. Names
// are read as words (`requireAuth` is `require` and `auth`), position by position, never with a
// regular expression over the scanned text.
import type { Evidence } from '@seyir/core';

export type AuthState = 'yes' | 'no' | 'unsure';

/** A place on the way to an endpoint: a check of the caller, or a middleware that may be one. */
export interface Mark {
  line: number;
  excerpt: string;
}

/** What a name stands for on the way to a handler. */
export type MarkKind = 'auth' | 'safe' | 'unknown';

/** Names longer than this are not looked at as words. */
const MAX_NAME = 120;

/** `requireAuth`, `require_auth`, `passport.authenticate`, `JWTAuth` → their words, in lower case. */
export function wordsOf(name: string): string[] {
  const s = name.length > MAX_NAME ? name.slice(0, MAX_NAME) : name;
  const out: string[] = [];
  let cur = '';
  const isUpper = (c: number) => c >= 65 && c <= 90;
  const isLower = (c: number) => c >= 97 && c <= 122;
  const isDigit = (c: number) => c >= 48 && c <= 57;
  for (let i = 0; i < s.length; i++) {
    const c = s.charCodeAt(i);
    if (!isUpper(c) && !isLower(c) && !isDigit(c)) {
      if (cur !== '') out.push(cur.toLowerCase());
      cur = '';
      continue;
    }
    const prev = i > 0 ? s.charCodeAt(i - 1) : 0;
    const next = i + 1 < s.length ? s.charCodeAt(i + 1) : 0;
    // `fooBar` splits before `B`; `JWTAuth` splits before `A`, the last capital of a run.
    if (cur !== '' && isUpper(c) && (isLower(prev) || isDigit(prev) || (isUpper(prev) && isLower(next)))) {
      out.push(cur.toLowerCase());
      cur = '';
    }
    cur += s[i];
  }
  if (cur !== '') out.push(cur.toLowerCase());
  return out;
}

const VERBS = new Set([
  'verify',
  'validate',
  'check',
  'require',
  'requires',
  'required',
  'ensure',
  'is',
  'has',
  'must',
  'assert',
  'enforce',
  'restrict',
  'only',
]);

const OBJECTS = new Set([
  'token',
  'tokens',
  'jwt',
  'session',
  'user',
  'users',
  'login',
  'logged',
  'loggedin',
  'signed',
  'signedin',
  'admin',
  'admins',
  'role',
  'roles',
  'permission',
  'permissions',
  'perm',
  'perms',
  'scope',
  'scopes',
  'key',
  'apikey',
  'signature',
  'access',
  'owner',
  'staff',
  'member',
  'superuser',
  'authenticated',
  'authorized',
]);

/** `auth`, `authenticate`, `authorization`, but not `author`. */
const isAuthWord = (w: string): boolean =>
  w.startsWith('auth') && !(w.startsWith('author') && !w.startsWith('authoriz') && !w.startsWith('authoris'));

/** Words that alone say "this checks the caller". */
function authWords(words: readonly string[]): boolean {
  if (words.some((w) => isAuthWord(w) || w.startsWith('protect') || w.startsWith('jwt') || w.startsWith('oauth')))
    return true;
  if (words.some((w) => w === 'bearer' || w === 'clerk' || w === 'guard' || w === 'guards')) return true;
  const verb = words.some((w) => VERBS.has(w));
  return verb && words.some((w) => OBJECTS.has(w));
}

/**
 * Middleware known to check nobody (decision 0025), with the framework built-ins that only parse,
 * compress, log, serve files or set headers; each as its words joined, the word `middleware` left out.
 */
const SAFE = new Set([
  'cors',
  'json',
  'urlencoded',
  'helmet',
  'morgan',
  'compression',
  'compress',
  'gzip',
  'cookieparser',
  'static',
  'servestatic',
  'bodyparser',
  'raw',
  'text',
  'favicon',
  'session',
  'logger',
  'prettyjson',
  'secureheaders',
  'etag',
  'timing',
  'requestid',
  'poweredby',
  'trustedhost',
  'httpsredirect',
]);
const SAFE_FULL = new Set(['passport.initialize', 'passport.session']);
const FILLER = new Set(['middleware', 'middlewares', 'mw']);

/** A middleware or hook by its dotted name: a check of the caller, one known to check nobody, or unknown. */
export function middlewareKind(name: string): MarkKind {
  if (name === '') return 'unknown';
  if (authWords(wordsOf(name))) return 'auth';
  const full = name.toLowerCase();
  if (SAFE_FULL.has(full)) return 'safe';
  const last = name.slice(name.lastIndexOf('.') + 1);
  const joined = wordsOf(last)
    .filter((w) => !FILLER.has(w))
    .join('');
  return SAFE.has(joined) ? 'safe' : 'unknown';
}

/** Words of a name that serves routes rather than runs before them: `authRouter`, `auth_routes`, `authApp`. */
const ROUTER_WORDS = new Set([
  'router',
  'routers',
  'route',
  'routes',
  'routing',
  'app',
  'api',
  'controller',
  'controllers',
  'endpoints',
  'urls',
  'views',
  'blueprint',
]);

/**
 * Whether a value given to `use(…)` is named as a router. When the map cannot follow such a value to
 * a router, an auth word in its name (`app.use('/api', authRouter)`) says what it serves (sign-in),
 * not that it checks everything under the prefix: `finalize` counts it as unknown.
 */
export const routerLike = (name: string): boolean =>
  wordsOf(name.slice(name.lastIndexOf('.') + 1)).some((w) => ROUTER_WORDS.has(w));

/** A Flask, Django or other decorator on a view: `@login_required`, `@jwt_required()`, `@auth.login_required`. */
export function decoratorIsAuth(name: string): boolean {
  const last = name.slice(name.lastIndexOf('.') + 1);
  return last.endsWith('_required') || last.endsWith('Required') || authWords(wordsOf(name));
}

/** FastAPI: a `Depends(…)` whose name holds `user`, `auth`, `token`, `current`, `require` or `verify` (docs/11 §3.2). */
export function dependencyIsAuth(name: string): boolean {
  return wordsOf(name).some(
    (w) =>
      w === 'user' ||
      w === 'users' ||
      w === 'current' ||
      w === 'bearer' ||
      w === 'apikey' ||
      isAuthWord(w) ||
      w.startsWith('token') ||
      w.startsWith('require') ||
      w.startsWith('verify') ||
      w.startsWith('oauth'),
  );
}

/** Words an inline middleware's body holds when it reads the caller's credentials. */
const INLINE_AUTH = ['authorization', 'jwtverify', 'jwt.verify', 'verifytoken', 'getsession', 'isauthenticated'];

/** An inline middleware: a check of the caller when its first lines read credentials, else unknown. */
export function inlineKind(body: string): MarkKind {
  const head = (body.length > 4096 ? body.slice(0, 4096) : body).toLowerCase();
  return INLINE_AUTH.some((w) => head.includes(w)) ? 'auth' : 'unknown';
}

// --- Endpoints expected to answer anyone ---------------------------------------------------------

/** Parts that open an endpoint for reading only: what it serves is the same for anyone. */
const READ_OPEN = new Set(['docs', 'redoc', 'openapi.json', 'health', 'healthz', 'static', 'favicon.ico']);
/** Parts that open an endpoint of any method, when the part is the route's last static one. */
const LAST_OPEN = new Set(['login', 'signin', 'register', 'signup', 'token']);
const READ_METHODS = new Set(['GET', 'HEAD', 'OPTIONS']);

/** A path parameter, not a static part: `{id}`, `:id`, `[id]`, `[...slug]`, `<int:id>`, `*`, `(?P<pk>…)`, `$id`. */
const isParam = (part: string): boolean => part !== '' && '{:[<*($'.includes(part.charAt(0));

/** `*` stands for any characters; the rest matches as written, ignoring case. Linear in its inputs. */
export function globMatch(pattern: string, text: string): boolean {
  const p = pattern.toLowerCase();
  const t = text.toLowerCase();
  const parts = p.split('*');
  if (parts.length === 1) return p === t;
  const first = parts[0] ?? '';
  const last = parts[parts.length - 1] ?? '';
  if (!t.startsWith(first) || t.length < first.length + last.length || !t.endsWith(last)) return false;
  let at = first.length;
  const end = t.length - last.length;
  for (let i = 1; i < parts.length - 1; i++) {
    const piece = parts[i] ?? '';
    if (piece === '') continue;
    const found = t.indexOf(piece, at);
    if (found < 0 || found + piece.length > end) return false;
    at = found + piece.length;
  }
  return true;
}

/** Most patterns of `openEndpoints` looked at, and their length. */
const MAX_PATTERNS = 200;
const MAX_PATTERN = 256;

/**
 * Whether an endpoint is expected to answer without a check (decisions 0025 and 0026), by its method
 * and its path:
 * - a part `docs`, `redoc`, `openapi.json`, `health`, `healthz`, `static` or `favicon.ico`, for a
 *   reading method (`GET`, `HEAD`, `OPTIONS`) only: `DELETE /api/docs/{id}` and `POST /static/upload` write;
 * - `login`, `signin`, `register`, `signup` or `token` as the last static part of the route: the last
 *   part before its first path parameter, which is no static part (`{id}`, `:id`, `[id]`), any method.
 *   `POST /auth/login/{provider}` signs in; `POST /users/{id}/token` and `/auth/login/history` do not;
 * - a part that starts with `webhook`, any method;
 * - or the full path matches one of the engine's `openEndpoints` patterns, any method.
 * The parts are looked for in `route`, the path without a base the whole site sits under, when the
 * framework has one (decision 0026); the patterns match the full path.
 */
export function expectedOpen(
  method: string,
  path: string,
  extra: readonly string[] | undefined,
  route = path,
): boolean {
  const clipped = path.length > 1024 ? path.slice(0, 1024) : path;
  const own = route.length > 1024 ? route.slice(0, 1024) : route;
  const parts = own.split('/', 256).map((p) => p.toLowerCase());
  const reading = READ_METHODS.has(method.toUpperCase());
  // The static head of the route ends at its first parameter; its last part is the one a sign-in names.
  let last = -1;
  for (let i = 0; i < parts.length; i++) {
    const part = parts[i] ?? '';
    if (isParam(part)) break;
    if (part !== '') last = i;
  }
  for (let i = 0; i < parts.length; i++) {
    const part = parts[i] ?? '';
    if (part.startsWith('webhook')) return true;
    if (reading && READ_OPEN.has(part)) return true;
    if (i === last && LAST_OPEN.has(part)) return true;
  }
  for (const p of (extra ?? []).slice(0, MAX_PATTERNS)) {
    if (typeof p === 'string' && p.length <= MAX_PATTERN && globMatch(p, clipped)) return true;
  }
  return false;
}

// --- The verdict ---------------------------------------------------------------------------------

/** One thing on the way to an endpoint that may apply to it. */
export interface Hit {
  kind: 'auth' | 'unknown' | 'maybe';
  ev: Evidence;
  /** The paths it covers: this prefix and below (the endpoint's full path); absent for every path. */
  scope?: string;
}

/** A path prefix a middleware is registered under, made absolute; `maybe` when it cannot be compared. */
export function scopeOf(parent: string, path: string | undefined): { scope?: string; maybe: boolean } {
  if (path === undefined) return { maybe: false };
  let p = path;
  if (p.endsWith('/*')) p = p.slice(0, -2);
  else if (p.endsWith('*')) p = p.slice(0, -1);
  if (p.includes('*') || p.includes(':') || p.includes('(') || p.includes('{') || p.includes('['))
    return { maybe: true };
  const head = parent.endsWith('/') ? parent.slice(0, -1) : parent;
  const tail = p.startsWith('/') ? p : `/${p}`;
  const full = `${head}${tail === '/' ? '' : tail}`;
  return full === '' ? { maybe: false } : { scope: full, maybe: false };
}

const covers = (scope: string | undefined, path: string): boolean =>
  scope === undefined || scope === '' || scope === '/' || path === scope || path.startsWith(`${scope}/`);

export interface Verdict {
  auth: AuthState;
  evidence?: Evidence;
}

/**
 * The answer for one endpoint from what applies to it, nearest first: a check of the caller gives
 * `yes`; else an unresolved chain, an unknown middleware or one whose path cannot be compared gives
 * `unsure`; else `no`.
 */
export function verdictOf(hits: readonly Hit[], path: string, whole: boolean): Verdict {
  let unsure = !whole;
  for (const h of hits) {
    if (!covers(h.scope, path)) continue;
    if (h.kind === 'auth') return { auth: 'yes', evidence: h.ev };
    unsure = true;
  }
  return { auth: unsure ? 'unsure' : 'no' };
}

/** A mark as a hit in file `path`. */
export const hitOf = (kind: Hit['kind'], path: string, m: Mark, scope?: string): Hit => ({
  kind,
  ev: { path, line: m.line, excerpt: m.excerpt },
  ...(scope !== undefined ? { scope } : {}),
});
