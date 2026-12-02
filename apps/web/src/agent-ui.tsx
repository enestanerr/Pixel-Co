// Each agent's badge, the line naming what a session's agent does not give, and the table of what each
// agent gives (docs/16 §1, decision 0032 annex 12). All three are drawn from the engine's agent list;
// a capability an agent does not give is never left empty, it says so (docs/16: "bu ajan bunu vermiyor").
import type { AgentCapabilities, AgentKind } from '@seyir/core';
import { CAPABILITY_ROWS, type CapabilityRow, gives, useAgentName, useCapabilities } from './agents.ts';
import { useAgents } from './data.ts';
import { useT } from './i18n.ts';
import { Card, ScrollBox, ToneIcon } from './ui.tsx';

/** The agent's name in a small frame, so sessions of different agents tell apart at a glance. */
export function AgentBadge({ agent, testId }: { agent: AgentKind; testId: string }) {
  const t = useT();
  const name = useAgentName()(agent);
  return (
    <span
      className="inline-flex shrink-0 items-center rounded border border-line bg-panel-2 px-1.5 text-[11px] leading-5 text-muted"
      title={t('ui.connection.agent', { agent: name })}
      data-testid={testId}
      data-agent={agent}
    >
      {name}
    </span>
  );
}

/**
 * One sentence naming what this session's agent does not give, for an agent that lacks something;
 * nothing for one that gives it all or before the list is read.
 */
export function AgentMissing({ agent }: { agent: AgentKind }) {
  const t = useT();
  const name = useAgentName()(agent);
  const caps = useCapabilities(agent);
  if (!caps) return null;
  const missing = CAPABILITY_ROWS.filter((row) => !gives(caps, row));
  if (missing.length === 0) return null;
  return (
    <p
      className="flex flex-wrap items-center gap-x-2 text-[13px] text-muted"
      data-testid="agent-missing"
      data-agent={agent}
    >
      <ToneIcon tone="info" />
      <span>{t('ui.agent.missing', { agent: name })}</span>
      {missing.map((row, i) => (
        <span key={row} data-testid={`agent-missing-${row}`}>
          {t(`ui.cap.${row}`)}
          {i < missing.length - 1 ? ' ·' : ''}
        </span>
      ))}
    </p>
  );
}

function Cell({ caps, row }: { caps: AgentCapabilities; row: CapabilityRow }) {
  const t = useT();
  const given = gives(caps, row);
  const word = !given
    ? t('ui.cap.no')
    : caps.usage === 'snapshot' && row === 'usage'
      ? t('ui.cap.snapshot')
      : row === 'history' && caps.historyDays !== undefined
        ? t('ui.cap.historyDays', { days: caps.historyDays })
        : t('ui.cap.yes');
  return (
    <span className={`flex items-center gap-1.5 ${given ? '' : 'text-muted'}`}>
      <ToneIcon tone={given ? 'good' : 'info'} />
      {word}
    </span>
  );
}

/** The table of what each agent gives: one row per capability, one column per agent, icon and word. */
export function CapabilityCard() {
  const t = useT();
  const agents = useAgents();
  const name = useAgentName();
  const list = agents.data?.agents ?? [];
  return (
    <Card title={t('ui.cap.title')} testId="connection-capabilities">
      {agents.isError ? (
        <p className="text-bad">{t('ui.error.load')}</p>
      ) : list.length === 0 ? (
        <p className="text-muted">{t('ui.loading')}</p>
      ) : (
        <>
          <ScrollBox label={t('ui.cap.title')} className="overflow-x-auto" testId="capability-scroll">
            <table className="w-full min-w-[30rem] border-collapse text-[13px]" data-testid="capability-table">
              <thead>
                <tr className="border-b border-line text-left">
                  <th scope="col" className="py-1 pe-3 font-medium text-muted">
                    {t('ui.cap.what')}
                  </th>
                  {list.map((a) => (
                    <th
                      key={a.agent}
                      scope="col"
                      className="py-1 pe-3 font-medium"
                      data-testid={`capability-col-${a.agent}`}
                    >
                      {name(a.agent)}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {CAPABILITY_ROWS.map((row) => (
                  <tr key={row} className="border-b border-line last:border-b-0" data-testid={`capability-row-${row}`}>
                    <th scope="row" className="py-1 pe-3 text-left font-normal">
                      {t(`ui.cap.${row}`)}
                    </th>
                    {list.map((a) => (
                      <td
                        key={a.agent}
                        className="py-1 pe-3"
                        data-testid={`capability-${row}-${a.agent}`}
                        data-given={gives(a.capabilities, row) ? 'yes' : 'no'}
                      >
                        <Cell caps={a.capabilities} row={row} />
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </ScrollBox>
          <p className="mt-2 text-[12px] text-muted">{t('ui.cap.why')}</p>
        </>
      )}
    </Card>
  );
}
