// group: ENT-BAGDASTIRICI, GUV-YEREL
// `GET /api/v1/agents` (docs/18 §6, decision 0032 annex 12): every agent and what it gives, as the
// table in docs/16 §1 writes it, and last a tool that reaches the engine over MCP alone. The expected
// list below is copied by hand from that table, not from the adapters. The route asks for the token
// like every other one.
import { AgentList, FixedClock, SeqSource } from '@seyir/core';
import { describe, expect, it } from 'vitest';
import { Pipeline } from '../src/pipeline/pipeline.ts';
import { createApp } from '../src/server/app.ts';
import { MemoryStore } from '../src/store/index.ts';

const PORT = 47331;
const TOKEN = 'g'.repeat(43);

function app() {
  const pipeline = new Pipeline({
    store: new MemoryStore(),
    clock: new FixedClock(Date.UTC(2026, 10, 24, 9, 0, 0)),
    ids: new SeqSource('E'),
    schedule: () => {},
  });
  return createApp({ token: TOKEN, port: () => PORT, pipeline });
}

function get(url: string, headers: Record<string, string> = {}): Request {
  return new Request(`http://127.0.0.1:${PORT}${url}`, {
    headers: { host: `127.0.0.1:${PORT}`, authorization: `Bearer ${TOKEN}`, ...headers },
  });
}

// docs/16 §1, column by column. Codex reads its usage and limits from its session file; Gemini gives no
// limit percentage; only Claude Code has the mod and the guard; the MCP-only tool has MCP alone.
const EXPECTED = {
  agents: [
    {
      agent: 'claude-code',
      name: 'Claude Code',
      capabilities: {
        hooks: true,
        usage: 'per-request',
        limits: true,
        history: true,
        mcp: true,
        inSessionUi: true,
        guard: true,
      },
    },
    {
      agent: 'codex',
      name: 'Codex CLI',
      capabilities: {
        hooks: true,
        usage: 'per-request',
        limits: true,
        history: true,
        mcp: true,
        inSessionUi: false,
        guard: false,
      },
    },
    {
      agent: 'gemini-cli',
      name: 'Gemini CLI',
      capabilities: {
        hooks: true,
        usage: 'per-request',
        limits: false,
        history: true,
        // docs/16 §4: Gemini CLI deletes sessions older than 30 days itself.
        historyDays: 30,
        mcp: true,
        inSessionUi: false,
        guard: false,
      },
    },
    {
      agent: 'unknown',
      capabilities: {
        hooks: false,
        usage: 'none',
        limits: false,
        history: false,
        mcp: true,
        inSessionUi: false,
        guard: false,
      },
    },
  ],
};

describe('[ENT-BAGDASTIRICI] the agents route gives each agent’s name and capabilities', () => {
  it('lists the three agents and the MCP-only tool as docs/16 §1 writes them', async () => {
    const res = await app().fetch(get('/api/v1/agents?lang=tr'));
    expect(res.status).toBe(200);
    expect(res.headers.get('cache-control')).toBe('no-store');
    const body: unknown = await res.json();
    expect(AgentList.safeParse(body).success).toBe(true);
    expect(body).toEqual(EXPECTED);
  });

  it('the MCP-only tool carries no name: the interface names it from its catalog', async () => {
    const res = await app().fetch(get('/api/v1/agents'));
    const body = AgentList.parse(await res.json());
    const tool = body.agents.find((a) => a.agent === 'unknown');
    expect(tool).toBeDefined();
    expect(tool && 'name' in tool).toBe(false);
  });
});

describe('[GUV-YEREL] the agents route is closed like every other one', () => {
  it('no token, a wrong token, a foreign host or origin: refused, and no list in the body', async () => {
    // Host and Origin are checked first (403), the token after them (401); docs/18 §1 (A12 gate, test finding 17).
    const refused: [Request, number][] = [
      [new Request(`http://127.0.0.1:${PORT}/api/v1/agents`, { headers: { host: `127.0.0.1:${PORT}` } }), 401],
      [get('/api/v1/agents', { authorization: `Bearer ${'h'.repeat(43)}` }), 401],
      [get('/api/v1/agents', { host: 'evil.example:80' }), 403],
      [get('/api/v1/agents', { origin: 'http://evil.example' }), 403],
    ];
    for (const [req, status] of refused) {
      const res = await app().fetch(req);
      expect(res.status).toBe(status);
      const text = await res.text();
      expect(text).not.toContain('Codex CLI');
      expect(res.headers.get('access-control-allow-origin')).toBeNull();
    }
  });

  // docs/18: a request that is not one is `422 invalid-request`.
  it('a query that is not one is refused with 422', async () => {
    const res = await app().fetch(get('/api/v1/agents?lang=fr'));
    expect(res.status).toBe(422);
    expect(await res.text()).not.toContain('Codex CLI');
  });
});
