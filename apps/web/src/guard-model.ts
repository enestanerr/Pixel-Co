// The rules behind A11's screens before anything is drawn (docs/15, decision 0031): which rules need
// the guard hook, the rule a risky-command alert can be allowed for, the publishing branches and the
// budget thresholds as the person edits them, the report's route and file name, and the git part of a
// checkpoint in words. Pure: no request, no clock.
import {
  type Alert,
  BUDGET_THRESHOLDS_MAX,
  type BUDGET_WINDOWS,
  type BudgetAction,
  type BudgetKind,
  type BudgetThreshold,
  type CheckpointGit,
  GUARD_BRANCHES_MAX,
  GUARD_RULES,
  GUARD_TARGET_MAX,
  type GuardAllowBody,
  type GuardLevel,
  type GuardRule,
  type MessageKey,
  REPORT_FILE_NAME,
  REPORT_FORMATS_BY_KIND,
  type ReportFormat,
  type ReportKind,
  type ReportRequest,
} from '@seyir/core';

// --- The guard ------------------------------------------------------------------------------------

/** The rules whose level needs the guard hook (`ask`, `stop`), in rule order. */
export function rulesNeedingHook(levels: Partial<Record<GuardRule, GuardLevel>>): GuardRule[] {
  return GUARD_RULES.filter((r) => levels[r] === 'ask' || levels[r] === 'stop');
}

/** Whether a budget threshold stops the next request: only the guard hook's request entry can do that. */
export function stopsOnBudget(thresholds: readonly Pick<BudgetThreshold, 'action'>[]): boolean {
  return thresholds.some((t) => t.action === 'stop');
}

/**
 * A rule asks or stops, or a budget threshold stops, while the hook is not wholly there: say so and
 * offer to install it (the budget's stop works only through the hook's request entry, docs/15 §3).
 */
export function needsHook(
  levels: Partial<Record<GuardRule, GuardLevel>>,
  hook: 'on' | 'partial' | 'off',
  thresholds: readonly Pick<BudgetThreshold, 'action'>[] = [],
): boolean {
  return hook !== 'on' && (rulesNeedingHook(levels).length > 0 || stopsOnBudget(thresholds));
}

/**
 * The guard rule a risky command's alert names, from the classifier's class (docs/15 §2.2: E-01…E-05
 * come from its risky classes). A class with no rule of its own (a project task that runs a risky
 * script) has none, and the alert offers no allowance.
 */
const SUBJECT_RULE: Readonly<Record<string, GuardRule>> = {
  'narrator.cmd.delete-recursive': 'E-01',
  'narrator.cmd.git-force-push': 'E-02',
  'narrator.cmd.git-reset-hard': 'E-03',
  'narrator.cmd.db-drop': 'E-04',
  'narrator.cmd.db-reset': 'E-04',
  'narrator.cmd.pipe-to-shell': 'E-05',
};

/**
 * "Allow this command in this session" for a U-08 alert (decision 0031 item 8): its session, its rule
 * (the engine's `guardRule`; an alert from before A11 has only the class to go by) and the filtered
 * target it names, which is what the engine compares. Nothing for any other alert, the account's, one
 * that lacks the target or a rule, or one whose target was cut to fit (the engine would not apply it).
 */
export function allowanceOf(a: Alert): GuardAllowBody | undefined {
  if (a.rule !== 'U-08' || a.account || a.sessionId === '' || !a.detail) return undefined;
  const rule =
    a.guardRule ?? (a.subject && Object.hasOwn(SUBJECT_RULE, a.subject) ? SUBJECT_RULE[a.subject] : undefined);
  if (!rule || a.guardClipped || a.detail.length > GUARD_TARGET_MAX) return undefined;
  return { sessionId: a.sessionId, rule, target: a.detail };
}

/**
 * "Continue this once" for a U-12 alert: only when a stop threshold is full (its 100% alert), which is
 * when the next request is stopped; the session it belongs to. Nothing for the 80% alert, a threshold
 * that only alerts, an alert that does not say which (from before the alert carried it), or no session.
 */
