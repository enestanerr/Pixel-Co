// A project's plan, progress and forecast (docs/18 §3 `GET /projects/:id/plan` and the project
// detail, §5 `plan.updated`; docs/09 §3–4). The engine works it out from the project's sessions;
// the interface rounds and words it (docs/09 §1).
import { z } from 'zod';
import { PlanStep } from '../events/schema.ts';
import { FORECAST_REASONS } from '../forecast/forecast.ts';
import { PLAN_SOURCES } from '../plan/progress.ts';

const ms = z.number().int().nonnegative();
const count = z.number().int().nonnegative();
const share = z.number().min(0).max(1);

export const PlanSourceName = z.enum(PLAN_SOURCES);

export const PlanReportStep = PlanStep.extend({
  /** Active working time put on the step; absent when none of its work was seen. */
  activeMs: ms.optional(),
  /** Tokens put on the step: input, output and cache writes. */
  tokens: count.optional(),
  startedAt: ms.optional(),
  doneAt: ms.optional(),
});
export type PlanReportStep = z.infer<typeof PlanReportStep>;

export const ForecastRange = z.object({ low: z.number().min(0), mid: z.number().min(0), high: z.number().min(0) });

/** `forecastProject` (docs/09 §4), or the reason there is no number. */
export const ProjectForecastReport = z.union([
  z.object({ ok: z.literal(false), reason: z.enum(FORECAST_REASONS) }),
  z.object({
    ok: z.literal(true),
    progress: share,
    doneSteps: count,
    totalSteps: count,
    measuredSteps: count,
    /** Active working time still needed: waiting for the person comes on top. */
    remainingActiveMs: ForecastRange,
    remainingTokens: ForecastRange.optional(),
    confidence: z.enum(['low', 'medium']),
  }),
]);
export type ProjectForecastReport = z.infer<typeof ProjectForecastReport>;

export const ProjectPlanReport = z.object({
  projectId: z.string().min(1),
  /** Absent when no source has a step: the interface offers the ready request (docs/09 §1). */
  plan: z
    .object({
      source: PlanSourceName,
      /** Lower sources that have a plan too, named for comparison only. */
      others: z.array(PlanSourceName),
      steps: z.array(PlanReportStep),
      /** False for plan mode: its steps are listed, their states are not known (docs/09 §3.3). */
      tracked: z.boolean(),
      updatedAt: ms,
    })
    .optional(),
  /** Done weight over all weight, skipped steps left out (docs/09 §3.4); absent without a plan. */
  progress: share.optional(),
  forecast: ProjectForecastReport,
  /** When the engine worked this out. */
  at: ms,
});
export type ProjectPlanReport = z.infer<typeof ProjectPlanReport>;

/** The active plan in short, for the project detail (docs/18 §3). */
export const PlanBrief = z.object({
  source: PlanSourceName,
  /** Steps that are not parents, and how many of them are done. */
  steps: count,
  done: count,
  progress: share.optional(),
  /** The title of the step at work, when one is. */
  active: z.string().optional(),
});
export type PlanBrief = z.infer<typeof PlanBrief>;
