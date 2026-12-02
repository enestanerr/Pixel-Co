// Projects, the home page (docs/17 §1): one card per project with its last activity and open
// sessions, each topped by its building's roof against the sky (decision 0037). With no project yet,
// it says how to start and offers the recorded demo.
import { DemoStarted } from '@seyir/core';
import { useState } from 'react';
import { request } from '../api.ts';
import { useProjects } from '../data.ts';
import { ago, useT } from '../i18n.ts';
import { href, navigate } from '../router.ts';
import { useNow } from '../shell.tsx';
import { useUi } from '../store.ts';
import { Button, ToneIcon } from '../ui.tsx';
import { art } from '../workshop/art.ts';
import { ART_SIZES } from '../workshop/art-sizes.ts';

/** Starts the recorded demo session and opens it in the workshop. */
export function DemoButton({ testId = 'demo-play', onStart }: { testId?: string; onStart?: () => void }) {
  const t = useT();
  const [state, setState] = useState<'idle' | 'starting' | 'failed'>('idle');
  const start = () => {
    onStart?.();
    setState('starting');
    request('/api/v1/demo', DemoStarted, { method: 'POST', body: {} })
      .then((d) => navigate({ page: 'workshop', projectId: d.projectId, sessionId: d.sessionId }))
      .catch(() => setState('failed'));
  };
  return (
    <span className="inline-flex items-center gap-3">
      <Button kind="primary" onClick={start} disabled={state === 'starting'} testId={testId}>
        {state === 'starting' ? t('ui.demo.starting') : t('ui.demo.play')}
      </Button>
      {state === 'failed' && (
        <span className="text-bad" role="alert">
          {t('ui.demo.failed')}
        </span>
      )}
    </span>
  );
}

export function ProjectsPage() {
  const t = useT();
  const lang = useUi((s) => s.lang);
  const projects = useProjects();
  const now = useNow(30_000);
  const items = [...(projects.data?.items ?? [])].sort((a, b) => b.lastSeen - a.lastSeen);

  return (
    <div className="flex flex-col gap-4" data-testid="projects-page">
      {projects.isError && <p className="text-bad">{t('ui.error.load')}</p>}
      {projects.isSuccess && items.length === 0 && (
        <div className="panel p-6" data-testid="projects-empty">
          <p className="mb-1 font-medium">{t('ui.projects.empty')}</p>
          <p className="mb-4 text-muted">{t('ui.demo.body')}</p>
          <div className="flex flex-wrap items-center gap-3">
            <DemoButton />
            <a href={href({ page: 'connection' })} className="text-work underline" data-testid="projects-connect">
              {t('ui.projects.connect')}
            </a>
          </div>
        </div>
      )}
      <ul className="grid grid-cols-[repeat(auto-fill,minmax(18rem,1fr))] gap-3">
        {items.map((p) => (
          <li key={p.id}>
            <a
              href={href({ page: 'workshop', projectId: p.id })}
              className="panel flex h-full flex-col overflow-hidden hover:border-line-strong"
              data-testid={`project-${p.id}`}
            >
              {/* The roof at its own size, cut to the card: a picture, never a sign of anything. */}
              <span className="project-roof" aria-hidden="true">
                <img
                  src={art('roof')}
                  alt=""
                  width={ART_SIZES.roof?.w}
                  height={ART_SIZES.roof?.h}
                  className="pixel-art max-w-none"
                  data-art=""
                />
              </span>
              <span className="flex flex-col gap-2 border-t-2 border-line p-4">
                <span className="flex items-center justify-between gap-2">
                  <span className="truncate text-base font-semibold">{p.name}</span>
                  {p.openSessions > 0 ? (
                    <span className="flex shrink-0 items-center gap-1 text-work">
                      <ToneIcon tone="work" />
                      {t('ui.projects.open', { n: p.openSessions })}
                    </span>
                  ) : (
                    <span className="shrink-0 text-muted">{t('ui.projects.noneOpen')}</span>
                  )}
                </span>
                <span className="truncate font-mono text-[12px] text-muted" title={p.root}>
                  {p.root}
                </span>
                <span className="text-muted">
                  {t('ui.projects.lastSeen', { when: ago(Math.max(0, now - p.lastSeen), lang) })}
                </span>
              </span>
            </a>
          </li>
        ))}
      </ul>
      {items.length > 0 && (
        <div className="flex items-center gap-3 text-muted">
          <span>{t('ui.demo.again')}</span>
          <DemoButton testId="demo-play-again" />
        </div>
      )}
    </div>
  );
}
