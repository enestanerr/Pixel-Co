// The writing tools (docs/12 §3, A8.3–A8.5): `plan_report`, `step_update`, `log_note`, `checkpoint`,
// `next_task`, `ask_user`. Each attaches to the most recently active session of its project
// (decision 0028 item 5) and puts what the agent said into the pipeline on the `mcp` channel; the plan
// service takes it from there, so the agent's plan is the forecast's first source (A8.11). None of
// them runs a command, writes a project file or makes a request.

import type { CallToolResult, McpServer, ServerContext } from '@modelcontextprotocol/server';
import {
  ANSWER_TEXT_MAX,
  brand,
  CHECKPOINT_LABEL_MAX,
  PLAN_SOURCES,
  type PlanSource,
  type PlanStep,
  QUESTION_OPTION_MAX,
  QUESTION_OPTIONS_MAX,
  QUESTION_TEXT_MAX,
  type QueuedTask,
  redactClip,
  type SessionSummary,
  withoutControls,
} from '@seyir/core';
import { z } from 'zod';
import type { ProjectRow } from '../store/store.ts';
import { ASK_WAIT_MS, failure, type McpDeps, resolveTarget, rootOf, sessionOf, unwatched } from './context.ts';
import { hiddenForAgent, Reply } from './data.ts';
import { answer, guarded, NoticeOut, ProjectArg, ProjectNeeded } from './read-tools.ts';

const WRITES = { readOnlyHint: false, destructiveHint: false, openWorldHint: false };

const STEP_STATUSES = ['pending', 'active', 'done', 'skipped', 'blocked'] as const;
/** Steps in one plan at most. */
export const PLAN_STEPS_MAX = 200;
const STEP_ID_MAX = 100;
const STEP_TITLE_MAX = 200;
const STEP_NOTE_MAX = 400;
const NOTE_TEXT_MAX = 2000;

type Target = { ok: true; project: ProjectRow; session: SessionSummary } | { ok: false; result: CallToolResult };

/**
 * The project and the session a write is recorded in. `named`: the tool hands the person's words
 * to the agent, so its project is the one the agent names, never the newest session's.
 */
function writeTarget(deps: McpDeps, given: string | undefined, named = false): Target {
  const target = resolveTarget(deps, given, named);
  if (!target.ok) return target;
  const session = sessionOf(deps, target.project.id);
  if (!session) return { ok: false, result: unwatched(target.project) };
  return { ok: true, project: target.project, session };
}

/** An event of the agent's session, put into the pipeline. */
function base(session: SessionSummary) {
  return { sessionId: session.id, agent: session.agent, channel: 'mcp' as const };
}

const ProgressOut = z.object({
  /** The plan the progress is of: the agent's own (`mcp`), or the plan file and the others it stands in for. */
  source: z.enum(PLAN_SOURCES),
  /** Done weight over all weight, skipped steps left out. */
  progress: z.number().optional(),
  steps: z.number(),
  done: z.number(),
  remaining: z.number(),
});
type ProgressOut = z.infer<typeof ProgressOut>;

/**
 * Where the project's plan stands once what the agent said is in: the plan the person sees, whichever
 * source it comes from (the agent's own plan comes first, the plan file when the agent reported none).
 */
async function progressOf(deps: McpDeps, projectId: string): Promise<ProgressOut | undefined> {
  await deps.settle();
  const { plan, progress } = deps.plans.report(projectId);
  if (!plan) return undefined;
  const parents = new Set(plan.steps.map((s) => s.parentId).filter((p) => p !== undefined));
  const leaves = plan.steps.filter((s) => !parents.has(s.id));
  const done = leaves.filter((s) => s.status === 'done').length;
  const open = leaves.filter((s) => s.status !== 'done' && s.status !== 'skipped').length;
  return {
    source: plan.source,
    ...(progress === undefined ? {} : { progress }),
    steps: leaves.length,
    done,
    remaining: open,
  };
}

/** The plan a progress line is of, when it is not the agent's own. */
const SOURCE_NAMES: Record<Exclude<PlanSource, 'mcp'>, string> = {
  'plan-file': 'the plan file',
  'plan-mode': "the client's plan mode",
  tasks: "the client's task list",
};

const progressLine = (p: ProgressOut | undefined): string =>
  p === undefined
    ? 'The plan will show once it is taken in.'
    : `Progress${p.source === 'mcp' ? '' : ` (from ${SOURCE_NAMES[p.source]})`}: ${p.done} of ${p.steps} steps done${p.progress === undefined ? '' : ` (${Math.round(p.progress * 100)}%)`}, ${p.remaining} still open.`;

