// An agent's name as the page shows it, and what each agent gives (`GET /api/v1/agents`, decision 0032
// annex 12). Agent names are shown as their makers write them; the catalogs carry none. The engine's
// list names each agent; the names below stand in until it is read. A tool that reaches the engine over
// MCP alone has no name of its own: the catalog calls it "the connected tool".
import type { AgentCapabilities, AgentKind } from '@seyir/core';
import { useAgents } from './data.ts';
import { useT } from './i18n.ts';

const AGENT_NAME: Partial<Record<AgentKind, string>> = {
  'claude-code': 'Claude Code',
  codex: 'Codex CLI',
  'gemini-cli': 'Gemini CLI',
};

/** The name of an agent that has one; any other kind shows its own id. */
export function agentName(agent: AgentKind): string {
  return AGENT_NAME[agent] ?? agent;
}

/** The name of any agent, the engine's first; the connected tool's from the catalog. */
export function useAgentName(): (agent: AgentKind) => string {
  const t = useT();
  const agents = useAgents();
  return (agent) => agents.data?.agents.find((a) => a.agent === agent)?.name ?? AGENT_NAME[agent] ?? t('ui.agent.tool');
}

/** What an agent gives, as the engine says; undefined until the list is read or for no agent. */
export function useCapabilities(agent: AgentKind | undefined): AgentCapabilities | undefined {
  const agents = useAgents();
  if (agent === undefined) return undefined;
  return agents.data?.agents.find((a) => a.agent === agent)?.capabilities;
}

/** The capabilities in the order the page lists them (docs/16 §1). */
export const CAPABILITY_ROWS = ['hooks', 'usage', 'limits', 'history', 'mcp', 'inSessionUi', 'guard'] as const;
export type CapabilityRow = (typeof CAPABILITY_ROWS)[number];

/** Whether an agent gives a capability at all; usage now and then still counts as given. */
export function gives(caps: AgentCapabilities, row: CapabilityRow): boolean {
  const v = caps[row];
  return typeof v === 'boolean' ? v : v !== 'none';
}
