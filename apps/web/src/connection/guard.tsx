// The "Koruma" section of the Connection page (docs/15 §2, decision 0031 items 1–3, 8 and 18): each
// safety-belt rule with its plain explanation and its level, the branches that count as publishing,
// and the guard hook's state. Ask and Stop work only with the guard hook installed; while it is not,
// the section says so and offers its setup plan, shown and approved like every other write. The
// section says plainly that the belt draws attention and guarantees nothing.
import {
  type BudgetThreshold,
  formatList,
  GUARD_BRANCHES_MAX,
  GUARD_DEFAULT_LEVELS,
  GUARD_LEVELS,
  GUARD_RULES,
  type GuardLevel,
  type GuardRule,
  type SetupApplied,
  type SetupPlan,
} from '@seyir/core';
import { useState } from 'react';
import { agentName } from '../agents.ts';
import { guardWritten, planGuard, saveBranches, saveGuardLevel, useGuard } from '../control-data.ts';
import { applyPlan, useSettings } from '../data.ts';
import { GlossedText } from '../gloss.tsx';
import { addBranch, needsHook, rulesNeedingHook, stopsOnBudget } from '../guard-model.ts';
import { useT } from '../i18n.ts';
import { useUi } from '../store.ts';
import { Button, Card, Segmented, ToneIcon } from '../ui.tsx';
import { PlanShown, writeProblem } from './plan.tsx';

const AGENT = agentName('claude-code');
type Levels = Readonly<Record<GuardRule, GuardLevel>>;
type Saving = 'idle' | 'saving' | 'saved' | 'failed';

function SaveStatus({ state, testId }: { state: Saving; testId: string }) {
  const t = useT();
  return (
    <p className="text-[12px]" role="status" data-testid={testId} data-state={state}>
      {state === 'saving' && <span className="text-muted">{t('ui.guard.saving')}</span>}
      {state === 'saved' && <span className="text-good">{t('ui.guard.saved')}</span>}
      {state === 'failed' && <span className="text-bad">{t('ui.guard.failed')}</span>}
    </p>
  );
}

/** The four levels and what each does. */
function Legend() {
  const t = useT();
  return (
    <div className="rounded-md border border-line bg-panel-2 p-2 text-[12px]" data-testid="guard-legend">
      <p className="mb-1 font-semibold text-muted">{t('ui.guard.levels')}</p>
      <dl className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-3 gap-y-1">
        {GUARD_LEVELS.map((l) => (
          <div key={l} className="contents">
            <dt className="font-semibold">{t(`ui.guard.level.${l}`)}</dt>
            <dd className="text-muted">{t(`ui.guard.level.${l}.what`, { agent: AGENT })}</dd>
          </div>
        ))}
      </dl>
    </div>
  );
}

type HookStep = 'idle' | 'planning' | 'ready' | 'writing' | 'done' | 'failed';

/**
 * The guard hook: installed, half installed, or not; with Ask or Stop chosen, or a budget threshold
 * that stops, and the hook not wholly there, the section says so and offers to install it. The plan is
 * shown, approved and written by the setup's own route, with a backup; removing it goes the same way.
 * The budget card shows the same panel under its own `prefix`, without the remove button.
 */
