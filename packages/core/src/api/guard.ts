// The guard and the budget brake (docs/15 §2–§3, docs/18 §2 and §6, decision 0031): the levels a
// person sets per rule, the replies the guard hooks get, the one-session allowance, the mod's
// question, and the budget thresholds with what they have used. Shapes only; the rules that match a
// call live in `guard/`, the budget arithmetic in `budget/`, the engine applies both.
import { z } from 'zod';
import { AgentKind } from '../events/schema.ts';
import { LANGS } from '../i18n/index.ts';

const count = z.number().int().nonnegative();
const ms = count;
const id = z.string().min(1).max(200);

// --- Safety belt rules and levels (docs/15 §2.1–§2.2) -------------------------------------------

export const GUARD_RULES = ['E-01', 'E-02', 'E-03', 'E-04', 'E-05', 'E-06', 'E-07', 'E-08', 'E-09'] as const;
export const GuardRule = z.enum(GUARD_RULES);
export type GuardRule = z.infer<typeof GuardRule>;

/** Kapalı, Anlat, Sor, Durdur (docs/15 §2.1). Only `ask` and `stop` need the guard hook. */
export const GUARD_LEVELS = ['off', 'explain', 'ask', 'stop'] as const;
export const GuardLevel = z.enum(GUARD_LEVELS);
export type GuardLevel = z.infer<typeof GuardLevel>;

/** Every rule explains; downloading and running a script and sending secrets ask (docs/15 §2.2). */
export const GUARD_DEFAULT_LEVELS: Readonly<Record<GuardRule, GuardLevel>> = {
  'E-01': 'explain',
  'E-02': 'explain',
  'E-03': 'explain',
  'E-04': 'explain',
  'E-05': 'ask',
  'E-06': 'explain',
  'E-07': 'explain',
  'E-08': 'explain',
  'E-09': 'ask',
};

/** E-08: a `git push` to one of these counts as publishing (settable, docs/15 §2.2). */
export const GUARD_DEFAULT_PUBLISH_BRANCHES: readonly string[] = ['main', 'master'];
export const GUARD_BRANCHES_MAX = 20;
/** A branch name as git allows it, without the characters a pattern or a shell would read. */
const branch = z
  .string()
  .min(1)
  .max(100)
  .regex(/^[A-Za-z0-9._/-]+$/);

export const GuardSettings = z.object({
  levels: z.record(GuardRule, GuardLevel),
  publishBranches: z.array(branch).max(GUARD_BRANCHES_MAX),
});
export type GuardSettings = z.infer<typeof GuardSettings>;

export const GuardSettingsPatch = z
  .object({
    levels: z.partialRecord(GuardRule, GuardLevel).optional(),
    publishBranches: z.array(branch).max(GUARD_BRANCHES_MAX).optional(),
  })
  .strict();
export type GuardSettingsPatch = z.infer<typeof GuardSettingsPatch>;

// --- The guard hooks (docs/15 §2.1, §3; docs/18 §2) ----------------------------------------------

// The guard hooks' paths are the agent's (unversioned, like the receivers): for Claude Code they are
// `CLAUDE_CODE_GUARD_TOOL_PATH` and `CLAUDE_CODE_GUARD_PROMPT_PATH` in `@seyir/adapters`.

/** The tools the separate `PreToolUse` guard hook is installed for. */
export const GUARD_MATCHER = 'Bash|PowerShell|Write|Edit';
/** The hook's own timeout, in seconds, as written into the agent's settings. */
export const GUARD_HOOK_TIMEOUT_S = 3;
/**
 * The engine answers within this or gives the empty `204`: a late answer must never hold the agent,
 * and the agent's own permission flow goes on as if nothing were there (docs/15 §1).
 */
export const GUARD_ANSWER_MS = 1500;
export const GUARD_REASON_MAX = 1000;
/** What a call's target (a command, a path) may show in a reason, an event or an allowance. */
export const GUARD_TARGET_MAX = 300;

const reason = z.string().min(1).max(GUARD_REASON_MAX);

