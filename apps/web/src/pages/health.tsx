// The health page (docs/11 §4–§5, decision 0025): the scorecard's eight bars, each with its
// sentence, and no overall score; how the bars moved over time; and the gap list, most severe and
// least work first, with a task text for the agent, the evidence and closing with a reason. Closed
// gaps and the ones the person closed have tabs of their own; the tab lives in the address. The
// sentences come from catalogs other parts of the product fill: a sentence not there yet shows the
// rule or category id. Nothing is sent anywhere; the person copies the task, has it written into
// the agent's prompt box, or puts it in the project's task queue (A8), where the agent takes it with
// its own tool at level 2.
import {
  type CategoryScore,
  type Evidence,
  FINDINGS_MAX,
  type FindingsPage,
  SCORE_CATEGORIES,
  type Scorecard,
} from '@seyir/core';
import { type ReactNode, useState } from 'react';
import { ApiError } from '../api.ts';
import { useFindings, useScorecard } from '../data.ts';
import { FindingView, SendDialog, showOf } from '../findings.tsx';
import { catalogText, categoryOrder, categorySentence, findingLists, sparkPath } from '../findings-model.ts';
import { Glossed, useGloss } from '../gloss.tsx';
import { stamp, useT } from '../i18n.ts';
import { type CodeTarget, CodeViewer } from '../map/code.tsx';
import { useNum } from '../map/common.tsx';
import { TaskQueueCard } from '../queue.tsx';
import { HEALTH_TABS, type HealthRoute, type HealthTab, href } from '../router.ts';
import { useUi } from '../store.ts';
import { Bar, Button, Card, Empty } from '../ui.tsx';

/** A category's name, from the scorecard's catalog; its letter while the catalog lacks it. */
function useCategoryName(): (id: CategoryScore['id']) => string {
  const lang = useUi((s) => s.lang);
  return (id) => catalogText(lang, `score.cat.${id}`, undefined, id);
}

function Category({ category }: { category: CategoryScore }) {
  const t = useT();
  const num = useNum();
  const lang = useUi((s) => s.lang);
  const voice = useUi((s) => s.voice);
  const nameOf = useCategoryName();
  const name = nameOf(category.id);
  const sentence = categorySentence(category);
  let text: string;
  if (sentence.kind === 'na' || category.score === null) {
    text = t('ui.health.categoryNa', { name });
  } else {
    const failed = sentence.kind === 'fail' ? category.criteria.find((c) => c.id === sentence.id) : undefined;
    const said =
      sentence.kind === 'fail'
        ? catalogText(lang, `score.${sentence.id}.fail`, failed?.params, sentence.id)
        : t('ui.health.allPass');
    text = t('ui.health.category', { name, score: num(category.score), sentence: said });
  }
  const [parts] = useGloss([text]) ?? [];
  const na = category.score === null;
  return (
    <li
      className="flex flex-col gap-1"
      data-testid="health-category"
      data-category={category.id}
      data-na={na ? 'true' : undefined}
    >
      <p className={`[overflow-wrap:anywhere] ${na ? 'text-muted' : ''}`} data-testid="health-category-text">
        {parts ? <Glossed parts={parts} /> : text}
      </p>
      {na ? (
        <div
          className="h-3 w-full border-2 border-dashed border-line bg-panel-2"
          aria-hidden="true"
          data-testid="health-category-na"
        />
      ) : (
        <Bar
          pct={category.score ?? 0}
          tone={(category.score ?? 0) < 50 ? 'wait' : 'work'}
          label={`${name}: ${num(category.score ?? 0)}`}
        />
      )}
      {voice === 'expert' && category.criteria.length > 0 && (
        <details className="text-[12px]">
          <summary className="cursor-pointer text-muted" data-testid="health-criteria-toggle">
            {t('ui.health.criteria')}
          </summary>
          <ul className="mt-1 ml-4 flex list-disc flex-col gap-0.5" data-testid="health-criteria">
            {category.criteria.map((c) => {
              const said = catalogText(lang, `score.${c.id}.${c.state}`, c.params, '');
              return (
                <li
                  key={c.id}
                  className="[overflow-wrap:anywhere]"
                  data-testid="health-criterion"
                  data-id={c.id}
                  data-state={c.state}
                >
                  <span className="num text-muted">
                    {t('ui.health.criterion', {
                      id: c.id,
                      state: t(`ui.health.crit.${c.state}`),
                      weight: num(c.weight),
                    })}
                  </span>
                  {said !== '' && <> — {said}</>}
                </li>
              );
            })}
          </ul>
        </details>
      )}
    </li>
  );
}

