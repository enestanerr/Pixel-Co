// Connection (docs/17 §5, docs/03 §6) and the wizards (docs/06 §7): what is connected, each
// channel's last event, and the change that connecting, going up to level 2 (the MCP entry, A8),
// removing, or adding a project's contract section (docs/12 §6) would write, shown in full before
// anything is written. Nothing is written without the approve button; the plan's one-time id is the
// confirmation code. The connection key is never shown: the engine hides it in every difference.
// The outside requests are listed with what each would send. The guard (its levels and its hook, set
// up through the same shown-then-approved plan) and the budget thresholds have sections of their own
// (A11, decision 0031 item 18). The data card exports what was recorded (decision 0034). Inside the
// desktop app, the update card is last (A13.4).
import { OUTBOUND_KEYS, type SetupAgent, type SetupAgentKind, type SetupApplied, type SetupPlan } from '@seyir/core';
import { type ReactNode, useEffect, useState } from 'react';
import { CapabilityCard } from '../agent-ui.tsx';
import { agentName } from '../agents.ts';
import { BudgetCard } from '../connection/budget.tsx';
import { CheckpointsCard } from '../connection/checkpoints.tsx';
import { DataCard } from '../connection/data.tsx';
import { GuardCard } from '../connection/guard.tsx';
import { After, Notes, PlanShown, writeProblem } from '../connection/plan.tsx';
import { UpdatesCard } from '../connection/updates.tsx';
import {
  applyPlan,
  keys,
  patchSettings,
  planContract,
  planSetup,
  planUndo,
  queryClient,
  readHealth,
  useHealth,
  useProjects,
  useSettings,
  useSetup,
} from '../data.ts';
import { GlossedText } from '../gloss.tsx';
import { ago, inDesktop, useT } from '../i18n.ts';
import { useNow } from '../shell.tsx';
import { useUi } from '../store.ts';
import { Button, Card, ToneIcon } from '../ui.tsx';

/** How often the check asks the engine, and how long it waits before it lists the usual reasons. */
const CHECK_POLL_MS = 2_000;
const CHECK_WAIT_MS = 60_000;
const CHECK_REASONS = [
  'ui.setup.check.restart',
  'ui.setup.check.trust',
  'ui.setup.check.disabled',
  'ui.setup.check.policy',
] as const;
/**
 * The key of an agent's last hook event in the engine's health: the first agent's is `hook`, any
 * other's is `<agent>:hook` (decision 0032 item 3).
 */
function hookKey(agent: SetupAgentKind): string {
  return agent === 'claude-code' ? 'hook' : `${agent}:hook`;
}

/**
 * The wizard's last step, "test" (docs/06 §7.1 step 6): waits for the agent's first hook event
 * after the write. `after` is the newest hook time the engine had seen before writing; a later
 * one means the hooks work. After a minute without one, the usual reasons are listed, with the steps
 * the plan left to the person (notes, such as approving the hooks in the agent): the likeliest reason.
 */
export function ConnectionCheck({
  after,
  agent = 'claude-code',
  notes = [],
}: {
  after: number;
  agent?: SetupAgentKind;
  notes?: NonNullable<SetupPlan['after']>;
}) {
  const t = useT();
  const name = agentName(agent);
  const reasons = agent === 'claude-code' ? CHECK_REASONS : (['ui.setup.check.restart'] as const);
  const seen = (h: { lastEventAt: Record<string, number> } | undefined) =>
    (h?.lastEventAt[hookKey(agent)] ?? 0) > after;
  // Asks often until the first event; the page's own slower reading goes on afterwards.
  const health = useHealth((h) => (seen(h) ? false : CHECK_POLL_MS));
  const arrived = seen(health.data);
  const [late, setLate] = useState(false);
  useEffect(() => {
    if (arrived) return;
    const timer = setTimeout(() => setLate(true), CHECK_WAIT_MS);
    return () => clearTimeout(timer);
  }, [arrived]);

  if (arrived) {
    return (
      <p className="flex items-center gap-2 font-medium text-good" role="status" data-testid="wizard-check-ok">
        <ToneIcon tone="good" />
        {t('ui.setup.check.ok', { agent: name })}
      </p>
    );
  }
  return (
    <div className="flex flex-col gap-1" role="status" data-testid="wizard-check">
      <p>{t('ui.setup.check.wait', { agent: name })}</p>
      {late && (
        <div className="flex flex-col gap-1 text-wait" data-testid="wizard-check-late">
          <p>{t('ui.setup.check.late')}</p>
          <ul className="ml-4 list-disc">
            {reasons.map((k) => (
              <li key={k}>{t(k, { agent: name })}</li>
            ))}
          </ul>
          <Notes notes={notes} tone="wait" testId="wizard-check-late-notes" pre />
        </div>
      )}
    </div>
  );
}

