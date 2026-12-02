// The visual timeline (docs/14 §5, decision 0030 items 12–15): the "take a checkpoint" button, a
// strip of checkpoints oldest first with their thumbnails (or why there are none), a point's step,
// the files written since the one before and the parts it lacks, what it kept (git record, scores,
// map, usage; A11.4), and two points compared by screenshot or by the files between them.
import { CHECKPOINT_LABEL_MAX, type CheckpointPart, type PreviewStatus, type TimelineItem } from '@seyir/core';
import { useState } from 'react';
import { stamp, useT } from '../i18n.ts';
import { useUi } from '../store.ts';
import { Button, Card, Empty, ScrollBox, Segmented, ToneIcon } from '../ui.tsx';
import { CheckpointFiles, CheckpointParts } from './checkpoint.tsx';
import { CompareView, useObjectUrl } from './compare.tsx';
import { takeCheckpoint, useShotBlob, useShots, useTimeline } from './data.ts';

const PART_KEYS: Readonly<Record<CheckpointPart, `ui.preview.cp.part.${CheckpointPart}`>> = {
  git: 'ui.preview.cp.part.git',
  scorecard: 'ui.preview.cp.part.scorecard',
  map: 'ui.preview.cp.part.map',
  shots: 'ui.preview.cp.part.shots',
};

/** A screenshot of a checkpoint, fetched as a blob. */
function ShotImage({
  projectId,
  cid,
  name,
  alt,
  className,
  testId,
}: {
  projectId: string;
  cid: string;
  name: string;
  alt: string;
  className: string;
  testId: string;
}) {
  const t = useT();
  const blob = useShotBlob(projectId, cid, name);
  const url = useObjectUrl(blob.data);
  if (blob.isError) return <span className="text-[12px] text-bad">{t('ui.preview.compare.failed')}</span>;
  if (!url) return <span className="text-[12px] text-muted">{t('ui.loading')}</span>;
  return <img src={url} alt={alt} className={className} data-testid={testId} />;
}

/** The thumbnail of a point, or why it has none (pending, or the engine's note). */
function Thumb({ projectId, item }: { projectId: string; item: TimelineItem }) {
  const t = useT();
  const cid = item.checkpoint.id;
  const shots = useShots(projectId, item.shots === 'done' ? undefined : cid, item.shots === 'pending');
  if (item.shots === 'done' && item.thumb) {
    return (
      <ShotImage
        projectId={projectId}
        cid={cid}
        name={item.thumb}
        alt=""
        className="block h-24 w-40 rounded-sm border border-line object-cover object-top"
        testId="timeline-thumb"
      />
    );
  }
  const note = shots.data?.note?.text;
  return (
    <span
      className="flex h-24 w-40 flex-col items-center justify-center gap-1 rounded-sm border border-dashed border-line px-2 text-center text-[12px] text-muted"
      data-testid="timeline-no-thumb"
    >
      <ToneIcon tone={item.shots === 'pending' ? 'work' : 'info'} />
      <span>{item.shots === 'pending' ? t('ui.preview.shots.pending') : t('ui.preview.shots.none')}</span>
      {note && (
        <span className="[overflow-wrap:anywhere]" data-testid="timeline-shots-note">
          {note}
        </span>
      )}
    </span>
  );
}