export function HookPanel({
  levels,
  thresholds,
  prefix = 'guard',
  canRemove = true,
}: {
  levels: Partial<Record<GuardRule, GuardLevel>>;
  thresholds: readonly BudgetThreshold[];
  prefix?: string;
  canRemove?: boolean;
}) {
  const t = useT();
  const lang = useUi((s) => s.lang);
  const guard = useGuard();
  const [step, setStep] = useState<HookStep>('idle');
  const [on, setOn] = useState(true);
  const [plan, setPlan] = useState<SetupPlan>();
  const [applied, setApplied] = useState<SetupApplied>();
  const [problem, setProblem] = useState<string>();
  const hook = guard.data?.hook;
  const needing = rulesNeedingHook(levels);
  const need = hook !== undefined && needsHook(levels, hook, thresholds);
  const needRules = need && needing.length > 0;
  const needBudget = need && stopsOnBudget(thresholds);
  const state = guard.isError ? 'unknown' : (hook ?? 'loading');

  const reset = () => {
    setPlan(undefined);
    setApplied(undefined);
    setProblem(undefined);
    setStep('idle');
  };
  const makePlan = (install: boolean) => {
    setOn(install);
    setStep('planning');
    setProblem(undefined);
    planGuard(install, lang)
      .then((p) => {
        setPlan(p);
        setStep('ready');
      })
      .catch(() => {
        setProblem(t('ui.setup.planFailed'));
        setStep('failed');
      });
  };
  const write = () => {
    if (!plan?.planId) return;
    setStep('writing');
    applyPlan(plan.planId)
      .then(async (a) => {
        setApplied(a);
        setStep('done');
        await guardWritten(lang);
      })
      .catch((err: unknown) => {
        setProblem(writeProblem(err, t, plan));
        setStep('failed');
      });
  };

  let stateText: string;
  if (state === 'unknown') stateText = t('ui.guard.hook.unknown');
  else if (state === 'loading') stateText = t('ui.loading');
  else stateText = t(`ui.guard.hook.${state}`);

  return (
    <section
      className="flex flex-col gap-2 rounded-md border border-line p-3"
      aria-label={t('ui.guard.hook')}
      data-testid={`${prefix}-hook`}
      data-state={state}
    >
      <p className="flex items-center gap-1.5 font-medium">
        <ToneIcon tone={hook === 'on' ? 'good' : hook === 'partial' || need ? 'wait' : 'info'} />
        {t('ui.guard.hook')}
      </p>
      <p className="text-[13px]" data-testid={`${prefix}-hook-state`}>
        {stateText}
      </p>
      {needRules && (
        <p className="flex items-start gap-2 text-[13px] text-wait" role="note" data-testid={`${prefix}-hook-need`}>
          <ToneIcon tone="wait" className="mt-[3px]" />
          <span>
            {t('ui.guard.hook.need', {
              rules: formatList(
                needing.map((r) => t(`ui.guard.rule.${r}`)),
                lang,
              ),
            })}
          </span>
        </p>
      )}
      {needBudget && (
        <p
          className="flex items-start gap-2 text-[13px] text-wait"
          role="note"
          data-testid={`${prefix}-hook-need-budget`}
        >
          <ToneIcon tone="wait" className="mt-[3px]" />
          <span>{t('ui.guard.hook.needBudget')}</span>
        </p>
      )}
      {(step === 'idle' || step === 'planning') && (
        <>
          {hook !== 'on' && (
            <p className="text-[13px] text-muted">
              <GlossedText text={t('ui.guard.hook.explain', { agent: AGENT })} />
            </p>
          )}
          <div className="flex flex-wrap gap-2">
            {hook !== 'on' && (
              <Button
                kind={need ? 'primary' : 'plain'}
                onClick={() => makePlan(true)}
                disabled={step === 'planning'}
                testId={`${prefix}-hook-install`}
              >
                {step === 'planning' && on ? t('ui.setup.planning') : t('ui.guard.hook.install')}
              </Button>
            )}
            {canRemove && (hook === 'on' || hook === 'partial') && (
              <Button
                kind="danger"
                onClick={() => makePlan(false)}
                disabled={step === 'planning'}
                testId={`${prefix}-hook-remove`}
              >
                {step === 'planning' && !on ? t('ui.setup.planning') : t('ui.guard.hook.remove')}
              </Button>
            )}
          </div>
          {canRemove && (hook === 'on' || hook === 'partial') && (
            <p className="text-[12px] text-muted">{t('ui.guard.hook.removeExplain')}</p>
          )}
        </>
      )}
      {plan && (step === 'ready' || step === 'writing') && (
        <PlanShown
          plan={plan}
          prefix={prefix}
          writing={step === 'writing'}
          danger={!on}
          nothing={t('ui.guard.hook.nothing')}
          onApply={write}
          onCancel={reset}
        />
      )}
      {step === 'done' && applied && (
        <div className="flex flex-col gap-1" role="status" data-testid={`${prefix}-done`}>
          <p className="flex items-center gap-2 font-medium text-good">
            <ToneIcon tone="good" />
            {on ? t('ui.guard.hook.written', { agent: AGENT }) : t('ui.guard.hook.removed')}
          </p>
          {(applied.files ?? [{ file: applied.file, ...(applied.backup ? { backup: applied.backup } : {}) }]).map(
            (f) => (
              <div key={f.file}>
                <p className="font-mono text-[12px] break-all text-muted">{f.file}</p>
                {f.backup && (
                  <p className="text-[12px] break-all text-muted">{t('ui.setup.backup', { file: f.backup })}</p>
                )}
              </div>
            ),
          )}
          <div>
            <Button kind="quiet" onClick={reset} testId={`${prefix}-again`}>
              {t('ui.setup.retry')}
            </Button>
          </div>
        </div>
      )}
      {step === 'failed' && (
        <div className="flex flex-col gap-2" role="alert" data-testid={`${prefix}-failed`}>
          <p className="text-bad">{problem}</p>
          <div>
            <Button onClick={reset} testId={`${prefix}-retry`}>
              {t('ui.setup.retry')}
            </Button>
          </div>
        </div>
      )}
    </section>
  );
}

