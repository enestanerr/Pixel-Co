// The workshop (docs/17 §2, decisions 0035 and 0037): what the agent is doing now in the top bar, the
// project as a building filling the stage, and beside it the attention strip, the agent's questions to
// the person (`ask_user`, A8), the guide, and the feed by turn, progress and fuel, for one session of
// the project. Every sentence comes from the engine; a question is the agent's own text.
import {
  burnText,
  contextText,
  type FeedLine,
  type FeedTurn,
  formatCount,
  formatDuration,
  formatUsd,
  isChangeLine,
  type LimitWindow,
  leafSteps,
  limitText,
  type MessageKey,
  type NowCard,
  type PlanReportStep,
  type ProjectPlanReport,
  projectText,
  type SessionSummary,
  type Tone,
  totalTokens,
} from '@seyir/core';
import { Fragment, type KeyboardEvent, type ReactNode, useEffect, useMemo, useState } from 'react';
import { AgentBadge, AgentMissing } from '../agent-ui.tsx';
import { useAgentName, useCapabilities } from '../agents.ts';
import { AttentionStrip } from '../alerts.tsx';
import {
  type FeedData,
  loadOlderTurns,
  useEvents,
  useFeed,
  useHeat,
  useLimits,
  useMapSummary,
  usePace,
  usePlan,
  useScorecard,
  useSessions,
  useSetup,
  useSummary,
} from '../data.ts';
import { Glossed, useGloss } from '../gloss.tsx';
import { clock, day, formatNumber, formatPercent, useT, windowName } from '../i18n.ts';
import { DiffButton } from '../map/diff.tsx';
import { QuestionPanel } from '../questions.tsx';
import { href, navigate } from '../router.ts';
import { PageBar, useNow } from '../shell.tsx';
import { type FeedFilter, useUi, type WorkshopTab } from '../store.ts';
import { Bar, Button, Card, Empty, ScrollBox, Segmented, ToneIcon } from '../ui.tsx';
import { AGENT } from '../workshop/art.ts';
import { Building, useSettledSpot } from '../workshop/building.tsx';
import { EtaGlance, Guide, LimitGlance, Portrait } from '../workshop/guide.tsx';
import { LiveStrip } from '../workshop/live.tsx';
import { buildScene } from '../workshop/scene-model.ts';

/** The session shown: the one in the address, else the newest open one, else the newest. */
export function pickSession(
  sessions: readonly SessionSummary[],
  wanted: string | undefined,
): SessionSummary | undefined {
  if (wanted) {
    const s = sessions.find((x) => x.id === wanted);
    if (s) return s;
  }
  const open = sessions.filter((s) => s.state !== 'ended').sort((a, b) => b.lastEventAt - a.lastEventAt);
  return open[0] ?? [...sessions].sort((a, b) => b.startedAt - a.startedAt)[0];
}

const STATE_TONE: Record<SessionSummary['state'], 'work' | 'wait' | 'bad' | 'info' | 'good'> = {
  working: 'work',
  background: 'work',
  compacting: 'work',
  'waiting-permission': 'wait',
  'waiting-user': 'good',
  failed: 'bad',
  silent: 'info',
  ended: 'info',
};

function SessionTabs({
  sessions,
  current,
  projectId,
}: {
  sessions: SessionSummary[];
  current: string;
  projectId: string;
}) {
  const t = useT();
  const lang = useUi((s) => s.lang);
  const open = sessions.filter((s) => s.state !== 'ended');
  if (open.length < 2) return null;
  // Each tab names its agent once sessions of more than one agent are open (decision 0032 annex 12).
  const mixed = new Set(open.map((s) => s.agent)).size > 1;
  return (
    <div role="tablist" aria-label={t('ui.tabs.sessions')} className="flex flex-wrap gap-1" data-testid="session-tabs">
      {open.map((s) => (
        <button
          key={s.id}
          type="button"
          role="tab"
          aria-selected={s.id === current}
          onClick={() => navigate({ page: 'workshop', projectId, sessionId: s.id })}
          className={`flex items-center gap-1.5 rounded-md border px-2.5 py-1 ${
            s.id === current ? 'border-work bg-work-bg' : 'border-line bg-panel hover:bg-panel-2'
          }`}
          data-testid={`session-tab-${s.id}`}
        >
          <ToneIcon
            tone={STATE_TONE[s.state]}
            label={t(`narrator.state.${s.state === 'silent' ? 'working' : s.state}`)}
          />
          <span className="max-w-[14rem] truncate">
            {s.title ?? t('ui.tabs.started', { at: clock(s.startedAt, lang) })}
          </span>
          {mixed && <AgentBadge agent={s.agent} testId={`session-tab-agent-${s.id}`} />}
        </button>
      ))}
    </div>
  );
}

/**
 * The head of the side panel (decision 0038): what the agent is doing now, in the engine's one
 * sentence and the building's face, with how long and who; under it the two numbers a glance wants,
 * the limit and the work left. Its helpers are in the guide below (workshop/guide.tsx).
 */