// --- plan_report -------------------------------------------------------------------------------

const StepIn = z.object({
  id: z.string().min(1).max(STEP_ID_MAX).describe('A stable id you reuse in step_update.'),
  title: z.string().min(1).max(STEP_TITLE_MAX).describe('A short title a non-developer understands.'),
  status: z.enum(STEP_STATUSES),
  weight: z.number().positive().max(1000).optional().describe('Relative size; 1 when left out.'),
  parentId: z.string().min(1).max(STEP_ID_MAX).optional().describe('The id of the step this one belongs to.'),
});

export const PlanIn = z.object({
  project: ProjectArg,
  steps: z.array(StepIn).min(1).max(PLAN_STEPS_MAX),
});

export const PlanOut = z.object({
  notice: NoticeOut,
  project: z.string(),
  recorded: z.number(),
  tasksDone: z.array(z.string()),
  plan: ProgressOut.optional(),
});

export async function planReport(deps: McpDeps, args: z.infer<typeof PlanIn>): Promise<CallToolResult> {
  const target = writeTarget(deps, args.project);
  if (!target.ok) return target.result;
  const { project, session } = target;
  const ids = new Set<string>();
  for (const s of args.steps) {
    if (ids.has(s.id)) {
      const r = new Reply();
      r.add(`Step ids must be unique; ${r.d(s.id, STEP_ID_MAX)} appears twice.`);
      return failure(r);
    }
    ids.add(s.id);
  }
  const orphan = args.steps.find((s) => s.parentId !== undefined && !ids.has(s.parentId));
  if (orphan) {
    const r = new Reply();
    r.add(`The step ${r.d(orphan.id, STEP_ID_MAX)} names a parentId that is not in the list.`);
    return failure(r);
  }
  // A task the person sent is no step of the plan: its id reported done finishes the task.
  const tasksDone: string[] = [];
  const steps: PlanStep[] = [];
  for (const s of args.steps) {
    const task = deps.tasks.sentIn(project.id, s.id);
    if (task) {
      if (s.status === 'done' && deps.tasks.finish(project.id, task.id).ok) tasksDone.push(task.id);
      continue;
    }
    const title = withoutControls(s.title).trim() || s.id;
    steps.push({
      id: s.id,
      title,
      status: s.status,
      weight: s.weight ?? 1,
      ...(s.parentId === undefined ? {} : { parentId: s.parentId }),
    });
  }
  if (steps.length > 0) deps.submit({ ...base(session), kind: 'plan.reported', source: 'mcp', steps });
  const plan = steps.length > 0 ? await progressOf(deps, project.id) : undefined;
  const r = new Reply();
  r.add(
    steps.length > 0
      ? `Plan recorded for ${r.d(project.root)}: ${steps.length} steps. The person watching sees it now.`
      : `No plan steps recorded for ${r.d(project.root)}.`,
  );
  if (tasksDone.length > 0) r.add(`Tasks marked done: ${tasksDone.join(', ')}.`);
  if (steps.length > 0) r.add(progressLine(plan), 'Call step_update as each step starts and ends.');
  return answer(r, { project: rootOf(project), recorded: steps.length, tasksDone, ...(plan ? { plan } : {}) });
}

// --- step_update -------------------------------------------------------------------------------

export const StepIn2 = z.object({
  project: ProjectArg,
  stepId: z
    .string()
    .min(1)
    .max(STEP_ID_MAX)
    .describe('The id given in plan_report, or the id of a task from next_task.'),
  status: z.enum(STEP_STATUSES),
  note: z.string().max(STEP_NOTE_MAX).optional().describe('One short sentence on what happened, if useful.'),
});

export const StepOut = z.object({
  notice: NoticeOut,
  project: z.string(),
  stepId: z.string(),
  status: z.enum(STEP_STATUSES),
  /** `step`: a step of the plan; `added`: a new step put at the end of the plan; `task`: a task from the queue. */
  recorded: z.enum(['step', 'added', 'task']),
  plan: ProgressOut.optional(),
});

