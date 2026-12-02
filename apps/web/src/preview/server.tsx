// The development server (docs/14 §2, decision 0030 items 4–8): what can run it, shown with its
// exact command and folder before Start (the button is the approval, İ-03); ports that already
// answer, to join; a busy port asks before joining; Stop for the engine's own server and only
// "disconnect" for anyone else's. The status strip says the health in colour, mark and words; the
// plain voice shows the one line, the expert voice the server's last lines too.
import type { MessageKey, PreviewCandidate, PreviewServer, PreviewStatus, Tone } from '@seyir/core';
import { useEffect, useState } from 'react';
import { ApiError } from '../api.ts';
import { ago, useT } from '../i18n.ts';
import { useNow } from '../shell.tsx';
import { useUi } from '../store.ts';
import { Button, Card, ScrollBox, ToneIcon } from '../ui.tsx';
import { readPreview, startPreview, stopPreview } from './data.ts';

type StripLook = { tone: Tone; key: MessageKey; className: string };

/** The strip's colour, mark and word: never the colour alone (docs/17 §7). */
function stripLook(server: PreviewServer): StripLook {
  if (server.state === 'off') return { tone: 'info', key: 'ui.preview.state.off', className: 'bg-info-bg' };
  if (server.state === 'starting') return { tone: 'work', key: 'ui.preview.state.starting', className: 'bg-work-bg' };
  if (server.state === 'failed') return { tone: 'bad', key: 'ui.preview.state.failed', className: 'bg-bad-bg' };
  switch (server.health) {
    case 'green':
      return { tone: 'good', key: 'ui.preview.health.green', className: 'bg-good-bg' };
    case 'yellow':
      return { tone: 'wait', key: 'ui.preview.health.yellow', className: 'bg-wait-bg' };
    case 'red':
      return { tone: 'bad', key: 'ui.preview.health.red', className: 'bg-bad-bg' };
    default:
      return { tone: 'info', key: 'ui.preview.health.unknown', className: 'bg-info-bg' };
  }
}

function Strip({ server }: { server: PreviewServer }) {
  const t = useT();
  const lang = useUi((s) => s.lang);
  const expert = useUi((s) => s.voice) === 'expert';
  const now = useNow(5000);
  const look = stripLook(server);
  return (
    <div
      className={`flex flex-col gap-0.5 rounded-md px-2 py-1.5 ${look.className}`}
      role="status"
      data-testid="preview-strip"
      data-state={server.state}
      data-health={server.health}
    >
      <p className="flex items-center gap-2 font-medium">
        <ToneIcon tone={look.tone} />
        <span data-testid="preview-strip-word">{t(look.key)}</span>
      </p>
      {expert && server.state === 'running' && (
        <p className="text-[12px] text-muted" data-testid="preview-strip-detail">
          {server.status !== undefined && <span className="num">HTTP {server.status}</span>}
          {server.status !== undefined && server.healthAt !== undefined && ' · '}
          {server.healthAt !== undefined &&
            t('ui.preview.health.checked', { when: ago(Math.max(0, now - server.healthAt), lang) })}
        </p>
      )}
    </div>
  );
}

const SOURCE_KEYS = {
  launch: 'ui.preview.candidate.source.launch',
  script: 'ui.preview.candidate.source.script',
  python: 'ui.preview.candidate.source.python',
  static: 'ui.preview.candidate.source.static',
} as const;

function Candidate({
  c,
  picked,
  onPick,
  name,
}: {
  c: PreviewCandidate;
  picked: boolean;
  onPick: () => void;
  name: string;
}) {
  const t = useT();
  return (
    <li className="flex flex-col gap-1 py-2 first:pt-0 last:pb-0" data-testid="preview-candidate" data-id={c.id}>
      <label className="flex items-start gap-2">
        <input
          type="radio"
          name={name}
          className="mt-1"
          checked={picked}
          onChange={onPick}
          disabled={c.blocked !== undefined}
          data-testid="preview-candidate-pick"
        />
        <span className="flex min-w-0 flex-col gap-1">
          <span className="text-[12px] text-muted">
            {t(SOURCE_KEYS[c.source])}
            {c.chosen && ` · ${t('ui.preview.candidate.chosen')}`}
          </span>
          <code
            className="rounded-md border border-line bg-panel-2 px-2 py-1 font-mono text-[12px] break-all"
            data-testid="preview-candidate-text"
          >
            {c.text}
          </code>
          <span className="text-[12px] text-muted [overflow-wrap:anywhere]">
            {t('ui.preview.candidate.folder')}:{' '}
            <span className="font-mono" data-testid="preview-candidate-cwd">
              {c.cwd}
            </span>
            {c.port !== undefined && <span className="num"> · {t('ui.preview.candidate.port', { port: c.port })}</span>}
          </span>
          {c.blocked && (
            <span className="flex items-start gap-1.5 text-[13px]" data-testid="preview-candidate-blocked">
              <ToneIcon tone="wait" className="mt-[3px]" />
              <span className="flex flex-col [overflow-wrap:anywhere]">
                <span data-testid="preview-candidate-blocked-why">{c.blocked.text}</span>
                <span className="text-muted">{t('ui.preview.candidate.blocked')}</span>
              </span>
            </span>
          )}
        </span>
      </label>
    </li>
  );
}

