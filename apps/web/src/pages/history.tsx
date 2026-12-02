// History (docs/17 §5): the project's sessions, newest first, the summary of the one chosen, and
// how well the forecasts held (docs/09 §9), and the reports to download (docs/15 §6). The summary
// text comes from the engine in the person's language (docs/07 §6).
import {
  type AccuracyReport,
  formatCount,
  formatDuration,
  type MessageKey,
  MIN_SETTLED,
  type SessionSummary,
  totalTokens,
} from '@seyir/core';
import { useAccuracy, useSessions, useSummary } from '../data.ts';
import { stamp, useT } from '../i18n.ts';
import { ReportCard } from '../reports.tsx';
import { href } from '../router.ts';
import { useUi } from '../store.ts';
import { Card, Empty, ScrollBox } from '../ui.tsx';

function Tokens({ s }: { s: SessionSummary }) {
  const t = useT();
  const lang = useUi((x) => x.lang);
  const u = s.usage;
  if (u.provenance === 'unknown') {
    return (
      <span className="text-muted" title={t('ui.fuel.noUsage')}>
        —
      </span>
    );
  }
  const n = formatCount(totalTokens({ input: u.input, output: u.output, cacheWrite: u.cacheWrite }), lang);
  return u.provenance === 'estimated' ? (
    <span className="estimate num" title={t('ui.fuel.estimated')}>
      ~{n}
    </span>
  ) : (
    <span className="num" title={t('ui.fuel.measured')}>
      {n}
    </span>
  );
}

function SummaryPanel({ session, projectId }: { session: SessionSummary | undefined; projectId: string }) {
  const t = useT();
  const summary = useSummary(session?.id);
  return (
    <Card title={t('ui.history.summary')} testId="history-summary">
      {!session ? (
        <Empty testId="history-summary-empty">{t('ui.history.pick')}</Empty>
      ) : summary.isError ? (
        <p className="text-bad">{t('ui.error.load')}</p>
      ) : !summary.data ? (
        <p className="text-muted">{t('ui.loading')}</p>
      ) : (
        <div className="flex flex-col gap-2">
          <p className="font-medium" data-testid="history-summary-header">
            {summary.data.header}
          </p>
          <ul className="ml-4 list-disc" data-testid="history-summary-lines">
            {summary.data.lines.map((l) => (
              <li key={l}>{l}</li>
            ))}
          </ul>
          {summary.data.attention && (
            <p className="flex items-start gap-2 text-wait" data-testid="history-summary-attention">
              {summary.data.attention}
            </p>
          )}
          <a
            href={href({ page: 'workshop', projectId, sessionId: session.id })}
            className="text-work underline"
            data-testid="history-open-workshop"
          >
            {t('ui.history.openWorkshop')}
          </a>
        </div>
      )}
    </Card>
  );
}

const pct = (share: number) => Math.round(share * 100);

/** One kind of forecast: how many have an outcome, the typical deviation and the share inside. */
function AccuracyRow({
  label,
  how,
  report,
  testId,
}: {
  label: MessageKey;
  how: MessageKey;
  report: AccuracyReport;
  testId: string;
}) {
  const t = useT();
  const text = !report.ok
    ? report.settled === 0
      ? t('ui.accuracy.none')
      : t('ui.accuracy.few', { n: report.settled, min: MIN_SETTLED })
    : report.medianError === undefined
      ? t('ui.accuracy.resultInside', { n: report.settled, inside: pct(report.inRange) })
      : t('ui.accuracy.result', { n: report.settled, error: pct(report.medianError), inside: pct(report.inRange) });
  return (
    <div className="flex flex-col gap-0.5">
      <dt className="text-[12px] text-muted">{t(label)}</dt>
      <dd className="flex flex-col gap-1">
        <span title={`${t(how)} ${t('ui.accuracy.how')}`} data-testid={testId}>
          {text}
        </span>
        {report.ok && report.tooNarrow && (
          <span className="text-wait" data-testid={`${testId}-narrow`}>
            {t('ui.accuracy.narrow')}
          </span>
        )}
      </dd>
    </div>
  );
}