/** A task id given as a step: done finishes it; another state is noted and nothing more. */
function taskStep(deps: McpDeps, project: ProjectRow, task: QueuedTask, status: PlanStep['status']): CallToolResult {
  const r = new Reply();
  if (status === 'done') {
    const done = deps.tasks.finish(project.id, task.id);
    if (!done.ok) return failure(`The task ${task.id} was not sent to an agent, so it cannot be finished.`);
    r.add(
      `Task ${task.id} of ${r.d(project.root)} is done. The person watching sees it.`,
      'Call next_task for the next one.',
    );
  } else {
    r.add(
      `Task ${task.id} of ${r.d(project.root)} noted as ${status}. Call step_update with status done when it is finished.`,
    );
  }
  return answer(r, { project: rootOf(project), stepId: task.id, status, recorded: 'task' });
}

export async function stepUpdate(deps: McpDeps, args: z.infer<typeof StepIn2>): Promise<CallToolResult> {
  const target = writeTarget(deps, args.project);
  if (!target.ok) return target.result;
  const { project, session } = target;
  const note = args.note === undefined ? undefined : withoutControls(args.note).trim();
  const row = deps.tasks.get(args.stepId);
  if (row && row.task.projectId === project.id && (row.task.state === 'sent' || row.task.state === 'done'))
    return taskStep(deps, project, row.task, args.status);

  const mcp = deps.plans.sourceSteps(project.id, 'mcp');
  const known =
    mcp.some((s) => s.id === args.stepId) ||
    deps.plans.sourceSteps(project.id, 'plan-file').some((s) => s.id === args.stepId);
  let recorded: 'step' | 'added';
  if (known) {
    deps.submit({
      ...base(session),
      kind: 'plan.step',
      stepId: args.stepId,
      status: args.status,
      ...(note ? { note } : {}),
    });
    recorded = 'step';
  } else if (mcp.length > 0) {
    // A step the plan does not have joins the end of the agent's plan, the note as its title.
    const title = (note ? note.slice(0, STEP_TITLE_MAX) : '') || args.stepId;
    const steps: PlanStep[] = [...mcp, { id: args.stepId, title, status: args.status, weight: 1 }];
    deps.submit({ ...base(session), kind: 'plan.reported', source: 'mcp', steps });
    recorded = 'added';
  } else {
    const r = new Reply();
    r.add(
      `No plan you reported has the step ${r.d(args.stepId, STEP_ID_MAX)}.`,
      'Call plan_report with your steps first, then step_update with their ids.',
    );
    return failure(r);
  }
  const plan = await progressOf(deps, project.id);
  const r = new Reply();
  r.add(
    recorded === 'step'
      ? `Step ${r.d(args.stepId, STEP_ID_MAX)} of ${r.d(project.root)} is now ${args.status}.`
      : `The plan of ${r.d(project.root)} had no step ${r.d(args.stepId, STEP_ID_MAX)}; it was added at the end as ${args.status}.`,
  );
  r.add(progressLine(plan));
  return answer(r, {
    project: rootOf(project),
    stepId: args.stepId,
    status: args.status,
    recorded,
    ...(plan ? { plan } : {}),
  });
}

// --- log_note ----------------------------------------------------------------------------------

export const NoteIn = z.object({
  project: ProjectArg,
  level: z
    .enum(['note', 'decision', 'risk'])
    .optional()
    .describe("'decision' for a choice you made and why, 'risk' for something that could go wrong; 'note' otherwise."),
  text: z.string().min(1).max(NOTE_TEXT_MAX).describe('One or two plain sentences.'),
});

export const NoteOut = z.object({
  notice: NoticeOut,
  project: z.string(),
  level: z.enum(['note', 'decision', 'risk']),
  recorded: z.boolean(),
});

export function logNote(deps: McpDeps, args: z.infer<typeof NoteIn>): CallToolResult {
  const target = writeTarget(deps, args.project);
  if (!target.ok) return target.result;
  const { project, session } = target;
  const text = withoutControls(args.text).trim();
  if (text === '') return failure('`text` needs at least one letter or digit.');
  const level = args.level ?? 'note';
  deps.submit({ ...base(session), kind: 'note.logged', level, text });
  const r = new Reply();
  r.add(`Your ${level} is recorded in the session log of ${r.d(project.root)}.`);
  return answer(r, { project: rootOf(project), level, recorded: true });
}

// --- checkpoint --------------------------------------------------------------------------------

export const CheckpointIn = z.object({
  project: ProjectArg,
  label: z.string().min(1).max(CHECKPOINT_LABEL_MAX).describe('What is in place at this point, in a few words.'),
});

export const CheckpointOut = z.object({
  notice: NoticeOut,
  project: z.string(),
  id: z.string(),
  label: z.string(),
  missing: z.array(z.string()),
});

