// The report buttons of the History page (docs/15 §6, decision 0031 items 16 and 18): a session (md or
// html), a day (md or html) and the project (html), with the expert detail off unless the person
// ticks it. The file is asked with the token in the header, never in an address, and saved from a
// blob; a refusal is said in words.
import type { ReportFormat, ReportKind, SessionSummary } from '@seyir/core';
import { useState } from 'react';
import { ApiError } from './api.ts';
import { downloadReport } from './control-data.ts';
import { GlossedText } from './gloss.tsx';
import { localDay, reportProblem, reportRequest } from './guard-model.ts';
import { stamp, useT } from './i18n.ts';
import { useUi } from './store.ts';
import { Button, Card } from './ui.tsx';

type Said =
  | { state: 'idle' }
  | { state: 'making' }
  | { state: 'done'; file: string }
  | { state: 'failed'; why: string };

export function ReportCard({ projectId, session }: { projectId: string; session: SessionSummary | undefined }) {
  const t = useT();
  const lang = useUi((s) => s.lang);
  const [expert, setExpert] = useState(false);
  const [typedDay, setDay] = useState<string>();
  const [said, setSaid] = useState<Said>({ state: 'idle' });
  const day = typedDay ?? localDay(session ? new Date(session.startedAt) : new Date());
  const busy = said.state === 'making';

  const ask = (kind: ReportKind, format: ReportFormat) => {
    const req = reportRequest(kind, format, { expert, lang, sessionId: session?.id, day });
    if (!req) {
      setSaid({ state: 'failed', why: t('ui.report.failed.invalid') });
      return;
    }
    setSaid({ state: 'making' });
    downloadReport(projectId, req).then(
      (file) => setSaid({ state: 'done', file }),
      (err: unknown) =>
        setSaid({
          state: 'failed',
          why: t(err instanceof ApiError ? reportProblem(err.status, err.code, err.detail) : 'ui.report.failed'),
        }),
    );
  };

  return (
    <Card title={t('ui.report.title')} testId="history-reports">
      <div className="flex flex-col gap-3">
        <p>
          <GlossedText text={t('ui.report.intro')} />
        </p>
        <label className="flex items-start gap-2">
          <input
            type="checkbox"
            className="mt-[3px]"
            checked={expert}
            onChange={(e) => setExpert(e.target.checked)}
            data-testid="report-expert"
          />
          <span className="flex flex-col">
            <span className="font-medium">{t('ui.report.expert')}</span>
            <span className="text-[12px] text-muted">{t('ui.report.expert.what')}</span>
          </span>
        </label>
        <div className="flex flex-col gap-1" data-testid="report-session">
          <p className="font-medium">{t('ui.report.session')}</p>
          {session ? (
            <>
              <p className="text-[12px] text-muted" data-testid="report-session-of">
                {t('ui.report.session.of', { when: stamp(session.startedAt, lang) })}
              </p>
              <div className="flex flex-wrap gap-2">
                <Button onClick={() => ask('session', 'md')} disabled={busy} testId="report-session-md">
                  {t('ui.report.md')}
                </Button>
                <Button onClick={() => ask('session', 'html')} disabled={busy} testId="report-session-html">
                  {t('ui.report.html')}
                </Button>
              </div>
            </>
          ) : (
            <p className="text-[12px] text-muted" data-testid="report-session-none">
              {t('ui.report.session.none')}
            </p>
          )}
        </div>
        <div className="flex flex-col gap-1" data-testid="report-day-part">
          <p className="font-medium">{t('ui.report.day')}</p>
          <label className="flex flex-wrap items-center gap-2 text-[13px]">
            <span>{t('ui.report.day.label')}</span>
            <input
              type="date"
              className="rounded-md border border-line bg-panel px-2 py-1 text-ink"
              value={day}
              onChange={(e) => setDay(e.target.value)}
              data-testid="report-day"
            />
          </label>
          <div className="flex flex-wrap gap-2">
            <Button onClick={() => ask('day', 'md')} disabled={busy} testId="report-day-md">
              {t('ui.report.md')}
            </Button>
            <Button onClick={() => ask('day', 'html')} disabled={busy} testId="report-day-html">
              {t('ui.report.html')}
            </Button>
          </div>
        </div>
        <div className="flex flex-col gap-1" data-testid="report-project">
          <p className="font-medium">{t('ui.report.project')}</p>
          <p className="text-[12px] text-muted">{t('ui.report.project.what')}</p>
          <div>
            <Button onClick={() => ask('project', 'html')} disabled={busy} testId="report-project-html">
              {t('ui.report.html')}
            </Button>
          </div>
        </div>
        <p className="text-[12px]" role="status" data-testid="report-status" data-state={said.state}>
          {said.state === 'making' && <span className="text-muted">{t('ui.report.making')}</span>}
          {said.state === 'done' && (
            <span className="text-good [overflow-wrap:anywhere]">{t('ui.report.done', { file: said.file })}</span>
          )}
        </p>
        {said.state === 'failed' && (
          <p className="text-[13px] text-bad" role="alert" data-testid="report-error">
            {said.why}
          </p>
        )}
      </div>
    </Card>
  );
}
