// Normalized event schema ("olay şeması"). Every adapter (Claude Code hooks, OTLP,
// status line, mod, transcript import, file watcher, MCP) maps its input to these
// shapes; nothing downstream of the adapters knows where an event came from.
// See docs/05-olay-semasi-ve-depo.md.
import { z } from 'zod';

/** Bumped whenever an event kind is added or a field changes meaning (docs/05 §2). */
export const SCHEMA_VERSION = 1;

export const AgentKind = z.enum(['claude-code', 'codex', 'gemini-cli', 'unknown']);
export type AgentKind = z.infer<typeof AgentKind>;

/** Where the event was observed. Used for trust ranking and de-duplication. */
export const Channel = z.enum(['hook', 'otel', 'statusline', 'mod', 'transcript', 'mcp', 'fs', 'git', 'engine']);
export type Channel = z.infer<typeof Channel>;

/** What a tool call does, in terms a non-developer can follow. */
export const ToolCategory = z.enum([
  'read',
  'search',
  'edit',
  'create',
  'run',
  'test',
  'install',
  'build',
  'serve',
  'vcs',
  'database',
  'web',
  'delegate',
  'plan',
  'ask',
  'mcp',
  'other',
]);
export type ToolCategory = z.infer<typeof ToolCategory>;

const base = {
  /** Sortable unique id assigned by the engine (ULID). */
  id: z.string().min(1),
  /** Epoch milliseconds, engine clock unless the source carries its own timestamp. */
  ts: z.number().int().nonnegative(),
  sessionId: z.string().min(1),
  agent: AgentKind,
  channel: Channel,
  /** Subagent id when the event happened inside a subagent. */
  agentId: z.string().optional(),
  /** The subagent that started `agentId`, for nested subagents (telemetry `parent_agent_id`). */
  parentAgentId: z.string().optional(),
  /** Correlates everything caused by one user prompt (Claude Code `prompt_id` / OTel `prompt.id`). */
  promptId: z.string().optional(),
};

const ev = <K extends string, S extends z.ZodRawShape>(kind: K, shape: S) =>
  z.object({ ...base, kind: z.literal(kind), ...shape });

export const RateLimit = z.object({
  /** e.g. `five_hour`, `seven_day`, `spend_limit`. */
  kind: z.string(),
  usedPct: z.number().min(0),
  /** Epoch milliseconds. */
  resetsAt: z.number().int().optional(),
});
export type RateLimit = z.infer<typeof RateLimit>;

export const PlanStep = z.object({
  id: z.string().min(1),
  title: z.string().min(1),
  status: z.enum(['pending', 'active', 'done', 'skipped', 'blocked']),
  /** Relative size; 1 when the plan does not say. */
  weight: z.number().positive().default(1),
  parentId: z.string().optional(),
});
export type PlanStep = z.infer<typeof PlanStep>;