function ScoreCard({ card }: { card: Scorecard }) {
  const t = useT();
  const lang = useUi((s) => s.lang);
  const voice = useUi((s) => s.voice);
  return (
    <Card
      title={t('ui.health.scorecard')}
      testId="health-scorecard"
      aside={
        <span className="text-[12px] text-muted" data-testid="health-at">
          {t('ui.health.at', { when: stamp(card.at, lang) })}
        </span>
      }
    >
      <p className="mb-2 text-[12px] text-muted" data-testid="health-no-overall">
        {t('ui.health.noOverall')}
        {voice === 'simple' && card.weakest.length > 0 && <> {t('ui.health.weakestFirst')}</>}
      </p>
      <ol className="grid gap-x-6 gap-y-3 md:grid-cols-2" data-testid="health-categories">
        {categoryOrder(card, voice).map((c) => (
          <Category key={c.id} category={c} />
        ))}
      </ol>
    </Card>
  );
}

const CHART_W = 160;
const CHART_H = 36;

/** One small line per category, oldest reading on the left; its words say where it went. */
function HistoryCard({ card }: { card: Scorecard }) {
  const t = useT();
  const num = useNum();
  const nameOf = useCategoryName();
  const lines = SCORE_CATEGORIES.flatMap((id, i) => {
    const values = card.history.map((p) => p.scores[i] ?? null);
    const known = values.filter((v): v is number => v !== null);
    const first = known[0];
    const last = known[known.length - 1];
    if (first === undefined || last === undefined) return [];
    return [{ id, values, first, last, count: known.length }];
  });
  if (lines.length === 0) return null;
  return (
    <Card title={t('ui.health.history')} testId="health-history">
      <p className="mb-2 text-[12px] text-muted">{t('ui.health.historyNote')}</p>
      <ul className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        {lines.map((l) => {
          const name = nameOf(l.id);
          const words = t('ui.health.historyLine', {
            name,
            first: num(l.first),
            last: num(l.last),
            count: num(l.count),
          });
          return (
            <li key={l.id} className="flex flex-col gap-1" data-testid="health-history-line" data-category={l.id}>
              <svg
                role="img"
                aria-label={words}
                viewBox={`-3 -3 ${CHART_W + 6} ${CHART_H + 6}`}
                className="h-10 w-full max-w-[12rem] text-work"
                data-testid="health-history-chart"
              >
                <line x1="0" y1={CHART_H} x2={CHART_W} y2={CHART_H} className="stroke-line" strokeWidth="1" />
                <path
                  d={sparkPath(l.values, CHART_W, CHART_H)}
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="2"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
              </svg>
              <span className="num text-[12px] text-muted [overflow-wrap:anywhere]" aria-hidden="true">
                {words}
              </span>
            </li>
          );
        })}
      </ul>
    </Card>
  );
}

/** Rows shown at first, and added by "show more". */
const ROWS_SHOWN = 100;

function GapList({
  list,
  tab,
  projectId,
  onShow,
  onSend,
}: {
  list: FindingsPage['items'];
  tab: HealthTab;
  projectId: string;
  onShow: (e: Evidence) => void;
  onSend: (ids: string[]) => void;
}) {
  const t = useT();
  const num = useNum();
  const [shown, setShown] = useState(ROWS_SHOWN);
  if (list.length === 0) {
    const key =
      tab === 'open' ? 'ui.health.noGaps' : tab === 'resolved' ? 'ui.health.noResolved' : 'ui.health.noDismissed';
    return <Empty testId="gap-empty">{t(key)}</Empty>;
  }
  const more = list.length - shown;
  return (
    <>
      <ol className="flex flex-col divide-y divide-line" data-testid="gap-list">
        {list.slice(0, shown).map((f) => (
          <li
            key={f.id}
            className="py-2.5"
            data-testid="gap-row"
            data-id={f.id}
            data-rule={f.rule}
            data-state={f.state}
          >
            <FindingView finding={f} projectId={projectId} prefix="gap" titled onShow={onShow} onSend={onSend} />
          </li>
        ))}
      </ol>
      {more > 0 && (
        <div className="pt-2">
          <Button onClick={() => setShown((n) => n + ROWS_SHOWN)} testId="gap-more">
            {t('ui.health.more', { count: num(more) })}
          </Button>
        </div>
      )}
    </>
  );
}

