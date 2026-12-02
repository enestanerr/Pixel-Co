// The engine's file server for a static site (docs/14 §1, decision 0030 item 10): its own listener on
// 127.0.0.1 at a free port, `GET` and `HEAD` only, the `Host` checked, no CORS header, no folder
// listing. Every route needs the token, here as a one-time key: the frame opens `/?<key name>=<key>`,
// the server writes a `HttpOnly; SameSite=Strict; Path=/` cookie and sends it to the root; a request
// without the cookie gets 401. A path that starts a part with a dot (`.env`, `.git`), one of the
// map's private paths, and anything whose real path leaves the root (a link, a junction) is 404. Only
// the Workshop may frame it (`frame-ancestors`), no other origin may read it (`Cross-Origin-Resource-
// Policy`), and a request another site's page started is refused unless it opens the frame itself.
import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { brand, type Clock, PREVIEW_PLAN_MS } from '@seyir/core';
import { foldsCase, inside, isExcluded } from '../map/paths.ts';
import { isPrivateFile } from '../map/roots.ts';
import { LOOPBACK } from './probe.ts';

/** The query parameter that carries the one-time key. */
export const FILE_KEY_PARAM = `${brand.cli}-key`;
/** The cookie's name; with the port, as cookies do not keep ports apart. */
export const fileCookieName = (port: number): string => `${brand.cli}-preview-${port}`;

const KEYS_MAX = 32;
const FILE_MAX = 200 * 1024 * 1024;

const TYPES: Readonly<Record<string, string>> = {
  '.html': 'text/html; charset=utf-8',
  '.htm': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.map': 'application/json; charset=utf-8',
  '.txt': 'text/plain; charset=utf-8',
  '.xml': 'application/xml; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.gif': 'image/gif',
  '.webp': 'image/webp',
  '.avif': 'image/avif',
  '.ico': 'image/x-icon',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
  '.ttf': 'font/ttf',
  '.otf': 'font/otf',
  '.wasm': 'application/wasm',
  '.mp4': 'video/mp4',
  '.webm': 'video/webm',
  '.mp3': 'audio/mpeg',
  '.wav': 'audio/wav',
  '.ogg': 'audio/ogg',
  '.pdf': 'application/pdf',
};

export const contentTypeOf = (file: string): string =>
  TYPES[path.extname(file).toLowerCase()] ?? 'application/octet-stream';

export interface FileServerOptions {
  root: string;
  /** The map's private paths under the root (root-relative, forward slashes). */
  excluded: readonly string[];
  clock: Clock;
  /** How long an unused key is good for (10 minutes). */
  keyTtlMs?: number;
  /** The Workshop's origins (`http://127.0.0.1:<engine port>`): the only pages that may frame the site. */
  frameAncestors?: readonly string[];
}

const ANCESTOR = /^http:\/\/(127\.0\.0\.1|localhost):\d{1,5}$/;

/** `frame-ancestors` of the Workshop's origins; `'none'` when none is given. */
export function frameAncestorsPolicy(origins: readonly string[] | undefined): string {
  const ok = (origins ?? []).filter((o) => ANCESTOR.test(o));
  return `frame-ancestors ${ok.length > 0 ? ok.join(' ') : "'none'"}`;
}

/**
 * Whether a browser's `Sec-Fetch-*` headers say another site's page started the request. Allowed: no
 * such header (not a browser), the site's own pages (`same-origin`), a navigation the person or the
 * headless browser made directly (`none`), and the Workshop opening the site in its frame (a
 * navigation into an `iframe`).
 */
export function crossSiteRefused(headers: http.IncomingHttpHeaders): boolean {
  const site = headers['sec-fetch-site'];
  if (site === undefined || site === 'same-origin' || site === 'none') return false;
  const dest = headers['sec-fetch-dest'];
  return !(headers['sec-fetch-mode'] === 'navigate' && (dest === 'iframe' || dest === 'frame'));
}