function NowHead({
  now,
  session,
  projectId,
}: {
  now: NowCard | undefined;
  session: SessionSummary;
  projectId: string;
}) {
  const t = useT();
  const lang = useUi((s) => s.lang);
  const tick = useNow();
  const ended = session.state === 'ended';
  const [nowText] = useGloss(now ? [now.text] : []) ?? [];
  return (
    <section className="side-head" aria-label={t('ui.now.title')} data-testid="now-card">
      <h1 className="sr-only">{t('ui.nav.workshop')}</h1>
      <div className="flex items-start gap-3">
        <Portrait person={AGENT} />
        <div className="min-w-0 flex-1" aria-live="polite" aria-atomic="true">
          <p className="flex items-center justify-between gap-2 text-[12px] text-muted">
            <span>{t('ui.now.title')}</span>
            <AgentBadge agent={session.agent} testId="now-agent" />
          </p>
          {ended || !now ? (
            <p className="mt-0.5 font-pixel text-[22px] leading-7 text-plate" data-testid="now-ended">
              {t('narrator.state.none')}
            </p>
          ) : (
            <>
              <p
                className="mt-0.5 flex min-w-0 items-start gap-2 font-pixel text-[22px] leading-7 text-plate"
                data-testid="now-text"
              >
                <ToneIcon tone={now.tone} className="mt-1.5 text-[16px]" />
                <span className="min-w-0 [overflow-wrap:anywhere]">
                  {nowText ? <Glossed parts={nowText} /> : now.text}
                </span>
              </p>
              <p className="mt-1 flex flex-wrap gap-x-2 text-[12px] text-muted" data-testid="now-meta">
                <span>
                  <span className="num">{formatDuration(Math.max(0, tick - now.since), lang)}</span> · {now.actor}
                </span>
                {WORKING.has(session.state) && <span data-testid="now-phase">· {now.phaseText}</span>}
              </p>
            </>
          )}
        </div>
      </div>
      <div className="stat-tiles">
        <LimitGlance session={session} />
        <EtaGlance projectId={projectId} />
      </div>
    </section>
  );
}

/** An ended session's summary, at the head of the side column. */
function LastSummary({ session }: { session: SessionSummary }) {
  const t = useT();
  const summary = useSummary(session.state === 'ended' ? session.id : undefined);
  if (session.state !== 'ended' || !summary.data) return null;
  return (
    <Card title={t('ui.now.lastSummary')} testId="now-last-summary">
      <div className="text-muted">
        <p>{summary.data.header}</p>
        <ul className="ml-4 list-disc">
          {summary.data.lines.map((l) => (
            <li key={l}>{l}</li>
          ))}
        </ul>
        {summary.data.attention && <p className="mt-1 text-wait">{summary.data.attention}</p>}
      </div>
    </Card>
  );
}

/** A tab's body in the side column: named for screen readers by its tab, framed by the tab group. */
function TabBody({ title, testId, children }: { title: string; testId: string; children: ReactNode }) {
  return (
    <section aria-label={title} className="flex min-w-0 flex-col px-4 py-3" data-testid={testId}>
      {children}
    </section>
  );
}

/** States in which the agent is at work, so a phase word ("Test ediyor") means something. */
const WORKING = new Set<SessionSummary['state']>(['working', 'background', 'compacting']);

function keep(line: FeedLine, filter: FeedFilter): boolean {
  if (filter === 'errors') return line.failed > 0 || line.tone === 'bad';
  if (filter === 'changes') return isChangeLine(line);
  return true;
}

/** Test counts in words: "Testler: 12 geçti, 1 başarısız, 2 atlandı". */
function TestCounts({ tests }: { tests: NonNullable<FeedLine['tests']> }) {
  const t = useT();
  const skipped = Math.max(0, tests.total - tests.passed - tests.failed);
  const parts = [t('ui.feed.tests.passed', { n: tests.passed })];
  if (tests.failed > 0) parts.push(t('ui.feed.tests.failed', { n: tests.failed }));
  if (skipped > 0) parts.push(t('ui.feed.tests.skipped', { n: skipped }));
  return (
    <span className={`ml-2 text-[12px] ${tests.failed > 0 ? 'text-bad' : 'text-good'}`} data-testid="feed-tests">
      {t('ui.feed.tests', { parts: parts.join(', ') })}
    </span>
  );
}

function LineRow({ line, gloss }: { line: FeedLine; gloss: Parameters<typeof Glossed>[0]['parts'] | undefined }) {
  const t = useT();
  const lang = useUi((s) => s.lang);
  const voice = useUi((s) => s.voice);
  const [open, setOpen] = useState(false);
  const running = line.open > 0;
  const status = running ? 'work' : line.failed > 0 ? 'bad' : line.endAt !== undefined ? 'good' : undefined;
  const took = line.endAt === undefined ? undefined : formatDuration(Math.max(0, line.endAt - line.at), lang);
  return (
    <li className="line-in flex items-start gap-2 py-0.5" data-testid="feed-line" data-tone={line.tone}>
      <ToneIcon tone={line.tone} className="mt-[3px]" />
      <span className="min-w-0 flex-1">
        <span className={line.tone === 'risk' ? 'font-medium text-bad' : ''} data-testid="feed-line-text">
          {gloss ? <Glossed parts={gloss} /> : line.text}
        </span>
        {line.agentId && <span className="ml-1 text-muted">({t('ui.feed.subagent')})</span>}
        {voice === 'simple' && line.detail && (
          <>
            {' '}
            <button
              type="button"
              className="text-muted underline decoration-dotted"
              aria-expanded={open}
              onClick={() => setOpen(!open)}
              data-testid="feed-detail"
            >
              {open ? t('ui.feed.hideDetail') : t('ui.feed.showDetail')}
            </button>
            {open && <span className="mt-0.5 block font-mono text-[12px] break-all text-muted">{line.detail}</span>}
          </>
        )}
        {line.tests && <TestCounts tests={line.tests} />}
      </span>
      <span className="flex shrink-0 items-center gap-1 text-[12px] text-muted">
        {status && (
          <ToneIcon
            tone={status}
            label={
              running
                ? t('ui.feed.running')
                : line.failed > 0
                  ? t('ui.feed.failed', { n: line.failed })
                  : t('ui.feed.done')
            }
          />
        )}
        {running
          ? t('ui.feed.running')
          : line.failed > 0
            ? t('ui.feed.failed', { n: line.failed })
            : took && <span className="num">{took}</span>}
      </span>
    </li>
  );
}