/** The project's step forecasts and the account's limit forecasts against what came true. */
function AccuracyPanel({ projectId }: { projectId: string }) {
  const t = useT();
  const accuracy = useAccuracy(projectId);
  return (
    <Card title={t('ui.accuracy.title')} testId="history-accuracy">
      {accuracy.isError ? (
        <p className="text-bad">{t('ui.error.load')}</p>
      ) : !accuracy.data ? (
        <p className="text-muted">{t('ui.loading')}</p>
      ) : (
        <dl className="flex flex-col gap-3">
          <AccuracyRow
            label="ui.accuracy.steps"
            how="ui.accuracy.howSteps"
            report={accuracy.data.steps}
            testId="accuracy-steps"
          />
          <AccuracyRow
            label="ui.accuracy.limits"
            how="ui.accuracy.howLimits"
            report={accuracy.data.limits}
            testId="accuracy-limits"
          />
        </dl>
      )}
    </Card>
  );
}

export function HistoryPage({ projectId, sessionId }: { projectId: string; sessionId: string | undefined }) {
  const t = useT();
  const lang = useUi((s) => s.lang);
  const sessions = useSessions(projectId);
  const items = [...(sessions.data?.items ?? [])].sort((a, b) => b.startedAt - a.startedAt);
  const chosen = items.find((s) => s.id === sessionId) ?? items[0];

  return (
    <div className="grid gap-3 lg:grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)]" data-testid="history-page">
      <Card title={t('ui.history.sessions')} testId="history-sessions">
        {sessions.isError ? (
          <p className="text-bad">{t('ui.error.load')}</p>
        ) : items.length === 0 ? (
          <Empty testId="history-empty">{sessions.isSuccess ? t('ui.workshop.noSessions') : t('ui.loading')}</Empty>
        ) : (
          <ScrollBox label={t('ui.history.sessions')} className="overflow-x-auto" testId="history-scroll">
            <table className="w-full border-collapse text-left">
              <caption className="sr-only">{t('ui.history.sessions')}</caption>
              <thead className="text-[12px] text-muted">
                <tr className="border-b border-line">
                  <th scope="col" className="py-1.5 pr-3 font-medium">
                    {t('ui.history.started')}
                  </th>
                  <th scope="col" className="py-1.5 pr-3 font-medium">
                    {t('ui.history.title')}
                  </th>
                  <th scope="col" className="py-1.5 pr-3 text-right font-medium">
                    {t('ui.history.active')}
                  </th>
                  <th scope="col" className="py-1.5 pr-3 text-right font-medium">
                    {t('ui.history.turns')}
                  </th>
                  <th scope="col" className="py-1.5 text-right font-medium">
                    {t('ui.history.tokens')}
                  </th>
                </tr>
              </thead>
              <tbody>
                {items.map((s) => (
                  <tr
                    key={s.id}
                    className={`border-b border-line last:border-b-0 ${s.id === chosen?.id ? 'bg-panel-2' : ''}`}
                    data-testid={`history-row-${s.id}`}
                  >
                    <td className="py-1.5 pr-3 whitespace-nowrap">
                      <a
                        href={href({ page: 'history', projectId, sessionId: s.id })}
                        aria-current={s.id === chosen?.id ? 'true' : undefined}
                        className="underline decoration-line underline-offset-2 hover:decoration-ink"
                        data-testid={`history-open-${s.id}`}
                      >
                        {stamp(s.startedAt, lang)}
                      </a>
                      {s.state !== 'ended' && (
                        <span className="ml-2 text-[12px] text-work">{t('ui.history.open')}</span>
                      )}
                    </td>
                    <td className="max-w-[18rem] truncate py-1.5 pr-3">
                      {s.title ?? <span className="text-muted">—</span>}
                    </td>
                    <td className="num py-1.5 pr-3 text-right">{formatDuration(s.activeMs, lang)}</td>
                    <td className="num py-1.5 pr-3 text-right">{s.turns}</td>
                    <td className="py-1.5 text-right">
                      <Tokens s={s} />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
            {sessions.data?.next && (
              <p className="pt-2 text-[12px] text-muted">{t('ui.history.newest', { n: items.length })}</p>
            )}
          </ScrollBox>
        )}
      </Card>
      <div className="flex min-w-0 flex-col gap-3">
        <SummaryPanel session={chosen} projectId={projectId} />
        <ReportCard projectId={projectId} session={chosen} />
        <AccuracyPanel projectId={projectId} />
      </div>
    </div>
  );
}
