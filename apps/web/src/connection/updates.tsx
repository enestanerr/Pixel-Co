// The desktop app's update card (docs/21 §4, A13.4, decision 0033). It shows only inside the desktop
// app, whose preload opens `desktopBridge`; in a browser there is no bridge and no card. The app's
// main process answers each call, and its answers are read as any outside data: through the schema,
// a wrong one ignored. The check is an outside request, made only when the person presses the button
// or turned on the check at opening (off by default).
import { brand, DesktopUpdates, type Tone, UPDATE_STATE_KEYS, type UpdateState } from '@seyir/core';
import { useEffect, useState } from 'react';
import { useT } from '../i18n.ts';
import { useUi } from '../store.ts';
import { Button, Card, ToneIcon } from '../ui.tsx';

/** What the desktop app's preload opens (apps/desktop/src/preload.ts). */
interface UpdatesBridge {
  state(): Promise<unknown>;
  check(): Promise<unknown>;
  download(): Promise<unknown>;
  setAuto(on: boolean): Promise<unknown>;
}

function updatesBridge(): UpdatesBridge | undefined {
  const bridge = (window as unknown as { desktopBridge?: { updates?: UpdatesBridge } }).desktopBridge;
  return bridge?.updates;
}

const STATE_TONE: Record<UpdateState, Tone> = {
  idle: 'info',
  checking: 'work',
  none: 'good',
  found: 'info',
  downloading: 'work',
  ready: 'good',
  failed: 'wait',
  'no-feed': 'info',
};

export function UpdatesCard() {
  const t = useT();
  const voice = useUi((s) => s.voice);
  const [updates] = useState(updatesBridge);
  const [view, setView] = useState<DesktopUpdates>();
  const [busy, setBusy] = useState<'check' | 'other'>();

  useEffect(() => {
    if (updates === undefined) return;
    let live = true;
    updates
      .state()
      .then((answer) => {
        const parsed = DesktopUpdates.safeParse(answer);
        if (live && parsed.success) setView(parsed.data);
      })
      .catch(() => {});
    return () => {
      live = false;
    };
  }, [updates]);

  if (updates === undefined) return null;

  /** A call, then what the app answers; a wrong or missing answer reads the app's state again. */
  const run = (kind: 'check' | 'other', call: () => Promise<unknown>) => {
    setBusy(kind);
    const take = (answer: unknown) => {
      const parsed = DesktopUpdates.safeParse(answer);
      if (parsed.success) setView(parsed.data);
      return parsed.success;
    };
    call()
      .then((answer) => take(answer) || updates.state().then(take))
      .catch(() => updates.state().then(take))
      .catch(() => {})
      .finally(() => setBusy(undefined));
  };

  const key =
    view !== undefined && view.state in UPDATE_STATE_KEYS
      ? UPDATE_STATE_KEYS[view.state as keyof typeof UPDATE_STATE_KEYS]
      : undefined;

  return (
    <Card title={t('ui.desktop.updates.title')} testId="desktop-updates">
      {view === undefined ? (
        <p className="text-muted">{t('ui.loading')}</p>
      ) : (
        <>
          <p className="num" data-testid="desktop-updates-version">
            {t('ui.desktop.updates.version', { version: view.version })}
          </p>
          {key !== undefined && (
            <p
              className="mt-1 flex items-start gap-2"
              role="status"
              data-testid="desktop-updates-state"
              data-state={view.state}
            >
              <ToneIcon tone={STATE_TONE[view.state]} className="mt-[3px]" />
              <span>{t(key, { version: view.found ?? '', app: brand.name })}</span>
            </p>
          )}
          {/* Sade: one sentence. What the check sends is that sentence until a check has one of its own. */}
          {(voice === 'expert' || key === undefined) && (
            <p className="mt-1 text-[12px] text-muted" data-testid="desktop-updates-what">
              {t('ui.desktop.updates.what')}
            </p>
          )}
          <label className="mt-2 flex items-start gap-2">
            <input
              type="checkbox"
              className="mt-1"
              checked={view.auto}
              disabled={busy !== undefined}
              onChange={(e) => {
                const on = e.target.checked;
                // Shown at once; the app's answer then says what it kept.
                setView({ ...view, auto: on });
                run('other', () => updates.setAuto(on));
              }}
              data-testid="desktop-updates-auto"
            />
            <span>
              {t('ui.desktop.updates.auto')}
              {voice === 'expert' && !view.auto && (
                <span className="block text-[12px] text-muted">{t('ui.desktop.updates.autoOff')}</span>
              )}
            </span>
          </label>
          <div className="mt-2 flex flex-wrap gap-2">
            <Button
              onClick={() => run('check', () => updates.check())}
              disabled={busy !== undefined}
              testId="desktop-updates-check"
            >
              {busy === 'check' ? t('ui.desktop.updates.checking') : t('ui.desktop.updates.check')}
            </Button>
            {view.state === 'found' && (
              <Button
                kind="primary"
                onClick={() => run('other', () => updates.download())}
                disabled={busy !== undefined}
                testId="desktop-updates-download"
              >
                {t('ui.desktop.updates.download')}
              </Button>
            )}
          </div>
        </>
      )}
    </Card>
  );
}