export interface FileServer {
  port: number;
  /** `http://127.0.0.1:<port>`. */
  origin: string;
  /** A new one-time key. */
  mintKey(): string;
  /** `<origin>/?<key name>=<new key>`: the first address for the headless browser, a new key each time. */
  keyed(): string;
  /** The frame's first address: the same one until its key is used or expires, so a re-read does not reload the frame. */
  frameSrc(): string;
  close(): Promise<void>;
}

const digest = (s: string): string => createHash('sha256').update(s, 'utf8').digest('hex');

/**
 * The root-relative path a request names, or undefined when it is not one the server may serve: a
 * part that is empty, `.` or `..`, starts with a dot or ends with a dot or a space (Windows drops
 * those); a `\`, `:` or NUL; a private path. A path ending in `/` names that folder's `index.html`.
 */
export function servedRel(pathname: string, excluded: readonly string[]): string | undefined {
  let decoded: string;
  try {
    decoded = decodeURIComponent(pathname);
  } catch {
    return undefined;
  }
  if (!decoded.startsWith('/') || /[\\:\0]/.test(decoded)) return undefined;
  let rel = decoded.slice(1);
  if (rel === '' || rel.endsWith('/')) rel += 'index.html';
  const parts = rel.split('/');
  if (parts.some((p) => p === '' || p.startsWith('.') || /[. ]$/.test(p))) return undefined;
  if (isPrivateFile(rel) || isExcluded(excluded, rel)) return undefined;
  return rel;
}

/** The real file of `rel` under the real root, when it is a regular file reached through no link. */
function realFile(realRoot: string, rel: string, fold: boolean): { file: string; size: number } | undefined {
  const abs = path.join(realRoot, ...rel.split('/'));
  try {
    const st = fs.lstatSync(abs);
    if (st.isSymbolicLink()) return undefined;
    const real = fs.realpathSync.native(abs);
    const same = fold ? real.toLowerCase() === abs.toLowerCase() : real === abs;
    if (!same || !inside(realRoot, real)) return undefined;
    if (st.isDirectory()) return realFile(realRoot, `${rel}/index.html`, fold);
    if (!st.isFile() || st.size > FILE_MAX) return undefined;
    return { file: real, size: st.size };
  } catch {
    return undefined;
  }
}

function cookieValue(header: string | undefined, name: string): string | undefined {
  for (const part of (header ?? '').split(';')) {
    const eq = part.indexOf('=');
    if (eq > 0 && part.slice(0, eq).trim() === name) return part.slice(eq + 1).trim();
  }
  return undefined;
}

function sameSecret(a: string | undefined, b: string): boolean {
  if (a === undefined) return false;
  const x = Buffer.from(digest(a));
  const y = Buffer.from(digest(b));
  return timingSafeEqual(x, y);
}

