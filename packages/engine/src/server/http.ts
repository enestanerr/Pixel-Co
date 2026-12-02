// Request guards and the error body (docs/18 §1, docs/20 §3). Host and Origin are checked
// first on every request, then the token. No CORS header is ever sent.
import { isLang, type Lang, langFromLocale, t } from '@seyir/core';
import type { Context, MiddlewareHandler } from 'hono';
import type { z } from 'zod';
import { API_ERROR_STATUS, type ApiErrorCode } from '../errors.ts';
import { readBounded } from './body.ts';
import { bearerMatches } from './token.ts';

export function langOf(c: Context): Lang {
  const q = c.req.query('lang');
  if (q && isLang(q)) return q;
  return langFromLocale(c.req.header('accept-language')?.split(',')[0]?.trim());
}

/** `application/problem+json` with a fixed code and a title in the caller's language; no internals. */
export function problem(c: Context, code: ApiErrorCode, detail?: string): Response {
  const body = { code, title: t(langOf(c), `api.error.${code}` as const), ...(detail ? { detail } : {}) };
  return new Response(JSON.stringify(body), {
    status: API_ERROR_STATUS[code],
    headers: { 'content-type': 'application/problem+json; charset=utf-8' },
  });
}

export function isLocalHost(host: string | undefined, port: number): boolean {
  return host === `127.0.0.1:${port}` || host === `localhost:${port}`;
}

/** No Origin is fine (agents, CLI); a present one must be this server's own origin. */
export function isLocalOrigin(origin: string | undefined, port: number): boolean {
  return origin === undefined || origin === `http://127.0.0.1:${port}` || origin === `http://localhost:${port}`;
}

export function localOnly(port: () => number): MiddlewareHandler {
  return async (c, next) => {
    if (!isLocalHost(c.req.header('host'), port()) || !isLocalOrigin(c.req.header('origin'), port())) {
      return problem(c, 'forbidden-origin');
    }
    await next();
  };
}

/** Every route needs the token except those `isPublic` names (the workshop files, the code exchange). */
export function bearer(token: string, isPublic: (c: Context) => boolean = () => false): MiddlewareHandler {
  return async (c, next) => {
    if (!isPublic(c) && !bearerMatches(c.req.header('authorization'), token)) return problem(c, 'unauthorized');
    await next();
  };
}

/** Sent with every answer: no type sniffing, no referrer to anyone. */
export const securityHeaders: MiddlewareHandler = async (c, next) => {
  await next();
  c.header('x-content-type-options', 'nosniff');
  c.header('referrer-policy', 'no-referrer');
};

export function isJson(c: Context): boolean {
  const type = c.req.header('content-type')?.split(';')[0]?.trim().toLowerCase();
  return type === 'application/json';
}

/** A small JSON body for the writing routes: `413` past `maxBytes`, `422` when it is not JSON. */
export async function readJson(
  c: Context,
  maxBytes: number,
): Promise<{ ok: true; value: unknown } | { ok: false; response: Response }> {
  if (!isJson(c)) return { ok: false, response: problem(c, 'invalid-request', 'content-type') };
  const body = await readBounded(c.req.raw.body, { limit: maxBytes, tailBytes: 0, hardLimit: maxBytes });
  if (body.truncated || body.abandoned) return { ok: false, response: problem(c, 'too-large') };
  try {
    return { ok: true, value: JSON.parse(body.head) as unknown };
  } catch {
    return { ok: false, response: problem(c, 'invalid-request', 'body') };
  }
}

export type Parsed<T> = { ok: true; data: T } | { ok: false; response: Response };

/** A schema violation is `422` naming the fields or parameters at fault. */
function invalid(c: Context, error: z.ZodError): Response {
  const names = [...new Set(error.issues.map((i) => i.path.join('.')).filter((p) => p !== ''))];
  return problem(c, 'invalid-request', names.join(', ') || undefined);
}

/** Query strings through a shared schema. */
export function query<S extends z.ZodType>(c: Context, schema: S): Parsed<z.infer<S>> {
  const result = schema.safeParse(c.req.query());
  return result.success ? { ok: true, data: result.data } : { ok: false, response: invalid(c, result.error) };
}

/** A small JSON body through a shared schema: `413`, `422` for the type, the JSON or the shape. */
export async function body<S extends z.ZodType>(c: Context, schema: S, maxBytes: number): Promise<Parsed<z.infer<S>>> {
  const read = await readJson(c, maxBytes);
  if (!read.ok) return read;
  const result = schema.safeParse(read.value);
  return result.success ? { ok: true, data: result.data } : { ok: false, response: invalid(c, result.error) };
}
