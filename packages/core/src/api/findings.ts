// Findings, the scorecard, task drafts and the outbound switches (docs/11, docs/18 §4 and §6,
// docs/20 §6, decision 0025). A check gives a `FindingCore`; the engine keeps it as a `Finding`,
// with how it stands. Schemas, so the Atölye checks what it is served.
import { z } from 'zod';
import { AgentKind } from '../events/schema.ts';
import { LANGS } from '../i18n/index.ts';
import { Evidence, FindingCore } from '../map-model/model.ts';
import { BudgetSettings, CheckpointSettings, GuardSettings, GuardSettingsPatch } from './guard.ts';

const count = z.number().int().nonnegative();

/** The security checks (docs/11 §3.1). */
export const SECURITY_RULES = [
  'G-01',
  'G-02',
  'G-03',
  'G-04',
  'G-05',
  'G-06',
  'G-07',
  'G-08',
  'G-09',
  'G-10',
  'G-11',
  'G-12',
  'G-13',
  'G-14',
  'G-15',
  'G-16',
  'G-17',
  'G-18',
  'G-19',
  'G-20',
] as const;
export type SecurityRule = (typeof SECURITY_RULES)[number];

/** The security lens's areas, in order, each with its checks (docs/11 §3.3). */
export const SECURITY_AREAS = {
  secrets: ['G-01', 'G-02', 'G-03', 'G-07', 'G-13'],
  auth: ['G-04', 'G-12', 'G-15'],
  data: ['G-05', 'G-06'],
  io: ['G-10', 'G-11', 'G-16', 'G-17'],
  network: ['G-08', 'G-09', 'G-18', 'G-20'],
  dependencies: ['G-14'],
  ai: ['G-19'],
} as const satisfies Record<string, readonly SecurityRule[]>;
export const SECURITY_AREA_IDS = ['secrets', 'auth', 'data', 'io', 'network', 'dependencies', 'ai'] as const;
export type SecurityAreaId = (typeof SECURITY_AREA_IDS)[number];

/** The scorecard's categories in order (docs/11 §4); ids without Turkish letters: Ç → C, İ → I. */
export const SCORE_CATEGORIES = ['C', 'T', 'G', 'B', 'Y', 'S', 'I', 'D'] as const;
export type ScoreCategory = (typeof SCORE_CATEGORIES)[number];

/** Every criterion and its weight, in the order docs/11 §4 lists them (decision 0025). */
export const CRITERIA = {
  'KR-C1': 3,
  'KR-C2': 2,
  'KR-C3': 2,
  'KR-C4': 2,
  'KR-C5': 1,
  'KR-T1': 2,
  'KR-T2': 3,
  'KR-T3': 3,
  'KR-T4': 2,
  'KR-T5': 1,
  'KR-G1': 5,
  'KR-G2': 3,
  'KR-G3': 1,
  'KR-G4': 1,
  'KR-G5': 1,
  'KR-B1': 2,
  'KR-B2': 1,
  'KR-B3': 1,
  'KR-B4': 2,
  'KR-Y1': 2,
  'KR-Y2': 2,
  'KR-Y3': 1,
  'KR-Y4': 1,
  'KR-Y5': 1,
  'KR-S1': 3,
  'KR-S2': 2,
  'KR-S3': 1,
  'KR-S4': 1,
  'KR-I1': 3,
  'KR-I2': 2,
  'KR-I3': 1,
  'KR-I4': 1,
  'KR-D1': 2,
  'KR-D2': 2,
  'KR-D3': 2,
  'KR-D4': 1,
} as const;
export type CriterionId = keyof typeof CRITERIA;
export const CRITERION_IDS = Object.keys(CRITERIA) as CriterionId[];

/** `KR-T3` → `T`. */
export function categoryOf(id: CriterionId): ScoreCategory {
  return id.charAt(3) as ScoreCategory;
}

export const FINDING_STATES = ['open', 'resolved', 'dismissed'] as const;
export type FindingState = (typeof FINDING_STATES)[number];

/** Most findings the engine keeps for one project; past it the least severe are dropped. */
export const FINDINGS_MAX = 2000;
export const DISMISS_REASON_MAX = 500;
/** Most findings one task gathers (docs/11 §5). */
export const TASK_FINDINGS_MAX = 5;
export const TASK_TEXT_MAX = 8192;
/** Points of the scorecard's history kept and served per project. */
export const SCORE_HISTORY_MAX = 100;

/** A finding as the engine keeps it: what the check found, and how it stands. */
export const Finding = FindingCore.extend({
  state: z.enum(FINDING_STATES),
  firstSeen: count,
  lastSeen: count,
  /** When its evidence went away, and the session that last wrote one of its files, when known. */
  resolved: z.object({ at: count, sessionId: z.string().optional() }).optional(),
  /** Closed by the person, with the reason they gave. */
  dismissed: z.object({ at: count, reason: z.string().min(1).max(DISMISS_REASON_MAX) }).optional(),
  /** Its task text was copied or written to an agent's prompt box. */
  sent: z.object({ at: count }).optional(),
});
export type Finding = z.infer<typeof Finding>;

const ruleParam = z.string().regex(/^(G-\d{2}|KR-[A-Z]\d)$/);

