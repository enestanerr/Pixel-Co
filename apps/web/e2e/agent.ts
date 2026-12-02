// The agent's side for the browser tests (A8): the real MCP client library on the engine's MCP
// route, with the token the page signed in with (the engine has one token for every route), and
// the engine's API called as the page calls it. No agent program runs.
import { Client, StreamableHTTPClientTransport } from '@modelcontextprotocol/client';
import type { Page } from '@playwright/test';
import type { Engine } from './engine.ts';

/** The token the page received at sign-in. */
export async function pageToken(page: Page): Promise<string> {
  const token = await page.evaluate(() => sessionStorage.getItem('token'));
  if (!token) throw new Error('the page holds no token');
  return token;
}

/** The project the page shows, from its address (`#/p/<id>/…`). */
export function shownProject(page: Page): string {
  const id = new URL(page.url()).hash.split('/')[2];
  if (!id) throw new Error(`no project in ${page.url()}`);
  return decodeURIComponent(id);
}

/** An MCP client connected as the agent connects at level 2. */
export async function agentClient(engine: Engine, token: string): Promise<Client> {
  const client = new Client({ name: 'e2e-agent', version: '0.0.0' });
  await client.connect(
    new StreamableHTTPClientTransport(new URL(`${engine.url}/mcp`), {
      requestInit: { headers: { Authorization: `Bearer ${token}` } },
    }),
  );
  return client;
}

export interface Asked {
  project: string;
  questionId: string;
  state: 'answered' | 'waiting' | 'expired';
  answer?: string;
}

/**
 * `ask_user` as the agent calls it, with the folder it works in (`project` is required: decision 0028):
 * resolves when the person answered, or when one call's wait ends.
 */
export async function askUser(
  client: Client,
  args: { project: string; question: string; options?: string[] },
): Promise<Asked> {
  const res = (await client.callTool({ name: 'ask_user', arguments: args })) as {
    isError?: boolean;
    structuredContent?: unknown;
  };
  if (res.isError) throw new Error(`ask_user failed: ${JSON.stringify(res)}`);
  return res.structuredContent as Asked;
}

/** One request to the engine's API with the page's token. */
export async function callApi(
  engine: Engine,
  token: string,
  method: 'GET' | 'POST',
  route: string,
  body?: unknown,
): Promise<{ status: number; json: unknown }> {
  const res = await fetch(`${engine.url}/api/v1${route}`, {
    method,
    headers: {
      authorization: `Bearer ${token}`,
      ...(body === undefined ? {} : { 'content-type': 'application/json' }),
    },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
  const text = await res.text();
  return { status: res.status, json: text === '' ? undefined : (JSON.parse(text) as unknown) };
}