/** Rough heights for an undrawn turn: its header and each of its lines. */
const TURN_HEAD_PX = 44;
const LINE_PX = 24;

function TurnGroup({ turn, filter }: { turn: FeedTurn; filter: FeedFilter }) {
  const t = useT();
  const lang = useUi((s) => s.lang);
  const lines = turn.lines.filter((l) => keep(l, filter));
  // A word is explained once per turn, at its first use.
  const gloss = useGloss(lines.map((l) => l.text));
  if (filter !== 'all' && lines.length === 0) return null;
  return (
    <li
      className="border-b border-line py-2 last:border-b-0 [content-visibility:auto]"
      // A turn off screen is not drawn; its size is guessed from its lines, so the scroll bar does
      // not jump as turns are drawn (a fixed 120 px left a 100-line turn twenty times too short).
      style={{ containIntrinsicSize: `auto ${TURN_HEAD_PX + lines.length * LINE_PX}px` }}
      data-testid="feed-turn"
    >
      <p className="flex items-baseline justify-between gap-2 font-medium">
        <span
          className="line-clamp-2 min-w-0 [overflow-wrap:anywhere]"
          title={turn.prompt}
          data-testid="feed-turn-prompt"
        >
          {turn.prompt === undefined ? t('narrator.turn.start') : `▸ “${turn.prompt}”`}
        </span>
        <span className="num shrink-0 text-[12px] text-muted">{clock(turn.at, lang)}</span>
      </p>
      <ul className="mt-1 pl-1">
        {lines.map((l, i) => (
          <LineRow key={l.id} line={l} gloss={gloss?.[i]} />
        ))}
      </ul>
    </li>
  );
}

function FeedPanel({ sessionId, feed }: { sessionId: string; feed: FeedData | undefined }) {
  const t = useT();
  const { lang, voice, feedFilter, setFeedFilter } = useUi();
  const [loading, setLoading] = useState(false);
  const turns = [...(feed?.turns ?? [])].reverse();
  return (
    <TabBody title={t('ui.feed.title')} testId="feed-card">
      <div className="mb-2">
        <Segmented
          label={t('ui.feed.filter')}
          value={feedFilter}
          onChange={setFeedFilter}
          options={[
            { value: 'all', label: t('ui.feed.all') },
            { value: 'changes', label: t('ui.feed.changes') },
            { value: 'errors', label: t('ui.feed.errors') },
          ]}
          testId="feed-filter"
        />
      </div>
      {turns.length === 0 ? (
        <Empty testId="feed-empty">{t('ui.feed.empty')}</Empty>
      ) : (
        <ScrollBox
          label={t('ui.feed.title')}
          className="max-h-[min(70vh,44rem)] overflow-y-auto pr-1"
          testId="feed-scroll"
        >
          <ul data-testid="feed-list">
            {turns.map((turn) => (
              <TurnGroup key={turn.id} turn={turn} filter={feedFilter} />
            ))}
          </ul>
        </ScrollBox>
      )}
      {feed?.next && (
        <div className="pt-2">
          <Button
            kind="quiet"
            disabled={loading}
            onClick={() => {
              setLoading(true);
              void loadOlderTurns(sessionId, lang, voice).finally(() => setLoading(false));
            }}
            testId="feed-older"
          >
            {t('ui.feed.older')}
          </Button>
        </div>
      )}
    </TabBody>
  );
}

function Provenanced({
  value,
  provenance,
  testId,
}: {
  value: string;
  provenance: 'measured' | 'estimated' | 'unknown';
  testId: string;
}) {
  const t = useT();
  if (provenance === 'estimated') {
    return (
      <span className="estimate num" title={t('ui.fuel.tokensEstimated')} data-testid={testId}>
        ~{value}
      </span>
    );
  }
  return (
    <span className="num" title={t('ui.fuel.tokensMeasured')} data-testid={testId}>
      {value}
    </span>
  );
}

/**
 * A limit window: its share, when it runs out or that it lasts, and the time to its reset; the
 * range and the readings behind the forecast on hover (docs/09 §5). A window past its reset time
 * says so instead of showing the share from before the reset.
 */
