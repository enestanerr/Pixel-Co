// The agents the engine knows and what each can give (docs/16 §1, docs/18 §6, decision 0032 annex 12):
// `GET /api/v1/agents`. The interface shows a missing capability as missing ("this agent does not give
// it"), never as an empty value, and reads every one of them from here.
import { z } from 'zod';
import { AgentKind } from '../events/schema.ts';

export const AgentCapabilities = z.object({
  /** Live events through hooks. */
  hooks: z.boolean(),
  /** Usage of each model request, a snapshot now and then, or none. */
  usage: z.enum(['per-request', 'snapshot', 'none']),
  /** The agent's own limit percentages. */
  limits: z.boolean(),
  /** Past sessions from the agent's files. */
  history: z.boolean(),
  /**
   * Days the agent keeps its session files before it deletes them itself (Gemini CLI's 30 by default,
   * docs/16 §4); absent when the agent is not known to delete them. Older sessions cannot be imported.
   */
  historyDays: z.number().int().positive().max(3650).optional(),
  mcp: z.boolean(),
  /** A band and a panel inside the agent's own interface (the mod). */
  inSessionUi: z.boolean(),
  /** The guard (docs/15). */
  guard: z.boolean(),
});
export type AgentCapabilities = z.infer<typeof AgentCapabilities>;

export const AgentInfo = z.object({
  agent: AgentKind,
  /** The agent's name as its maker writes it; absent for a tool that reaches the engine over MCP alone. */
  name: z.string().min(1).max(64).optional(),
  capabilities: AgentCapabilities,
});
export type AgentInfo = z.infer<typeof AgentInfo>;

export const AgentList = z.object({ agents: z.array(AgentInfo).max(16) });
export type AgentList = z.infer<typeof AgentList>;