export function continueOf(a: Alert): { sessionId: string } | undefined {
  if (a.rule !== 'U-12' || a.sessionId === '') return undefined;
  if (a.budget?.action !== 'stop' || a.budget.share < 100) return undefined;
  return { sessionId: a.sessionId };
}

/** A branch name as the contract takes it (guard.ts): no character a pattern or a shell would read. */
const BRANCH = /^[A-Za-z0-9._/-]{1,100}$/;

export type BranchResult = { ok: true; list: string[] } | { ok: false; problem: 'bad' | 'twice' | 'full' };

/** Adds a branch the person typed (trimmed) to the list, or says why not. */
export function addBranch(list: readonly string[], typed: string): BranchResult {
  const name = typed.trim();
  if (!BRANCH.test(name)) return { ok: false, problem: 'bad' };
  if (list.includes(name)) return { ok: false, problem: 'twice' };
  if (list.length >= GUARD_BRANCHES_MAX) return { ok: false, problem: 'full' };
  return { ok: true, list: [...list, name] };
}

// --- The budget -----------------------------------------------------------------------------------

const ID_BASE: Readonly<Record<BudgetKind, string>> = {
  sessionTokens: 'session',
  dayCost: 'day',
  windowPct: 'window',
  projectTokens: 'project',
};

/** A new threshold's id: its kind's word and the first free number (`session-1`, `session-2`, …). */
export function nextThresholdId(list: readonly BudgetThreshold[], kind: BudgetKind): string {
  const taken = new Set(list.map((t) => t.id));
  let n = 1;
  while (taken.has(`${ID_BASE[kind]}-${n}`)) n += 1;
  return `${ID_BASE[kind]}-${n}`;
}

/** A threshold as the form holds it: the limit as typed. */
export interface ThresholdDraft {
  kind: BudgetKind;
  limit: string;
  action: BudgetAction;
  window: (typeof BUDGET_WINDOWS)[number];
  projectId: string | undefined;
}

export type ThresholdProblem = 'badLimit' | 'badTokens' | 'badPct' | 'noProject' | 'full';

const PROBLEM_KEY: Readonly<Record<ThresholdProblem, MessageKey>> = {
  badLimit: 'ui.budget.form.badLimit',
  badTokens: 'ui.budget.form.badTokens',
  badPct: 'ui.budget.form.badPct',
  noProject: 'ui.budget.form.noProject',
  full: 'ui.budget.full',
};

export const thresholdProblemKey = (p: ThresholdProblem): MessageKey => PROBLEM_KEY[p];

/** The form for a new threshold, or for one being edited. */
export function draftOf(t: BudgetThreshold | undefined, projectId: string | undefined): ThresholdDraft {
  if (!t) return { kind: 'sessionTokens', limit: '', action: 'warn', window: 'five_hour', projectId };
  return {
    kind: t.kind,
    limit: String(t.limit),
    action: t.action,
    window: t.window ?? 'five_hour',
    projectId: t.projectId ?? projectId,
  };
}

/**
 * The list with the draft saved in it: in the place of `editing`, or added at the end with a new id.
 * The limit is a whole number of tokens, a dollar amount above zero, or a share from 1 to 100; a
 * project threshold names its project, a window threshold its window, and no other carries either.
 */
export function saveDraft(
  list: readonly BudgetThreshold[],
  draft: ThresholdDraft,
  editing: string | undefined,
): { ok: true; list: BudgetThreshold[] } | { ok: false; problem: ThresholdProblem } {
  const text = draft.limit.trim().replace(',', '.');
  const limit = text === '' ? Number.NaN : Number(text);
  if (!Number.isFinite(limit) || limit <= 0) return { ok: false, problem: 'badLimit' };
  if ((draft.kind === 'sessionTokens' || draft.kind === 'projectTokens') && !Number.isInteger(limit)) {
    return { ok: false, problem: 'badTokens' };
  }
  if (draft.kind === 'windowPct' && (limit < 1 || limit > 100)) return { ok: false, problem: 'badPct' };
  if (draft.kind === 'projectTokens' && !draft.projectId) return { ok: false, problem: 'noProject' };
  const old = editing === undefined ? undefined : list.find((t) => t.id === editing);
  if (!old && list.length >= BUDGET_THRESHOLDS_MAX) return { ok: false, problem: 'full' };
  const id =
    old && old.kind === draft.kind ? old.id : nextThresholdId(old ? list.filter((t) => t !== old) : list, draft.kind);
  const threshold: BudgetThreshold = {
    id,
    kind: draft.kind,
    limit,
    action: draft.action,
    ...(draft.kind === 'projectTokens' && draft.projectId ? { projectId: draft.projectId } : {}),
    ...(draft.kind === 'windowPct' ? { window: draft.window } : {}),
  };
  return { ok: true, list: old ? list.map((t) => (t === old ? threshold : t)) : [...list, threshold] };
}