export function checkpoint(deps: McpDeps, args: z.infer<typeof CheckpointIn>): CallToolResult {
  const target = writeTarget(deps, args.project);
  if (!target.ok) return target.result;
  const { project, session } = target;
  // Kept by the store as it is, not through the pipeline: filtered for secrets here.
  const label = redactClip(withoutControls(args.label).trim(), CHECKPOINT_LABEL_MAX);
  if (label === '') return failure('`label` needs at least one letter or digit.');
  // At most one git reference a minute per project from the agent (`AGENT_GIT_EVERY_MS`).
  const held = deps.checkpoints.gitHeldBack(project.id, 'agent');
  const row = deps.checkpoints.add(project.id, label, 'agent', session.id);
  const r = new Reply();
  r.add(
    `Checkpoint ${row.id} kept for ${r.d(project.root)}.`,
    !held
      ? "It records the moment and its label, with the scorecard, the map summary and the usage so far where the project has them. The code state is kept in the background as a git reference outside the branches: your files, the index and the branches stay as they are, and untracked files are only counted. Screenshots are taken in the background while the project's app runs."
      : "It records the moment and its label, with the scorecard, the map summary and the usage so far where the project has them. Your checkpoints of a project take a git reference at most once a minute, so this one keeps no code state; the last one that did still holds it. Screenshots are taken in the background while the project's app runs.",
    row.missing.length > 0 ? `Missing now: ${row.missing.join(', ')}.` : 'Nothing is missing.',
  );
  return answer(r, { project: rootOf(project), id: row.id, label, missing: [...row.missing] });
}

// --- next_task ---------------------------------------------------------------------------------

export const NextIn = z.object({ project: ProjectNeeded });

export const NextOut = z.object({
  notice: NoticeOut,
  project: z.string(),
  task: z.object({ id: z.string(), origin: z.enum(['manual', 'finding']), text: z.string() }).optional(),
  /** Tasks still waiting after this one. */
  waiting: z.number(),
});

/** The sentence every task the agent pulls begins with (decision 0028 item 12). */
export const TASK_LEAD = `The person sent this task through ${brand.name}.`;

export function nextTask(deps: McpDeps, args: z.infer<typeof NextIn>): CallToolResult {
  const target = writeTarget(deps, args.project, true);
  if (!target.ok) return target.result;
  const { project, session } = target;
  const row = deps.tasks.next(project.id, session.id);
  const waiting = deps.tasks.waiting(project.id).length;
  if (!row) {
    const r = new Reply();
    r.add(`The queue of ${r.d(project.root)} is empty: the person has sent no task.`);
    return answer(r, { project: rootOf(project), waiting });
  }
  // The person's own words are theirs (filtered for secrets when queued); a task drafted from
  // findings holds project values in markers.
  const body = row.task.origin === 'finding' && row.agentText !== undefined ? row.agentText : row.task.text;
  const text = hiddenForAgent(`${TASK_LEAD}\n${body}`);
  const r = new Reply();
  r.add(
    text,
    '',
    `This task is for ${r.d(project.root)}. When it is finished, call step_update with stepId ${row.task.id} and status done.${waiting > 0 ? ` ${waiting} more tasks are waiting.` : ''}`,
  );
  return answer(r, { project: rootOf(project), task: { id: row.task.id, origin: row.task.origin, text }, waiting });
}

// --- ask_user ----------------------------------------------------------------------------------

export const AskIn = z.object({
  project: ProjectNeeded,
  question: z.string().min(1).max(QUESTION_TEXT_MAX).describe('The question, in plain words.'),
  options: z
    .array(z.string().min(1).max(QUESTION_OPTION_MAX))
    .max(QUESTION_OPTIONS_MAX)
    .optional()
    .describe(`Up to ${QUESTION_OPTIONS_MAX} short answers to choose from.`),
});

export const AskOut = z.object({
  notice: NoticeOut,
  project: z.string(),
  questionId: z.string(),
  state: z.enum(['answered', 'waiting', 'expired']),
  answer: z.string().max(ANSWER_TEXT_MAX).optional(),
});