type WizardState = 'idle' | 'planning' | 'ready' | 'writing' | 'done' | 'failed';

/**
 * Connect at level 1, go up to level 2, or remove the connection: plan, show, approve, write, test.
 * `onDone` gets whether anything was written and, after connecting at level 1, where the check
 * measures from. Level 2 adds the MCP entry to what level 1 writes; its key is hidden in the
 * difference, and there is no hook to wait for: the tools appear in the agent's next session.
 * Level 3 shows the plugin commands as text as well; the engine runs them on approval, or, when it
 * cannot run them, the plan lists them for the person and offers nothing to approve. Another agent
 * (decision 0032 annex 11) has levels 1 and 2 and no status line; what the person does by hand
 * afterwards is shown with the plan and again after the write.
 */
export function SetupWizard({
  kind,
  level = 1,
  agent = 'claude-code',
  onDone,
  statusLineFirst = false,
}: {
  kind: 'setup' | 'undo';
  level?: 1 | 2 | 3;
  agent?: SetupAgentKind;
  onDone?: (wrote: boolean, checkAfter?: number) => void;
  /** The status line box starts ticked: the person came to connect it. */
  statusLineFirst?: boolean;
}) {
  const t = useT();
  const lang = useUi((s) => s.lang);
  const name = agentName(agent);
  const first = agent === 'claude-code';
  const [statusLine, setStatusLine] = useState(statusLineFirst);
  const [state, setState] = useState<WizardState>('idle');
  const [plan, setPlan] = useState<SetupPlan>();
  const [applied, setApplied] = useState<SetupApplied>();
  const [checkAfter, setCheckAfter] = useState(0);
  const [problem, setProblem] = useState<string>();
  const checks = kind === 'setup' && level === 1;

  const makePlan = () => {
    setState('planning');
    setProblem(undefined);
    (kind === 'setup' ? planSetup(lang, first && level === 1 && statusLine, level, agent) : planUndo(lang, agent))
      .then((p) => {
        setPlan(p);
        setState('ready');
      })
      .catch(() => {
        setProblem(t('ui.setup.planFailed'));
        setState('failed');
      });
  };
  const write = () => {
    if (!plan?.planId) return;
    const planId = plan.planId;
    setState('writing');
    // The newest hook the engine saw before the write; the check waits for a later one.
    const before = checks
      ? readHealth().then(
          (h) => h.lastEventAt[hookKey(agent)] ?? 0,
          () => 0,
        )
      : Promise.resolve(0);
    before
      .then((after) => applyPlan(planId).then((a) => ({ a, after })))
      .then(({ a, after }) => {
        setApplied(a);
        setCheckAfter(after);
        setState('done');
        void queryClient.invalidateQueries({ queryKey: keys.setup(lang) });
        onDone?.(true, checks ? after : undefined);
      })
      .catch((err: unknown) => {
        setProblem(writeProblem(err, t, plan));
        setState('failed');
      });
  };
  const cancel = () => {
    setPlan(undefined);
    setState('idle');
    onDone?.(false);
  };
  const explain =
    kind === 'undo'
      ? t('ui.setup.undoExplain')
      : level === 3
        ? t('ui.setup.level3.explain', { agent: name })
        : level === 2
          ? t('ui.setup.level2.explain', { agent: name })
          : first
            ? t('ui.setup.explain')
            : t('ui.setup.agentExplain', { agent: name });
  const written =
    kind === 'undo'
      ? t('ui.setup.removed')
      : level === 3
        ? t('ui.setup.level3.written', { agent: name })
        : level === 2
          ? t('ui.setup.level2.written', { agent: name })
          : t('ui.setup.written');
  // The commands that ran are the plan's first ones, in its order; their text is the plan's.
  const ran = (applied?.commands ?? []).map((c, i) => plan?.commands?.[i]?.text ?? c.argv.join(' '));

  return (
    <div
      className="flex flex-col gap-3"
      data-testid={`wizard-${kind}`}
      data-level={kind === 'setup' ? level : undefined}
    >
      {state === 'idle' || state === 'planning' ? (
        <>
          <p>
            <GlossedText text={explain} />
          </p>
          {checks && first && (
            <label className="flex items-start gap-2">
              <input
                type="checkbox"
                className="mt-1"
                checked={statusLine}
                onChange={(e) => setStatusLine(e.target.checked)}
                data-testid="wizard-statusline"
              />
              <span>
                {t('ui.setup.statusLine')}
                <span className="block text-[12px] text-muted">{t('ui.setup.statusLineWhy')}</span>
              </span>
            </label>
          )}
          <div>
            <Button kind="primary" onClick={makePlan} disabled={state === 'planning'} testId="wizard-plan">
              {state === 'planning' ? t('ui.setup.planning') : t('ui.setup.show')}
            </Button>
          </div>
        </>
      ) : null}

      {plan && (state === 'ready' || state === 'writing') && (
        <PlanShown
          plan={plan}
          prefix="wizard"
          writing={state === 'writing'}
          danger={kind === 'undo'}
          nothing={t('ui.setup.nothing')}
          onApply={write}
          onCancel={cancel}
        />
      )}

      {state === 'done' && applied && (
        <div className="flex flex-col gap-1" role="status" data-testid="wizard-done">
          <p className="flex items-center gap-2 font-medium text-good">
            <ToneIcon tone="good" />
            {written}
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
          {(applied.backups ?? []).map((k) => (
            <p key={k.backup} className="text-[12px] break-all text-muted" data-testid="wizard-backup-before">
              {t('ui.setup.backupBefore', { file: k.backup })}
            </p>
          ))}
          {ran.length > 0 && (
            <div className="flex flex-col gap-1" data-testid="wizard-ran">
              <p className="text-[12px] text-muted">{t('ui.setup.ran')}</p>
              {ran.map((text) => (
                <p key={text} className="font-mono text-[12px] break-all text-muted" data-testid="wizard-ran-command">
                  {text}
                </p>
              ))}
            </div>
          )}
          {plan && (plan.after ?? []).length > 0 && <After plan={plan} prefix="wizard-done" />}
          {checks && (
            <ConnectionCheck after={checkAfter} agent={agent} notes={plan?.blocked ? [] : (plan?.after ?? [])} />
          )}
        </div>
      )}

      {state === 'failed' && (
        <div className="flex flex-col gap-2" role="alert" data-testid="wizard-failed">
          <p className="text-bad">{problem}</p>
          <div>
            <Button onClick={() => setState('idle')} testId="wizard-retry">
              {t('ui.setup.retry')}
            </Button>
          </div>
        </div>
      )}
    </div>
  );
}

