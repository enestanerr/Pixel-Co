// Two checkpoints side by side or overlaid with a slider (docs/14 §5), the changed regions framed.
// The screenshots come as blobs over the token header; the comparison runs on the canvas's pixels
// with the pure `diffRegions` (decision 0030 item 14).
import type { TimelineItem } from '@seyir/core';
import { type ReactNode, useEffect, useState } from 'react';
import { stamp, useT } from '../i18n.ts';
import { useUi } from '../store.ts';
import { Button, Segmented, ToneIcon } from '../ui.tsx';
import { useShotBlob, useShots } from './data.ts';
import { diffRegions, type PixelDiff, type Pixels } from './pixels.ts';

/** An object address for a blob while the component shows it; freed afterwards. */
export function useObjectUrl(blob: Blob | undefined): string | undefined {
  const [url, setUrl] = useState<string>();
  useEffect(() => {
    if (!blob) {
      setUrl(undefined);
      return;
    }
    const u = URL.createObjectURL(blob);
    setUrl(u);
    return () => URL.revokeObjectURL(u);
  }, [blob]);
  return url;
}

async function pixelsOf(blob: Blob): Promise<Pixels> {
  const bmp = await createImageBitmap(blob);
  try {
    const canvas = document.createElement('canvas');
    canvas.width = bmp.width;
    canvas.height = bmp.height;
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    if (!ctx) throw new Error('no canvas');
    ctx.drawImage(bmp, 0, 0);
    const d = ctx.getImageData(0, 0, canvas.width, canvas.height);
    return { width: d.width, height: d.height, data: d.data };
  } finally {
    bmp.close();
  }
}

type DiffState =
  | { state: 'working' }
  | { state: 'done'; diff: PixelDiff; wa: number; wb: number }
  | { state: 'failed' };

function usePixelDiff(a: Blob | undefined, b: Blob | undefined): DiffState {
  const [s, setS] = useState<DiffState>({ state: 'working' });
  useEffect(() => {
    if (!a || !b) {
      setS({ state: 'working' });
      return;
    }
    let live = true;
    setS({ state: 'working' });
    Promise.all([pixelsOf(a), pixelsOf(b)])
      .then(([pa, pb]) => {
        if (live) setS({ state: 'done', diff: diffRegions(pa, pb), wa: pa.width, wb: pb.width });
      })
      .catch(() => {
        if (live) setS({ state: 'failed' });
      });
    return () => {
      live = false;
    };
  }, [a, b]);
  return s;
}

const pct = (n: number, of: number) => `${of > 0 ? (n / of) * 100 : 0}%`;

/** The frames around the changed regions, over an image of the compared area. */
function Regions({ diff }: { diff: PixelDiff }) {
  return (
    <div className="pointer-events-none absolute inset-0" aria-hidden="true">
      {diff.regions.map((r) => (
        <div
          key={`${r.x}:${r.y}`}
          className="absolute border-2 border-wait shadow-[0_0_0_1px_var(--panel)]"
          style={{
            left: pct(r.x, diff.width),
            top: pct(r.y, diff.height),
            width: pct(r.width, diff.width),
            height: pct(r.height, diff.height),
          }}
          data-testid="compare-region"
        />
      ))}
    </div>
  );
}

/** An image placed in the compared area at its own size (the larger of the two sets the area). */
function Placed({ url, alt, width, diff }: { url: string; alt: string; width: number; diff: PixelDiff }) {
  return (
    <img src={url} alt={alt} className="absolute top-0 left-0 block h-auto" style={{ width: pct(width, diff.width) }} />
  );
}

function Area({ diff, children, testId }: { diff: PixelDiff; children: ReactNode; testId: string }) {
  return (
    <div
      className="relative w-full overflow-hidden rounded-md border border-line bg-panel-2"
      style={{ aspectRatio: `${diff.width} / ${diff.height}` }}
      data-testid={testId}
    >
      {children}
    </div>
  );
}

