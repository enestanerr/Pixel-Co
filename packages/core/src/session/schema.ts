// Session summary (docs/07 §1) as a zod schema. The reducer's output type is inferred from it,
// and the API and the interface read the same definition (docs/18 §1).
import { z } from 'zod';
import { AgentKind, ToolCategory } from '../events/schema.ts';
import { ContextFill, TokenTotals, UsageTotals } from '../usage/schema.ts';

export const SessionState = z.enum([
  'working',
  'waiting-permission',
  'waiting-user',
  'background',
  'compacting',
  'failed',
  'silent',
  'ended',
]);
export type SessionState = z.infer<typeof SessionState>;

/** What the agent has mostly been doing lately (docs/08 §5). */
export const Phase = z.enum(['exploring', 'building', 'testing', 'fixing', 'shipping', 'idle']);
export type Phase = z.infer<typeof Phase>;

const ms = z.number().int().nonnegative();

export const CurrentTool = z.object({
  toolUseId: z.string(),
  tool: z.string(),
  category: ToolCategory,
  target: z.string().optional(),
  startedAt: ms,
  agentId: z.string().optional(),
});
export type CurrentTool = z.infer<typeof CurrentTool>;

export const SubagentNode = z.object({
  id: z.string(),
  type: z.string().optional(),
  state: z.enum(['working', 'done']),
  startedAt: ms,
  endedAt: ms.optional(),
  toolCalls: z.number().int().nonnegative(),
  current: CurrentTool.optional(),
  /** Only when telemetry carries the subagent id. */
  usage: TokenTotals.optional(),
  /** Nested subagent: the subagent that started this one. */
  parentId: z.string().optional(),
  lastMessagePreview: z.string().optional(),
});
export type SubagentNode = z.infer<typeof SubagentNode>;

export const SessionSummary = z.object({
  id: z.string().min(1),
  agent: AgentKind,
  projectId: z.string(),
  cwd: z.string(),
  title: z.string().optional(),
  model: z.string().optional(),
  state: SessionState,
  startedAt: ms,
  lastEventAt: ms,
  endedAt: ms.optional(),
  /** Working time without idle waits (docs/09 §2). */
  activeMs: ms,
  turns: z.number().int().nonnegative(),
  current: CurrentTool.optional(),
  phase: Phase,
  /** When waiting for a permission or for the user began. */
  waitingSince: ms.optional(),
  subagents: z.array(SubagentNode),
  usage: UsageTotals,
  context: ContextFill.optional(),
  lastFailure: z.object({ ts: ms, error: z.string() }).optional(),
  /** Channels that delivered an event in the last ten minutes. */
  connection: z.object({
    hook: z.boolean(),
    otel: z.boolean(),
    statusline: z.boolean(),
    mod: z.boolean(),
    mcp: z.boolean(),
  }),
});
export type SessionSummary = z.infer<typeof SessionSummary>;