export const SeyirEvent = z.discriminatedUnion('kind', [
  ev('session.started', {
    source: z.enum(['startup', 'resume', 'clear', 'compact', 'fork', 'import']),
    cwd: z.string(),
    model: z.string().optional(),
    title: z.string().optional(),
    transcriptPath: z.string().optional(),
  }),
  ev('session.ended', { reason: z.string() }),
  ev('prompt.submitted', { length: z.number().int().nonnegative(), preview: z.string().max(200) }),
  ev('turn.completed', {
    lastMessagePreview: z.string().max(400).optional(),
    backgroundTasks: z.number().int().nonnegative().default(0),
  }),
  ev('turn.failed', { error: z.string(), details: z.string().optional() }),
  ev('tool.started', {
    toolUseId: z.string().min(1),
    tool: z.string().min(1),
    category: ToolCategory,
    /** Short, already-redacted description of the target: a path, a command head, a URL host. */
    target: z.string().max(300).optional(),
    paths: z.array(z.string().max(1024)).max(64).default([]),
    /** The call ran a shell command: `category` is then the command's class and `target` the command. */
    shell: z.boolean().optional(),
  }),
  ev('tool.finished', {
    toolUseId: z.string().min(1),
    tool: z.string().min(1),
    ok: z.boolean(),
    durationMs: z.number().nonnegative().optional(),
    exitCode: z.number().int().optional(),
    interrupted: z.boolean().default(false),
    errorPreview: z.string().max(400).optional(),
    /** Counts read from a test runner's summary line; the output itself is never stored. */
    testSummary: z
      .object({
        passed: z.number().int().nonnegative(),
        failed: z.number().int().nonnegative(),
        total: z.number().int().nonnegative(),
      })
      .optional(),
  }),
  ev('permission.requested', { tool: z.string(), target: z.string().max(300).optional() }),
  ev('permission.denied', { tool: z.string(), reason: z.string().optional() }),
  ev('notification', { type: z.string(), message: z.string().max(400) }),
  ev('subagent.started', { subagentId: z.string(), subagentType: z.string().optional() }),
  ev('subagent.stopped', {
    subagentId: z.string(),
    subagentType: z.string().optional(),
    lastMessagePreview: z.string().max(400).optional(),
  }),
  ev('task.created', { taskId: z.string(), subject: z.string() }),
  ev('task.completed', { taskId: z.string(), subject: z.string() }),
  ev('compact.started', { trigger: z.enum(['manual', 'auto']) }),
  ev('compact.finished', { trigger: z.enum(['manual', 'auto']) }),
  ev('model.switched', { from: z.string().optional(), to: z.string() }),
  ev('usage.request', {
    requestId: z.string().optional(),
    model: z.string(),
    inputTokens: z.number().int().nonnegative(),
    outputTokens: z.number().int().nonnegative(),
    cacheReadTokens: z.number().int().nonnegative().default(0),
    cacheWriteTokens: z.number().int().nonnegative().default(0),
    /** Of the cache writes, those kept for an hour; absent when the channel does not tell (docs/07 §5). */
    cacheWrite1hTokens: z.number().int().nonnegative().optional(),
    costUsd: z.number().nonnegative().optional(),
    durationMs: z.number().nonnegative().optional(),
    querySource: z.enum(['main', 'subagent', 'auxiliary']).optional(),
  }),
  ev('usage.snapshot', {
    contextTokens: z.number().int().nonnegative().optional(),
    contextWindow: z.number().int().positive().optional(),
    contextPct: z.number().min(0).optional(),
    costUsd: z.number().nonnegative().optional(),
    rateLimits: z.array(RateLimit).default([]),
  }),
  ev('plan.reported', { source: z.enum(['mcp', 'plan-file', 'plan-mode', 'tasks']), steps: z.array(PlanStep) }),
  ev('plan.step', { stepId: z.string(), status: PlanStep.shape.status, note: z.string().max(400).optional() }),
  ev('file.changed', {
    path: z.string(),
    change: z.enum(['add', 'modify', 'delete']),
    added: z.number().int().optional(),
    removed: z.number().int().optional(),
  }),
  ev('git.commit', { sha: z.string(), subject: z.string(), files: z.number().int().nonnegative() }),
  ev('note.logged', { level: z.enum(['note', 'decision', 'risk']), text: z.string().max(2000) }),
  ev('guard.blocked', {
    rule: z.string(),
    tool: z.string(),
    target: z.string().max(300).optional(),
    /** A11: what the guard answered (`ask`, `deny`) or the budget brake (`block`); absent before A11. */
    decision: z.enum(['ask', 'deny', 'block']).optional(),
  }),
]);
export type SeyirEvent = z.infer<typeof SeyirEvent>;
export type EventKind = SeyirEvent['kind'];
export type EventOf<K extends EventKind> = Extract<SeyirEvent, { kind: K }>;

/**
 * Key used to drop duplicates when the same fact arrives over two channels
 * (for example a settings hook and the mod both report one tool call).
 * `undefined` means the event is never de-duplicated.
 */
export function dedupeKey(e: SeyirEvent): string | undefined {
  switch (e.kind) {
    case 'tool.started':
    case 'tool.finished':
      return `${e.sessionId}|${e.kind}|${e.toolUseId}`;
    case 'usage.request':
      return e.requestId ? `${e.sessionId}|usage|${e.requestId}` : undefined;
    case 'subagent.started':
    case 'subagent.stopped':
      return `${e.sessionId}|${e.kind}|${e.subagentId}`;
    case 'task.created':
    case 'task.completed':
      return `${e.sessionId}|${e.kind}|${e.taskId}`;
    case 'git.commit':
      return `git|${e.sha}`;
    default:
      return undefined;
  }
}

/** A normalized event before the engine stamps `id` and `ts`. */
type Distribute<T> = T extends unknown ? Omit<T, 'id' | 'ts'> : never;
export type Draft = Distribute<SeyirEvent>;

/** Lower rank wins when two channels report the same fact (docs/05 §4). */
const CHANNEL_RANK: Readonly<Record<Channel, number>> = {
  engine: 0,
  mcp: 0,
  fs: 0,
  git: 0,
  hook: 1,
  mod: 2,
  otel: 3,
  statusline: 4,
  transcript: 5,
};

export function channelRank(channel: Channel): number {
  return CHANNEL_RANK[channel];
}

const IDENTITY_FIELDS = new Set(['id', 'ts', 'kind', 'sessionId', 'agent', 'channel']);

/**
 * Combines two observations of the same fact (same dedupe key). The higher-priority
 * channel's values stay; fields only the other one carries are added. The stored row
 * keeps its id. Returns undefined when nothing would change.
 */
export function mergeDuplicate(existing: SeyirEvent, incoming: SeyirEvent): SeyirEvent | undefined {
  if (existing.kind !== incoming.kind) return undefined;
  const incomingWins = channelRank(incoming.channel) < channelRank(existing.channel);
  const winner = (incomingWins ? incoming : existing) as Record<string, unknown>;
  const loser = (incomingWins ? existing : incoming) as Record<string, unknown>;
  const merged: Record<string, unknown> = { ...winner, id: existing.id };
  for (const [key, value] of Object.entries(loser)) {
    if (IDENTITY_FIELDS.has(key)) continue;
    if (merged[key] === undefined && value !== undefined) merged[key] = value;
  }
  const parsed = SeyirEvent.safeParse(merged);
  if (!parsed.success) return undefined;
  return JSON.stringify(parsed.data) === JSON.stringify(existing) ? undefined : parsed.data;
}
