// The embedded preview (docs/14 §3, decision 0030 item 9): the app in a frame of its own origin with
// the four sandbox permissions and no more, the device frames and turning, the address bar that
// stays inside the preview's origin, the reload rule and its switch. When the app refuses frames the
// pane says so and offers a new tab and screenshots.
import {
  PREVIEW_DEVICES,
  PREVIEW_RELOAD_MS,
  PREVIEW_SANDBOX,
  PREVIEW_SANDBOX_DESKTOP,
  type PreviewDeviceId,
} from '@seyir/core';
import { type FormEvent, type ReactNode, useEffect, useRef, useState } from 'react';
import { inDesktop, useT } from '../i18n.ts';
import { onStreamMessage } from '../live.ts';
import { useUi } from '../store.ts';
import { Button, Card, Segmented, ToneIcon } from '../ui.tsx';
import { layerOf } from './data.ts';
import {
  changedFiles,
  deviceSize,
  FULL_HEIGHT,
  fitScale,
  needsReload,
  resolveAddress,
  touchesInterface,
} from './model.ts';

/** Where the frame is: the server's own first address (`path` absent), or a path the person opened. */
export interface FrameNav {
  path: string | undefined;
  /** Bumped on every load the page asks for; the frame is made anew with it. */
  n: number;
  /** Reloads the reload rule made. */
  auto: number;
}

/**
 * The frame itself: the given address, the sandbox exactly as PREVIEW_SANDBOX, no referrer. A device
 * wider than the pane is drawn smaller; the app still lays itself out at the device's width.
 */
export function PreviewFrameView({
  url,
  title,
  width,
  height,
  scale,
  onLoad,
}: {
  url: string;
  title: string;
  /** CSS pixels, or undefined for the pane's full width. */
  width: number | undefined;
  height: number;
  scale: number;
  onLoad?: () => void;
}) {
  const style =
    width === undefined
      ? { width: '100%', height }
      : {
          width,
          height,
          ...(scale < 1 ? { transform: `scale(${scale})`, transformOrigin: 'top left' } : {}),
        };
  return (
    <div
      className="overflow-hidden rounded-md border border-line bg-panel-2"
      style={width === undefined ? { height } : { width: width * scale, height: height * scale }}
      data-testid="preview-frame-box"
    >
      <iframe
        src={url}
        sandbox={inDesktop() ? PREVIEW_SANDBOX_DESKTOP : PREVIEW_SANDBOX}
        title={title}
        referrerPolicy="no-referrer"
        className="block border-0 bg-white"
        style={style}
        onLoad={onLoad}
        data-testid="preview-frame"
      />
    </div>
  );
}

const DEVICE_IDS: readonly PreviewDeviceId[] = [...PREVIEW_DEVICES.map((d) => d.id), 'full'];

