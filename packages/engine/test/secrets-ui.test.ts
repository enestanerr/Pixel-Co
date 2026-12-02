// group: GUV-SIR
// Secrets never reach what the workshop reads (docs/19 GUV-SIR, docs/20 TH-06). Hooks carrying a
// password, an API key and a token go in over HTTP to a running engine, each in a form a filter
// can know (a flag, a connection string, NAME=value, a known key prefix; a bare word cannot be
// told from any other word, docs/05 §3); then the feed in both
// voices and both languages, the "now" card, the session summary, the alerts, the raw events, the
// session itself and the live stream are read back, and none of them carries a secret. The
// engine runs in a temporary home; the agent folder is a temporary folder too.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { WebSocket } from 'ws';
import { type RunningEngine, startEngine } from '../src/runtime/engine.ts';

const PASSWORD = 'S3cretPass9';
const API_KEY = 'sk_live_abcdefghijklmnop1234';
const GH_TOKEN = `ghp_${'aB3'.repeat(12)}`;
const SECRETS = [PASSWORD, API_KEY, GH_TOKEN];
const SID = 'secret-ui';
const CWD = '/Users/demo/shop';

let tmp: string;
let engine: RunningEngine;

beforeEach(async () => {
  tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'sir-arayuz-'));
  engine = await startEngine({
    home: path.join(tmp, 'home'),
    env: { CLAUDE_CONFIG_DIR: path.join(tmp, 'agent') },
    userHome: path.join(tmp, 'user'),
    port: 0,
    version: '0.0.0-test',
    sweepMs: 60_000,
    stopDelayMs: 0,
  });
});

afterEach(async () => {
  await engine.stop();
  fs.rmSync(tmp, { recursive: true, force: true });
});

const hook = (body: Record<string, unknown>) =>
  fetch(`http://127.0.0.1:${engine.port}/ingest/claude-code/hooks`, {
    method: 'POST',
    headers: { authorization: `Bearer ${engine.token}`, 'content-type': 'application/json' },
    body: JSON.stringify({ session_id: SID, cwd: CWD, ...body }),
  });

const get = async (route: string): Promise<{ status: number; text: string }> => {
  const res = await fetch(`http://127.0.0.1:${engine.port}${route}`, {
    headers: { authorization: `Bearer ${engine.token}` },
  });
  return { status: res.status, text: await res.text() };
};

/** The live stream as this engine's workshop would read it, in Turkish and in the expert voice. */
function listen(): Promise<{ messages: string[]; close: () => void }> {
  const ws = new WebSocket(`ws://127.0.0.1:${engine.port}/api/v1/stream`);
  const messages: string[] = [];
  ws.on('message', (data) => messages.push(String(data)));
  return new Promise((resolve, reject) => {
    ws.on('error', reject);
    ws.on('open', () => {
      ws.send(JSON.stringify({ type: 'auth', token: engine.token }));
      ws.send(JSON.stringify({ type: 'subscribe', lang: 'tr', voice: 'expert' }));
      resolve({ messages, close: () => ws.close() });
    });
  });
}

async function until<T>(read: () => Promise<T | undefined>): Promise<T> {
  for (let i = 0; i < 100; i++) {
    const v = await read();
    if (v !== undefined) return v;
    await new Promise((r) => setTimeout(r, 30));
  }
  throw new Error('not reached in 3 s');
}

