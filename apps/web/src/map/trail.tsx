// "Bu oturumun izi" (docs/10 §11, docs/17 §3): where one session went on the map, the session that
// runs now, else the last one. The boxes carry their read and write counts; this panel lists the
// touched layers and items, counts the files the map does not hold, and opens what the session
// changed.
import { LAYER_IDS, type Lang, type SessionSummary, type SessionTrail } from '@seyir/core';
import type { ReactNode } from 'react';
import { clock, stamp, type Translate, useT } from '../i18n.ts';
import { useUi } from '../store.ts';
import { Card, Empty } from '../ui.tsx';
import { Chip, ItemButton, idLabel, useNum } from './common.tsx';
import { DiffButton } from './diff.tsx';

export function sessionName(s: SessionSummary, t: Translate, lang: Lang): string {
  return s.title ?? t('ui.tabs.started', { at: clock(s.startedAt, lang) });
}

export function TrailPanel({
  projectId,
  session,
  trail,
  failed,
}: {
  projectId: string;
  session: SessionSummary | undefined;
  trail: SessionTrail | undefined;
  failed: boolean;
}) {
  const t = useT();
  const lang = useUi((s) => s.lang);
  const num = useNum();
  if (!session) {
    return (
      <Card title={t('ui.map.trail')} testId="map-trail">
        <Empty testId="trail-no-session">{t('ui.trail.noSession')}</Empty>
      </Card>
    );
  }
  const name = sessionName(session, t, lang);
  const head = (
    <span className="flex flex-wrap items-center gap-2 text-[12px]">
      <span className="[overflow-wrap:anywhere]" data-testid="trail-session">
        {t('ui.trail.session', { name })}
      </span>
      {trail?.endedAt === undefined ? (
        <Chip tone="good" testId="trail-live">
          {t('ui.trail.live')}
        </Chip>
      ) : (
        <span className="text-muted" data-testid="trail-ended">
          {t('ui.trail.ended', { at: stamp(trail.endedAt, lang) })}
        </span>
      )}
    </span>
  );
  let body: ReactNode;
  if (failed) body = <p className="text-bad">{t('ui.error.load')}</p>;
  else if (!trail) body = <p className="text-muted">{t('ui.loading')}</p>;
  else {
    const layers = LAYER_IDS.flatMap((id) => {
      const l = trail.layers.find((x) => x.layer === id);
      return l && l.reads + l.writes + l.runs > 0 ? [l] : [];
    });
    body =
      trail.nodes.length === 0 && layers.length === 0 && trail.unmapped === 0 ? (
        <Empty testId="trail-none">{t('ui.trail.none')}</Empty>
      ) : (
        <div className="grid gap-3 md:grid-cols-2">
          <div>
            <h3 className="text-[12px] text-muted">{t('ui.trail.layers')}</h3>
            <ul className="mt-1 flex flex-col gap-0.5 text-[13px]" data-testid="trail-layers">
              {layers.map((l) => (
                <li key={l.layer} data-testid={`trail-layer-${l.layer}`}>
                  <span className="font-medium">{t(`ui.layer.${l.layer}`)}</span>{' '}
                  <span className="num text-muted">
                    {t('ui.trail.counts', { reads: num(l.reads), writes: num(l.writes) })}
                    {l.runs > 0 && ` · ${t('ui.trail.runs', { count: num(l.runs) })}`}
                  </span>
                </li>
              ))}
            </ul>
          </div>
          <div>
            <h3 className="text-[12px] text-muted">{t('ui.trail.items')}</h3>
            <ul className="mt-1 flex max-h-64 flex-col gap-0.5 overflow-auto text-[13px]" data-testid="trail-items">
              {trail.nodes.map((n) => (
                <li
                  key={n.id}
                  className="flex flex-wrap items-baseline gap-x-2 [overflow-wrap:anywhere]"
                  data-item={n.id}
                >
                  <ItemButton id={n.id} testId="trail-item" className="font-normal">
                    {idLabel(n.id)}
                  </ItemButton>
                  <span className="num text-[12px] text-muted">
                    {t('ui.trail.counts', { reads: num(n.reads), writes: num(n.writes) })}
                  </span>
                </li>
              ))}
            </ul>
            {trail.truncated && (
              <p className="mt-1 text-[12px] text-muted" data-testid="trail-truncated">
                {t('ui.trail.truncated', { count: num(trail.nodes.length) })}
              </p>
            )}
          </div>
          {trail.unmapped > 0 && (
            <p className="text-[12px] text-wait md:col-span-2" data-testid="trail-unmapped">
              {t('ui.trail.unmapped', { count: num(trail.unmapped) })}
            </p>
          )}
        </div>
      );
  }
  return (
    <Card title={t('ui.map.trail')} testId="map-trail" aside={head}>
      {body}
      <div className="mt-3">
        <DiffButton
          projectId={projectId}
          sessionId={session.id}
          sessionName={name}
          testId="trail-diff"
          label={t('ui.trail.showChanges')}
        />
      </div>
    </Card>
  );
}