/** Opens the file server on 127.0.0.1 at a free port. */
export function startFileServer(opts: FileServerOptions): Promise<FileServer> {
  const ttl = opts.keyTtlMs ?? PREVIEW_PLAN_MS;
  const keys = new Map<string, number>();
  const session = randomBytes(32).toString('base64url');
  let port = 0;
  let realRoot: string;
  try {
    realRoot = fs.realpathSync.native(opts.root);
  } catch {
    return Promise.reject(new Error('root'));
  }
  const fold = foldsCase(realRoot);
  const ancestors = frameAncestorsPolicy(opts.frameAncestors);

  const takeKey = (key: string): boolean => {
    const now = opts.clock.now();
    for (const [k, at] of keys) if (at <= now) keys.delete(k);
    const d = digest(key);
    const at = keys.get(d);
    keys.delete(d);
    return at !== undefined && at > now;
  };

  const plain = (res: http.ServerResponse, status: number, extra: Record<string, string> = {}): void => {
    res.writeHead(status, { 'content-type': 'text/plain; charset=utf-8', ...extra });
    res.end(http.STATUS_CODES[status] ?? '');
  };

  /** Why a request is refused before anything is looked up: a foreign `Host`, a method, a strange target. */
  const refused = (req: http.IncomingMessage): { status: number; extra?: Record<string, string> } | undefined => {
    const host = req.headers.host;
    if (host !== `${LOOPBACK}:${port}` && host !== `localhost:${port}`) return { status: 403 };
    if (req.method !== 'GET' && req.method !== 'HEAD') return { status: 405, extra: { allow: 'GET, HEAD' } };
    if (crossSiteRefused(req.headers)) return { status: 403 };
    const raw = req.url ?? '';
    if (!raw.startsWith('/') || raw.startsWith('//')) return { status: 404 };
    return undefined;
  };

  const handle = (req: http.IncomingMessage, res: http.ServerResponse): void => {
    res.setHeader('x-content-type-options', 'nosniff');
    res.setHeader('referrer-policy', 'no-referrer');
    res.setHeader('cache-control', 'no-store');
    res.setHeader('cross-origin-resource-policy', 'same-origin');
    res.setHeader('content-security-policy', ancestors);
    const stop = refused(req);
    if (stop) {
      plain(res, stop.status, stop.extra);
      return;
    }
    const raw = req.url ?? '/';
    const q = raw.indexOf('?');
    const pathname = q < 0 ? raw : raw.slice(0, q);
    const key = q < 0 ? null : new URLSearchParams(raw.slice(q + 1)).get(FILE_KEY_PARAM);
    if (key !== null && key.length <= 128 && takeKey(key)) {
      res.writeHead(302, {
        location: '/',
        'set-cookie': `${fileCookieName(port)}=${session}; HttpOnly; SameSite=Strict; Path=/`,
      });
      res.end();
      return;
    }
    if (!sameSecret(cookieValue(req.headers.cookie, fileCookieName(port)), session)) {
      plain(res, 401);
      return;
    }
    const rel = servedRel(pathname, opts.excluded);
    const found = rel === undefined ? undefined : realFile(realRoot, rel, fold);
    if (!found) {
      plain(res, 404);
      return;
    }
    res.writeHead(200, { 'content-type': contentTypeOf(found.file), 'content-length': String(found.size) });
    if (req.method === 'HEAD') {
      res.end();
      return;
    }
    const stream = fs.createReadStream(found.file);
    stream.on('error', () => res.destroy());
    stream.pipe(res);
  };

  const server = http.createServer({ maxHeaderSize: 16 * 1024 }, (req, res) => {
    try {
      handle(req, res);
    } catch {
      if (!res.headersSent) plain(res, 500);
      else res.destroy();
    }
  });
  server.requestTimeout = 30_000;
  server.headersTimeout = 10_000;

  return new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, LOOPBACK, () => {
      server.off('error', reject);
      const address = server.address();
      port = typeof address === 'object' && address ? address.port : 0;
      const origin = `http://${LOOPBACK}:${port}`;
      const mintKey = (): string => {
        while (keys.size >= KEYS_MAX) {
          const oldest = keys.keys().next().value;
          if (oldest === undefined) break;
          keys.delete(oldest);
        }
        const key = randomBytes(24).toString('base64url');
        keys.set(digest(key), opts.clock.now() + ttl);
        return key;
      };
      let frameKey: string | undefined;
      const keyed = (key: string) => `${origin}/?${FILE_KEY_PARAM}=${key}`;
      resolve({
        port,
        origin,
        mintKey,
        keyed: () => keyed(mintKey()),
        frameSrc: () => {
          const at = frameKey === undefined ? undefined : keys.get(digest(frameKey));
          if (frameKey === undefined || at === undefined || at <= opts.clock.now()) frameKey = mintKey();
          return keyed(frameKey);
        },
        close: () =>
          new Promise<void>((done) => {
            server.closeAllConnections();
            server.close(() => done());
          }),
      });
    });
  });
}