function Detail({ projectId, item }: { projectId: string; item: TimelineItem }) {
  const t = useT();
  const lang = useUi((s) => s.lang);
  const cp = item.checkpoint;
  const shots = useShots(projectId, cp.id, item.shots === 'pending');
  const [shown, setShown] = useState<string | undefined>(item.thumb);
  const items = shots.data?.items ?? [];
  const name = shown && items.some((s) => s.name === shown) ? shown : items[0]?.name;
  const more = item.filesTotal - item.files.length;
  return (
    <section
      className="flex flex-col gap-2 rounded-md border border-line p-3"
      aria-label={cp.label}
      data-testid="timeline-detail"
      data-id={cp.id}
    >
      <h3 className="font-semibold [overflow-wrap:anywhere]">{cp.label}</h3>
      <p className="text-[12px] text-muted">
        {stamp(cp.ts, lang)} · {t(`ui.preview.cp.by.${cp.by}`)}
      </p>
      <p data-testid="timeline-step">
        {item.step ? t('ui.preview.cp.step', { step: item.step }) : t('ui.preview.cp.noStep')}
      </p>
      <div className="flex flex-col gap-1">
        <p className="text-[12px] font-semibold text-muted">{t('ui.preview.cp.files')}</p>
        {item.files.length === 0 ? (
          <p className="text-muted" data-testid="timeline-files-none">
            {t('ui.preview.cp.filesNone')}
          </p>
        ) : (
          <ul className="flex flex-col gap-0.5" data-testid="timeline-files">
            {item.files.map((f) => (
              <li key={f} className="font-mono text-[12px] break-all">
                {f}
              </li>
            ))}
            {more > 0 && <li className="text-[12px] text-muted">{t('ui.preview.cp.filesMore', { count: more })}</li>}
          </ul>
        )}
      </div>
      {cp.missing.length > 0 && (
        <p className="flex items-start gap-2 text-[13px]" data-testid="timeline-missing">
          <ToneIcon tone="info" className="mt-[3px]" />
          <span>{t('ui.preview.cp.missing', { parts: cp.missing.map((p) => t(PART_KEYS[p])).join(', ') })}</span>
        </p>
      )}
      <CheckpointParts projectId={projectId} cid={cp.id} />
      {shots.data?.note && (
        <p className="text-[13px] text-muted [overflow-wrap:anywhere]" data-testid="timeline-detail-note">
          {shots.data.note.text}
        </p>
      )}
      {items.length > 0 && name && (
        <div className="flex flex-col gap-2">
          <p className="text-[12px] font-semibold text-muted">{t('ui.preview.cp.shots')}</p>
          <ul className="flex flex-wrap gap-1.5">
            {items.map((s) => (
              <li key={s.name}>
                <Button
                  kind={s.name === name ? 'primary' : 'plain'}
                  pressed={s.name === name}
                  onClick={() => setShown(s.name)}
                  testId="timeline-shot"
                >
                  {t('ui.preview.cp.shot', { page: s.page, width: s.width })}
                </Button>
              </li>
            ))}
          </ul>
          <div className="max-w-[960px]">
            <ShotImage
              projectId={projectId}
              cid={cp.id}
              name={name}
              alt={t('ui.preview.cp.shotAlt', { label: cp.label })}
              className="block h-auto max-w-full rounded-md border border-line"
              testId="timeline-shot-image"
            />
          </div>
        </div>
      )}
    </section>
  );
}