const firstPick = (candidates: readonly PreviewCandidate[]): string | undefined =>
  (candidates.find((c) => c.chosen && !c.blocked) ?? candidates.find((c) => !c.blocked))?.id;

type Work = 'start' | 'join' | 'stop' | undefined;

export function ServerCard({ projectId, status }: { projectId: string; status: PreviewStatus }) {
  const t = useT();
  const lang = useUi((s) => s.lang);
  const expert = useUi((s) => s.voice) === 'expert';
  const server = status.server;
  const [picked, setPicked] = useState<string | undefined>(() => firstPick(status.candidates));
  const [busy, setBusy] = useState<number | undefined>();
  const [work, setWork] = useState<Work>();
  const [problem, setProblem] = useState<string>();
  const candidate = status.candidates.find((c) => c.id === picked && !c.blocked);
  const canStart = server.state === 'off' || server.state === 'failed';

  useEffect(() => {
    if (!status.candidates.some((c) => c.id === picked && !c.blocked)) setPicked(firstPick(status.candidates));
  }, [status.candidates, picked]);

  const failed = async (err: unknown, port: number | undefined) => {
    if (err instanceof ApiError && err.status === 409 && err.detail === 'port-busy') {
      // The code may have been used up by the refusal: the next step asks for a fresh one.
      const fresh = await readPreview(projectId, lang).catch(() => undefined);
      const p = port ?? fresh?.listening[0];
      if (p !== undefined) setBusy(p);
      else setProblem(t('ui.preview.startFailed'));
      return;
    }
    if (err instanceof ApiError && err.status === 409 && err.detail === 'plan') {
      await readPreview(projectId, lang).catch(() => undefined);
      setProblem(t('ui.preview.planExpired'));
      return;
    }
    setProblem(t('ui.preview.startFailed'));
  };

  const start = () => {
    if (!candidate || !status.planId) return;
    setWork('start');
    setProblem(undefined);
    setBusy(undefined);
    startPreview(projectId, { planId: status.planId, candidateId: candidate.id }, lang)
      .catch((err: unknown) => failed(err, candidate.port))
      .finally(() => setWork(undefined));
  };

  /** Joins a port; asks for a fresh code first, since the one shown may have been spent. */
  const join = (port: number) => {
    setWork('join');
    setProblem(undefined);
    readPreview(projectId, lang)
      .then((fresh) => {
        if (!fresh.planId) throw new ApiError(409, 'conflict', 'plan');
        return startPreview(projectId, { planId: fresh.planId, join: port }, lang);
      })
      .then(() => setBusy(undefined))
      .catch((err: unknown) => {
        setBusy(undefined);
        return failed(err, undefined);
      })
      .finally(() => setWork(undefined));
  };

  const stop = () => {
    setWork('stop');
    setProblem(undefined);
    stopPreview(projectId, lang)
      .catch(() => setProblem(t('ui.preview.stopFailed')))
      .finally(() => setWork(undefined));
  };

  const byKey = server.by ? (`ui.preview.by.${server.by}` as const) : undefined;

  return (
    <Card
      title={t('ui.preview.server.title')}
      aside={<span className="text-[12px] text-muted">{t(`ui.preview.kind.${status.kind}`)}</span>}
      testId="preview-server"
    >
      <div className="flex flex-col gap-3">
        <Strip server={server} />
        {server.note && (
          <p className="[overflow-wrap:anywhere]" data-testid="preview-note">
            {server.note.text}
          </p>
        )}

        {(server.state === 'running' || server.state === 'starting') && (
          <div className="flex flex-col gap-2">
            {server.origin && (
              <p className="text-[13px]" data-testid="preview-origin">
                {t('ui.preview.address', { origin: server.origin })}
              </p>
            )}
            {byKey && <p className="text-[12px] text-muted">{t(byKey)}</p>}
            <div>
              <Button
                kind={server.by === 'engine' ? 'danger' : 'plain'}
                onClick={stop}
                disabled={work !== undefined}
                testId="preview-stop"
              >
                {work === 'stop'
                  ? t('ui.preview.stopping')
                  : server.by === 'engine'
                    ? t('ui.preview.stop')
                    : t('ui.preview.disconnect')}
              </Button>
            </div>
          </div>
        )}

        {canStart && (
          <>
            {status.candidates.length > 0 ? (
              <fieldset className="flex flex-col gap-2" data-testid="preview-candidates">
                <legend className="mb-1 text-[12px] font-semibold text-muted">{t('ui.preview.candidates')}</legend>
                <ul className="flex flex-col divide-y divide-line">
                  {status.candidates.map((c) => (
                    <Candidate
                      key={c.id}
                      c={c}
                      picked={c.id === picked}
                      onPick={() => setPicked(c.id)}
                      name={`preview-candidate-${projectId}`}
                    />
                  ))}
                </ul>
              </fieldset>
            ) : (
              <p className="text-muted" data-testid="preview-no-candidates">
                {t('ui.preview.noCandidates')}
              </p>
            )}
            {candidate && (
              <div className="flex flex-col gap-1 rounded-md border border-line p-2" data-testid="preview-will-run">
                <p className="text-[12px] text-muted">{t('ui.preview.willRun')}</p>
                <code className="font-mono text-[12px] break-all" data-testid="preview-will-run-command">
                  {candidate.text}
                </code>
                <span className="font-mono text-[12px] break-all text-muted" data-testid="preview-will-run-cwd">
                  {candidate.cwd}
                </span>
                {(candidate.runs?.length ?? 0) > 0 && (
                  <div className="flex flex-col gap-1 pt-1">
                    <p className="text-[12px] text-muted">{t('ui.preview.willRun.runs')}</p>
                    {/* Whole, wrapped, never cut: this is what the person approves (decision 0030 item 18). */}
                    <ul
                      className="flex flex-col gap-0.5 rounded-md border border-line bg-panel-2 px-2 py-1"
                      data-testid="preview-will-run-runs"
                    >
                      {(candidate.runs ?? []).map((line, i) => (
                        <li
                          // biome-ignore lint/suspicious/noArrayIndexKey: the lines in the engine's order; one may repeat
                          key={i}
                          className="font-mono text-[12px] whitespace-pre-wrap [overflow-wrap:anywhere]"
                          data-testid="preview-will-run-line"
                        >
                          {line}
                        </li>
                      ))}
                    </ul>
                  </div>
                )}
                <div className="pt-1">
                  <Button
                    kind="primary"
                    onClick={start}
                    disabled={work !== undefined || !status.planId}
                    testId="preview-start"
                  >
                    {work === 'start' ? t('ui.preview.starting') : t('ui.preview.start')}
                  </Button>
                </div>
              </div>
            )}
            {status.listening.length > 0 && (
              <div className="flex flex-col gap-1" data-testid="preview-listening">
                <p className="text-[12px] text-muted">{t('ui.preview.listening')}</p>
                <div className="flex flex-wrap gap-2">
                  {status.listening.map((port) => (
                    <Button
                      key={port}
                      onClick={() => join(port)}
                      disabled={work !== undefined}
                      testId={`preview-join-${port}`}
                    >
                      {t('ui.preview.join', { port })}
                    </Button>
                  ))}
                </div>
              </div>
            )}
          </>
        )}

        {busy !== undefined && (
          <div
            className="flex flex-col gap-2 rounded-md border border-wait/40 bg-panel-2 p-2"
            role="alertdialog"
            aria-label={t('ui.preview.busy')}
            data-testid="preview-busy"
            data-port={busy}
          >
            <p className="flex items-start gap-2 text-[13px]">
              <ToneIcon tone="wait" className="mt-[3px]" />
              <span>
                {t('ui.preview.busy')} <span className="num">({busy})</span>
              </span>
            </p>
            <div className="flex flex-wrap gap-2">
              <Button
                kind="primary"
                onClick={() => join(busy)}
                disabled={work !== undefined}
                testId="preview-busy-join"
              >
                {t('ui.preview.busy.yes')}
              </Button>
              <Button kind="quiet" onClick={() => setBusy(undefined)} testId="preview-busy-cancel">
                {t('ui.preview.cancel')}
              </Button>
            </div>
          </div>
        )}

        {problem && (
          <p className="text-bad" role="alert" data-testid="preview-problem">
            {problem}
          </p>
        )}

        {expert && (server.output?.length ?? 0) > 0 && (
          <div className="flex flex-col gap-1">
            <p className="text-[12px] font-semibold text-muted">{t('ui.preview.output')}</p>
            <ScrollBox
              label={t('ui.preview.output')}
              className="max-h-64 overflow-auto rounded-md border border-line bg-panel-2"
              testId="preview-output"
            >
              <pre className="w-max min-w-full p-2 font-mono text-[11.5px] leading-5">
                {(server.output ?? []).map((line, i) => (
                  // biome-ignore lint/suspicious/noArrayIndexKey: the lines of one output, in order
                  <span key={i} className="block">
                    {line === '' ? ' ' : line}
                  </span>
                ))}
              </pre>
            </ScrollBox>
          </div>
        )}
      </div>
    </Card>
  );
}
