// The preview's journey (decision 0045, docs/14 §5): how the app came to look as it does now. A large
// stage with the image of the moment chosen, a slider through time, a time-lapse from the first step
// to now and a strip of thumbnails. The app's own frames for an app the bench runs, the screenshots
// its tests left for any app; a switch when there are both. Images come as blobs over the token
// header; what is shown and why none is taken are the engine's to say.
import { type ReactNode, useEffect, useMemo, useState } from 'react';
import { stamp, useT } from '../i18n.ts';
import { PixelIcon } from '../pixel-icons.tsx';
import { useUi } from '../store.ts';
import { Button, Card, Segmented } from '../ui.tsx';
import { useObjectUrl } from './compare.tsx';
import { prefetchJourneyImage, useJourney, useJourneyImage } from './data.ts';
import {
  JOURNEY_PLAY_MS,
  type JourneyItem,
  type JourneySource,
  journeyItems,
  nearestPlace,
  openingSource,
  stripPlaces,
} from './journey-model.ts';

/** The image on the stage; the one before stays until the next has come, so a time-lapse does not blink. */
function StageImage({ projectId, item, alt }: { projectId: string; item: JourneyItem; alt: string }) {
  const t = useT();
  const blob = useJourneyImage(projectId, item, true);
  const url = useObjectUrl(blob.data);
  if (blob.isError) return <span className="journey-note">{t('ui.journey.failed')}</span>;
  if (!url) return <span className="journey-note">{t('ui.loading')}</span>;
  return (
    <img
      key={url}
      src={url}
      alt={alt}
      className="journey-img"
      data-testid="journey-image"
      data-key={blob.isPlaceholderData ? undefined : item.key}
    />
  );
}

function Thumb({ projectId, item }: { projectId: string; item: JourneyItem }) {
  const blob = useJourneyImage(projectId, item);
  const url = useObjectUrl(blob.data);
  if (!url) return <span className="journey-thumb-img journey-thumb-wait" aria-hidden="true" />;
  return <img src={url} alt="" className="journey-thumb-img" />;
}

/**
 * The journey of a project's app. `shotsFirst` for an app the bench cannot run (a desktop or mobile
 * app): with nothing yet, it says the tests' screenshots line up here.
 */