/** `200` from the `PreToolUse` guard hook. Never `allow`: allowing is not the guard's job. */
export const GuardToolReply = z
  .object({
    hookSpecificOutput: z
      .object({
        hookEventName: z.literal('PreToolUse'),
        permissionDecision: z.enum(['ask', 'deny']),
        permissionDecisionReason: reason,
      })
      .strict(),
  })
  .strict();
export type GuardToolReply = z.infer<typeof GuardToolReply>;

/** `200` from the `UserPromptSubmit` guard hook: the budget brake stops before the next turn. */
export const GuardPromptReply = z.object({ decision: z.literal('block'), reason }).strict();
export type GuardPromptReply = z.infer<typeof GuardPromptReply>;

/** What the rules found in one call, before the level is applied. */
export const GuardMatch = z.object({
  rule: GuardRule,
  /** E-01 aimed at the project root, a folder above it, or the home folder (docs/15 §2.2). */
  heavy: z.boolean(),
  /** The command line or the path, secrets filtered, at most `GUARD_TARGET_MAX`. */
  target: z.string().min(1).max(GUARD_TARGET_MAX),
});
export type GuardMatch = z.infer<typeof GuardMatch>;

/** "Allow this command in this session" (docs/15 §1): the rule stays quiet for that target there. */
export const GuardAllowBody = z
  .object({ sessionId: id, rule: GuardRule, target: z.string().min(1).max(GUARD_TARGET_MAX) })
  .strict();
export type GuardAllowBody = z.infer<typeof GuardAllowBody>;

export const GuardAllowance = GuardAllowBody.extend({ at: ms });
export type GuardAllowance = z.infer<typeof GuardAllowance>;

/** `GET /api/v1/guard`: the levels, whether the guard hooks are installed, and this run's allowances. */
export const GuardState = z.object({
  settings: GuardSettings,
  /** The guard hooks in the agent's settings: both, one of the two, or none (`ask` and `stop` need them). */
  hook: z.enum(['on', 'partial', 'off']),
  allowed: z.array(GuardAllowance),
});
export type GuardState = z.infer<typeof GuardState>;

/** `POST /api/v1/setup/guard/plan`: install (`on`) or take out the guard hooks; applied by `/setup/apply`. */
/** The guard hooks' setup; which agent has a guard is the engine's to say from its adapters (İ-10). */
export const GuardSetupRequest = z.object({ agent: AgentKind.exclude(['unknown']), on: z.boolean() }).strict();
export type GuardSetupRequest = z.infer<typeof GuardSetupRequest>;

// --- The mod's question (docs/15 §2.1, level 3) ---------------------------------------------------

export const MOD_GUARD_PATH = '/api/v1/mod/guard';
export const MOD_GUARD_INPUT_MAX = 8192;

/** What the mod's `tool.call` hook sends: the call, nothing more. */
export const ModGuardRequest = z
  .object({
    sessionId: id,
    tool: z.string().min(1).max(100),
    command: z.string().max(MOD_GUARD_INPUT_MAX).optional(),
    filePath: z.string().max(4096).optional(),
    lang: z.enum(LANGS).optional(),
  })
  .strict();
export type ModGuardRequest = z.infer<typeof ModGuardRequest>;

/** No `match`: hand the call on. `ask`: ask with the two labels. `stop`: refuse with `text`. */
export const ModGuardReply = z.object({
  match: z
    .object({
      rule: GuardRule,
      level: z.enum(['ask', 'stop']),
      text: reason,
      proceed: z.string().min(1).max(40),
      cancel: z.string().min(1).max(40),
    })
    .optional(),
});
export type ModGuardReply = z.infer<typeof ModGuardReply>;

// --- The budget brake (docs/15 §3, U-12) ----------------------------------------------------------

/** Session tokens, today's list-price amount, a limit window's share, a project's tokens. */
export const BUDGET_KINDS = ['sessionTokens', 'dayCost', 'windowPct', 'projectTokens'] as const;
export const BudgetKind = z.enum(BUDGET_KINDS);
export type BudgetKind = z.infer<typeof BudgetKind>;

