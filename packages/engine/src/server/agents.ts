// `GET /api/v1/agents` (docs/18 §6, docs/16 §1, decision 0032 annex 12): every agent an adapter exists
// for, with its name and what it can give, and last a tool that reaches the engine over MCP alone. The
// interface draws the badges, the capability matrix and every "this agent does not give it" from here.
import { ADAPTERS, type Capabilities } from '@seyir/adapters';
import { type AgentList, CommonQuery } from '@seyir/core';
import type { Hono } from 'hono';
import { query } from './http.ts';

export const AGENTS_PATH = '/api/v1/agents';

/** A tool connected over MCP alone (docs/16 §5): our tools, nothing else; its name is the catalog's. */
export const TOOL_CAPABILITIES: Capabilities = {
  hooks: false,
  usage: 'none',
  limits: false,
  history: false,
  mcp: true,
  inSessionUi: false,
  guard: false,
};

export function agentList(): AgentList {
  return {
    agents: [
      ...ADAPTERS.map((a) => ({ agent: a.kind, name: a.displayName, capabilities: { ...a.capabilities } })),
      { agent: 'unknown' as const, capabilities: { ...TOOL_CAPABILITIES } },
    ],
  };
}

export function mountAgents(app: Hono): void {
  app.get(AGENTS_PATH, (c) => {
    const q = query(c, CommonQuery);
    if (!q.ok) return q.response;
    c.header('cache-control', 'no-store');
    return c.json(agentList());
  });
}