/**
 * A project's contract section (docs/12 §6): added to or taken out of its instruction file, the
 * difference shown and approved first, written with a backup through the same apply route. The
 * engine knows the project's folder; this page only names the project.
 */
function ContractCard({ projectId, level }: { projectId: string | undefined; level: number }) {
  const t = useT();
  const lang = useUi((s) => s.lang);
  const projects = useProjects().data?.items ?? [];
  const [picked, setPicked] = useState<string | undefined>(undefined);
  const [kind, setKind] = useState<'setup' | 'undo'>('setup');
  const [state, setState] = useState<WizardState>('idle');
  const [plan, setPlan] = useState<SetupPlan>();
  const [applied, setApplied] = useState<SetupApplied>();
  const [problem, setProblem] = useState<string>();
  const chosen = projects.find((p) => p.id === (picked ?? projectId)) ?? projects[0];

  const reset = () => {
    setPlan(undefined);
    setApplied(undefined);
    setProblem(undefined);
    setState('idle');
  };
  const makePlan = (k: 'setup' | 'undo') => {
    if (!chosen) return;
    setKind(k);
    setState('planning');
    setProblem(undefined);
    planContract(chosen.id, k, lang)
      .then((p) => {
        setPlan(p);
        setState('ready');
      })
      .catch(() => {
        setProblem(t('ui.setup.planFailed'));
        setState('failed');
      });
  };
  const write = () => {
    if (!plan?.planId) return;
    setState('writing');
    applyPlan(plan.planId)
      .then((a) => {
        setApplied(a);
        setState('done');
      })
      .catch((err: unknown) => {
        setProblem(writeProblem(err, t));
        setState('failed');
      });
  };

  let body: ReactNode;
  if (!chosen) {
    body = (
      <p className="text-muted" data-testid="contract-no-project">
        {t('ui.contract.noProject')}
      </p>
    );
  } else {
    body = (
      <div className="flex flex-col gap-3">
        <label className="flex flex-wrap items-center gap-2">
          <span className="text-[12px] text-muted">{t('ui.contract.project')}</span>
          <select
            className="max-w-full rounded-md border border-line bg-panel px-2 py-1"
            value={chosen.id}
            onChange={(e) => {
              setPicked(e.target.value);
              reset();
            }}
            disabled={state === 'planning' || state === 'writing'}
            data-testid="contract-project"
          >
            {projects.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
              </option>
            ))}
          </select>
        </label>
        <p className="font-mono text-[12px] break-all text-muted" data-testid="contract-root">
          {chosen.root}
        </p>
        {(state === 'idle' || state === 'planning') && (
          <div className="flex flex-wrap gap-2">
            <Button
              kind="primary"
              onClick={() => makePlan('setup')}
              disabled={state === 'planning'}
              testId="contract-add"
            >
              {state === 'planning' && kind === 'setup' ? t('ui.setup.planning') : t('ui.contract.add')}
            </Button>
            <Button onClick={() => makePlan('undo')} disabled={state === 'planning'} testId="contract-remove">
              {state === 'planning' && kind === 'undo' ? t('ui.setup.planning') : t('ui.contract.remove')}
            </Button>
          </div>
        )}
        {plan && (state === 'ready' || state === 'writing') && (
          <PlanShown
            plan={plan}
            prefix="contract"
            writing={state === 'writing'}
            danger={kind === 'undo'}
            nothing={t('ui.contract.nothing')}
            onApply={write}
            onCancel={reset}
          />
        )}
        {state === 'done' && applied && (
          <div className="flex flex-col gap-1" role="status" data-testid="contract-done">
            <p className="flex items-center gap-2 font-medium text-good">
              <ToneIcon tone="good" />
              {kind === 'setup' ? t('ui.contract.written') : t('ui.contract.removed')}
            </p>
            {(applied.files ?? [{ file: applied.file, ...(applied.backup ? { backup: applied.backup } : {}) }]).map(
              (f) => (
                <div key={f.file}>
                  <p className="font-mono text-[12px] break-all text-muted">
                    {'removed' in f && f.removed ? t('ui.contract.fileRemoved', { file: f.file }) : f.file}
                  </p>
                  {f.backup && (
                    <p className="text-[12px] break-all text-muted">{t('ui.setup.backup', { file: f.backup })}</p>
                  )}
                </div>
              ),
            )}
            <div>
              <Button kind="quiet" onClick={reset} testId="contract-again">
                {t('ui.setup.retry')}
              </Button>
            </div>
          </div>
        )}
        {state === 'failed' && (
          <div className="flex flex-col gap-2" role="alert" data-testid="contract-failed">
            <p className="text-bad">{problem}</p>
            <div>
              <Button onClick={reset} testId="contract-retry">
                {t('ui.setup.retry')}
              </Button>
            </div>
          </div>
        )}
      </div>
    );
  }
  return (
    <Card title={t('ui.contract.title')} testId="connection-contract">
      <div className="flex flex-col gap-3">
        <p>{t('ui.contract.explain')}</p>
        {level < 2 && (
          <p className="flex items-start gap-2 text-[13px]" data-testid="contract-need-level2">
            <ToneIcon tone="wait" className="mt-[3px]" />
            <span>{t('ui.contract.needLevel2')}</span>
          </p>
        )}
        {body}
      </div>
    </Card>
  );
}

