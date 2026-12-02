// Browser sign-in (docs/18 §1, docs/20 §4): the CLI asks the engine for a one-time code with
// the token and opens `/#/auth?t=<code>`; the workshop trades the code for the token once.
// The code lives in the address fragment, which the browser never sends to a server.
import { type AuthCode, AuthExchange, type AuthToken } from '@seyir/core';
import type { Hono } from 'hono';
import type { CodeBook } from './codes.ts';
import { problem, readJson } from './http.ts';

export const CODE_PATH = '/api/v1/auth/code';
export const EXCHANGE_PATH = '/api/v1/auth/exchange';

export interface AuthDeps {
  token: string;
  codes: CodeBook<'browser'>;
}

export function mountAuth(app: Hono, deps: AuthDeps): void {
  app.post(CODE_PATH, (c) => {
    const body: AuthCode = deps.codes.issue('browser');
    return c.json(body);
  });

  app.post(EXCHANGE_PATH, async (c) => {
    const read = await readJson(c, 1024);
    if (!read.ok) return read.response;
    const parsed = AuthExchange.safeParse(read.value);
    if (!parsed.success) return problem(c, 'invalid-request', 'code');
    if (deps.codes.take(parsed.data.code) === undefined) return problem(c, 'unauthorized');
    const body: AuthToken = { token: deps.token };
    return c.json(body);
  });
}