function LimitRow({ w }: { w: LimitWindow }) {
  const t = useT();
  const lang = useUi((s) => s.lang);
  const now = useNow(30_000);
  const name = windowName(w.kind, lang);
  const said = limitText(w, now, lang);
  // Running out before the reset is said in the waiting colour, a used-up window in the bad one;
  // a forecast is marked as one (docs/17 §7).
  const tone = [
    w.usedPct >= 100
      ? 'font-medium text-bad'
      : w.forecast.ok && w.forecast.verdict === 'before-reset'
        ? 'font-medium text-wait'
        : '',
    said.estimate ? 'estimate' : '',
  ]
    .filter(Boolean)
    .join(' ');
  return (
    <div className="grid grid-cols-[5.5rem_1fr] items-center gap-x-3 gap-y-1" data-testid={`limit-${w.kind}`}>
      <span className="text-muted">{name}</span>
      {said.reset ? (
        <span className="text-muted" data-testid={`limit-forecast-${w.kind}`}>
          {said.text}
        </span>
      ) : (
        <>
          <div className="flex items-center gap-2">
            <Bar pct={w.usedPct} tone={w.usedPct >= 95 ? 'bad' : w.usedPct >= 80 ? 'wait' : 'work'} label={name} />
            <span className="num w-12 shrink-0 text-right">{formatPercent(Math.round(w.usedPct), lang)}</span>
          </div>
          <span className="col-start-2 text-[12px] text-muted">
            <span className={tone || undefined} title={said.basis} data-testid={`limit-forecast-${w.kind}`}>
              {said.text}
            </span>
            {w.resetsAt !== undefined && w.resetsAt > now && (
              <> · {t('ui.fuel.resetsIn', { d: formatDuration(w.resetsAt - now, lang) })}</>
            )}
          </span>
        </>
      )}
    </div>
  );
}

/**
 * The session's pace: tokens per active minute and, when priced, dollars per hour (docs/09 §6);
 * with a subscription, what the hour would cost without one.
 */
function PaceText({ pace, subscribed }: { pace: ReturnType<typeof usePace>; subscribed: boolean }) {
  const lang = useUi((s) => s.lang);
  if (!pace.data) return <span className="text-muted">…</span>;
  const said = burnText(pace.data.burn, lang, subscribed);
  return (
    <span className={pace.data.burn.ok ? 'num' : 'text-muted'} title={said.basis}>
      {said.text}
    </span>
  );
}

function FuelPanel({ session, projectId }: { session: SessionSummary; projectId: string }) {
  const t = useT();
  const { lang, voice } = useUi();
  const limits = useLimits();
  const u = session.usage;
  const tokens = totalTokens({ input: u.input, output: u.output, cacheWrite: u.cacheWrite });
  const windows = (limits.data?.windows ?? []).filter((w) => w.agent === session.agent);
  const pace = usePace(session.id, session.state !== 'ended');
  const summary = pace.data ? contextText(pace.data.context, lang) : undefined;
  const connect = (
    <a href={href({ page: 'connection', projectId })} className="text-work underline" data-testid="fuel-howto">
      {t('ui.fuel.howTo')}
    </a>
  );
  // Limit windows come only with a subscription.
  const subscribed = windows.length > 0;
  // What the agent does not give is said, not offered as something to connect (docs/16 §1).
  const caps = useCapabilities(session.agent);
  const agent = useAgentName()(session.agent);
  // What is offered comes from the agent's setup status, not its name: a status line exists only where the
  // setup lists one; usage is on once the agent is connected and its usage channel (if it has one) is on.
  const setup = useSetup().data?.agents.find((a) => a.agent === session.agent);
  const statusLine = setup?.channels.statusLine;
  const usageOn =
    setup !== undefined &&
    setup.level >= 1 &&
    (setup.channels.telemetry === undefined || setup.channels.telemetry === 'on');
  const limitsAwaited =
    setup !== undefined && (statusLine === undefined || statusLine === 'on' || statusLine === 'wrapped');
  return (
    <TabBody title={t('ui.fuel.title')} testId="fuel-card">
      <dl className="grid grid-cols-[5.5rem_1fr] gap-x-3 gap-y-3">
        <dt className="text-muted">{t('ui.fuel.session')}</dt>
        <dd data-testid="fuel-session">
          {u.provenance === 'unknown' && caps?.usage === 'none' ? (
            <span className="flex items-center gap-1.5 text-muted" data-testid="fuel-agent-no-usage">
              <ToneIcon tone="info" />
              {t('ui.fuel.agentNoUsage', { agent })}
            </span>
          ) : u.provenance === 'unknown' && usageOn ? (
            <span className="text-muted" data-testid="fuel-no-usage-yet">
              {t('ui.fuel.agentNoUsageYet', { agent })}
            </span>
          ) : u.provenance === 'unknown' ? (
            <span className="text-muted">
              {t('ui.fuel.noUsage')} · {connect}
            </span>
          ) : (
            <>
              <Provenanced
                value={t('ui.fuel.tokens', { tokens: formatCount(tokens, lang) })}
                provenance={u.provenance}
                testId="fuel-tokens"
              />
              {' · '}
              {u.costUsd === undefined ? (
                <span className="text-muted" title={t('ui.fuel.costUnknownWhy')} data-testid="fuel-cost">
                  — {t('ui.fuel.costUnknown')}
                </span>
              ) : (
                <>
                  {subscribed && (
                    <span className="text-muted" data-testid="fuel-if-no-sub">
                      {t('ui.fuel.ifNoSub')}:{' '}
                    </span>
                  )}
                  <span
                    className="estimate num"
                    title={t(u.costProvenance === 'estimated' ? 'ui.fuel.estimated' : 'ui.fuel.measured')}
                    data-testid="fuel-cost"
                  >
                    ~{formatUsd(u.costUsd, lang)}
                  </span>
                  {voice === 'expert' && (
                    <span className="text-muted" data-testid="fuel-list">
                      {' ('}
                      {u.costProvenance === 'estimated' && u.pricesAsOf
                        ? t('ui.fuel.listAsOf', { date: day(u.pricesAsOf, lang) })
                        : t('ui.fuel.list')}
                      )
                    </span>
                  )}
                </>
              )}
              {voice === 'expert' && (
                <span className="mt-1 block text-[12px] text-muted" data-testid="fuel-kinds">
                  {t('ui.fuel.kinds', {
                    input: formatCount(u.input, lang),
                    output: formatCount(u.output, lang),
                    cacheRead: formatCount(u.cacheRead, lang),
                    cacheWrite: formatCount(u.cacheWrite, lang),
                  })}
                  {Object.entries(u.byModel).map(([model, m]) => (
                    <span key={model} className="block font-mono">
                      {model}:{' '}
                      {formatCount(totalTokens({ input: m.input, output: m.output, cacheWrite: m.cacheWrite }), lang)}
                    </span>
                  ))}
                </span>
              )}
            </>
          )}
        </dd>
        {u.provenance !== 'unknown' && (
          <>
            <dt className="text-muted">{t('ui.fuel.pace')}</dt>
            <dd data-testid="fuel-pace">
              <PaceText pace={pace} subscribed={subscribed} />
            </dd>
          </>
        )}
        <dt className="text-muted">{t('ui.fuel.context')}</dt>
        <dd data-testid="fuel-context">
          {session.context?.pct === undefined ? (
            <span className="text-muted">
              — {t('ui.fuel.noContext')}
              {caps?.usage === 'none' ? null : <> · {connect}</>}
            </span>
          ) : (
            <span className="flex items-center gap-2">
              <Bar
                pct={session.context.pct}
                tone={session.context.pct >= 85 ? 'wait' : 'work'}
                label={t('ui.fuel.context')}
              />
              <Provenanced
                value={formatPercent(Math.round(session.context.pct), lang)}
                provenance={session.context.provenance}
                testId="fuel-context-pct"
              />
              {summary && (
                <span className="shrink-0 text-muted" title={summary.basis} data-testid="fuel-context-forecast">
                  · {summary.text}
                </span>
              )}
            </span>
          )}
        </dd>
      </dl>
      <div className="mt-3 flex flex-col gap-2 border-t border-line pt-3">
        {windows.length === 0 && caps?.limits === false ? (
          <span className="flex items-center gap-1.5 text-muted" data-testid="fuel-agent-no-limits">
            <ToneIcon tone="info" />
            {t('ui.fuel.agentNoLimits', { agent })}
          </span>
        ) : windows.length === 0 && limitsAwaited ? (
          // Nothing to connect: the agent has no status line of ours (its limits come from its own files),
          // or ours is connected and no limit has come yet.
          <span className="text-muted" data-testid="fuel-no-limits-yet">
            {t('ui.fuel.noLimitsYet', { agent })}
          </span>
        ) : windows.length === 0 ? (
          <span className="text-muted" data-testid="fuel-no-limits">
            {t('ui.fuel.noLimits')} ·{' '}
            <a
              href={href({ page: 'connection', projectId })}
              className="text-work underline"
              data-testid="fuel-connect-status"
            >
              {t('ui.fuel.connectStatus')}
            </a>
          </span>
        ) : (
          <>
            {windows.map((w) => (
              <LimitRow key={w.kind} w={w} />
            ))}
            {/* The limit is the account's: every session, here and elsewhere, fills it (docs/09 §5). */}
            <p className="text-[12px] text-muted" data-testid="fuel-limit-all">
              {t('ui.fuel.limitAll')}
            </p>
          </>
        )}
      </div>
    </TabBody>
  );
}