const LEVELS = [0, 1, 2, 3] as const;
const CHANNEL_ROWS = [
  { key: 'hooks', label: 'ui.channel.hook', last: 'hook' },
  { key: 'telemetry', label: 'ui.channel.otel', last: 'otel' },
  { key: 'statusLine', label: 'ui.channel.statusline', last: 'statusline' },
] as const;

type McpState = NonNullable<SetupAgent['channels']['mcp']>;
const MCP_TONE: Record<McpState, 'good' | 'wait' | 'info'> = {
  on: 'good',
  stale: 'wait',
  off: 'info',
  foreign: 'wait',
};

function megabytes(bytes: number, lang: string): string {
  return new Intl.NumberFormat(lang === 'tr' ? 'tr-TR' : 'en-GB', {
    style: 'unit',
    unit: 'megabyte',
    maximumFractionDigits: 1,
  }).format(bytes / 1_000_000);
}

/**
 * The outside requests (docs/20 §6): each its own switch, all off at the start, each saying when it
 * would go, what goes out and what never does. In this version only the advisory query can be
 * turned on; turning it on asks once.
 */
function OutboundCard() {
  const t = useT();
  const settings = useSettings();
  const [asking, setAsking] = useState(false);
  const [saving, setSaving] = useState(false);
  const [failed, setFailed] = useState(false);
  const save = (on: boolean) => {
    setSaving(true);
    setFailed(false);
    patchSettings({ outbound: { advisories: on } })
      .then(() => setAsking(false))
      .catch(() => setFailed(true))
      .finally(() => setSaving(false));
  };
  const s = settings.data;
  let body: ReactNode;
  if (settings.isError) body = <p className="text-bad">{t('ui.error.load')}</p>;
  else if (!s) body = <p className="text-muted">{t('ui.loading')}</p>;
  else {
    body = (
      <ul className="flex flex-col divide-y divide-line">
        {OUTBOUND_KEYS.map((key) => {
          const on = s.outbound[key];
          const can = key === 'advisories';
          return (
            <li
              key={key}
              className="flex flex-col gap-1 py-2 first:pt-0 last:pb-0"
              data-testid={`outbound-${key}`}
              data-on={on ? 'true' : 'false'}
            >
              <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1">
                <span className="flex items-center gap-1.5 font-medium">
                  <ToneIcon tone={on ? 'good' : 'info'} />
                  {t(`ui.outbound.${key}`)}
                </span>
                <span className="text-[12px] text-muted" data-testid={`outbound-${key}-state`}>
                  {can
                    ? t(on ? 'ui.outbound.on' : 'ui.outbound.off')
                    : key === 'updates' && inDesktop()
                      ? t('ui.outbound.updates.app')
                      : t('ui.outbound.notYet')}
                </span>
              </div>
              <dl className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-3 gap-y-0.5 text-[12px]">
                <dt className="text-muted">{t('ui.outbound.when')}</dt>
                <dd>{t(`ui.outbound.${key}.when`)}</dd>
                <dt className="text-muted">{t('ui.outbound.goes')}</dt>
                <dd data-testid={`outbound-${key}-goes`}>{t(`ui.outbound.${key}.goes`)}</dd>
                <dt className="text-muted">{t('ui.outbound.stays')}</dt>
                <dd data-testid={`outbound-${key}-stays`}>{t(`ui.outbound.${key}.stays`)}</dd>
              </dl>
              {can && !asking && (
                <div className="flex flex-wrap items-center gap-2 pt-1">
                  {on ? (
                    <Button onClick={() => save(false)} disabled={saving} testId="outbound-advisories-off">
                      {t('ui.outbound.turnOff')}
                    </Button>
                  ) : (
                    <Button onClick={() => setAsking(true)} disabled={saving} testId="outbound-advisories-on">
                      {t('ui.outbound.turnOn')}
                    </Button>
                  )}
                </div>
              )}
              {can && asking && !on && (
                <div
                  className="mt-1 flex flex-col gap-2 rounded-md border border-wait/40 bg-panel-2 p-2"
                  data-testid="outbound-advisories-ask"
                >
                  <p className="text-[13px]">{t('ui.outbound.confirm')}</p>
                  <div className="flex flex-wrap items-center gap-2">
                    <Button
                      kind="primary"
                      onClick={() => save(true)}
                      disabled={saving}
                      testId="outbound-advisories-confirm"
                    >
                      {t('ui.outbound.confirmYes')}
                    </Button>
                    <Button kind="quiet" onClick={() => setAsking(false)} testId="outbound-advisories-cancel">
                      {t('ui.finding.cancel')}
                    </Button>
                  </div>
                </div>
              )}
            </li>
          );
        })}
      </ul>
    );
  }
  return (
    <Card title={t('ui.outbound.title')} testId="connection-outbound">
      <p className="mb-2 text-[12px] text-muted">{t('ui.outbound.intro')}</p>
      {body}
      <p className="mt-1 text-[12px]" role="status" data-testid="outbound-status">
        {saving ? <span className="text-muted">{t('ui.outbound.saving')}</span> : ''}
        {failed && <span className="text-bad">{t('ui.outbound.failed')}</span>}
      </p>
    </Card>
  );
}