// --- Reports --------------------------------------------------------------------------------------

/** Where a report is asked for: the day report is the engine's, the others the project's. */
export function reportPath(projectId: string, kind: ReportKind): string {
  return kind === 'day' ? '/api/v1/reports' : `/api/v1/projects/${encodeURIComponent(projectId)}/reports`;
}

/** The request body; only what the kind needs, expert detail as the box says (off by default). */
export function reportRequest(
  kind: ReportKind,
  format: ReportFormat,
  opts: { expert: boolean; lang: ReportRequest['lang']; sessionId?: string | undefined; day?: string | undefined },
): ReportRequest | undefined {
  if (!REPORT_FORMATS_BY_KIND[kind].includes(format)) return undefined;
  if (kind === 'session' && !opts.sessionId) return undefined;
  if (kind === 'day' && !(opts.day && /^\d{4}-\d{2}-\d{2}$/.test(opts.day))) return undefined;
  return {
    kind,
    format,
    expert: opts.expert,
    ...(opts.lang ? { lang: opts.lang } : {}),
    ...(kind === 'session' && opts.sessionId ? { sessionId: opts.sessionId } : {}),
    ...(kind === 'day' && opts.day ? { day: opts.day } : {}),
  };
}

/** `filename="x.md"` from the reply, held to the contract's name and the format asked for. */
const DISPOSITION = /filename="?([^";]{1,120})"?/i;

/** The file name to save as: the engine's suggestion when it is a plain name of the right kind. */
export function reportFileName(disposition: string | null, kind: ReportKind, format: ReportFormat): string {
  const name = disposition ? DISPOSITION.exec(disposition)?.[1]?.trim() : undefined;
  if (name && REPORT_FILE_NAME.test(name) && name.endsWith(`.${format}`)) return name;
  return `${kind}-report.${format}`;
}

/** Why a report did not come, in words: the route's refusal by status and detail. */
export function reportProblem(status: number, code: string | undefined, detail: string | undefined): MessageKey {
  if (code === 'wrong-type') return 'ui.report.failed.type';
  if (status === 404) return 'ui.report.failed.notFound';
  if (status === 422) return detail === 'format' ? 'ui.report.failed.format' : 'ui.report.failed.invalid';
  if (status === 400) return 'ui.report.failed.invalid';
  if (status === 413) return 'ui.report.failed.tooLarge';
  if (status === 503) return 'ui.report.failed.unavailable';
  return 'ui.report.failed';
}

/** A local calendar day, `YYYY-MM-DD`, as the day report takes it. */
export function localDay(at: Date): string {
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${at.getFullYear()}-${pad(at.getMonth() + 1)}-${pad(at.getDate())}`;
}

// --- Checkpoints ----------------------------------------------------------------------------------

/** The git part of a checkpoint in one sentence. */
export function gitSentence(git: CheckpointGit): MessageKey {
  if (git.kind === 'clean') return 'ui.checkpoint.git.clean';
  if (git.kind === 'stash') return 'ui.checkpoint.git.stash';
  return git.reason ? `ui.checkpoint.git.none.${git.reason}` : 'ui.checkpoint.git.none';
}

/** The first seven characters of an object id, as git shows them. */
export const shortSha = (sha: string): string => sha.slice(0, 7);