type Plan = NonNullable<ProjectPlanReport['plan']>;
type StepStatus = PlanReportStep['status'];

const STEP_TONE: Record<StepStatus, Tone> = {
  done: 'good',
  active: 'work',
  pending: 'info',
  skipped: 'info',
  blocked: 'wait',
};
const STEP_KEY: Record<StepStatus, MessageKey> = {
  done: 'ui.step.done',
  active: 'ui.step.active',
  pending: 'ui.step.pending',
  skipped: 'ui.step.skipped',
  blocked: 'ui.step.blocked',
};
const SOURCE_KEY: Record<Plan['source'], MessageKey> = {
  mcp: 'ui.progress.source.mcp',
  'plan-file': 'ui.progress.source.planFile',
  'plan-mode': 'ui.progress.source.planMode',
  tasks: 'ui.progress.source.tasks',
};

/** Top-level steps shown, as in docs/17 §2; the step at work shows this many of its own. */
const SHOWN_STEPS = 4;
const SHOWN_SUBSTEPS = 8;

/**
 * A stretch of a list around the step that matters now: the one at work, else the next one to
 * do, else the last. One step before it is shown, so the last finished one stays in sight.
 */
function around<T extends { status: StepStatus }>(
  list: readonly T[],
  size: number,
): { at: number; before: number; shown: T[]; after: number } {
  let at = list.findIndex((s) => s.status === 'active');
  if (at < 0) at = list.findIndex((s) => s.status === 'pending' || s.status === 'blocked');
  if (at < 0) at = list.length - 1;
  const start = Math.max(0, Math.min(at - 1, list.length - size));
  const shown = list.slice(start, start + size);
  return { at, before: start, shown, after: list.length - start - shown.length };
}

/** The steps left out of sight: earlier ones above the list, later ones below it. */
function MoreSteps({ n, earlier = false }: { n: number; earlier?: boolean }) {
  const t = useT();
  if (n <= 0) return null;
  const text = earlier
    ? n === 1
      ? t('ui.progress.earlierOne')
      : t('ui.progress.earlier', { n })
    : n === 1
      ? t('ui.progress.moreOne')
      : t('ui.progress.more', { n });
  return (
    <li className="text-[12px] text-muted" data-testid={earlier ? 'progress-earlier' : 'progress-more'}>
      {text}
    </li>
  );
}