/** Warn (U-12, the default) or stop at the end of the turn (docs/15 §3). */
export const BUDGET_ACTIONS = ['warn', 'stop'] as const;
export const BudgetAction = z.enum(BUDGET_ACTIONS);
export type BudgetAction = z.infer<typeof BudgetAction>;

/** One notice each time a threshold reaches these shares (docs/15 §3). */
export const BUDGET_NOTIFY_PCTS = [80, 100] as const;
/** "Continue this once" raises the session's thresholds by this share, each time (docs/15 §3). */
export const BUDGET_CONTINUE_RAISE = 0.2;
export const BUDGET_THRESHOLDS_MAX = 8;
export const BUDGET_WINDOWS = ['five_hour', 'seven_day'] as const;

export const BudgetThreshold = z
  .object({
    id: z.string().regex(/^[a-z0-9][a-z0-9-]{0,39}$/),
    kind: BudgetKind,
    /** Tokens, US dollars at list price, or a share 1–100, by `kind`. */
    limit: z.number().positive().finite(),
    action: BudgetAction,
    /** `projectTokens` only: the project it counts. */
    projectId: id.optional(),
    /** `windowPct` only: the limit window it reads. */
    window: z.enum(BUDGET_WINDOWS).optional(),
  })
  .strict();
export type BudgetThreshold = z.infer<typeof BudgetThreshold>;

export const BudgetSettings = z.object({ thresholds: z.array(BudgetThreshold).max(BUDGET_THRESHOLDS_MAX) });
export type BudgetSettings = z.infer<typeof BudgetSettings>;

/** One threshold as it stands for one scope (a session, today, a project, a window). */
export const BudgetItem = z.object({
  thresholdId: z.string(),
  kind: BudgetKind,
  action: BudgetAction,
  limit: z.number().positive(),
  /** The limit after this session's "continue this once" raises; equal to `limit` without them. */
  effectiveLimit: z.number().positive(),
  used: z.number().nonnegative(),
  /** `used` over `effectiveLimit`, in percent, rounded down. */
  pct: count,
  sessionId: id.optional(),
  projectId: id.optional(),
  /** Local calendar day, `YYYY-MM-DD`, for `dayCost`. */
  day: z.string().optional(),
  /** Unknown when the source has not reported yet (no limit window seen): nothing is raised then. */
  known: z.boolean(),
});
export type BudgetItem = z.infer<typeof BudgetItem>;

/** `GET /api/v1/budget?session=&project=` and the reply of `POST /api/v1/budget/continue`. */
export const BudgetStatus = z.object({
  items: z.array(BudgetItem),
  /** A `stop` threshold is used up: the next prompt in that session is blocked. */
  blocking: z.boolean(),
  /**
   * How many times "continue this once" raised the limits: of the session asked, else of the project's
   * sessions, else of all, this run. Shown on the card so a raise made through the API is seen (security
   * finding G5 at the A13 gate); a session takes at most BUDGET_CONTINUE_MAX.
   */
  continued: z.number().int().nonnegative().optional(),
});
/** "Continue this once" is taken at most this many times in a session, and only while a stop holds it. */
export const BUDGET_CONTINUE_MAX = 3;
export type BudgetStatus = z.infer<typeof BudgetStatus>;

export const BudgetQuery = z.object({ session: id.optional(), project: id.optional() });
export type BudgetQuery = z.infer<typeof BudgetQuery>;

export const BudgetContinueBody = z.object({ sessionId: id }).strict();
export type BudgetContinueBody = z.infer<typeof BudgetContinueBody>;

// --- Checkpoint taking (docs/15 §4) ---------------------------------------------------------------

/** Off by default: on, a checkpoint is taken at every finished plan step and at every session end. */
export const CheckpointSettings = z.object({ auto: z.boolean() });
export type CheckpointSettings = z.infer<typeof CheckpointSettings>;