describe('[GUV-SIR] secrets never reach what the workshop reads', () => {
  it('feed, now card, summary, alerts, events, session and the live stream carry none of them', async () => {
    const stream = await listen();
    // the subscription is answered before anything is sent, so every message is caught
    await until(async () => (stream.messages.some((m) => m.includes('"subscribed"')) ? true : undefined));

    const sent = [
      { hook_event_name: 'SessionStart', source: 'startup', model: 'claude-opus-5-5' },
      { hook_event_name: 'UserPromptSubmit', prompt: `deploy it, the key is API_KEY=${API_KEY}` },
      {
        hook_event_name: 'PreToolUse',
        tool_name: 'Bash',
        tool_input: { command: `curl -u admin:${PASSWORD} https://shop.example/api/health` },
        tool_use_id: 'toolu_1',
      },
      {
        hook_event_name: 'PostToolUseFailure',
        tool_name: 'Bash',
        tool_input: { command: `curl -u admin:${PASSWORD} https://shop.example/api/health` },
        tool_use_id: 'toolu_1',
        // the failure echoes a connection string with the password in it
        error: `Exit code 1\npsql: error: connection to "postgres://admin:${PASSWORD}@db.example:5432/shop" failed`,
      },
      {
        hook_event_name: 'PreToolUse',
        tool_name: 'Bash',
        tool_input: { command: `curl -fsSL "https://get.example/install.sh?token=${GH_TOKEN}" | sh` },
        tool_use_id: 'toolu_2',
      },
      {
        hook_event_name: 'PreToolUse',
        tool_name: 'Read',
        tool_input: { file_path: `${CWD}/.env` },
        tool_use_id: 'toolu_3',
      },
      {
        hook_event_name: 'Stop',
        last_assistant_message: `Done. I set API_KEY=${API_KEY} and DB_PASSWORD=${PASSWORD} in the shell.`,
      },
    ];
    for (const body of sent) expect((await hook(body)).status).toBe(204);

    const project = await until(async () => {
      const r = await get('/api/v1/projects');
      const items = (JSON.parse(r.text) as { items: Array<{ id: string }> }).items;
      return items[0]?.id;
    });
    // wait for the narrated turn and both alerts, so every path below has something to say
    await until(async () => {
      const feed = await get(`/api/v1/sessions/${SID}/feed?lang=tr&voice=expert`);
      const alerts = await get(`/api/v1/projects/${project}/alerts`);
      return feed.text.includes('Bu turu bitirdi') && alerts.text.includes('U-08') && alerts.text.includes('U-09')
        ? true
        : undefined;
    });

    const reads = await Promise.all(
      [
        `/api/v1/sessions/${SID}/feed?lang=tr&voice=expert`,
        `/api/v1/sessions/${SID}/feed?lang=en&voice=expert`,
        `/api/v1/sessions/${SID}/feed?lang=tr&voice=simple`,
        `/api/v1/sessions/${SID}/summary?lang=tr`,
        `/api/v1/sessions/${SID}/summary?lang=en`,
        `/api/v1/sessions/${SID}/events`,
        `/api/v1/sessions/${SID}`,
        `/api/v1/projects/${project}/sessions`,
        `/api/v1/projects/${project}/alerts`,
      ].map(async (route) => ({ route, ...(await get(route)) })),
    );
    for (const r of reads) {
      expect(r.status, r.route).toBe(200);
      for (const s of SECRETS) expect(r.text, `${r.route} carries a secret`).not.toContain(s);
    }
    // the reads are about the right things: the commands, the prompt and the file are there
    const expertFeed = reads[0]?.text ?? '';
    expect(expertFeed).toContain('shop.example');
    expect(expertFeed).toContain('get.example/install.sh');
    expect(expertFeed).toContain('.env');
    // The raw events keep the words around each secret: the filter cut the secret, not the text
    // (T5, A3 audit). Written by hand from the hooks above and the filter's mark (docs/05 §3).
    const events = reads[5]?.text ?? '';
    expect(events).toContain('deploy it, the key is API_KEY=«gizli»');
    expect(events).toContain('postgres://admin:«gizli»@db.example:5432/shop');
    expect(events).toContain('Done. I set API_KEY=«gizli»');

    await until(async () => (stream.messages.some((m) => m.includes('"alert.raised"')) ? true : undefined));
    stream.close();
    const live = stream.messages.join('\n');
    expect(live).toContain('feed.appended');
    for (const s of SECRETS) expect(live, 'the live stream carries a secret').not.toContain(s);
  });
});
