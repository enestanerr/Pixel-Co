// The column beside the building (decisions 0035, 0043): the crew, who does what and on which floor, in words, and the two
// numbers a glance wants, the limit and the work left, each marked as a measurement or an estimate.
// Everything the picture shows is said here too, so nothing rests on the picture alone.
import { type LayerId, limitText, projectText, type SessionSummary } from '@seyir/core';
import { flushSync } from 'react-dom';
import { useLimits, usePlan } from '../data.ts';
import { formatPercent, useT, windowName } from '../i18n.ts';
import { href } from '../router.ts';
import { useNow } from '../shell.tsx';
import { useUi } from '../store.ts';
import { Bar, Button, Card } from '../ui.tsx';
import { AGENT, art, castOf } from './art.ts';
import { ART_SIZES } from './art-sizes.ts';
import type { Scene, Spot } from './scene-model.ts';

/** Rows of a person's picture shown as a portrait: the head and shoulders. */
const PORTRAIT_ROWS = 30;

/** A person's head and shoulders, cut from their standing picture. */
export function Portrait({ person }: { person: string }) {
  const key = `people/${person}-stand`;
  const size = ART_SIZES[key];
  const src = art(key);
  if (!size || !src) return null;
  return (
    <span
      className="portrait relative block shrink-0 overflow-hidden rounded-md"
      style={{ width: size.w + 8, height: PORTRAIT_ROWS + 4 }}
      aria-hidden="true"
    >
      <img
        src={src}
        alt=""
        width={size.w}
        height={size.h}
        className="pixel-art absolute max-w-none"
        style={{ left: 4, top: 4 }}
        data-art=""
      />
    </span>
  );
}

/** Where a measured, estimated or unknown number came from (docs/17 §7). */
function Source({ kind }: { kind: 'measured' | 'estimated' | 'unknown' }) {
  const t = useT();
  return (
    <span className="source-tag shrink-0 rounded border px-1.5 text-[11px] leading-[18px]" data-source={kind}>
      {t(`common.${kind}`)}
    </span>
  );
}

const DEPTH_INDENT = ['', 'ps-4', 'ps-8'] as const;

export function Guide({
  projectId,
  scene,
  spot,
  session,
}: {
  projectId: string;
  scene: Scene;
  spot: Spot | undefined;
  session: SessionSummary;
}) {
  const t = useT();
  const agent = scene.agent;
  const where =
    session.state === 'ended' || !agent
      ? t('ui.guide.ended')
      : spot === 'lobby'
        ? t('ui.guide.lobby')
        : spot
          ? t('ui.guide.on', { floor: t(`ui.layer.${spot}`) })
          : t('ui.guide.unplaced');
  const missing = [...scene.floors, ...(scene.basement ? [scene.basement] : [])].filter((f) => f.finding);
  const state = session.state === 'ended' || !agent ? 'idle' : spot === 'lobby' ? 'wait' : spot ? 'work' : 'idle';
  return (
    <Card
      title={t('ui.guide.title')}
      testId="guide-card"
      aside={<span className="text-[12px] text-muted">{t('ui.guide.sub')}</span>}
    >
      {/* The crew, each with their face from the building: the agent first, its helpers under it. */}
      <div className="crew-row" data-state={state} data-testid="guide-agent">
        <Portrait person={AGENT} />
        <p className="min-w-0">
          <span className="block text-[15px] font-semibold">{t('ui.guide.main')}</span>
          {agent?.text && state === 'work' && (
            <span className="block [overflow-wrap:anywhere]" data-testid="guide-agent-doing">
              {agent.text}
            </span>
          )}
          <span
            className={state === 'wait' ? 'block font-medium text-wait' : 'block text-[12px] text-muted'}
            data-testid="guide-agent-where"
          >
            {where}
          </span>
        </p>
      </div>
      {agent && agent.helpers.length > 0 && (
        <section className="mt-3" aria-label={t('ui.guide.helpers')}>
          <h3 className="mb-1.5 text-[12px] text-muted">{t('ui.guide.helpers')}</h3>
          <ul className="flex flex-col gap-1.5" data-testid="guide-helpers">
            {agent.helpers.map((h) => (
              <li
                key={h.id}
                className={`crew-row ${DEPTH_INDENT[h.depth] ?? ''}`}
                data-state="work"
                data-testid="guide-helper"
                data-depth={h.depth}
              >
                <Portrait person={castOf(h.id)} />
                <p className="min-w-0">
                  <span className="block font-semibold">{h.actor}</span>
                  {/* What it is doing, in the narrator's sentence from the engine (decision 0043). */}
                  <span className="block text-muted [overflow-wrap:anywhere]" data-testid="guide-helper-doing">
                    {h.text}
                  </span>
                </p>
              </li>
            ))}
            {agent.moreHelpers > 0 && (
              <li className="text-[12px] text-muted" data-testid="guide-helpers-more">
                {agent.moreHelpers === 1
                  ? t('ui.now.moreSubagents.one')
                  : t('ui.now.moreSubagents', { n: agent.moreHelpers })}
              </li>
            )}
          </ul>
        </section>
      )}
      {missing.length > 0 && (
        <section className="mt-3 border-t border-line pt-2" aria-label={t('ui.guide.missing')}>
          <h3 className="mb-1.5 text-[12px] text-muted">{t('ui.guide.missing')}</h3>
          <ul className="flex flex-wrap gap-1.5" data-testid="guide-missing">
            {missing.map((f) => (
              <li key={f.layer}>
                <a
                  href={href({ page: 'map', projectId, finding: f.finding })}
                  className="missing-chip inline-flex items-center gap-1.5 rounded-md border px-2 py-0.5 text-[12px]"
                  data-testid={`guide-missing-${f.layer}`}
                >
                  <span aria-hidden="true">▧</span>
                  {t(`ui.layer.${f.layer as LayerId}`)}
                </a>
              </li>
            ))}
          </ul>
        </section>
      )}
    </Card>
  );
}