/**
 * The format guard's warning (docs/06 §8): the engine marks a channel low when under 80% of its last
 * records were recognised; any low channel of this agent says the agent may have been updated.
 */
function FormatLow({ agent }: { agent: SetupAgent['agent'] }) {
  const t = useT();
  const low = useHealth().data?.format.some((f) => (f.agent ?? 'claude-code') === agent && f.low) === true;
  if (!low) return null;
  return (
    <p className="flex items-start gap-2" data-testid={`agent-format-low-${agent}`}>
      <ToneIcon tone="wait" className="mt-[3px]" />
      <span>{t('ui.connection.formatLow', { agent: agentName(agent) })}</span>
    </p>
  );
}

type OtherAgent = SetupAgent & { agent: Exclude<SetupAgentKind, 'claude-code'> };
const isOther = (a: SetupAgent): a is OtherAgent => a.agent !== 'claude-code' && a.agent !== 'unknown';
/** Another agent's levels: the plugin and its level 3 are the first agent's alone (decision 0032 annex 11). */
const AGENT_CHANNEL_ROWS = [
  { key: 'hooks', label: 'ui.channel.hook', last: 'hook' },
  { key: 'telemetry', label: 'ui.channel.otel', last: 'otel' },
] as const;

/**
 * Another agent an adapter exists for (decision 0032 annexes 11, 12): its level, its channels with
 * their last event, its warnings, and the same shown-then-approved plan, write and undo as the first
 * agent's, at levels 1 and 2. A wizard that wrote stays open to show what was written and what the
 * person does next (approving the hooks in Codex).
 */
