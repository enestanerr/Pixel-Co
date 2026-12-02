// Talking to the engine (docs/18 §1). Every request carries the token this tab received at sign-in
// (kept in sessionStorage, never in the address); every answer is checked against the shared
// schema from core, so a changed engine shows as an error, not as wrong numbers.
import { Problem } from '@seyir/core';

const TOKEN_KEY = 'token';

export function readToken(): string | undefined {
  try {
    return sessionStorage.getItem(TOKEN_KEY) ?? undefined;
  } catch {
    return undefined;
  }
}

export function keepToken(token: string): void {
  try {
    sessionStorage.setItem(TOKEN_KEY, token);
  } catch {
    // Storage off: the token lives as long as the page.
  }
  memoryToken = token;
}

let memoryToken: string | undefined;
const token = () => memoryToken ?? readToken();

const signedOut = new Set<() => void>();

/** Drops the token after the engine refused it (a new engine run has a new token). */
export function forgetToken(): void {
  try {
    sessionStorage.removeItem(TOKEN_KEY);
  } catch {
    // Storage off.
  }
  memoryToken = undefined;
  for (const l of signedOut) l();
}

/** Called when the token was refused and dropped. */
export function onSignedOut(listener: () => void): () => void {
  signedOut.add(listener);
  return () => {
    signedOut.delete(listener);
  };
}

export class ApiError extends Error {
  readonly status: number;
  readonly code: string | undefined;
  readonly detail: string | undefined;
  constructor(status: number, code?: string, detail?: string) {
    super(code ?? `status ${status}`);
    this.status = status;
    this.code = code;
    this.detail = detail;
  }
}

interface Schema<T> {
  parse(value: unknown): T;
}

/**
 * For a write whose answer the page does not read: it reads the state again afterwards, so any
 * body (or none) is taken.
 */
export const anyBody: Schema<unknown> = { parse: (value) => value };

export interface RequestOptions {
  method?: 'GET' | 'POST' | 'PATCH' | 'PUT';
  body?: unknown;
  query?: Record<string, string | number | undefined>;
  /** Sign-in goes without the token. */
  anonymous?: boolean;
}

export async function request<T>(path: string, schema: Schema<T>, opts: RequestOptions = {}): Promise<T> {
  const params = new URLSearchParams();
  for (const [k, v] of Object.entries(opts.query ?? {})) if (v !== undefined) params.set(k, String(v));
  const url = params.size > 0 ? `${path}?${params}` : path;
  const headers: Record<string, string> = {};
  const auth = opts.anonymous ? undefined : token();
  if (auth) headers.authorization = `Bearer ${auth}`;
  if (opts.body !== undefined) headers['content-type'] = 'application/json';
  const res = await fetch(url, {
    method: opts.method ?? 'GET',
    headers,
    ...(opts.body === undefined ? {} : { body: JSON.stringify(opts.body) }),
    credentials: 'omit',
    cache: 'no-store',
  });
  const body: unknown = await res.json().catch(() => undefined);
  if (!res.ok) {
    if (res.status === 401 && !opts.anonymous) forgetToken();
    const p = Problem.safeParse(body);
    throw new ApiError(res.status, p.success ? p.data.code : undefined, p.success ? p.data.detail : undefined);
  }
  return schema.parse(body);
}

/**
 * A file the engine serves behind the token (a screenshot): fetched with the token in the header,
 * never in an address, and handed over as a blob of the type it must have.
 */
export async function requestBlob(path: string, type: string, query: RequestOptions['query'] = {}): Promise<Blob> {
  const params = new URLSearchParams();
  for (const [k, v] of Object.entries(query)) if (v !== undefined) params.set(k, String(v));
  const url = params.size > 0 ? `${path}?${params}` : path;
  const auth = token();
  const res = await fetch(url, {
    headers: auth ? { authorization: `Bearer ${auth}` } : {},
    credentials: 'omit',
    cache: 'no-store',
  });
  if (!res.ok) {
    if (res.status === 401) forgetToken();
    throw new ApiError(res.status);
  }
  const blob = await res.blob();
  if (blob.type.split(';')[0]?.trim().toLowerCase() !== type) throw new ApiError(res.status, 'wrong-type');
  return blob;
}

/**
 * A file the engine makes on request (a report): asked with a JSON body and the token in the header,
 * never in an address; handed over as a blob of the type it must have, with the name the engine
 * suggests. A refusal comes as the engine's problem, like any other request.
 */
export async function requestDownload(
  path: string,
  body: unknown,
  type: string,
): Promise<{ blob: Blob; disposition: string | null }> {
  const auth = token();
  const res = await fetch(path, {
    method: 'POST',
    headers: { 'content-type': 'application/json', ...(auth ? { authorization: `Bearer ${auth}` } : {}) },
    body: JSON.stringify(body),
    credentials: 'omit',
    cache: 'no-store',
  });
  if (!res.ok) {
    if (res.status === 401) forgetToken();
    const p = Problem.safeParse(await res.json().catch(() => undefined));
    throw new ApiError(res.status, p.success ? p.data.code : undefined, p.success ? p.data.detail : undefined);
  }
  const blob = await res.blob();
  if (blob.type.split(';')[0]?.trim().toLowerCase() !== type) throw new ApiError(res.status, 'wrong-type');
  return { blob, disposition: res.headers.get('content-disposition') };
}