/** The limit window that fills first for this agent: the five-hour one when the agent has it. */
export function LimitGlance({ session }: { session: SessionSummary }) {
  const t = useT();
  const lang = useUi((s) => s.lang);
  const now = useNow(30_000);
  const windows = (useLimits().data?.windows ?? []).filter((w) => w.agent === session.agent);
  const w = windows.find((x) => x.kind === 'five_hour') ?? windows[0];
  if (!w) return null;
  const said = limitText(w, now, lang);
  const name = windowName(w.kind, lang);
  return (
    <section className="stat" data-testid="glance-limit">
      <h2 className="stat-label">
        <span>{t('ui.guide.limit')}</span>
        {!said.reset && <Source kind="measured" />}
      </h2>
      {said.reset ? (
        <p className="text-muted">{said.text}</p>
      ) : (
        <>
          <p className="flex items-baseline gap-2">
            {/* The number stays in the number face: in the pixel one a 2 reads as an 8. */}
            <span className="num text-[24px] leading-7 font-semibold text-plate">
              {formatPercent(Math.round(w.usedPct), lang)}
            </span>
            <span className="min-w-0 text-[12px] text-muted">{name}</span>
          </p>
          <div className="mt-1.5">
            <Bar pct={w.usedPct} tone={w.usedPct >= 95 ? 'bad' : w.usedPct >= 80 ? 'wait' : 'good'} label={name} />
          </div>
        </>
      )}
    </section>
  );
}

/** Opens the progress tab, brings it into view and puts the keyboard on its first control. */
function showProgress(open: () => void): void {
  flushSync(open);
  const card = document.querySelector<HTMLElement>('[data-testid="progress-card"]');
  if (!card) return;
  const still = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  card.scrollIntoView({ block: 'start', behavior: still ? 'auto' : 'smooth' });
  card.querySelector<HTMLElement>('button, a[href]')?.focus({ preventScroll: true });
}

/**
 * What the plan's forecast says is left, as an estimate with its range, or why it cannot say. Without
 * a plan the number is unknown, and the way to one is in the progress tab below.
 */
export function EtaGlance({ projectId }: { projectId: string }) {
  const t = useT();
  const lang = useUi((s) => s.lang);
  const plan = usePlan(projectId);
  const setTab = useUi((s) => s.setWorkshopTab);
  if (!plan.data) return null;
  const report = plan.data;
  if (!report.plan) {
    return (
      <section className="stat" data-testid="glance-eta">
        <h2 className="stat-label">
          <span>{t('ui.guide.eta')}</span>
          <Source kind="unknown" />
        </h2>
        <p className="text-[12px] text-muted" data-testid="glance-eta-text">
          {t('ui.guide.etaNoPlan')}
        </p>
        <div className="mt-1.5">
          <Button testId="glance-eta-go" onClick={() => showProgress(() => setTab('progress'))}>
            {t('ui.guide.etaGo')}
          </Button>
        </div>
      </section>
    );
  }
  const said = projectText(report.forecast, lang);
  const estimate = report.forecast.ok;
  return (
    <section className="stat" data-testid="glance-eta">
      <h2 className="stat-label">
        <span>{t('ui.guide.eta')}</span>
        <Source kind={estimate ? 'estimated' : 'unknown'} />
      </h2>
      <p
        className={estimate ? 'estimate text-[17px] font-semibold text-plate' : 'text-[12px] text-muted'}
        title={said.basis}
        data-testid="glance-eta-text"
      >
        {said.text}
      </p>
    </section>
  );
}