export async function askUser(
  deps: McpDeps,
  args: z.infer<typeof AskIn>,
  signal: AbortSignal | undefined,
): Promise<CallToolResult> {
  const target = writeTarget(deps, args.project, true);
  if (!target.ok) return target.result;
  const { project, session } = target;
  // Shown in the workshop and kept in memory, not through the pipeline: filtered for secrets here.
  const text = redactClip(withoutControls(args.question).trim(), QUESTION_TEXT_MAX);
  if (text === '') return failure('`question` needs at least one letter or digit.');
  const options = (args.options ?? [])
    .map((o) => redactClip(withoutControls(o).trim(), QUESTION_OPTION_MAX))
    .filter((o) => o !== '');
  const asked = deps.questions.ask({ projectId: project.id, sessionId: session.id, text, options });
  const q = (await deps.questions.wait(asked.id, deps.askWaitMs ?? ASK_WAIT_MS, signal)) ?? asked;
  const structured = { project: rootOf(project), questionId: q.id };
  const r = new Reply();
  if (q.state === 'answered') {
    deps.questions.delivered(q.id);
    // The person's own words, filtered for secrets when they answered.
    const said = hiddenForAgent(q.answer ?? '');
    r.add(`The person answered your question for ${r.d(project.root)}:`, said);
    return answer(r, { ...structured, state: 'answered', answer: said });
  }
  if (q.state === 'expired') {
    deps.questions.delivered(q.id);
    r.add(
      `No answer for ${r.d(project.root)}: the person did not answer within 10 minutes. Go on with your best judgement, or ask again later.`,
    );
    return answer(r, { ...structured, state: 'expired' });
  }
  r.add(
    `Still waiting for the person to answer your question for ${r.d(project.root)}; call ask_user again with the same project and question to keep waiting.`,
  );
  return answer(r, { ...structured, state: 'waiting' });
}

// --- registration ------------------------------------------------------------------------------

export function registerWriteTools(server: McpServer, deps: McpDeps): void {
  server.registerTool(
    'plan_report',
    {
      title: 'Report the plan',
      description:
        'Tells the person watching what your plan is. Call it once when you have a plan of several steps and again whenever the list of steps changes. Each step needs a stable id, a short title a non-developer understands, and a status.',
      inputSchema: PlanIn,
      outputSchema: PlanOut,
      annotations: { ...WRITES, idempotentHint: true },
    },
    (args) => guarded(deps, () => planReport(deps, args), args.project),
  );
  server.registerTool(
    'step_update',
    {
      title: 'Update a step',
      description:
        "Marks a step of your plan active, done, skipped or blocked, with a short note if useful. Call it as each step starts and ends; the person's progress bar and forecast follow it. With the id of a task from next_task and status done, it marks that task done.",
      inputSchema: StepIn2,
      outputSchema: StepOut,
      annotations: { ...WRITES, idempotentHint: true },
    },
    (args) => guarded(deps, () => stepUpdate(deps, args), args.project),
  );
  server.registerTool(
    'log_note',
    {
      title: 'Log a note',
      description:
        'Writes a short note, a decision you made and why, or a risk you see into the session log the person reads. Use it sparingly, for what the person should know.',
      inputSchema: NoteIn,
      outputSchema: NoteOut,
      annotations: { ...WRITES, idempotentHint: false },
    },
    (args) => guarded(deps, () => logNote(deps, args), args.project),
  );
  server.registerTool(
    'checkpoint',
    {
      title: 'Keep a checkpoint',
      description:
        'Marks a point the person can come back to, with a label of what works at that point. Call it after a step that leaves the project in a good state.',
      inputSchema: CheckpointIn,
      outputSchema: CheckpointOut,
      annotations: { ...WRITES, idempotentHint: false },
    },
    (args) => guarded(deps, () => checkpoint(deps, args), args.project),
  );
  server.registerTool(
    'next_task',
    {
      title: 'Next task',
      description:
        "Takes the oldest task the person queued for this project. Pass `project`: the absolute path of the folder you work in. Call it when you have finished what you were asked and are idle. When the task is done, call step_update with the task's id and status done.",
      inputSchema: NextIn,
      outputSchema: NextOut,
      annotations: { ...WRITES, idempotentHint: false },
    },
    (args) => guarded(deps, () => nextTask(deps, args), args.project),
  );
  server.registerTool(
    'ask_user',
    {
      title: 'Ask the person',
      description: `Asks the person a question when you cannot go on without their choice, optionally with answers to choose from. If your client has its own tool for asking the user, use that one: this tool is for when the person follows the work in ${brand.name} away from the terminal. Pass \`project\`: the absolute path of the folder you work in. It waits up to 50 seconds; if they have not answered yet, call it again with the same project and question. After 10 minutes without an answer it says so; then use your best judgement.`,
      inputSchema: AskIn,
      outputSchema: AskOut,
      annotations: { ...WRITES, idempotentHint: true },
    },
    (args, ctx: ServerContext) => guarded(deps, () => askUser(deps, args, ctx.mcpReq.signal), args.project),
  );
}
