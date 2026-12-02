// The "Bütçe" section of the Connection page (docs/15 §3, decision 0031 items 1, 10 and 18): the
// thresholds of the four kinds, each warning or stopping once the turn ends, added, edited and removed
// and saved as a whole list; and how far each has come, as the engine counts it. A source not
// measured yet says so and raises nothing.
import {
  BUDGET_KINDS,
  BUDGET_THRESHOLDS_MAX,
  BUDGET_WINDOWS,
  type BudgetAction,
  type BudgetItem,
  type BudgetKind,
  type BudgetThreshold,
  formatCount,
  formatUsd,
  type Lang,
} from '@seyir/core';
import { useState } from 'react';
import { saveThresholds, useBudget, useGuard } from '../control-data.ts';
import { useProjects, useSettings } from '../data.ts';
import { GlossedText } from '../gloss.tsx';
import {
  draftOf,
  saveDraft,
  stopsOnBudget,
  type ThresholdDraft,
  type ThresholdProblem,
  thresholdProblemKey,
} from '../guard-model.ts';
import { formatNumber, formatPercent, useT, windowName } from '../i18n.ts';
import { useUi } from '../store.ts';
import { Bar, Button, Card, ToneIcon } from '../ui.tsx';
import { HookPanel } from './guard.tsx';

/** An amount of the threshold's own unit: tokens, list-price dollars, or a share. */
function amount(kind: BudgetKind, n: number, lang: Lang): string {
  if (kind === 'dayCost') return formatUsd(n, lang);
  if (kind === 'windowPct') return formatPercent(n, lang);
  return formatCount(n, lang);
}

const FIELD = 'max-w-full rounded-md border border-line bg-panel px-2 py-1 text-ink';

function ThresholdForm({
  list,
  editing,
  projectId,
  saving,
  onSave,
  onCancel,
}: {
  list: readonly BudgetThreshold[];
  editing: string | undefined;
  projectId: string | undefined;
  saving: boolean;
  onSave: (next: BudgetThreshold[]) => void;
  onCancel: () => void;
}) {
  const t = useT();
  const lang = useUi((s) => s.lang);
  const projects = useProjects().data?.items ?? [];
  const [draft, setDraft] = useState<ThresholdDraft>(() =>
    draftOf(
      list.find((x) => x.id === editing),
      projectId,
    ),
  );
  const [problem, setProblem] = useState<ThresholdProblem>();
  const change = (c: Partial<ThresholdDraft>) => {
    setProblem(undefined);
    setDraft((d) => ({ ...d, ...c }));
  };
  const project = draft.projectId ?? projects[0]?.id;
  const submit = () => {
    const r = saveDraft(list, { ...draft, projectId: project }, editing);
    if (!r.ok) {
      setProblem(r.problem);
      return;
    }
    onSave(r.list);
  };

  return (
    <div
      className="mt-2 flex flex-col gap-2 rounded-md border border-line bg-panel-2 p-3"
      data-testid="budget-form"
      data-editing={editing ?? 'new'}
    >
      <label className="flex flex-col gap-1">
        <span className="text-[12px] text-muted">{t('ui.budget.form.kind')}</span>
        <select
          className={FIELD}
          value={draft.kind}
          onChange={(e) => change({ kind: e.target.value as BudgetKind })}
          data-testid="budget-kind"
        >
          {BUDGET_KINDS.map((k) => (
            <option key={k} value={k}>
              {t(`ui.budget.kind.${k}`)}
            </option>
          ))}
        </select>
        <span className="text-[12px] text-muted" data-testid="budget-kind-what">
          <GlossedText text={t(`ui.budget.kind.${draft.kind}.what`)} />
        </span>
      </label>
      {draft.kind === 'windowPct' && (
        <label className="flex flex-col gap-1">
          <span className="text-[12px] text-muted">{t('ui.budget.form.window')}</span>
          <select
            className={FIELD}
            value={draft.window}
            onChange={(e) => change({ window: e.target.value as ThresholdDraft['window'] })}
            data-testid="budget-window"
          >
            {BUDGET_WINDOWS.map((w) => (
              <option key={w} value={w}>
                {windowName(w, lang)}
              </option>
            ))}
          </select>
        </label>
      )}
      {draft.kind === 'projectTokens' && (
        <label className="flex flex-col gap-1">
          <span className="text-[12px] text-muted">{t('ui.budget.form.project')}</span>
          <select
            className={FIELD}
            value={project ?? ''}
            onChange={(e) => change({ projectId: e.target.value })}
            data-testid="budget-project"
          >
            {projects.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
              </option>
            ))}
          </select>
        </label>
      )}
      <label className="flex flex-col gap-1">
        <span className="text-[12px] text-muted">{t(`ui.budget.form.limit.${draft.kind}`)}</span>
        <input
          type="number"
          inputMode="decimal"
          min={draft.kind === 'windowPct' ? 1 : 0}
          max={draft.kind === 'windowPct' ? 100 : undefined}
          step={draft.kind === 'dayCost' ? 0.01 : 1}
          className={`num w-48 ${FIELD}`}
          value={draft.limit}
          onChange={(e) => change({ limit: e.target.value })}
          data-testid="budget-limit"
        />
      </label>
      <label className="flex flex-col gap-1">
        <span className="text-[12px] text-muted">{t('ui.budget.form.action')}</span>
        <select
          className={FIELD}
          value={draft.action}
          onChange={(e) => change({ action: e.target.value as BudgetAction })}
          data-testid="budget-action"
        >
          <option value="warn">{t('ui.budget.action.warn')}</option>
          <option value="stop">{t('ui.budget.action.stop')}</option>
        </select>
        {draft.action === 'stop' && <span className="text-[12px] text-muted">{t('ui.budget.action.stop.what')}</span>}
      </label>
      {problem && (
        <p className="text-[12px] text-bad" role="alert" data-testid="budget-form-problem">
          {t(thresholdProblemKey(problem), { max: BUDGET_THRESHOLDS_MAX })}
        </p>
      )}
      <div className="flex flex-wrap gap-2">
        <Button kind="primary" onClick={submit} disabled={saving} testId="budget-save">
          {t('ui.budget.save')}
        </Button>
        <Button kind="quiet" onClick={onCancel} disabled={saving} testId="budget-cancel">
          {t('ui.budget.cancel')}
        </Button>
      </div>
    </div>
  );
}

