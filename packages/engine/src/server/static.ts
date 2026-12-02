// The built workshop (docs/18 §7): `/`, `/favicon.svg` and `/assets/*`, without a token but
// behind the Host check, with the content security policy. Only regular files inside the
// web root are served; anything that leaves it, by `..`, an encoded slash or a link, is 404.
import { readFileSync, realpathSync, statSync } from 'node:fs';
import path from 'node:path';
import type { Context } from 'hono';
import { problem } from './http.ts';

/** docs/18 §7, plus `frame-ancestors 'none'`: no other page may frame the workshop. */
export const CSP =
  "default-src 'self'; frame-src http://127.0.0.1:* http://localhost:*; connect-src 'self' ws://127.0.0.1:*; " +
  "img-src 'self' data: blob:; object-src 'none'; base-uri 'none'; frame-ancestors 'none'";

const TYPES: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.webp': 'image/webp',
  '.ico': 'image/x-icon',
  '.woff2': 'font/woff2',
  '.ttf': 'font/ttf',
  '.json': 'application/json; charset=utf-8',
  '.txt': 'text/plain; charset=utf-8',
};

const MAX_FILE = 20 * 1024 * 1024;

/** True for the paths served without a token. */
export function isStaticPath(pathname: string): boolean {
  return (
    pathname === '/' || pathname === '/index.html' || pathname === '/favicon.svg' || pathname.startsWith('/assets/')
  );
}

/** The file under `root` that `pathname` names, or undefined when it would leave the root. */
export function resolveStatic(root: string, pathname: string): string | undefined {
  let rel: string;
  try {
    rel = decodeURIComponent(pathname === '/' ? 'index.html' : pathname.slice(1));
  } catch {
    return undefined;
  }
  if (rel.includes('\0') || rel.includes('\\') || rel.includes(':')) return undefined;
  if (rel.split('/').some((seg) => seg === '' || seg === '.' || seg === '..')) return undefined;
  if (!(rel === 'index.html' || rel === 'favicon.svg' || rel.startsWith('assets/'))) return undefined;
  let base: string;
  let file: string;
  try {
    base = realpathSync(root);
    file = realpathSync(path.join(base, rel));
  } catch {
    return undefined;
  }
  return file.startsWith(base + path.sep) ? file : undefined;
}

export function serveStatic(c: Context, root: string | undefined): Response {
  if (!root) return problem(c, 'unavailable', 'workshop');
  const pathname = new URL(c.req.url).pathname;
  const file = resolveStatic(root, pathname);
  const type = file ? TYPES[path.extname(file).toLowerCase()] : undefined;
  if (!file || !type) return problem(c, 'not-found');
  let body: Buffer;
  try {
    const st = statSync(file);
    if (!st.isFile() || st.size > MAX_FILE) return problem(c, 'not-found');
    body = readFileSync(file);
  } catch {
    return problem(c, 'not-found');
  }
  const hashed = pathname.startsWith('/assets/');
  return new Response(c.req.method === 'HEAD' ? null : new Uint8Array(body), {
    status: 200,
    headers: {
      'content-type': type,
      'content-length': String(body.byteLength),
      'content-security-policy': CSP,
      'cache-control': hashed ? 'public, max-age=31536000, immutable' : 'no-cache',
      // A window the framed app opens to the workshop's address gets a browsing context of its own:
      // it cannot reach the signed-in workshop through `window.opener`, nor the workshop it.
      ...(type.startsWith('text/html') ? { 'cross-origin-opener-policy': 'same-origin' } : {}),
    },
  });
}
