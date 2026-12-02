// A11's readings and writes (docs/18 §6, decision 0031): the guard's state and the one-session
// allowance, the guard hook's setup plan (applied through the setup's own apply route), the budget's
// state and "continue this once", the settings parts they change, and the reports, which come as files
// over the token header and are saved where the browser's own dialog says.
import {
  BudgetStatus,
  type BudgetThreshold,
  type GuardAllowBody,
  type GuardLevel,
  type GuardRule,
  GuardState,
  type Lang,
  REPORT_CONTENT_TYPES,
  type ReportKind,
  type ReportRequest,
  SetupPlan,
} from '@seyir/core';
import { useQuery } from '@tanstack/react-query';
import { anyBody, request, requestDownload } from './api.ts';
import { keys, patchSettings, queryClient } from './data.ts';
import { reportFileName, reportPath } from './guard-model.ts';

export const controlKeys = {
  guard: ['guard'] as const,
  budget: (projectId: string | undefined) => ['budget', projectId ?? ''] as const,
};

/** How often the budget's state is read again while a page shows it. */
export const BUDGET_EVERY_MS = 30_000;

/** The levels, whether the guard hook is installed, and this run's allowances. */
export const useGuard = () =>
  useQuery({ queryKey: controlKeys.guard, queryFn: () => request('/api/v1/guard', GuardState), retry: false });

/** Every threshold as it stands; for one project when the page has one. */
export const useBudget = (projectId: string | undefined) =>
  useQuery({
    queryKey: controlKeys.budget(projectId),
    queryFn: () => request('/api/v1/budget', BudgetStatus, { query: { project: projectId } }),
    refetchInterval: BUDGET_EVERY_MS,
    retry: false,
  });

async function guardChanged(): Promise<void> {
  await queryClient.invalidateQueries({ queryKey: controlKeys.guard });
}

/** One rule's level; the other rules keep theirs (decision 0031 item 1). */
export async function saveGuardLevel(rule: GuardRule, level: GuardLevel): Promise<void> {
  await patchSettings({ guard: { levels: { [rule]: level } } });
  await guardChanged();
}

/** The branches a push to which counts as publishing (E-08), as a whole list. */
export async function saveBranches(publishBranches: string[]): Promise<void> {
  await patchSettings({ guard: { publishBranches } });
  await guardChanged();
}

/** The thresholds, as a whole list (decision 0031 item 1). */
export async function saveThresholds(thresholds: BudgetThreshold[]): Promise<void> {
  await patchSettings({ budget: { thresholds } });
  await queryClient.invalidateQueries({ queryKey: ['budget'] });
}

/** What installing (`on`) or removing the guard hook would write; nothing is written yet. */
export const planGuard = (on: boolean, lang: Lang) =>
  request('/api/v1/setup/guard/plan', SetupPlan, {
    method: 'POST',
    body: { agent: 'claude-code', on },
    query: { lang },
  });

/** After the guard plan was written: the hook's state and the connection's are read again. */
export async function guardWritten(lang: Lang): Promise<void> {
  await Promise.all([guardChanged(), queryClient.invalidateQueries({ queryKey: keys.setup(lang) })]);
}

/** "Allow this command in this session": the rule stays quiet for it there; not a permission. */
export async function allowCommand(body: GuardAllowBody): Promise<void> {
  await request('/api/v1/guard/allow', anyBody, { method: 'POST', body });
  await guardChanged();
}

/** "Continue this once": the session's limits go up by a fifth of the first limit. */
export async function continueBudget(sessionId: string): Promise<BudgetStatus> {
  const status = await request('/api/v1/budget/continue', BudgetStatus, { method: 'POST', body: { sessionId } });
  await queryClient.invalidateQueries({ queryKey: ['budget'] });
  return status;
}

/**
 * A report as a file: asked with the token in the header (never in an address), checked to be of
 * its format's type, and handed to the browser to save through an `<a download>`. Returns the name.
 */
export async function downloadReport(projectId: string, req: ReportRequest): Promise<string> {
  const type = REPORT_CONTENT_TYPES[req.format].split(';')[0] ?? '';
  const file = await requestDownload(reportPath(projectId, req.kind), req, type);
  const name = reportFileName(file.disposition, req.kind as ReportKind, req.format);
  saveBlob(file.blob, name);
  return name;
}

/** Hands a blob to the browser's own download, under `name`; the object address is freed afterwards. */
export function saveBlob(blob: Blob, name: string): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  a.rel = 'noopener';
  a.hidden = true;
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}