function StepRow({ step, tracked }: { step: PlanReportStep; tracked: boolean }) {
  const t = useT();
  const lang = useUi((s) => s.lang);
  const voice = useUi((s) => s.voice);
  const spent = step.activeMs !== undefined && step.activeMs >= 1000 ? formatDuration(step.activeMs, lang) : undefined;
  const cost =
    voice !== 'expert' || !tracked || spent === undefined
      ? undefined
      : step.tokens
        ? t('ui.progress.stepCost', { d: spent, tokens: formatCount(step.tokens, lang) })
        : spent;
  return (
    <li
      className="flex items-baseline gap-2"
      data-testid="progress-step"
      data-status={tracked ? step.status : 'listed'}
    >
      {tracked ? (
        <ToneIcon tone={STEP_TONE[step.status]} label={t(STEP_KEY[step.status])} className="self-center" />
      ) : (
        <span className="text-muted" aria-hidden="true">
          –
        </span>
      )}
      <span
        className={`min-w-0 flex-1 [overflow-wrap:anywhere] ${step.status === 'skipped' ? 'text-muted line-through' : ''} ${step.status === 'active' ? 'font-medium' : ''}`}
      >
        {step.title}
      </span>
      {cost && (
        <span className="num shrink-0 text-[12px] text-muted" data-testid="progress-step-cost">
          {cost}
        </span>
      )}
    </li>
  );
}

/** The steps around the one at work; that one's own steps open beneath it (docs/17 §2). */
function PlanSteps({ plan }: { plan: Plan }) {
  const ids = new Set(plan.steps.map((s) => s.id));
  const top = plan.steps.filter((s) => s.parentId === undefined || !ids.has(s.parentId));
  const shown = around(top, SHOWN_STEPS);
  const open = top[shown.at];
  const own = open ? plan.steps.filter((s) => s.parentId === open.id) : [];
  const sub = around(own, SHOWN_SUBSTEPS);
  return (
    <ul className="mt-3 flex flex-col gap-1" data-testid="progress-list">
      <MoreSteps n={shown.before} earlier />
      {shown.shown.map((s) => (
        <Fragment key={s.id}>
          <StepRow step={s} tracked={plan.tracked} />
          {s === open && own.length > 0 && (
            <li>
              <ul className="flex flex-col gap-1 border-l border-line pl-4" data-testid="progress-substeps">
                <MoreSteps n={sub.before} earlier />
                {sub.shown.map((c) => (
                  <StepRow key={c.id} step={c} tracked={plan.tracked} />
                ))}
                <MoreSteps n={sub.after} />
              </ul>
            </li>
          )}
        </Fragment>
      ))}
      <MoreSteps n={shown.after} />
    </ul>
  );
}

function PlanView({ report, plan }: { report: ProjectPlanReport; plan: Plan }) {
  const t = useT();
  const lang = useUi((s) => s.lang);
  // Steps are counted as the forecast counts them: the leaves, skipped ones left out.
  const counted = leafSteps(plan.steps).filter((s) => s.status !== 'skipped');
  const done = counted.filter((s) => s.status === 'done').length;
  const pct = Math.round((report.progress ?? 0) * 100);
  const forecast = projectText(report.forecast, lang);
  return (
    <>
      {plan.tracked && (
        <div className="flex items-center gap-3">
          <Bar pct={pct} label={t('ui.progress.title')} />
          <span className="num shrink-0" data-testid="progress-steps">
            {t('ui.progress.steps', { done, total: counted.length, pct })}
          </span>
        </div>
      )}
      <p className={plan.tracked ? 'mt-2' : undefined} data-testid="progress-forecast">
        {forecast.text}
      </p>
      {forecast.basis && (
        // The time is active work only; the card says what that leaves out (docs/09 §1.4).
        <p className="text-[12px] text-muted" title={t('ui.progress.activeWhy')} data-testid="progress-basis">
          {forecast.basis}
        </p>
      )}
      {/* Plan mode does not tell which steps are done: what to ask so they can be followed. */}
      {!plan.tracked && <RequestBox request={t('ui.forecast.untrackedAsk')} />}
      <PlanSteps plan={plan} />
      <p className="mt-3 text-[12px] text-muted" data-testid="progress-source">
        {t('ui.progress.from', { source: t(SOURCE_KEY[plan.source]) })}
      </p>
    </>
  );
}

/**
 * A request to paste into the agent's window, and a button that copies it. Where the page may not
 * copy, it says so and the text stays selectable.
 */
function RequestBox({ request }: { request: string }) {
  const t = useT();
  const [copy, setCopy] = useState<'idle' | 'copied' | 'failed'>('idle');
  useEffect(() => {
    if (copy !== 'copied') return;
    const id = setTimeout(() => setCopy('idle'), 4000);
    return () => clearTimeout(id);
  }, [copy]);
  const onCopy = () => {
    const clipboard = navigator.clipboard;
    if (!clipboard) {
      setCopy('failed');
      return;
    }
    void clipboard.writeText(request).then(
      () => setCopy('copied'),
      () => setCopy('failed'),
    );
  };
  return (
    <>
      <blockquote
        className="mt-2 select-all rounded-md border border-line bg-panel-2 px-3 py-2 text-[13px]"
        data-testid="progress-request"
      >
        {request}
      </blockquote>
      <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1">
        <Button onClick={onCopy} testId="progress-copy">
          {t('ui.progress.copy')}
        </Button>
        <span className={copy === 'failed' ? 'text-wait' : 'text-good'} role="status" data-testid="progress-copied">
          {copy === 'copied' ? t('ui.progress.copied') : copy === 'failed' ? t('ui.progress.copyFailed') : ''}
        </span>
      </div>
    </>
  );
}