const TAB_KEYS = {
  open: 'ui.health.tab.open',
  resolved: 'ui.health.tab.resolved',
  dismissed: 'ui.health.tab.dismissed',
} as const;

function GapsCard({
  route,
  page,
  onShow,
  onSend,
}: {
  route: HealthRoute;
  page: FindingsPage;
  onShow: (e: Evidence) => void;
  onSend: (ids: string[]) => void;
}) {
  const t = useT();
  const num = useNum();
  const tab: HealthTab = route.tab ?? 'open';
  const lists = findingLists(page.items);
  const top = lists.open.slice(0, 3).map((f) => f.id);
  return (
    <Card
      title={t('ui.health.gaps')}
      testId="health-gaps"
      aside={
        tab === 'open' &&
        top.length > 0 && (
          <Button kind="primary" onClick={() => onSend(top)} testId="health-send-top">
            {t('ui.health.sendTop')}
          </Button>
        )
      }
    >
      <nav
        aria-label={t('ui.health.lists')}
        className="mb-2 flex flex-wrap items-center gap-1"
        data-testid="health-tabs"
      >
        {HEALTH_TABS.map((id) => (
          <a
            key={id}
            href={href({ page: 'health', projectId: route.projectId, tab: id === 'open' ? undefined : id })}
            aria-current={id === tab ? 'page' : undefined}
            className={`rounded-md px-2.5 py-1 text-[13px] ${
              id === tab ? 'bg-ink font-semibold text-panel' : 'text-muted hover:bg-panel-2 hover:text-ink'
            }`}
            data-testid={`health-tab-${id}`}
          >
            {t(TAB_KEYS[id], { count: num(lists[id].length) })}
          </a>
        ))}
      </nav>
      {tab === 'open' && lists.open.length > 0 && (
        <p className="text-[12px] text-muted" data-testid="health-order">
          {t('ui.health.order')}
        </p>
      )}
      {page.truncated && (
        <p className="text-[12px] text-wait" data-testid="health-truncated">
          {t('ui.health.truncated', { count: num(FINDINGS_MAX) })}
        </p>
      )}
      <GapList key={tab} list={lists[tab]} tab={tab} projectId={route.projectId} onShow={onShow} onSend={onSend} />
    </Card>
  );
}

export function HealthPage({ route }: { route: HealthRoute }) {
  const t = useT();
  const { projectId } = route;
  const card = useScorecard(projectId);
  const findings = useFindings(projectId, 'all');
  const [sending, setSending] = useState<string[] | undefined>(undefined);
  const [code, setCode] = useState<CodeTarget | undefined>(undefined);
  const onShow = showOf((path, line, sensitive) => setCode({ path, line, sensitive }));

  let scorecard: ReactNode;
  if (card.isError) {
    // A project with no map yet has no scorecard (409); anything else is a failed read.
    const none = card.error instanceof ApiError && card.error.status === 409;
    scorecard = (
      <p className={none ? 'text-muted' : 'text-bad'} data-testid={none ? 'health-no-scorecard' : 'health-error'}>
        {t(none ? 'ui.health.noScorecard' : 'ui.error.load')}
      </p>
    );
  } else if (!card.data) {
    scorecard = <p className="text-muted">{t('ui.loading')}</p>;
  } else {
    scorecard = (
      <>
        <ScoreCard card={card.data} />
        {card.data.history.length >= 2 && <HistoryCard card={card.data} />}
      </>
    );
  }

  let gaps: ReactNode;
  if (findings.isError) {
    gaps = (
      <p className="text-bad" data-testid="health-gaps-error">
        {t('ui.error.load')}
      </p>
    );
  } else if (!findings.data) {
    gaps = <p className="text-muted">{t('ui.loading')}</p>;
  } else {
    gaps = <GapsCard route={route} page={findings.data} onShow={onShow} onSend={setSending} />;
  }

  return (
    <div className="flex flex-col gap-3" data-testid="health-page">
      {scorecard}
      <TaskQueueCard projectId={projectId} />
      {gaps}
      {sending && <SendDialog projectId={projectId} ids={sending} onClose={() => setSending(undefined)} />}
      {code && <CodeViewer projectId={projectId} target={code} onClose={() => setCode(undefined)} />}
    </div>
  );
}