/** How far one threshold has come for one scope; a source not measured yet says so. */
function Item({ item }: { item: BudgetItem }) {
  const t = useT();
  const lang = useUi((s) => s.lang);
  const voice = useUi((s) => s.voice);
  if (!item.known) {
    return (
      <p className="text-[12px] text-muted" data-testid="budget-item" data-known="false">
        {t('ui.budget.unknown')}
      </p>
    );
  }
  // The day's amount is priced at list price, so it is said to be an estimate.
  const used = t(item.kind === 'dayCost' ? 'ui.budget.used.dayCost' : 'ui.budget.used', {
    used: amount(item.kind, item.used, lang),
    limit: amount(item.kind, item.effectiveLimit, lang),
    pct: item.pct,
  });
  const scope = item.day ?? item.sessionId ?? item.projectId;
  return (
    <div className="flex flex-col gap-1" data-testid="budget-item" data-known="true" data-pct={item.pct}>
      <p className="flex flex-wrap items-center gap-x-2 text-[12px]">
        <span data-testid="budget-used">{used}</span>
        {voice === 'expert' && scope && <span className="font-mono text-muted [overflow-wrap:anywhere]">{scope}</span>}
      </p>
      {/* A full threshold is a limit reached, not an error: it waits for the person (no red). */}
      <Bar pct={item.pct} tone={item.pct >= 80 ? 'wait' : 'work'} label={used} />
      {item.effectiveLimit !== item.limit && (
        <p className="text-[12px] text-muted" data-testid="budget-raised">
          {t('ui.budget.raised', { limit: amount(item.kind, item.limit, lang) })}
        </p>
      )}
    </div>
  );
}