const BRANCH_PROBLEM = {
  bad: 'ui.guard.branches.bad',
  twice: 'ui.guard.branches.twice',
  full: 'ui.guard.branches.full',
} as const;

/** E-08's branches: a push to one of them counts as publishing. Saved as a whole list. */
function Branches({ saved }: { saved: readonly string[] }) {
  const t = useT();
  const [edited, setEdited] = useState<string[]>();
  const [typed, setTyped] = useState('');
  const [problem, setProblem] = useState<keyof typeof BRANCH_PROBLEM>();
  const [state, setState] = useState<Saving>('idle');
  const list = edited ?? [...saved];
  const changed = edited !== undefined && (edited.length !== saved.length || edited.some((b, i) => b !== saved[i]));

  const add = () => {
    const r = addBranch(list, typed);
    if (!r.ok) {
      setProblem(r.problem);
      return;
    }
    setProblem(undefined);
    setEdited(r.list);
    setTyped('');
  };
  const save = () => {
    setState('saving');
    saveBranches(list).then(
      () => {
        setEdited(undefined);
        setState('saved');
      },
      () => setState('failed'),
    );
  };

  return (
    <div
      className="mt-1 flex flex-col gap-1.5 rounded-md border border-line bg-panel-2 p-2"
      data-testid="guard-branches"
    >
      <p className="text-[12px] font-semibold">{t('ui.guard.branches')}</p>
      <p className="text-[12px] text-muted">{t('ui.guard.branches.what')}</p>
      {list.length === 0 ? (
        <p className="text-[12px] text-muted" data-testid="guard-branches-none">
          {t('ui.guard.branches.none')}
        </p>
      ) : (
        <ul className="flex flex-wrap gap-1.5">
          {list.map((b) => (
            <li
              key={b}
              className="inline-flex items-center gap-1 rounded-md border border-line bg-panel px-2 py-0.5 font-mono text-[12px] break-all"
              data-testid="guard-branch"
              data-branch={b}
            >
              {b}
              <button
                type="button"
                className="inline-flex h-5 w-5 items-center justify-center rounded text-muted hover:bg-panel-2 hover:text-ink"
                aria-label={t('ui.guard.branches.remove', { branch: b })}
                onClick={() => {
                  setProblem(undefined);
                  setEdited(list.filter((x) => x !== b));
                }}
                data-testid="guard-branch-remove"
              >
                <svg viewBox="0 0 16 16" className="h-3 w-3" aria-hidden="true" focusable="false">
                  <path d="M4 4l8 8M12 4l-8 8" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
                </svg>
              </button>
            </li>
          ))}
        </ul>
      )}
      <div className="flex flex-wrap items-center gap-2">
        <label className="flex items-center gap-2">
          <span className="sr-only">{t('ui.guard.branches.label')}</span>
          <input
            className="w-40 rounded-md border border-line bg-panel px-2 py-1 font-mono text-[12px]"
            placeholder={t('ui.guard.branches.label')}
            value={typed}
            maxLength={100}
            onChange={(e) => setTyped(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') add();
            }}
            data-testid="guard-branch-input"
          />
        </label>
        <Button onClick={add} disabled={typed.trim() === ''} testId="guard-branch-add">
          {t('ui.guard.branches.add')}
        </Button>
        {changed && (
          <Button kind="primary" onClick={save} disabled={state === 'saving'} testId="guard-branches-save">
            {t('ui.guard.branches.save')}
          </Button>
        )}
      </div>
      {problem && (
        <p className="text-[12px] text-bad" role="alert" data-testid="guard-branch-problem">
          {t(BRANCH_PROBLEM[problem], { max: GUARD_BRANCHES_MAX })}
        </p>
      )}
      <SaveStatus state={state} testId="guard-branches-status" />
    </div>
  );
}