/** No plan: what to ask the agent, ready to paste. The empty state shows the way (docs/03, docs/09 §1). */
function ReadyRequest() {
  const t = useT();
  return (
    <div data-testid="progress-empty">
      <p>{t('ui.forecast.noPlan')}</p>
      <RequestBox request={t('ui.progress.request')} />
    </div>
  );
}

function ProgressBody({ projectId }: { projectId: string }) {
  const t = useT();
  const plan = usePlan(projectId);
  if (plan.isError) return <p className="text-bad">{t('ui.error.load')}</p>;
  if (!plan.data) return <p className="text-muted">{t('ui.loading')}</p>;
  return plan.data.plan ? <PlanView report={plan.data} plan={plan.data.plan} /> : <ReadyRequest />;
}

function ProgressPanel({ projectId }: { projectId: string }) {
  const t = useT();
  return (
    <TabBody title={t('ui.progress.title')} testId="progress-card">
      <ProgressBody projectId={projectId} />
    </TabBody>
  );
}

const TABS: ReadonlyArray<readonly [WorkshopTab, MessageKey]> = [
  ['feed', 'ui.feed.title'],
  ['progress', 'ui.progress.title'],
  ['fuel', 'ui.fuel.title'],
];

/**
 * The feed, the progress and the fuel in one framed group of tabs under the guide (decision 0037):
 * one shown at a time, the feed first. The arrow keys move between the tabs.
 */
function SidePanels({
  session,
  projectId,
  feed,
}: {
  session: SessionSummary;
  projectId: string;
  feed: FeedData | undefined;
}) {
  const t = useT();
  const tab = useUi((s) => s.workshopTab);
  const setTab = useUi((s) => s.setWorkshopTab);
  const onKey = (e: KeyboardEvent<HTMLButtonElement>) => {
    const at = TABS.findIndex(([id]) => id === tab);
    const to =
      e.key === 'ArrowRight'
        ? (at + 1) % TABS.length
        : e.key === 'ArrowLeft'
          ? (at + TABS.length - 1) % TABS.length
          : e.key === 'Home'
            ? 0
            : e.key === 'End'
              ? TABS.length - 1
              : undefined;
    const next = to === undefined ? undefined : TABS[to];
    if (!next) return;
    e.preventDefault();
    setTab(next[0]);
    document.getElementById(`workshop-tab-${next[0]}`)?.focus();
  };
  return (
    <div className="panel" data-testid="workshop-panels">
      <div role="tablist" aria-label={t('ui.workshop.panels')} className="tabs">
        {TABS.map(([id, key]) => (
          <button
            key={id}
            type="button"
            role="tab"
            id={`workshop-tab-${id}`}
            aria-selected={tab === id}
            aria-controls="workshop-tabpanel"
            tabIndex={tab === id ? 0 : -1}
            onClick={() => setTab(id)}
            onKeyDown={onKey}
            className="tab font-pixel"
            data-testid={`workshop-tab-${id}`}
          >
            {t(key)}
          </button>
        ))}
      </div>
      <div role="tabpanel" id="workshop-tabpanel" aria-labelledby={`workshop-tab-${tab}`}>
        {tab === 'feed' && <FeedPanel sessionId={session.id} feed={feed} />}
        {tab === 'progress' && <ProgressPanel projectId={projectId} />}
        {tab === 'fuel' && <FuelPanel session={session} projectId={projectId} />}
      </div>
    </div>
  );
}

/**
 * The workshop under its top bar (decision 0037): the project as a building filling the stage, a floor
 * per layer that holds files and the agent on the floor it touched last (decision 0035); beside it a
 * column with what needs the person (alerts, questions), the guide that says the same as the picture
 * in words, the limit and the work left, and the feed, progress and fuel. Before the map is made, the
 * stage says what comes and how far the scan is.
 */