function AgentCard({ status }: { status: OtherAgent }) {
  const t = useT();
  const lang = useUi((s) => s.lang);
  const health = useHealth();
  const now = useNow(30_000);
  const [wizard, setWizard] = useState<'setup' | 'up' | 'undo'>();
  const agent = status.agent;
  const level = Math.min(status.level, 2) as 0 | 1 | 2;
  const shown = wizard ?? (level < 1 ? 'setup' : undefined);
  const mcp = status.channels.mcp;
  // Connected, and no hook event from it since the engine started: the person may still have a step to do.
  const noEvent =
    shown === undefined &&
    level >= 1 &&
    health.data !== undefined &&
    health.data.lastEventAt[hookKey(agent)] === undefined;
  const lastOf = (channel: string) => {
    const last = health.data?.lastEventAt[`${agent}:${channel}`];
    return last === undefined
      ? t('ui.connection.noEvent')
      : t('ui.connection.lastEvent', { when: ago(Math.max(0, now - last), lang) });
  };
  return (
    <Card title={t('ui.connection.agent', { agent: agentName(agent) })} testId={`agent-card-${agent}`}>
      <div className="flex flex-col gap-3">
        <div data-testid={`agent-level-${agent}`} data-level={level}>
          <p className="flex items-center gap-1.5 font-semibold">
            <ToneIcon tone={level > 0 ? 'good' : 'info'} />
            {t(`ui.connection.level${level}`)}
          </p>
          <p className="text-[12px] text-muted">
            <GlossedText
              text={t(level === 1 ? 'ui.connection.agentLevel1.what' : `ui.connection.level${level}.what`)}
            />
          </p>
        </div>
        <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1">
          {AGENT_CHANNEL_ROWS.map((row) => {
            // A channel this agent does not have is not a row (Codex has no telemetry, decision 0032 item 1).
            const state = status.channels[row.key];
            if (state === undefined) return null;
            return (
              <div
                key={row.key}
                className="contents"
                data-testid={`agent-channel-${agent}-${row.key}`}
                data-state={state}
              >
                <dt className="flex items-center gap-1.5">
                  <ToneIcon tone={state === 'on' ? 'good' : state === 'off' ? 'info' : 'wait'} />
                  {t(row.label)}
                </dt>
                <dd className="text-muted">
                  {t(`ui.channel.state.${state}`)} · {lastOf(row.last)}
                </dd>
              </div>
            );
          })}
          <div className="contents" data-testid={`agent-channel-${agent}-mcp`} data-state={mcp ?? 'none'}>
            <dt className="flex items-center gap-1.5">
              <ToneIcon tone={mcp ? MCP_TONE[mcp] : 'info'} />
              <GlossedText text={t('ui.channel.mcp')} />
            </dt>
            <dd className="text-muted">{t(`ui.channel.state.${mcp ?? 'none'}`)}</dd>
          </div>
        </dl>
        {noEvent && (
          <p className="flex items-start gap-2" data-testid={`agent-no-event-${agent}`}>
            <ToneIcon tone="wait" className="mt-[3px]" />
            <span>{t('ui.connection.agentNoEvent', { agent: agentName(agent) })}</span>
          </p>
        )}
        <FormatLow agent={agent} />
        <Notes notes={status.warnings} tone="wait" testId={`agent-warnings-${agent}`} />
        {shown === 'setup' || shown === 'up' ? (
          <SetupWizard
            key={shown}
            kind="setup"
            agent={agent}
            level={shown === 'up' ? 2 : 1}
            onDone={(wrote) => setWizard(wrote ? shown : undefined)}
          />
        ) : shown === 'undo' ? (
          <SetupWizard key="undo" kind="undo" agent={agent} onDone={(wrote) => setWizard(wrote ? 'undo' : undefined)} />
        ) : (
          <div className="flex flex-col gap-2">
            <p>{t('ui.connection.connectedNote')}</p>
            {level >= 2 ? (
              <p className="flex items-start gap-2" data-testid={`agent-level2-on-${agent}`}>
                <ToneIcon tone="good" className="mt-[3px]" />
                <span>{t('ui.connection.level2Note')}</span>
              </p>
            ) : (
              <p className="text-[13px] text-muted">{t('ui.connection.upNote')}</p>
            )}
            <div className="flex flex-wrap gap-2">
              {level < 2 && (
                <Button kind="primary" onClick={() => setWizard('up')} testId={`agent-up-${agent}`}>
                  {t('ui.connection.upButton')}
                </Button>
              )}
              <Button kind="danger" onClick={() => setWizard('undo')} testId={`agent-undo-${agent}`}>
                {t('ui.connection.removeButton')}
              </Button>
            </div>
          </div>
        )}
      </div>
    </Card>
  );
}

