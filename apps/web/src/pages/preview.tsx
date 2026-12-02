// The preview bench (docs/14, docs/17 §5): the frame and the device picker on the left, the server
// status and the page list on the right, the visual timeline below; the API try-out for a project
// with endpoints, its own docs page first in the frame when it has one; the journey from the first
// step to now (decision 0045); and for a project with nothing to run here, the screenshots its tests
// left, its last test run and its run commands (A10.6).
import type { PreviewStatus } from '@seyir/core';
import { useState } from 'react';
import { stamp, useT } from '../i18n.ts';
import { takeCheckpoint, usePreview } from '../preview/data.ts';
import { type FrameNav, FramePane } from '../preview/frame.tsx';
import { JourneyCard } from '../preview/journey.tsx';
import { frameSource, previewOrigin, shownPath } from '../preview/model.ts';
import { PagesCard } from '../preview/pages.tsx';
import { ServerCard } from '../preview/server.tsx';
import { TimelineCard } from '../preview/timeline.tsx';
import { TryOutCard } from '../preview/tryout.tsx';
import { useUi } from '../store.ts';
import { Card } from '../ui.tsx';

function NothingCard({ nothing }: { nothing: PreviewStatus['nothing'] }) {
  const t = useT();
  const lang = useUi((s) => s.lang);
  const commands = nothing?.commands ?? [];
  return (
    <Card title={t('ui.preview.nav')} testId="preview-nothing">
      <div className="flex flex-col gap-3">
        <p className="text-[15px] font-medium" data-testid="preview-nothing-text">
          {t('ui.preview.nothing')}
        </p>
        <p className="text-muted">{t('ui.preview.nothing.why')}</p>
        <div className="flex flex-col gap-1" data-testid="preview-nothing-test">
          {nothing?.lastTest ? (
            <>
              <p className="text-[12px] font-semibold text-muted">
                {t('ui.preview.nothing.lastTest', { when: stamp(nothing.lastTest.ts, lang) })}
              </p>
              <p className="[overflow-wrap:anywhere]">{nothing.lastTest.text}</p>
            </>
          ) : (
            <p className="text-muted">{t('ui.preview.nothing.noTest')}</p>
          )}
        </div>
        <div className="flex flex-col gap-1">
          <p className="text-[12px] font-semibold text-muted">{t('ui.preview.nothing.commands')}</p>
          {commands.length === 0 ? (
            <p className="text-muted">{t('ui.preview.nothing.noCommands')}</p>
          ) : (
            <ul className="flex flex-col gap-1" data-testid="preview-nothing-commands">
              {commands.map((c) => (
                <li key={c}>
                  <code className="rounded-md border border-line bg-panel-2 px-2 py-1 font-mono text-[12px] break-all select-all">
                    {c}
                  </code>
                </li>
              ))}
            </ul>
          )}
        </div>
      </div>
    </Card>
  );
}

function Bench({ projectId, status }: { projectId: string; status: PreviewStatus }) {
  const t = useT();
  const lang = useUi((s) => s.lang);
  const server = status.server;
  const workshop = location.origin;
  const origin = server.state === 'running' ? previewOrigin(server.origin, workshop) : undefined;
  const fresh = origin ? frameSource(server, workshop) : undefined;
  // An API with its own documentation page opens that page first (docs/14 §6).
  const firstPath = status.kind === 'api' && status.docsPath ? status.docsPath : undefined;
  const [nav, setNav] = useState<FrameNav>({ path: firstPath, n: 0, auto: 0 });
  // The frame is one server's: its origin and the candidate that runs it. A new `src` alone (the file
  // server's one-time key turns over once used) neither reloads nor re-creates it.
  const identity = `${origin ?? ''}|${server.candidateId ?? ''}|${firstPath ?? ''}`;
  const [frameFor, setFrameFor] = useState<{ identity: string; src: string | undefined }>({ identity, src: fresh });
  const [shooting, setShooting] = useState(false);

  let src = frameFor.src;
  if (frameFor.identity !== identity || (src === undefined && fresh !== undefined)) {
    // Another server: the frame starts again from its first address.
    if (frameFor.identity !== identity) setNav({ path: firstPath, n: 0, auto: 0 });
    setFrameFor({ identity, src: fresh });
    src = fresh;
  }

  const go = (path: string) => setNav((v) => ({ path, n: v.n + 1, auto: v.auto }));
  const reload = (auto: boolean) =>
    setNav((v) => ({
      // The file server's first address carries a one-time key: a reload opens its path instead.
      path: v.path ?? (status.kind === 'static' && src ? shownPath(src) : undefined),
      n: v.n + 1,
      auto: v.auto + (auto ? 1 : 0),
    }));
  const shots = () => {
    setShooting(true);
    takeCheckpoint(projectId, undefined, lang)
      .catch(() => undefined)
      .finally(() => setShooting(false));
  };

  const apiOnly = status.kind === 'api' && !status.docsPath;
  const showTry = status.kind === 'api' || status.endpoints.length > 0;
  const placeholder =
    server.state === 'starting'
      ? t('ui.preview.frame.starting')
      : server.state === 'running'
        ? t('ui.preview.frame.badSource')
        : t('ui.preview.frame.off');
  const tryOut = <TryOutCard projectId={projectId} endpoints={status.endpoints} origin={origin} />;

  return (
    <div className="flex flex-col gap-3" data-testid="preview-page" data-kind={status.kind}>
      <div className="grid gap-3 lg:grid-cols-[minmax(0,1fr)_minmax(18rem,22rem)]">
        <div className="flex min-w-0 flex-col gap-3">
          {apiOnly ? (
            tryOut
          ) : (
            <FramePane
              projectId={projectId}
              origin={origin}
              src={src}
              nav={nav}
              framable={server.framable}
              title={firstPath ? t('ui.preview.docsFirst') : t('ui.preview.frame.label')}
              onGo={go}
              onReload={reload}
              onShots={shots}
              shooting={shooting}
              placeholder={placeholder}
            />
          )}
        </div>
        <div className="flex min-w-0 flex-col gap-3">
          <ServerCard projectId={projectId} status={status} />
          {!apiOnly && <PagesCard projectId={projectId} status={status} canGo={src !== undefined} onGo={go} />}
        </div>
      </div>
      {!apiOnly && <JourneyCard projectId={projectId} />}
      {showTry && !apiOnly && tryOut}
      <TimelineCard projectId={projectId} status={status} />
    </div>
  );
}

export function PreviewPage({ projectId }: { projectId: string }) {
  const t = useT();
  const status = usePreview(projectId);
  if (status.isError) {
    return (
      <div data-testid="preview-page">
        <Card title={t('ui.preview.nav')} testId="preview-error">
          <p className="text-bad">{t('ui.error.load')}</p>
        </Card>
      </div>
    );
  }
  if (!status.data) {
    return (
      <div data-testid="preview-page">
        <p className="text-muted">{t('ui.loading')}</p>
      </div>
    );
  }
  if (status.data.kind === 'none') {
    return (
      <div className="flex flex-col gap-3" data-testid="preview-page" data-kind="none">
        <JourneyCard projectId={projectId} shotsFirst />
        <NothingCard nothing={status.data.nothing} />
      </div>
    );
  }
  return <Bench key={projectId} projectId={projectId} status={status.data} />;
}