export function BudgetCard({ projectId }: { projectId: string | undefined }) {
  const t = useT();
  const lang = useUi((s) => s.lang);
  const settings = useSettings();
  const budget = useBudget(projectId);
  const hook = useGuard().data?.hook;
  const projects = useProjects().data?.items ?? [];
  // `new` while a threshold is being added, a threshold's id while it is being edited.
  const [editing, setEditing] = useState<string>();
  const [state, setState] = useState<'idle' | 'saving' | 'saved' | 'failed'>('idle');
  const list = settings.data?.budget.thresholds ?? [];
  const items = budget.data?.items ?? [];
  // A stop threshold stops nothing without the guard hook's request entry (docs/15 §3).
  const hookMissing = hook === 'off' || hook === 'partial';

  const write = (next: BudgetThreshold[]) => {
    setState('saving');
    saveThresholds(next).then(
      () => {
        setState('saved');
        setEditing(undefined);
      },
      () => setState('failed'),
    );
  };
  const limitText = (th: BudgetThreshold): string => {
    const n = amount(th.kind, th.limit, lang);
    if (th.kind === 'windowPct') {
      return t('ui.budget.limit.windowPct', {
        window: windowName(th.window ?? 'five_hour', lang),
        n: formatNumber(th.limit, lang),
      });
    }
    if (th.kind === 'projectTokens') {
      const name = projects.find((p) => p.id === th.projectId)?.name ?? th.projectId ?? '—';
      return t('ui.budget.limit.projectTokens', { project: name, n });
    }
    return t(`ui.budget.limit.${th.kind}`, { n });
  };

  let body: React.ReactNode;
  if (settings.isError) body = <p className="text-bad">{t('ui.error.load')}</p>;
  else if (!settings.data) body = <p className="text-muted">{t('ui.loading')}</p>;
  else {
    body = (
      <div className="flex flex-col gap-2">
        {budget.data?.blocking && (
          <p
            className="flex items-start gap-2 text-[13px] text-wait"
            data-testid="budget-blocking"
            data-hook={hookMissing ? 'missing' : 'on'}
          >
            <ToneIcon tone="wait" className="mt-[3px]" />
            <span>{t(hookMissing ? 'ui.budget.blocking.noHook' : 'ui.budget.blocking')}</span>
          </p>
        )}
        {(budget.data?.continued ?? 0) > 0 && (
          <p className="flex items-start gap-2 text-[13px]" data-testid="budget-continued">
            <ToneIcon tone="info" className="mt-[3px]" />
            <span>{t('ui.budget.continued', { count: budget.data?.continued ?? 0 })}</span>
          </p>
        )}
        {stopsOnBudget(list) && <HookPanel levels={{}} thresholds={list} prefix="budget-guard" canRemove={false} />}
        {list.length === 0 ? (
          <p className="text-muted" data-testid="budget-none">
            {t('ui.budget.none')}
          </p>
        ) : (
          <ul className="flex flex-col divide-y divide-line" data-testid="budget-thresholds">
            {list.map((th) => {
              const mine = items.filter((i) => i.thresholdId === th.id);
              return (
                <li
                  key={th.id}
                  className="flex flex-col gap-1 py-2 first:pt-0 last:pb-0"
                  data-testid="budget-threshold"
                  data-id={th.id}
                  data-kind={th.kind}
                  data-action={th.action}
                >
                  <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1">
                    <span className="font-medium">{t(`ui.budget.kind.${th.kind}`)}</span>
                    <span className="text-[12px] text-muted" data-testid="budget-threshold-action">
                      {t(`ui.budget.action.${th.action}`)}
                    </span>
                  </div>
                  <p className="text-[13px]" data-testid="budget-threshold-limit">
                    {limitText(th)}
                  </p>
                  {budget.isError || !budget.data ? (
                    <p className="text-[12px] text-muted">{t('ui.budget.noStatus')}</p>
                  ) : (
                    mine.map((i) => <Item key={`${i.sessionId ?? ''}:${i.projectId ?? ''}:${i.day ?? ''}`} item={i} />)
                  )}
                  {editing === th.id ? (
                    <ThresholdForm
                      list={list}
                      editing={th.id}
                      projectId={projectId}
                      saving={state === 'saving'}
                      onSave={write}
                      onCancel={() => setEditing(undefined)}
                    />
                  ) : (
                    <div className="flex flex-wrap gap-2 pt-1">
                      <Button onClick={() => setEditing(th.id)} disabled={editing !== undefined} testId="budget-edit">
                        {t('ui.budget.edit')}
                      </Button>
                      <Button
                        kind="danger"
                        onClick={() => write(list.filter((x) => x.id !== th.id))}
                        disabled={editing !== undefined || state === 'saving'}
                        testId="budget-remove"
                      >
                        {t('ui.budget.remove')}
                      </Button>
                    </div>
                  )}
                </li>
              );
            })}
          </ul>
        )}
        {editing === 'new' ? (
          <ThresholdForm
            list={list}
            editing={undefined}
            projectId={projectId}
            saving={state === 'saving'}
            onSave={write}
            onCancel={() => setEditing(undefined)}
          />
        ) : list.length < BUDGET_THRESHOLDS_MAX ? (
          <div>
            <Button onClick={() => setEditing('new')} disabled={editing !== undefined} testId="budget-add">
              {t('ui.budget.add')}
            </Button>
          </div>
        ) : (
          <p className="text-[12px] text-muted" data-testid="budget-full">
            {t('ui.budget.full', { max: BUDGET_THRESHOLDS_MAX })}
          </p>
        )}
      </div>
    );
  }

  return (
    <Card title={t('ui.budget.title')} testId="connection-budget">
      <p className="mb-2">
        <GlossedText text={t('ui.budget.intro')} />
      </p>
      {body}
      <p className="mt-1 text-[12px]" role="status" data-testid="budget-status" data-state={state}>
        {state === 'saving' && <span className="text-muted">{t('ui.budget.saving')}</span>}
        {state === 'saved' && <span className="text-good">{t('ui.budget.saved')}</span>}
        {state === 'failed' && <span className="text-bad">{t('ui.budget.failed')}</span>}
      </p>
    </Card>
  );
}