export function TimelineCard({ projectId, status }: { projectId: string; status: PreviewStatus }) {
  const t = useT();
  const lang = useUi((s) => s.lang);
  const timeline = useTimeline(projectId);
  const [label, setLabel] = useState('');
  const [taking, setTaking] = useState(false);
  const [said, setSaid] = useState<'taken' | 'failed'>();
  const [open, setOpen] = useState<string>();
  const [chosen, setChosen] = useState<string[]>([]);
  // Two points compare by their screenshots first; the files between them are one choice away.
  const [view, setView] = useState<'shots' | 'files'>('shots');
  const items = timeline.data?.items ?? [];

  const take = () => {
    setTaking(true);
    setSaid(undefined);
    takeCheckpoint(projectId, label.trim() === '' ? undefined : label.trim(), lang)
      .then((cp) => {
        setSaid('taken');
        setLabel('');
        setOpen(cp.id);
      })
      .catch(() => setSaid('failed'))
      .finally(() => setTaking(false));
  };
  const choose = (id: string, on: boolean) =>
    setChosen((c) => (on ? (c.includes(id) || c.length >= 2 ? c : [...c, id]) : c.filter((x) => x !== id)));

  const picked = items
    .filter((i) => chosen.includes(i.checkpoint.id))
    .sort((a, b) => a.checkpoint.ts - b.checkpoint.ts);
  const opened = items.find((i) => i.checkpoint.id === open);

  const controls = (
    <div className="flex flex-wrap items-center gap-2">
      <label className="flex items-center gap-2">
        <span className="sr-only">{t('ui.preview.checkpoint.label')}</span>
        <input
          className="w-48 rounded-md border border-line bg-panel px-2 py-1 text-[13px]"
          placeholder={t('ui.preview.checkpoint.label')}
          value={label}
          maxLength={CHECKPOINT_LABEL_MAX}
          onChange={(e) => setLabel(e.target.value)}
          data-testid="checkpoint-label"
        />
      </label>
      <Button kind="primary" onClick={take} disabled={taking} testId="checkpoint-take">
        {taking ? t('ui.preview.checkpoint.taking') : t('ui.preview.checkpoint.take')}
      </Button>
    </div>
  );

  return (
    <Card title={t('ui.preview.timeline.title')} aside={controls} testId="preview-timeline">
      <div className="flex flex-col gap-3">
        <p className="text-[12px]" role="status" data-testid="checkpoint-status">
          {said === 'taken' && <span className="text-good">{t('ui.preview.checkpoint.taken')}</span>}
          {said === 'failed' && <span className="text-bad">{t('ui.preview.checkpoint.failed')}</span>}
        </p>
        {status.browser === 'none' && (
          <p className="flex items-start gap-2 text-[13px]" data-testid="timeline-no-browser">
            <ToneIcon tone="wait" className="mt-[3px]" />
            <span>{t('ui.preview.shots.noBrowser')}</span>
          </p>
        )}
        {timeline.isError ? (
          <p className="text-bad">{t('ui.error.load')}</p>
        ) : !timeline.data ? (
          <p className="text-muted">{t('ui.loading')}</p>
        ) : items.length === 0 ? (
          <Empty testId="timeline-empty">{t('ui.preview.timeline.empty')}</Empty>
        ) : (
          <ScrollBox
            label={t('ui.preview.timeline.title')}
            className="overflow-x-auto rounded-md border border-line bg-panel-2"
            testId="timeline-strip"
          >
            <ol className="flex w-max gap-3 p-2">
              {items.map((item) => {
                const cp = item.checkpoint;
                const isChosen = chosen.includes(cp.id);
                return (
                  <li
                    key={cp.id}
                    className={`flex w-44 flex-col gap-1 rounded-md border p-1.5 ${open === cp.id ? 'border-work bg-work-bg' : 'border-line bg-panel'}`}
                    data-testid="timeline-item"
                    data-id={cp.id}
                    data-shots={item.shots}
                  >
                    <button
                      type="button"
                      className="flex flex-col items-start gap-1 text-left"
                      onClick={() => setOpen(open === cp.id ? undefined : cp.id)}
                      aria-pressed={open === cp.id}
                      data-testid="timeline-open"
                    >
                      <Thumb projectId={projectId} item={item} />
                      <span className="num text-[12px]">{stamp(cp.ts, lang)}</span>
                      <span className="text-[12px] font-medium [overflow-wrap:anywhere]">{cp.label}</span>
                      <span className="text-[12px] text-muted [overflow-wrap:anywhere]">
                        {item.step ? t('ui.preview.cp.step', { step: item.step }) : t('ui.preview.cp.noStep')}
                      </span>
                    </button>
                    <label className="flex items-center gap-1.5 text-[12px]">
                      <input
                        type="checkbox"
                        checked={isChosen}
                        disabled={!isChosen && chosen.length >= 2}
                        onChange={(e) => choose(cp.id, e.target.checked)}
                        data-testid="timeline-compare"
                      />
                      {t('ui.preview.cp.compare')}
                    </label>
                  </li>
                );
              })}
            </ol>
          </ScrollBox>
        )}
        {items.length > 0 && chosen.length < 2 && (
          <p className="text-[12px] text-muted" data-testid="compare-pick">
            {t('ui.preview.compare.pick')}
          </p>
        )}
        {picked.length === 2 && picked[0] && picked[1] && (
          <div className="flex flex-col gap-2" data-testid="compare-both" data-view={view}>
            <Segmented
              value={view}
              options={[
                { value: 'shots', label: t('ui.checkpoint.view.shots') },
                { value: 'files', label: t('ui.checkpoint.view.files') },
              ]}
              onChange={setView}
              label={t('ui.checkpoint.view')}
              testId="compare-view"
            />
            {view === 'shots' ? (
              <CompareView
                key={`${picked[0].checkpoint.id}:${picked[1].checkpoint.id}`}
                projectId={projectId}
                before={picked[0]}
                after={picked[1]}
                onClear={() => setChosen([])}
              />
            ) : (
              <CheckpointFiles
                key={`${picked[0].checkpoint.id}:${picked[1].checkpoint.id}`}
                projectId={projectId}
                before={picked[0]}
                after={picked[1]}
              />
            )}
          </div>
        )}
        {opened && <Detail key={opened.checkpoint.id} projectId={projectId} item={opened} />}
      </div>
    </Card>
  );
}