export function CompareView({
  projectId,
  before,
  after,
  onClear,
}: {
  projectId: string;
  before: TimelineItem;
  after: TimelineItem;
  onClear: () => void;
}) {
  const t = useT();
  const lang = useUi((s) => s.lang);
  const a = useShots(projectId, before.checkpoint.id);
  const b = useShots(projectId, after.checkpoint.id);
  const [picked, setPicked] = useState<string>();
  const [mode, setMode] = useState<'side' | 'slider'>('side');
  const [pos, setPos] = useState(50);
  const inA = new Set((a.data?.items ?? []).map((s) => s.name));
  const common = (b.data?.items ?? []).filter((s) => inA.has(s.name));
  const names = common.map((s) => s.name);
  const name =
    picked && names.includes(picked) ? picked : after.thumb && names.includes(after.thumb) ? after.thumb : names[0];
  const blobA = useShotBlob(projectId, before.checkpoint.id, name);
  const blobB = useShotBlob(projectId, after.checkpoint.id, name);
  const urlA = useObjectUrl(blobA.data);
  const urlB = useObjectUrl(blobB.data);
  const result = usePixelDiff(blobA.data, blobB.data);
  const beforeLabel = t('ui.preview.compare.before', { when: stamp(before.checkpoint.ts, lang) });
  const afterLabel = t('ui.preview.compare.after', { when: stamp(after.checkpoint.ts, lang) });

  let body: ReactNode;
  if (a.isError || b.isError || blobA.isError || blobB.isError || result.state === 'failed') {
    body = (
      <p className="text-bad" role="alert" data-testid="compare-failed">
        {t('ui.preview.compare.failed')}
      </p>
    );
  } else if (a.data && b.data && names.length === 0) {
    body = (
      <p className="text-muted" data-testid="compare-no-common">
        {t('ui.preview.compare.noCommon')}
      </p>
    );
  } else if (result.state !== 'done' || !urlA || !urlB) {
    body = (
      <p className="text-muted" role="status" data-testid="compare-working">
        {t('ui.preview.compare.working')}
      </p>
    );
  } else {
    const { diff, wa: wA, wb: wB } = result;
    body = (
      <div className="flex flex-col gap-2">
        <p
          className="flex items-center gap-2"
          role="status"
          data-testid="compare-count"
          data-count={diff.regions.length}
        >
          <ToneIcon tone={diff.regions.length > 0 ? 'wait' : 'good'} />
          {diff.regions.length > 0
            ? t('ui.preview.compare.regions', { count: diff.regions.length })
            : t('ui.preview.compare.same')}
        </p>
        {mode === 'side' ? (
          <div className="grid gap-3 md:grid-cols-2" data-testid="compare-side">
            <figure className="flex min-w-0 flex-col gap-1">
              <figcaption className="text-[12px] text-muted">{beforeLabel}</figcaption>
              <Area diff={diff} testId="compare-before">
                <Placed url={urlA} alt={beforeLabel} width={wA} diff={diff} />
                <Regions diff={diff} />
              </Area>
            </figure>
            <figure className="flex min-w-0 flex-col gap-1">
              <figcaption className="text-[12px] text-muted">{afterLabel}</figcaption>
              <Area diff={diff} testId="compare-after">
                <Placed url={urlB} alt={afterLabel} width={wB} diff={diff} />
                <Regions diff={diff} />
              </Area>
            </figure>
          </div>
        ) : (
          <div className="flex flex-col gap-2" data-testid="compare-overlay">
            <p className="text-[12px] text-muted">
              {beforeLabel} · {afterLabel}
            </p>
            <div className="max-w-[960px]">
              <Area diff={diff} testId="compare-stack">
                <Placed url={urlA} alt={beforeLabel} width={wA} diff={diff} />
                <div className="absolute inset-0" style={{ clipPath: `inset(0 ${100 - pos}% 0 0)` }}>
                  <Placed url={urlB} alt={afterLabel} width={wB} diff={diff} />
                </div>
                <div
                  className="pointer-events-none absolute top-0 bottom-0 w-0.5 bg-ink"
                  style={{ left: `${pos}%` }}
                  aria-hidden="true"
                />
                <Regions diff={diff} />
              </Area>
            </div>
            <label className="flex items-center gap-2 text-[12px] text-muted">
              {t('ui.preview.compare.position')}
              <input
                type="range"
                min={0}
                max={100}
                value={pos}
                onChange={(e) => setPos(Number(e.target.value))}
                className="w-64 max-w-full"
                data-testid="compare-slider"
              />
            </label>
          </div>
        )}
      </div>
    );
  }

  return (
    <section
      className="flex flex-col gap-3 rounded-md border border-line p-3"
      aria-label={t('ui.preview.compare.title')}
      data-testid="compare"
    >
      <div className="flex flex-wrap items-center gap-2">
        <h3 className="text-[13px] font-semibold">{t('ui.preview.compare.title')}</h3>
        <Segmented
          label={t('ui.preview.compare.mode')}
          value={mode}
          onChange={setMode}
          options={[
            { value: 'side', label: t('ui.preview.compare.side') },
            { value: 'slider', label: t('ui.preview.compare.slider') },
          ]}
          testId="compare-mode"
        />
        {names.length > 1 && (
          <label className="flex items-center gap-2 text-[12px] text-muted">
            {t('ui.preview.compare.shot')}
            <select
              className="rounded-md border border-line bg-panel px-2 py-1 text-ink"
              value={name ?? ''}
              onChange={(e) => setPicked(e.target.value)}
              data-testid="compare-shot"
            >
              {common.map((s) => (
                <option key={s.name} value={s.name}>
                  {t('ui.preview.cp.shot', { page: s.page, width: s.width })}
                </option>
              ))}
            </select>
          </label>
        )}
        <div className="ml-auto">
          <Button kind="quiet" onClick={onClear} testId="compare-clear">
            {t('ui.preview.compare.clear')}
          </Button>
        </div>
      </div>
      {body}
    </section>
  );
}