/** `GET /projects/:id/findings?state=&rule=&kind=`. */
export const FindingsQuery = z.object({
  state: z.enum(FINDING_STATES).optional(),
  rule: ruleParam.optional(),
  kind: z.enum(['risk', 'safeguard', 'gap']).optional(),
});
export type FindingsQuery = z.infer<typeof FindingsQuery>;

/** Most severe first, then the least effort, then by rule and id (docs/11 §5). */
export const FindingsPage = z.object({
  items: z.array(Finding),
  total: count,
  truncated: z.literal(true).optional(),
});
export type FindingsPage = z.infer<typeof FindingsPage>;

/** `POST /findings/:id/dismiss`. */
export const DismissBody = z.object({ reason: z.string().trim().min(1).max(DISMISS_REASON_MAX) }).strict();
export type DismissBody = z.infer<typeof DismissBody>;

const findingIds = z.array(z.string().min(1).max(200)).min(1).max(TASK_FINDINGS_MAX);

/** `POST /projects/:id/findings/sent`: the task text of these findings went out (decision 0025). */
export const SentBody = z.object({ ids: findingIds }).strict();
export type SentBody = z.infer<typeof SentBody>;

/** `POST /projects/:id/tasks/draft`: a task text from up to five findings; nothing is sent. */
export const TaskDraftBody = z.object({ ids: findingIds, lang: z.enum(LANGS).optional() }).strict();
export type TaskDraftBody = z.infer<typeof TaskDraftBody>;

/**
 * Where a task text can be written for the person to send: an agent's prompt box. The link is the
 * prefix and the text, URI-encoded; past `maxLength` only copying is offered.
 */
export const TaskTarget = z.object({
  agent: AgentKind,
  kind: z.literal('vscode-prompt'),
  prefix: z.string(),
  maxLength: count,
});
export type TaskTarget = z.infer<typeof TaskTarget>;

export const TaskDraft = z.object({
  text: z.string().max(TASK_TEXT_MAX),
  ids: z.array(z.string()),
  targets: z.array(TaskTarget),
});
export type TaskDraft = z.infer<typeof TaskDraft>;

export const CRITERION_STATES = ['pass', 'fail', 'na'] as const;
export type CriterionState = (typeof CRITERION_STATES)[number];

export const CriterionResult = z.object({
  id: z.enum(CRITERION_IDS as [CriterionId, ...CriterionId[]]),
  weight: z.number().int().positive(),
  state: z.enum(CRITERION_STATES),
  /** Where it was seen; a criterion about something missing has none. */
  evidence: z.array(Evidence).max(10),
  /** Values its sentence names: a count, a file. */
  params: z.record(z.string(), z.union([z.string().max(120), z.number()])).optional(),
});
export type CriterionResult = z.infer<typeof CriterionResult>;

const score = z.number().int().min(0).max(100).nullable();

export const CategoryScore = z.object({
  id: z.enum(SCORE_CATEGORIES),
  /** Passed weight over applicable weight, 0–100; null when no criterion applies. */
  score,
  criteria: z.array(CriterionResult),
});
export type CategoryScore = z.infer<typeof CategoryScore>;

export const ScorePoint = z.object({ at: count, scores: z.array(score).length(SCORE_CATEGORIES.length) });
export type ScorePoint = z.infer<typeof ScorePoint>;

/** `GET /projects/:id/scorecard` (docs/11 §4). No overall score: one number misleads. */
export const Scorecard = z.object({
  projectId: z.string(),
  at: count,
  /** The eight categories, in `SCORE_CATEGORIES` order. */
  categories: z.array(CategoryScore).length(SCORE_CATEGORIES.length),
  /** The two weakest categories that have a score, weakest first: the Simple voice shows these. */
  weakest: z.array(z.enum(SCORE_CATEGORIES)).max(2),
  /** Earlier scores, oldest first; `scores` in `SCORE_CATEGORIES` order. */
  history: z.array(ScorePoint).max(SCORE_HISTORY_MAX),
});
export type Scorecard = z.infer<typeof Scorecard>;

/** Outside requests, each its own switch, all off at the start (docs/20 §6). The model narrator is a B stage and has none. */
export const OUTBOUND_KEYS = ['advisories', 'describe', 'updates'] as const;
export type OutboundKey = (typeof OUTBOUND_KEYS)[number];

export const Settings = z.object({
  outbound: z.object({
    advisories: z.boolean(),
    describe: z.boolean(),
    updates: z.boolean(),
  }),
  /** The safety belt's level per rule and the branches E-08 watches (A11, docs/15 §2). */
  guard: GuardSettings,
  /** The budget thresholds (A11, docs/15 §3). */
  budget: BudgetSettings,
  /** Taking checkpoints by itself (A11, docs/15 §4). */
  checkpoints: CheckpointSettings,
});
export type Settings = z.infer<typeof Settings>;

/**
 * `PATCH /settings`: of the outbound switches only the advisory query can be turned on or off
 * (decision 0025); the guard levels and branches, the budget thresholds (the list as a whole) and
 * taking checkpoints by itself are set from A11 (decision 0031). At least one part.
 */
export const SettingsPatch = z
  .object({
    outbound: z.object({ advisories: z.boolean() }).strict().optional(),
    guard: GuardSettingsPatch.optional(),
    budget: BudgetSettings.strict().optional(),
    checkpoints: CheckpointSettings.strict().optional(),
  })
  .strict()
  .refine((p) => Object.keys(p).length > 0, { message: 'empty patch' });
export type SettingsPatch = z.infer<typeof SettingsPatch>;