export function JourneyCard({ projectId, shotsFirst = false }: { projectId: string; shotsFirst?: boolean }) {
  const t = useT();
  const lang = useUi((s) => s.lang);
  const expert = useUi((s) => s.voice) === 'expert';
  const journey = useJourney(projectId);
  const data = journey.data;
  const [chosen, setChosen] = useState<JourneySource>();
  // The place on the stage; none follows the newest image as new ones come.
  const [at, setAt] = useState<number>();
  const [playing, setPlaying] = useState(false);

  const source = chosen ?? (data ? openingSource(data, shotsFirst) : shotsFirst ? 'shots' : 'frames');
  const items = useMemo(() => (data ? journeyItems(data, source) : []), [data, source]);
  const last = items.length - 1;
  const index = at === undefined || at > last ? last : at;
  const item = items[index];
  const next = items[index + 1];

  // The time-lapse: one image after another up to now, the next one read ahead.
  useEffect(() => {
    if (!playing) return;
    if (!next) {
      setPlaying(false);
      return;
    }
    void prefetchJourneyImage(projectId, next);
    const step = index + 1;
    const h = setTimeout(() => setAt(step >= last ? undefined : step), JOURNEY_PLAY_MS);
    return () => clearTimeout(h);
  }, [playing, next, index, last, projectId]);

  const goTo = (place: number) => {
    setPlaying(false);
    setAt(place >= last ? undefined : place);
  };
  const play = () => {
    if (playing) {
      setPlaying(false);
      return;
    }
    if (index >= last) setAt(0);
    setPlaying(true);
  };
  const pick = (s: JourneySource) => {
    setChosen(s);
    setAt(undefined);
    setPlaying(false);
  };

  const both = (data?.frames.length ?? 0) > 0 && (data?.shots.length ?? 0) > 0;
  const live = data?.taking === 'on' && source === 'frames';
  const aside = (
    <div className="flex flex-wrap items-center gap-3">
      {live && (
        <span className="journey-live" data-testid="journey-live">
          <span className="journey-dot" aria-hidden="true" />
          {t('ui.journey.recording')}
        </span>
      )}
      {both && (
        <Segmented
          value={source}
          options={[
            { value: 'frames', label: t('ui.journey.source.frames') },
            { value: 'shots', label: t('ui.journey.source.shots') },
          ]}
          onChange={pick}
          label={t('ui.journey.source')}
          testId="journey-source"
        />
      )}
    </div>
  );

  // Why no frame is taken, when the app's frames are shown or would be.
  const stopped =
    source !== 'frames' || !data || data.taking === 'on'
      ? undefined
      : data.taking === 'no-browser'
        ? t('ui.journey.empty.noBrowser')
        : t('ui.journey.empty.noApp');
  const emptyText = source === 'shots' ? t('ui.journey.empty.shots') : (stopped ?? t('ui.journey.empty.on'));

  const places = stripPlaces(items.length);
  const mark = nearestPlace(places, index);
  const tagOf = (p: number) => (p === last ? t('ui.journey.now') : p === 0 ? t('ui.journey.first') : undefined);

  let body: ReactNode;
  if (journey.isError) body = <p className="text-bad">{t('ui.error.load')}</p>;
  else if (!data) body = <p className="text-muted">{t('ui.loading')}</p>;
  else if (!item)
    body = (
      <div className="journey-empty" data-testid="journey-empty">
        <PixelIcon name="preview" className="journey-empty-icon" />
        <p>{emptyText}</p>
      </div>
    );
  else {
    const when = stamp(item.ts, lang);
    const tag = tagOf(index);
    body = (
      <div className="journey" data-source={source}>
        <figure className="journey-stage" data-testid="journey-stage">
          <StageImage projectId={projectId} item={item} alt={t('ui.journey.stageAlt', { when })} />
          <figcaption className="journey-caption">
            {tag && (
              <span className="journey-chip" data-testid="journey-chip">
                {tag}
              </span>
            )}
            <span className="journey-when" data-testid="journey-when">
              {when}
            </span>
          </figcaption>
        </figure>
        <div className="journey-controls">
          <Button
            kind="primary"
            label={playing ? t('ui.journey.pause') : t('ui.journey.play')}
            onClick={play}
            disabled={last < 1}
            testId="journey-play"
          >
            <PixelIcon name={playing ? 'pause' : 'play'} />
          </Button>
          <input
            type="range"
            className="journey-range"
            min={0}
            max={Math.max(last, 0)}
            step={1}
            value={index}
            onChange={(e) => goTo(Number(e.currentTarget.value))}
            disabled={last < 1}
            aria-label={t('ui.journey.scrub')}
            aria-valuetext={when}
            data-testid="journey-range"
          />
          {expert && (
            <span className="journey-count" data-testid="journey-count">
              {t('ui.journey.count', { n: index + 1, total: items.length })}
            </span>
          )}
        </div>
        <ol className="journey-strip" aria-label={t('ui.journey.strip')} data-testid="journey-strip">
          {places.map((p) => {
            const it = items[p];
            if (!it) return null;
            const ptag = tagOf(p);
            return (
              <li key={it.key}>
                <button
                  type="button"
                  className="journey-thumb"
                  aria-current={p === mark ? 'true' : undefined}
                  aria-label={t('ui.journey.pick', { when: stamp(it.ts, lang) })}
                  onClick={() => goTo(p)}
                  data-testid="journey-thumb"
                  data-place={p}
                >
                  <Thumb projectId={projectId} item={it} />
                  {ptag && <span className="journey-tag">{ptag}</span>}
                </button>
              </li>
            );
          })}
        </ol>
        {expert && item.kind === 'shot' && (
          <p className="font-mono text-[12px] break-all text-muted" data-testid="journey-path">
            {item.path}
          </p>
        )}
        {expert && source === 'shots' && data.shotsTruncated && (
          <p className="text-[12px] text-muted" data-testid="journey-truncated">
            {t('ui.journey.truncated', { count: data.shots.length })}
          </p>
        )}
        {stopped && (
          <p className="text-muted" data-testid="journey-stopped">
            {stopped}
          </p>
        )}
      </div>
    );
  }

  return (
    <Card title={t('ui.journey.title')} aside={aside} testId="journey">
      {body}
    </Card>
  );
}