function WorkshopBody({
  projectId,
  session,
  list,
  feed,
}: {
  projectId: string;
  session: SessionSummary;
  list: SessionSummary[];
  feed: FeedData | undefined;
}) {
  const t = useT();
  const lang = useUi((s) => s.lang);
  const voice = useUi((s) => s.voice);
  const now = feed?.now;
  const summary = useMapSummary(projectId);
  const map = summary.data?.map;
  // Heat and scorecard are map readings: before the map is made the engine answers 409, so they wait.
  const heat = useHeat(projectId, map !== undefined && session.state !== 'ended');
  const scorecard = useScorecard(projectId, map !== undefined);
  const scene = useMemo(
    () => buildScene({ map, heat: heat.data, scorecard: scorecard.data, session, now }),
    [map, heat.data, scorecard.data, session, now],
  );
  const spot = useSettledSpot(scene.agent?.spot);
  const scanning = summary.data?.scanning;
  const live =
    session.state === 'ended'
      ? pickSession(
          list.filter((s) => s.state !== 'ended'),
          undefined,
        )
      : undefined;
  const tabs = <SessionTabs sessions={list} current={session.id} projectId={projectId} />;
  return (
    <div className="workshop-body">
      <NowHead now={now} session={session} projectId={projectId} />
      <div className="stage">
        {(session.state === 'ended' || list.filter((s) => s.state !== 'ended').length > 1) && (
          <div className="stage-strip">
            {tabs}
            {session.state === 'ended' && (
              <p className="flex flex-wrap items-center gap-x-3 text-muted" role="status" data-testid="workshop-ended">
                {t('ui.workshop.ended')}
                {live && (
                  <a
                    href={href({ page: 'workshop', projectId, sessionId: live.id })}
                    className="text-work underline"
                    data-testid="workshop-open-session"
                  >
                    {t('ui.workshop.openSession')}
                  </a>
                )}
              </p>
            )}
          </div>
        )}
        <div className="stage-scene">
          {map ? (
            <Building projectId={projectId} scene={scene} spot={spot} state={session.state} sessionId={session.id} />
          ) : (
            <div className="stage-empty">
              <div className="panel px-5 py-4">
                <Empty testId="building-empty">
                  {scanning && scanning.total > 0
                    ? t('ui.map.scanning', {
                        scanned: formatNumber(scanning.scanned, lang),
                        total: formatNumber(scanning.total, lang),
                      })
                    : t('ui.building.empty')}
                </Empty>
              </div>
            </div>
          )}
        </div>
        <p className="stage-foot">
          <span>{t('ui.building.help')}</span>
          <a href={href({ page: 'map', projectId })} className="text-work underline" data-testid="building-open-map">
            {t('ui.map.open')}
          </a>
        </p>
      </div>
      <div className="side">
        <AgentMissing agent={session.agent} />
        <AttentionStrip projectId={projectId} sessionId={session.id} />
        <QuestionPanel projectId={projectId} />
        <LastSummary session={session} />
        <Guide projectId={projectId} scene={scene} spot={spot} session={session} />
        <LiveStrip feed={feed} />
        <SidePanels session={session} projectId={projectId} feed={feed} />
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[12px] text-muted">
          <a
            href={href({ page: 'history', projectId, sessionId: session.id })}
            className="underline"
            data-testid="workshop-history"
          >
            {t('ui.workshop.summaryLink')}
          </a>
          <ChangesButton projectId={projectId} session={session} />
        </div>
        {voice === 'expert' && <EventsDrawer sessionId={session.id} />}
      </div>
    </div>
  );
}

/** What the session changed in the files it wrote (A6.9), once the project has a map to check paths against. */
function ChangesButton({ projectId, session }: { projectId: string; session: SessionSummary }) {
  const t = useT();
  const lang = useUi((s) => s.lang);
  const map = useMapSummary(projectId).data?.map;
  if (!map) return null;
  return (
    <DiffButton
      projectId={projectId}
      sessionId={session.id}
      sessionName={session.title ?? t('ui.tabs.started', { at: clock(session.startedAt, lang) })}
      testId="workshop-diff"
      kind="quiet"
    />
  );
}

function EventsDrawer({ sessionId }: { sessionId: string }) {
  const t = useT();
  const { eventsOpen, setEventsOpen } = useUi();
  const events = useEvents(sessionId, eventsOpen);
  return (
    <div className="panel" data-testid="events-drawer">
      <button
        type="button"
        className="flex w-full items-center justify-between px-4 py-2 text-left font-medium"
        aria-expanded={eventsOpen}
        onClick={() => setEventsOpen(!eventsOpen)}
        data-testid="events-toggle"
      >
        {t('ui.events.title')}
        <span className="text-muted">{eventsOpen ? '▾' : '▸'}</span>
      </button>
      {eventsOpen && (
        <ScrollBox
          label={t('ui.events.title')}
          className="max-h-80 overflow-auto border-t border-line px-4 py-2 font-mono text-[12px]"
          testId="events-scroll"
        >
          <ol data-testid="events-list">
            {(events.data?.items ?? []).map((e) => (
              <li key={e.id} className="[overflow-wrap:anywhere]">
                <span className="text-muted">{new Date(e.ts).toISOString().slice(11, 19)}</span> {e.kind}
                {'tool' in e ? ` ${e.tool}` : ''}
                {'target' in e && e.target ? ` ${e.target}` : ''}
              </li>
            ))}
          </ol>
        </ScrollBox>
      )}
    </div>
  );
}

export function WorkshopPage({
  projectId,
  sessionId,
  onSession,
}: {
  projectId: string;
  sessionId: string | undefined;
  onSession: (s: SessionSummary | undefined) => void;
}) {
  const t = useT();
  const sessions = useSessions(projectId);
  const list = sessions.data?.items ?? [];
  const session = pickSession(list, sessionId);
  useEffect(() => onSession(session), [session, onSession]);
  const feed = useFeed(session?.id);

  // Before a session is known the page is a plain one, with the shell's own bar over it.
  if (sessions.isError || !session) {
    return (
      <div className="workshop">
        <PageBar testId="page-bar">
          <h1 className="font-pixel text-[22px] leading-7 text-plate">{t('ui.nav.workshop')}</h1>
        </PageBar>
        <div className="page-scroll">
          <div className="mx-auto w-full max-w-[1400px] px-4 py-4">
            {sessions.isError ? (
              <p className="text-bad">{t('ui.error.load')}</p>
            ) : sessions.isSuccess ? (
              <div className="panel p-6" data-testid="workshop-empty">
                <p>{t('ui.workshop.noSessions')}</p>
              </div>
            ) : (
              <p className="text-muted">{t('ui.loading')}</p>
            )}
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="workshop" data-testid="workshop-page" data-session={session.id}>
      <WorkshopBody projectId={projectId} session={session} list={list} feed={feed.data} />
    </div>
  );
}
