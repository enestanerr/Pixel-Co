// One floor, opened (decision 0043): pressing a floor of the building opens it in a window of its own
// instead of leaving for the map. The floor's picture at twice its size heads it, with its sign; under
// it who works there now, each with their face and the engine's sentence, then what this session did
// on the floor: reads and writes, and for the expert the files it touched last. The way on to the map
// (or to what is missing, or to security for the lobby) is its last line. Every sentence comes from
// the engine; a path is shown in the expert voice alone.
import type { LayerId } from '@seyir/core';
import { useEffect, useId, useRef } from 'react';
import { useTrail } from '../data.ts';
import { useT } from '../i18n.ts';
import { idLabel, useNum } from '../map/common.tsx';
import { useUi } from '../store.ts';
import { Button } from '../ui.tsx';
import { art } from './art.ts';
import { Portrait } from './guide.tsx';
import { WING_W } from './layout.ts';

/** Files the expert sees under a floor: the ones this session touched last. */
export const FLOOR_FILES = 6;

/** Someone at work on the floor, with the sentence said over their head. */
export interface CrewMember {
  id: string;
  person: string;
  actor: string;
  text: string | undefined;
}

export interface OpenFloor {
  key: string;
  /** The layer the floor stands for; the lobby has none. */
  layer: LayerId | undefined;
  artKey: string;
  flip: boolean;
  height: number;
  mark: string;
  name: string;
  /** Storey, files and who is there, as the floor's name says it to a screen reader. */
  label: string;
  /** Where the floor leads on: the map's layer, the missing criterion, or security. */
  target: string;
  targetKind: 'layer' | 'gap' | 'security';
}

export function FloorDialog({
  floor,
  crew,
  projectId,
  sessionId,
  live,
  onClose,
}: {
  floor: OpenFloor;
  crew: CrewMember[];
  projectId: string;
  sessionId: string | undefined;
  live: boolean;
  onClose: () => void;
}) {
  const t = useT();
  const voice = useUi((s) => s.voice);
  const num = useNum();
  const ref = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  const trail = useTrail(projectId, floor.layer === undefined ? undefined : sessionId, live);
  useEffect(() => {
    const dialog = ref.current;
    const opener = document.activeElement instanceof HTMLElement ? document.activeElement : undefined;
    if (dialog && !dialog.open) dialog.showModal();
    return () => {
      if (dialog?.open) dialog.close();
      if (opener?.isConnected) opener.focus();
    };
  }, []);
  const layer = floor.layer === undefined ? undefined : trail.data?.layers.find((l) => l.layer === floor.layer);
  const touched = layer !== undefined && layer.reads + layer.writes + layer.runs > 0;
  const files =
    floor.layer === undefined
      ? []
      : [...(trail.data?.nodes ?? [])]
          .filter((n) => n.layer === floor.layer)
          .sort((a, b) => b.lastAt - a.lastAt)
          .slice(0, FLOOR_FILES);
  const go =
    floor.targetKind === 'gap'
      ? t('ui.floor.openGap')
      : floor.targetKind === 'security'
        ? t('ui.floor.openSecurity')
        : t('ui.floor.open');
  return (
    <dialog ref={ref} className="floor-dialog" aria-labelledby={titleId} onClose={onClose} data-testid="floor-dialog">
      <div className="floor-dialog-art" aria-hidden="true">
        <img
          src={art(floor.artKey)}
          alt=""
          width={WING_W * 2}
          height={floor.height * 2}
          className="pixel-art block"
          style={floor.flip ? { transform: 'scaleX(-1)' } : undefined}
          data-art=""
        />
      </div>
      <header className="flex items-start gap-3 px-5 pt-4">
        <h2 id={titleId} className="min-w-0 flex-1">
          <span className="floor-dialog-title font-pixel">
            <span className="floor-dialog-mark">{floor.mark}</span>
            {floor.name}
          </span>
          <span className="block text-[13px] text-muted" data-testid="floor-dialog-label">
            {floor.label}
          </span>
        </h2>
        <Button kind="quiet" onClick={() => ref.current?.close()} testId="floor-dialog-close">
          {t('ui.map.close')}
        </Button>
      </header>
      <div className="flex max-h-[min(60vh,32rem)] flex-col gap-4 overflow-auto px-5 pt-3 pb-5">
        <section aria-labelledby={`${titleId}-now`}>
          <h3 id={`${titleId}-now`} className="floor-dialog-h">
            {t('ui.floor.now')}
          </h3>
          {crew.length === 0 ? (
            <p className="text-muted" data-testid="floor-dialog-nobody">
              {t('ui.floor.nobody')}
            </p>
          ) : (
            <ul className="flex flex-col gap-2" data-testid="floor-dialog-crew">
              {crew.map((c) => (
                <li key={c.id} className="live-row" data-testid="floor-dialog-member">
                  <Portrait person={c.person} />
                  <p className="min-w-0">
                    <span className="block font-semibold">{c.actor}</span>
                    {c.text && <span className="block [overflow-wrap:anywhere]">{c.text}</span>}
                  </p>
                </li>
              ))}
            </ul>
          )}
        </section>
        {floor.layer !== undefined && (
          <section aria-labelledby={`${titleId}-session`}>
            <h3 id={`${titleId}-session`} className="floor-dialog-h">
              {t('ui.floor.session')}
            </h3>
            {trail.isError ? (
              <p className="text-bad">{t('ui.error.load')}</p>
            ) : sessionId !== undefined && !trail.data ? (
              <p className="text-muted">{t('ui.loading')}</p>
            ) : !touched ? (
              <p className="text-muted" data-testid="floor-dialog-untouched">
                {t('ui.floor.untouched')}
              </p>
            ) : (
              <>
                <p className="num" data-testid="floor-dialog-counts">
                  {t('ui.trail.counts', { reads: num(layer.reads), writes: num(layer.writes) })}
                  {voice === 'expert' && layer.runs > 0 && ` · ${t('ui.trail.runs', { count: num(layer.runs) })}`}
                </p>
                {voice === 'expert' && files.length > 0 && (
                  <ul className="mt-2 flex flex-col gap-0.5 font-mono text-[12px]" data-testid="floor-dialog-files">
                    {files.map((n) => (
                      <li key={n.id} className="flex flex-wrap items-baseline gap-x-2 [overflow-wrap:anywhere]">
                        <span>{idLabel(n.id)}</span>
                        <span className="num text-muted">
                          {t('ui.trail.counts', { reads: num(n.reads), writes: num(n.writes) })}
                        </span>
                      </li>
                    ))}
                  </ul>
                )}
              </>
            )}
          </section>
        )}
        <p>
          <a href={floor.target} className="btn btn-primary inline-flex" data-testid="floor-dialog-go">
            {go}
          </a>
        </p>
      </div>
    </dialog>
  );
}