export function ConnectionPage({ projectId }: { projectId?: string | undefined }) {
  const t = useT();
  const lang = useUi((s) => s.lang);
  const setup = useSetup();
  const health = useHealth();
  const advisories = useSettings().data?.outbound.advisories === true;
  const now = useNow(30_000);
  const [undo, setUndo] = useState(false);
  // Set once this page connected: the check stays in view after the wizard gives way.
  const [checkAfter, setCheckAfter] = useState<number>();
  const [addStatus, setAddStatus] = useState(false);
  // The level the person chose to go up to, while its wizard is open.
  const [up, setUp] = useState<2 | 3>();
  const agent = setup.data?.agents.find((a) => a.agent === 'claude-code') ?? setup.data?.agents[0];
  // Another agent shows once it is found on this computer or connected, as on the command line.
  const others = (setup.data?.agents ?? []).filter(isOther).filter((a) => a.installed || a.level > 0);
  const level = agent?.level ?? 0;
  const mcp: McpState = agent?.channels.mcp ?? 'off';
  const plugin = agent?.channels.plugin ?? 'off';
  const lastOf = (channel: string) => {
    const last = health.data?.lastEventAt[channel];
    return last === undefined
      ? t('ui.connection.noEvent')
      : t('ui.connection.lastEvent', { when: ago(Math.max(0, now - last), lang) });
  };

  let wizardTitle: string;
  if (level < 1 || undo) wizardTitle = undo ? t('ui.connection.remove') : t('ui.connection.connect');
  else if (up !== undefined) wizardTitle = t('ui.connection.up');
  else wizardTitle = t('ui.connection.remove');

  return (
    <div className="grid gap-3 lg:grid-cols-[minmax(0,1.3fr)_minmax(0,1fr)]" data-testid="connection-page">
      <div className="flex min-w-0 flex-col gap-3">
        <Card title={t('ui.connection.level')} testId="connection-level">
          {setup.isError ? (
            <p className="text-bad">{t('ui.error.load')}</p>
          ) : !agent ? (
            <p className="text-muted">{t('ui.loading')}</p>
          ) : (
            <>
              <p className="mb-3">
                {t('ui.connection.agent', { agent: agentName(agent.agent) })}
                {agent.version && <span className="ml-2 text-muted">{agent.version}</span>}
              </p>
              <ol className="grid gap-2 sm:grid-cols-4" data-testid="connection-steps">
                {LEVELS.map((n) => (
                  <li
                    key={n}
                    aria-current={n === level ? 'step' : undefined}
                    className={`rounded-md border p-2 ${n === level ? 'border-work bg-work-bg' : n < level ? 'border-line bg-panel-2' : 'border-line'}`}
                    data-testid={`level-${n}`}
                  >
                    <p className="flex items-center gap-1.5 font-semibold">
                      {n <= level ? <ToneIcon tone="good" /> : <ToneIcon tone="info" />}
                      {t(`ui.connection.level${n}`)}
                    </p>
                    <p className="text-[12px] text-muted">
                      <GlossedText text={t(`ui.connection.level${n}.what`)} />
                    </p>
                  </li>
                ))}
              </ol>
              <div className="mt-3 flex flex-col gap-2">
                <FormatLow agent={agent.agent} />
                <Notes notes={agent.warnings} tone="wait" testId="connection-warnings" />
              </div>
            </>
          )}
        </Card>
        {agent && (
          <Card title={wizardTitle} testId="connection-wizard">
            {level < 1 ? (
              <SetupWizard kind="setup" onDone={(wrote, after) => wrote && setCheckAfter(after ?? 0)} />
            ) : undo ? (
              <SetupWizard kind="undo" onDone={(wrote) => (wrote ? setCheckAfter(undefined) : setUndo(false))} />
            ) : addStatus ? (
              // Level 1 without the status line: the same wizard, the status line ticked. After a
              // write the wizard stays to show what was written.
              <SetupWizard kind="setup" statusLineFirst onDone={(wrote) => !wrote && setAddStatus(false)} />
            ) : up !== undefined ? (
              // Level 2 adds the MCP entry; level 3 installs the plugin, its commands shown as text.
              // After the write the wizard stays to say so.
              <SetupWizard kind="setup" level={up} onDone={(wrote) => !wrote && setUp(undefined)} />
            ) : (
              <div className="flex flex-col gap-2">
                {checkAfter !== undefined && <ConnectionCheck after={checkAfter} />}
                <p>{t('ui.connection.connectedNote')}</p>
                {level >= 3 ? (
                  <p className="flex items-start gap-2" data-testid="connection-level3-on">
                    <ToneIcon tone="good" className="mt-[3px]" />
                    <span>{t('ui.connection.level3Note')}</span>
                  </p>
                ) : level >= 2 ? (
                  <p className="flex items-start gap-2" data-testid="connection-level2-on">
                    <ToneIcon tone="good" className="mt-[3px]" />
                    <span>{t('ui.connection.level2Note')}</span>
                  </p>
                ) : (
                  <p className="text-[13px] text-muted" data-testid="connection-up-note">
                    {t('ui.connection.upNote')}
                  </p>
                )}
                {level < 3 && (
                  <p className="text-[13px] text-muted" data-testid="connection-up3-note">
                    {t('ui.connection.up3Note')}
                  </p>
                )}
                <div className="flex flex-wrap gap-2">
                  {level < 2 && (
                    <Button kind="primary" onClick={() => setUp(2)} testId="connection-up">
                      {t('ui.connection.upButton')}
                    </Button>
                  )}
                  {level < 3 && (
                    <Button kind={level >= 2 ? 'primary' : 'plain'} onClick={() => setUp(3)} testId="connection-up3">
                      {t('ui.connection.up3Button')}
                    </Button>
                  )}
                  {agent.channels.statusLine === 'off' && (
                    <Button onClick={() => setAddStatus(true)} testId="connection-add-statusline">
                      {t('ui.setup.statusLine')}
                    </Button>
                  )}
                  <Button kind="danger" onClick={() => setUndo(true)} testId="connection-undo">
                    {t('ui.connection.removeButton')}
                  </Button>
                </div>
              </div>
            )}
          </Card>
        )}
        {others.map((a) => (
          <AgentCard key={a.agent} status={a} />
        ))}
        <GuardCard />
        <ContractCard projectId={projectId} level={level} />
      </div>
      <div className="flex min-w-0 flex-col gap-3">
        <Card title={t('ui.connection.channels')} testId="connection-channels">
          {!agent ? (
            <p className="text-muted">{t('ui.loading')}</p>
          ) : (
            <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-2">
              {CHANNEL_ROWS.map((row) => {
                // A channel the agent does not have (decision 0032 annex 11) reads as none.
                const state = agent.channels[row.key] ?? 'none';
                return (
                  <div key={row.key} className="contents" data-testid={`channel-${row.key}`}>
                    <dt className="flex items-center gap-1.5">
                      <ToneIcon
                        tone={
                          state === 'on' || state === 'wrapped'
                            ? 'good'
                            : state === 'off' || state === 'none'
                              ? 'info'
                              : 'wait'
                        }
                      />
                      {t(row.label)}
                    </dt>
                    <dd className="text-muted">
                      {t(`ui.channel.state.${state}`)}
                      {' · '}
                      {lastOf(row.last)}
                    </dd>
                  </div>
                );
              })}
              <div className="contents" data-testid="channel-mcp" data-state={mcp}>
                <dt className="flex items-center gap-1.5">
                  <ToneIcon tone={MCP_TONE[mcp]} />
                  <GlossedText text={t('ui.channel.mcp')} />
                </dt>
                <dd className="text-muted">
                  {t(`ui.channel.state.${mcp}`)}
                  {' · '}
                  {lastOf('mcp')}
                  <span className="block text-[12px]" data-testid="channel-mcp-meaning">
                    {t(`ui.channel.mcp.${mcp}`)}
                  </span>
                </dd>
              </div>
              <div className="contents" data-testid="channel-plugin" data-state={plugin}>
                <dt className="flex items-center gap-1.5">
                  <ToneIcon tone={plugin === 'on' ? 'good' : 'info'} />
                  {t('ui.channel.plugin')}
                </dt>
                <dd className="text-muted">
                  {t(`ui.channel.state.${plugin}`)}
                  <span className="block text-[12px]" data-testid="channel-plugin-meaning">
                    {t(`ui.channel.plugin.${plugin}`)}
                  </span>
                  {agent.pluginVersion && (
                    <span className="block text-[12px]" data-testid="channel-plugin-version">
                      {t('ui.channel.plugin.version', { version: agent.pluginVersion })}
                    </span>
                  )}
                </dd>
              </div>
            </dl>
          )}
        </Card>
        <CapabilityCard />
        <BudgetCard projectId={projectId} />
        <CheckpointsCard />
        <Card title={t('ui.connection.data')} testId="connection-data">
          <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-2">
            <dt className="text-muted">{t('ui.connection.storeSize')}</dt>
            <dd className="num" data-testid="connection-store-size">
              {health.data ? megabytes(health.data.storeBytes, lang) : '—'}
            </dd>
            <dt className="text-muted">{t('ui.connection.retention')}</dt>
            <dd>{t('ui.connection.retentionDays', { days: 90 })}</dd>
            <dt className="text-muted">{t('ui.connection.version')}</dt>
            <dd className="num">{health.data?.version ?? '—'}</dd>
          </dl>
          <p className="mt-2 text-[12px] text-muted" data-testid="connection-local">
            {t(advisories ? 'ui.connection.localAdvisories' : 'ui.connection.local')}
          </p>
        </Card>
        <OutboundCard />
        <DataCard />
        <UpdatesCard />
      </div>
    </div>
  );
}