export function GuardCard() {
  const t = useT();
  const voice = useUi((s) => s.voice);
  const settings = useSettings();
  const guard = useGuard();
  const [pending, setPending] = useState<Partial<Record<GuardRule, GuardLevel>>>({});
  const [state, setState] = useState<Saving>('idle');
  const saved = settings.data?.guard;
  const levels: Levels = { ...GUARD_DEFAULT_LEVELS, ...saved?.levels, ...pending };
  const allowed = guard.data?.allowed ?? [];

  const save = (rule: GuardRule, level: GuardLevel) => {
    setPending((p) => ({ ...p, [rule]: level }));
    setState('saving');
    saveGuardLevel(rule, level)
      .then(
        () => setState('saved'),
        () => setState('failed'),
      )
      .finally(() =>
        setPending((p) => {
          const { [rule]: _done, ...rest } = p;
          return rest;
        }),
      );
  };

  return (
    <Card title={t('ui.guard.title')} testId="connection-guard">
      <div className="flex flex-col gap-3">
        <p>
          <GlossedText text={t('ui.guard.intro')} />
        </p>
        <p className="flex items-start gap-2 text-[13px]" data-testid="guard-limit">
          <ToneIcon tone="info" className="mt-[3px]" />
          <span>{t('ui.guard.limit', { agent: AGENT })}</span>
        </p>
        <Legend />
        <HookPanel levels={levels} thresholds={settings.data?.budget.thresholds ?? []} />
        {settings.isError ? (
          <p className="text-bad">{t('ui.error.load')}</p>
        ) : !saved ? (
          <p className="text-muted">{t('ui.loading')}</p>
        ) : (
          <ul className="flex flex-col divide-y divide-line" data-testid="guard-rules">
            {GUARD_RULES.map((rule) => {
              const name = t(`ui.guard.rule.${rule}`);
              return (
                <li
                  key={rule}
                  className="flex flex-col gap-1 py-2"
                  data-testid={`guard-rule-${rule}`}
                  data-level={levels[rule]}
                >
                  <div className="flex flex-wrap items-start justify-between gap-x-3 gap-y-1.5">
                    <div className="flex min-w-0 flex-1 basis-60 flex-col gap-0.5">
                      <p className="font-medium">
                        {voice === 'expert' && <span className="num mr-1.5 text-muted">{rule}</span>}
                        {name}
                      </p>
                      <p className="text-[13px] text-muted">
                        <GlossedText text={t(`ui.guard.rule.${rule}.what`)} />
                      </p>
                      {voice === 'expert' && (
                        <>
                          <p
                            className="text-[12px] text-muted [overflow-wrap:anywhere]"
                            data-testid={`guard-rule-${rule}-when`}
                          >
                            {t(`ui.guard.rule.${rule}.when`)}
                          </p>
                          <p className="text-[12px] text-muted">
                            {t('ui.guard.default', { level: t(`ui.guard.level.${GUARD_DEFAULT_LEVELS[rule]}`) })}
                          </p>
                        </>
                      )}
                    </div>
                    <Segmented
                      label={t('ui.guard.levelFor', { rule: name })}
                      value={levels[rule]}
                      onChange={(level) => save(rule, level)}
                      options={GUARD_LEVELS.map((l) => ({ value: l, label: t(`ui.guard.level.${l}`) }))}
                      testId={`guard-level-${rule}`}
                    />
                  </div>
                  {rule === 'E-08' && <Branches saved={saved.publishBranches} />}
                </li>
              );
            })}
          </ul>
        )}
        <SaveStatus state={state} testId="guard-status" />
        {allowed.length > 0 && (
          <div className="flex flex-col gap-1 text-[12px]" data-testid="guard-allowed">
            <p>{allowed.length === 1 ? t('ui.guard.allowed.one') : t('ui.guard.allowed', { count: allowed.length })}</p>
            {voice === 'expert' && (
              <ul className="flex flex-col gap-0.5">
                {allowed.map((a) => (
                  <li key={`${a.sessionId}:${a.rule}:${a.target}`} className="text-muted [overflow-wrap:anywhere]">
                    <span className="num mr-1.5">{a.rule}</span>
                    <code className="font-mono">{a.target}</code>
                  </li>
                ))}
              </ul>
            )}
          </div>
        )}
      </div>
    </Card>
  );
}