/** The pane's width, followed as the window changes. */
function usePaneWidth() {
  const ref = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(0);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    setWidth(el.clientWidth);
    if (typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver((entries) => {
      const box = entries[0]?.contentRect;
      if (box) setWidth(box.width);
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  return { ref, width };
}

/**
 * The reload rule (docs/14 §3): an interface file changed (the stream's `map.changed`, its files
 * looked up on the map) and the frame did not load from shortly before then until PREVIEW_RELOAD_MS
 * after: the frame is reloaded. Off when the person turned it off.
 */
function useReloadRule(projectId: string, on: boolean, lastLoad: { current: number | undefined }, reload: () => void) {
  const reloadRef = useRef(reload);
  reloadRef.current = reload;
  useEffect(() => {
    if (!on) return;
    const timers = new Set<ReturnType<typeof setTimeout>>();
    let live = true;
    const off = onStreamMessage((msg) => {
      if (msg.type !== 'map.changed' || msg.projectId !== projectId || msg.truncated) return;
      const ids = changedFiles(msg.diff);
      if (ids.length === 0) return;
      const at = Date.now();
      void touchesInterface(ids, (id) => layerOf(projectId, id)).then((yes) => {
        if (!yes || !live) return;
        const timer = setTimeout(
          () => {
            timers.delete(timer);
            if (live && needsReload(at, lastLoad.current)) reloadRef.current();
          },
          Math.max(0, at + PREVIEW_RELOAD_MS - Date.now()),
        );
        timers.add(timer);
      });
    });
    return () => {
      live = false;
      off();
      for (const t of timers) clearTimeout(t);
    };
  }, [projectId, on, lastLoad]);
}

export function FramePane({
  projectId,
  origin,
  src,
  nav,
  framable,
  title,
  onGo,
  onReload,
  onShots,
  shooting,
  placeholder,
}: {
  projectId: string;
  /** The preview's origin; undefined while no server runs. */
  origin: string | undefined;
  /** The checked first address; undefined while no server runs or when the engine's answer was refused. */
  src: string | undefined;
  nav: FrameNav;
  framable: boolean | undefined;
  title: string;
  onGo: (path: string) => void;
  onReload: (auto: boolean) => void;
  onShots: () => void;
  shooting: boolean;
  /** What the pane says when there is no frame to show. */
  placeholder: string;
}) {
  const t = useT();
  const reloadOn = useUi((s) => s.previewReload);
  const setReloadOn = useUi((s) => s.setPreviewReload);
  const [device, setDevice] = useState<PreviewDeviceId>('full');
  const [rotated, setRotated] = useState(false);
  const [text, setText] = useState(nav.path ?? '/');
  const [refused, setRefused] = useState(false);
  const lastLoad = useRef<number | undefined>(undefined);
  const pane = usePaneWidth();
  const url = origin && src ? (nav.path === undefined ? src : `${origin}${nav.path}`) : undefined;

  useEffect(() => {
    setText(nav.path ?? (src ? new URL(src).pathname : '/'));
  }, [nav.path, src]);
  useReloadRule(projectId, reloadOn && url !== undefined && framable !== false, lastLoad, () => onReload(true));

  const go = (e: FormEvent) => {
    e.preventDefault();
    if (!origin) return;
    const a = resolveAddress(text, origin);
    if (!a.ok) {
      setRefused(true);
      return;
    }
    setRefused(false);
    onGo(a.path);
  };

  const size = device === 'full' ? undefined : deviceSize(device, rotated, pane.width);
  const scale = size ? fitScale(pane.width, size.width) : 1;

  const controls = (
    <div className="flex flex-wrap items-center gap-2">
      <Segmented
        label={t('ui.preview.device')}
        value={device}
        onChange={setDevice}
        options={DEVICE_IDS.map((id) => ({ value: id, label: t(`ui.preview.device.${id}`) }))}
        testId="preview-device"
      />
      <Button
        onClick={() => setRotated((r) => !r)}
        pressed={rotated}
        disabled={device === 'full'}
        testId="preview-rotate"
      >
        {t('ui.preview.rotate')}
      </Button>
      {size && (
        <span className="num text-[12px] text-muted" data-testid="preview-size">
          {size.width} × {size.height}
          {scale < 1 ? ` · ${t('ui.preview.scaled', { pct: Math.round(scale * 100) })}` : ''}
        </span>
      )}
    </div>
  );

  let body: ReactNode;
  if (!url || !origin) {
    body = (
      <p className="py-8 text-center text-muted" data-testid="preview-frame-empty">
        {placeholder}
      </p>
    );
  } else if (framable === false) {
    body = (
      <div className="flex flex-col gap-2 py-4" role="status" data-testid="preview-unframable">
        <p className="flex items-start gap-2">
          <ToneIcon tone="wait" className="mt-[3px]" />
          <span>{t('ui.preview.frame.refused')}</span>
        </p>
        <div className="flex flex-wrap gap-2">
          <a
            href={origin}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center rounded-md border border-line px-2.5 py-1 text-[13px] font-medium hover:bg-panel-2"
            data-testid="preview-new-tab"
          >
            {t('ui.preview.frame.newTab')}
          </a>
          <Button onClick={onShots} disabled={shooting} testId="preview-shots">
            {shooting ? t('ui.preview.checkpoint.taking') : t('ui.preview.frame.shots')}
          </Button>
        </div>
      </div>
    );
  } else {
    body = (
      <PreviewFrameView
        key={nav.n}
        url={url}
        title={title}
        width={size?.width}
        height={size?.height ?? FULL_HEIGHT}
        scale={scale}
        onLoad={() => {
          lastLoad.current = Date.now();
        }}
      />
    );
  }

  return (
    <Card title={t('ui.preview.frame.title')} aside={controls} testId="preview-frame-card">
      <div className="flex min-w-0 flex-col gap-2">
        <form className="flex flex-wrap items-center gap-2" onSubmit={go} data-testid="preview-address-form">
          <label className="flex min-w-0 flex-1 items-center gap-2">
            <span className="text-[12px] text-muted">{t('ui.preview.addressBar')}</span>
            {origin && <span className="num text-[12px] text-muted">{origin}</span>}
            <input
              className="min-w-[8rem] flex-1 rounded-md border border-line bg-panel px-2 py-1 font-mono text-[12px]"
              value={text}
              onChange={(e) => {
                setText(e.target.value);
                setRefused(false);
              }}
              disabled={!url}
              spellCheck={false}
              data-testid="preview-address"
            />
          </label>
          <button
            type="submit"
            className="inline-flex items-center rounded-md border border-line bg-panel px-2.5 py-1 text-[13px] font-medium hover:bg-panel-2 disabled:opacity-50"
            disabled={!url}
            data-testid="preview-go"
          >
            {t('ui.preview.go')}
          </button>
          <Button onClick={() => onReload(false)} disabled={!url} testId="preview-reload">
            {t('ui.preview.reload')}
          </Button>
        </form>
        {refused && origin && (
          <p className="flex items-start gap-2 text-bad" role="alert" data-testid="preview-address-refused">
            <ToneIcon tone="bad" className="mt-[3px]" />
            <span>{t('ui.preview.addressRefused', { origin })}</span>
          </p>
        )}
        <label className="flex items-center gap-2 text-[13px]">
          <input
            type="checkbox"
            checked={reloadOn}
            onChange={(e) => setReloadOn(e.target.checked)}
            data-testid="preview-auto-reload"
          />
          {t('ui.preview.autoReload')}
        </label>
        <div ref={pane.ref} className="min-w-0" data-testid="preview-pane" data-reloads={nav.auto}>
          {body}
        </div>
        {nav.auto > 0 && (
          <p className="text-[12px] text-muted" role="status" data-testid="preview-auto-reloaded">
            {t('ui.preview.autoReloaded')}
          </p>
        )}
      </div>
    </Card>
  );
}
