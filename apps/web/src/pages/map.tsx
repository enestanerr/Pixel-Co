// The map (docs/17 §3): the lenses as tabs, the architecture drawn as boxes and arrows, the other
// lenses as lists, a side panel for the selected item, the search box, "follow the agent", the
// session's trail, how the project is run, the risk marks and the finding they show, and the
// coverage line under every lens. The address keeps the selected item (`oge`), "ajanı izle", the
// trail, each table's filter and sort and the finding shown (see router.ts), so a reload or the back
// button returns to the same view. Names, paths and commands come from the project and are printed
// as text.
import {
  type ArchitectureLens,
  formatList,
  type LayerId,
  LENS_IDS,
  type LensId,
  type MapSummary,
  type NodeHeat,
} from '@seyir/core';
import { type MutableRefObject, type ReactNode, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { scanProject, useFindings, useHeat, useLens, useMapSummary, useSessions, useTrail } from '../data.ts';
import { FindingDialog, showOf } from '../findings.tsx';
import { risksByItem } from '../findings-model.ts';
import { useT } from '../i18n.ts';
import { type CodeTarget, CodeViewer } from '../map/code.tsx';
import { AgentMarks, idLabel, type MapContext, MapProvider, Path, useMap, useNum } from '../map/common.tsx';
import { Data } from '../map/data.tsx';
import { DbBrowser } from '../map/db.tsx';
import { type DrawingHandle, LayerDrawing, layerGlowOf } from '../map/drawing.tsx';
import { OpenLayer } from '../map/layer.tsx';
import { Api, Env, Interface, Libraries, Model, Tests } from '../map/lenses.tsx';
import { heatAgents } from '../map/model.ts';
import { SidePanel } from '../map/panel.tsx';
import { MapSearch } from '../map/search.tsx';
import { Security } from '../map/security.tsx';
import { TrailPanel } from '../map/trail.tsx';
import { href, type MapRoute, parseRoute, updateMap, withTable } from '../router.ts';
import { useUi } from '../store.ts';
import { Bar, Button, Card, Empty, ToneIcon } from '../ui.tsx';
import { pickSession } from './workshop.tsx';

type MapView = NonNullable<MapSummary['map']>;

/** The lens tabs; each keeps the rest of the address (the item, following, the trail, the tables). */
function LensTabs({ route, current }: { route: MapRoute; current: LensId }) {
  const t = useT();
  return (
    <nav aria-label={t('ui.map.lenses')} className="flex flex-wrap items-center gap-1" data-testid="map-lenses">
      {LENS_IDS.map((id) => (
        <a
          key={id}
          href={href({ ...route, lens: id })}
          aria-current={id === current ? 'page' : undefined}
          className={`rounded-md px-2.5 py-1 text-[13px] ${
            id === current ? 'bg-ink font-semibold text-panel' : 'text-muted hover:bg-panel-2 hover:text-ink'
          }`}
          data-testid={`lens-${id}`}
        >
          {t(`ui.lens.${id}`)}
        </a>
      ))}
    </nav>
  );
}

/** Where the map stands: scanning, failed, not made yet, or how many files it holds; and the scan button. */
function ScanBar({ projectId, summary }: { projectId: string; summary: MapSummary }) {
  const t = useT();
  const num = useNum();
  const [asking, setAsking] = useState(false);
  const [refused, setRefused] = useState(false);
  const scanning = summary.scanning;
  const start = () => {
    setAsking(true);
    setRefused(false);
    scanProject(projectId)
      .catch(() => setRefused(true))
      .finally(() => setAsking(false));
  };

  let status: ReactNode;
  if (scanning) {
    const text =
      scanning.total > 0
        ? t('ui.map.scanning', { scanned: num(scanning.scanned), total: num(scanning.total) })
        : t('ui.map.scanStarting');
    status = (
      <div className="flex min-w-[14rem] flex-1 flex-col gap-1" role="status" data-testid="map-scanning">
        <span>{text}</span>
        {scanning.total > 0 && <Bar pct={(scanning.scanned / scanning.total) * 100} label={text} />}
      </div>
    );
  } else if (summary.refused) {
    status = (
      <p className="flex flex-1 items-start gap-2 text-wait" role="status" data-testid="map-refused">
        <ToneIcon tone="wait" className="mt-[3px]" />
        {t(`ui.map.refused.${summary.refused}`)}
      </p>
    );
  } else if (summary.failed) {
    status = (
      <p className="flex flex-1 items-start gap-2 text-wait" role="status" data-testid="map-failed">
        <ToneIcon tone="wait" className="mt-[3px]" />
        {t('ui.map.failed')}
      </p>
    );
  } else if (!summary.map) {
    status = (
      <p className="flex-1 text-muted" data-testid="map-empty">
        {t('ui.map.empty')}
      </p>
    );
  } else {
    status = (
      <p className="num flex-1" data-testid="map-files">
        {t('ui.map.files', { count: num(summary.map.stats.files) })}
      </p>
    );
  }

  return (
    <div
      className="flex flex-wrap items-center gap-3 rounded-lg border border-line bg-panel px-4 py-2"
      data-testid="map-scanbar"
    >
      {status}
      {!summary.refused && (
        <Button onClick={start} disabled={asking || scanning !== undefined} testId="map-scan">
          {summary.map ? t('ui.map.scan') : t('ui.map.scanFirst')}
        </Button>
      )}
      {refused && (
        <p className="w-full text-bad" role="alert" data-testid="map-scan-error">
          {t('ui.map.scanError')}
        </p>
      )}
    </div>
  );
}

/** Rings of files importing each other, and code files nothing reaches. */
function GraphNotes({ view }: { view: ArchitectureLens }) {
  const t = useT();
  const num = useNum();
  if (view.cyclesTotal === 0 && view.orphansTotal === 0) return null;
  const moreOrphans = view.orphansTotal - view.orphans.length;
  return (
    <div className="mt-3 flex flex-col gap-1 border-t border-line pt-2 text-[13px]">
      {view.cyclesTotal > 0 && (
        <details>
          <summary className="cursor-pointer" data-testid="map-cycles">
            {t('ui.map.cycles', { count: num(view.cyclesTotal) })}
          </summary>
          <ul className="mt-1 ml-4 list-disc text-muted" data-testid="map-cycle-list">
            {view.cycles.map((ring) => (
              <li key={ring.join('>')} className="[overflow-wrap:anywhere]">
                <Path text={`${ring.join(' → ')} → ${ring[0] ?? ''}`} />
              </li>
            ))}
          </ul>
        </details>
      )}
      {view.orphansTotal > 0 && (
        <details>
          <summary className="cursor-pointer" data-testid="map-orphans">
            {t('ui.map.orphans', { count: num(view.orphansTotal) })}
          </summary>
          <ul className="mt-1 ml-4 list-disc text-muted" data-testid="map-orphan-list">
            {view.orphans.map((p) => (
              <li key={p} className="[overflow-wrap:anywhere]">
                <Path text={p} />
              </li>
            ))}
          </ul>
          {moreOrphans > 0 && (
            <p className="mt-1 ml-4 text-[12px] text-muted">{t('ui.map.moreFiles', { count: num(moreOrphans) })}</p>
          )}
        </details>
      )}
    </div>
  );
}

function StackCard({ map }: { map: MapView }) {
  const t = useT();
  const seen = new Set<string>();
  const stacks = map.stacks.filter((s) => {
    const key = `${s.kind}:${s.name}`;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
  return (
    <Card title={t('ui.map.stack')} testId="map-stack">
      {stacks.length === 0 ? (
        <Empty testId="map-stack-empty">{t('ui.map.coverage.none')}</Empty>
      ) : (
        <ul className="flex flex-wrap gap-1.5" data-testid="map-stack-list">
          {stacks.map((s) => (
            <li
              key={`${s.kind}:${s.name}`}
              className="rounded-md border border-line bg-panel-2 px-2 py-0.5 text-[12px] [overflow-wrap:anywhere]"
            >
              {s.name}
              {s.version && <span className="num text-muted"> {s.version}</span>}
            </li>
          ))}
        </ul>
      )}
      {map.subprojects.length > 0 && (
        <div className="mt-3">
          <h3 className="text-[12px] text-muted">{t('ui.map.subprojects')}</h3>
          <ul className="mt-1 flex flex-col gap-0.5 text-[13px]" data-testid="map-subprojects">
            {map.subprojects.map((p) => (
              <li key={p.path} className="[overflow-wrap:anywhere]">
                <span className="font-medium">{p.name}</span>{' '}
                <span className="text-muted">
                  <Path text={p.path} />
                  {p.stacks.length > 0 ? ` · ${p.stacks.join(', ')}` : ''}
                </span>
              </li>
            ))}
          </ul>
        </div>
      )}
    </Card>
  );
}

function RunCard({ map }: { map: MapView }) {
  const t = useT();
  return (
    <Card title={t('ui.map.run')} testId="map-run">
      {map.runCommands.length === 0 ? (
        <Empty testId="map-run-empty">{t('ui.map.noRun')}</Empty>
      ) : (
        <ul className="flex flex-col gap-1.5 text-[13px]" data-testid="map-run-list">
          {map.runCommands.map((c) => (
            <li
              key={`${c.evidence.path}:${c.evidence.line}:${c.command}`}
              className="flex flex-col"
              data-testid="map-run-item"
            >
              <span>
                <span className="text-muted">{t(`ui.run.${c.kind}`)}</span>{' '}
                <code className="font-mono [overflow-wrap:anywhere]">{c.command}</code>
              </span>
              <span className="text-[12px] text-muted [overflow-wrap:anywhere]">
                {c.source} · {c.path === '' ? t('ui.map.root') : <Path text={c.path} />}
              </span>
            </li>
          ))}
        </ul>
      )}
    </Card>
  );
}

interface Drawing {
  open: LayerId | undefined;
  setOpen: (id: LayerId | undefined) => void;
  handle: MutableRefObject<DrawingHandle | undefined>;
  onHandMove: () => void;
}

function Architecture({ view, map, drawing }: { view: ArchitectureLens; map: MapView; drawing: Drawing }) {
  const t = useT();
  const num = useNum();
  const { heat, trail } = useMap();
  const byId = new Map(view.layers.map((l) => [l.id, l]));
  const folders = new Map(view.folders.map((f) => [f.layer, f.folders]));
  const openLayer = drawing.open ? byId.get(drawing.open) : undefined;
  const layerGlow = useMemo(() => layerGlowOf(heat), [heat]);
  const trailLayers = useMemo(() => (trail ? new Map(trail.layers.map((l) => [l.layer, l])) : undefined), [trail]);
  const { setOpen } = drawing;
  const onToggle = useCallback((id: LayerId) => setOpen(drawing.open === id ? undefined : id), [setOpen, drawing.open]);
  return (
    <div className="flex flex-col gap-3" data-testid="lens-architecture-view">
      <Card title={t('ui.lens.architecture')} testId="map-layers">
        <LayerDrawing
          view={view}
          open={drawing.open}
          onToggle={onToggle}
          layerGlow={layerGlow}
          trail={trailLayers}
          onHandMove={drawing.onHandMove}
          handle={drawing.handle}
        />
        {openLayer && (
          <OpenLayer
            layer={openLayer}
            folders={folders.get(openLayer.id)}
            kinds={map.kinds}
            onClose={() => setOpen(undefined)}
          />
        )}
      </Card>
      <div className="grid gap-3 lg:grid-cols-2">
        <Card title={t('ui.map.flows')} testId="map-flows">
          {view.flows.length === 0 ? (
            <Empty testId="map-no-flows">{t('ui.map.noFlows')}</Empty>
          ) : (
            <ul className="flex flex-col gap-1 text-[13px]" data-testid="map-flow-list">
              {view.flows.map((f) => (
                <li key={`${f.from}>${f.to}`} data-testid="map-flow">
                  {t('ui.map.flow', {
                    from: t(`ui.layer.${f.from}`),
                    to: t(`ui.layer.${f.to}`),
                    count: num(f.imports),
                  })}
                </li>
              ))}
            </ul>
          )}
          <GraphNotes view={view} />
        </Card>
        <div className="flex min-w-0 flex-col gap-3">
          <StackCard map={map} />
          <RunCard map={map} />
        </div>
      </div>
    </div>
  );
}

function LensBody({ lens, map, drawing }: { lens: LensId; map: MapView; drawing: Drawing }) {
  const t = useT();
  const { projectId } = useMap();
  const view = useLens(projectId, lens);
  if (view.isError) {
    return (
      <p className="text-bad" data-testid="lens-error">
        {t('ui.error.load')}
      </p>
    );
  }
  const v = view.data;
  if (!v) return <p className="text-muted">{t('ui.loading')}</p>;
  if ('unavailable' in v) {
    return (
      <Card title={t(`ui.lens.${lens}`)} testId="lens-unavailable">
        <Empty testId="lens-unavailable-text">{t('ui.map.noDetector')}</Empty>
      </Card>
    );
  }
  switch (v.lens) {
    case 'architecture':
      return <Architecture view={v} map={map} drawing={drawing} />;
    case 'api':
      return <Api view={v} />;
    case 'data':
      return (
        <div className="flex flex-col gap-3">
          <DbBrowser />
          <Data view={v} />
        </div>
      );
    case 'model':
      return <Model view={v} />;
    case 'libraries':
      return <Libraries view={v} />;
    case 'env':
      return <Env view={v} />;
    case 'ui':
      return <Interface view={v} />;
    case 'tests':
      return <Tests view={v} />;
    case 'security':
      return <Security view={v} />;
  }
}

/**
 * What the map could and could not read (docs/10 §10), under every lens and always in view
 * (docs/17 §3): it stays at the bottom of the window, and keyboard focus stops above it (the page
 * keeps room for it while scrolling, see `.sticky-foot` in styles.css).
 */
function CoverageLine({ map }: { map: MapView }) {
  const t = useT();
  const lang = useUi((s) => s.lang);
  const num = useNum();
  const c = map.coverage;
  const none = t('ui.map.coverage.none');
  const named = (support: 'full' | 'inventory-only') => {
    const list = c.languages.filter((l) => l.support === support).map((l) => `${l.lang} ${num(l.files)}`);
    return list.length > 0 ? formatList(list, lang) : none;
  };
  const parts = [
    t('ui.map.coverage.full', { languages: named('full') }),
    t('ui.map.coverage.inventory', { languages: named('inventory-only') }),
    t('ui.map.coverage.unresolved', { count: num(c.unresolvedImports) }),
    t('ui.map.coverage.partial', { count: num(c.partiallyParsed.length) }),
    t('ui.map.coverage.skipped', { count: num(map.stats.skipped) }),
  ];
  return (
    <footer
      className="sticky-foot sticky bottom-0 z-[5] rounded-md border border-line bg-panel px-4 py-2 text-[13px] text-muted"
      data-testid="map-coverage"
    >
      <p>{parts.join(' · ')}</p>
      {c.truncated && (
        <p className="text-wait" data-testid="map-truncated">
          {t(`ui.map.coverage.truncated.${c.truncated.reason}`, {
            dirs:
              c.truncated.skippedDirs.length > 0
                ? formatList(
                    c.truncated.skippedDirs.map((d) => (d === '' ? t('ui.map.root') : d)),
                    lang,
                  )
                : none,
          })}
        </p>
      )}
    </footer>
  );
}

const wide = (): boolean => typeof window.matchMedia === 'function' && window.matchMedia('(min-width: 80rem)').matches;

/**
 * "Follow the agent": each heat reading moves the view to the hottest item; a hand on the map stops
 * it. Whether it is on lives in the address (`izle`), so a reload keeps following.
 */
function useFollow(on: boolean, heat: { nodes: NodeHeat[]; at: number } | undefined, move: (hot: NodeHeat) => void) {
  const [stopped, setStopped] = useState(false);
  const last = useRef<string | undefined>(undefined);
  const hottest = heat?.nodes[0];
  const moveRef = useRef(move);
  // Declared first, so the move below always calls the newest `move`.
  useEffect(() => {
    moveRef.current = move;
  });
  useEffect(() => {
    if (!on || !hottest || hottest.id === last.current) return;
    last.current = hottest.id;
    moveRef.current(hottest);
  }, [on, hottest]);
  const toggle = () => {
    last.current = undefined;
    setStopped(false);
    updateMap((r) => ({ ...r, follow: r.follow ? undefined : true }));
  };
  const stop = useCallback(() => {
    // Read from the address as it is now: a select stops following, then changes the item.
    const now = parseRoute(location.hash);
    if (now.page !== 'map' || !now.follow) return;
    setStopped(true);
    updateMap((r) => ({ ...r, follow: undefined }));
  }, []);
  return { on, stopped, hottest, toggle, stop };
}

function MapBody({ route, lens, map }: { route: MapRoute; lens: LensId; map: MapView }) {
  const t = useT();
  const { projectId, item } = route;
  const heat = useHeat(projectId, true).data;
  const heatById = useMemo(() => new Map((heat?.nodes ?? []).map((n) => [n.id, n])), [heat]);
  // The open findings: read once with the map and again when it changes (live.ts), for the risk marks.
  const findings = useFindings(projectId, 'open').data;
  const risks = useMemo(() => risksByItem(findings?.items ?? []), [findings]);
  // A floor clicked in the workshop's building arrives with its layer open (decision 0035).
  const [open, setOpen] = useState<LayerId | undefined>(route.layer);
  const [code, setCode] = useState<CodeTarget | undefined>(undefined);
  const trailOn = route.trail === true;
  const sessions = useSessions(projectId);
  const session = trailOn ? pickSession(sessions.data?.items ?? [], undefined) : undefined;
  const trail = useTrail(projectId, session?.id, session !== undefined && session.state !== 'ended');
  const handle = useRef<DrawingHandle | undefined>(undefined);
  const main = useRef<HTMLDivElement>(null);
  const side = useRef<HTMLDivElement>(null);

  const go = useCallback((id: string | undefined) => updateMap((r) => ({ ...r, item: id })), []);
  const reveal = (id: string) =>
    requestAnimationFrame(() => {
      for (const el of main.current?.querySelectorAll('[data-item]') ?? []) {
        if (el.getAttribute('data-item') === id) {
          el.scrollIntoView({ block: 'nearest' });
          return;
        }
      }
    });
  const follow = useFollow(route.follow === true, heat, (hot) => {
    go(hot.id);
    if (lens === 'architecture') {
      setOpen(hot.layer);
      handle.current?.centre(hot.layer);
    }
    reveal(hot.id);
  });
  const { stop } = follow;

  const select = useCallback(
    (id: string | undefined) => {
      stop();
      go(id);
      if (id !== undefined && !wide()) side.current?.scrollIntoView({ block: 'nearest' });
    },
    [stop, go],
  );
  const ctx: MapContext = {
    projectId,
    lens,
    item,
    select,
    heat,
    heatOf: (id) => heatById.get(id),
    trail: trailOn ? trail.data : undefined,
    openCode: (path, line, sensitive) => setCode({ path, line, sensitive }),
    tableView: (id) => route.tables?.[id] ?? {},
    setTableView: (id, change) => updateMap((r) => withTable(r, id, change)),
    risksOf: (id) => risks.get(id),
    openFinding: (id) => updateMap((r) => ({ ...r, finding: id })),
  };
  const drawing: Drawing = { open, setOpen, handle, onHandMove: stop };

  let followText = '';
  if (follow.on) {
    followText = follow.hottest ? t('ui.map.following', { item: idLabel(follow.hottest.id) }) : t('ui.map.followIdle');
  } else if (follow.stopped) {
    followText = t('ui.map.followStopped');
  }
  return (
    <MapProvider value={ctx}>
      <div
        className="flex flex-wrap items-end gap-x-3 gap-y-2 rounded-lg border border-line bg-panel px-4 py-2"
        data-testid="map-tools"
      >
        <MapSearch
          onChoose={(id, layer) => {
            select(id);
            if (lens === 'architecture') setOpen(layer);
          }}
        />
        <Button onClick={follow.toggle} pressed={follow.on} testId="map-follow">
          {t('ui.map.follow')}
        </Button>
        <Button
          onClick={() => updateMap((r) => ({ ...r, trail: r.trail ? undefined : true }))}
          pressed={trailOn}
          testId="map-trail-toggle"
        >
          {t('ui.map.trail')}
        </Button>
        <p
          className="w-full text-[12px] text-muted [overflow-wrap:anywhere]"
          role="status"
          data-testid="map-follow-status"
        >
          {followText}
        </p>
        {heatAgents(heat).length > 0 && (
          <p className="flex w-full flex-wrap items-center gap-2 text-[12px]" data-testid="map-heat-agents">
            {t('ui.heat.agents')} <AgentMarks agents={heatAgents(heat)} named />
          </p>
        )}
      </div>
      {trailOn && (
        <TrailPanel
          projectId={projectId}
          session={sessions.isSuccess ? session : undefined}
          trail={trail.data}
          failed={trail.isError || sessions.isError}
        />
      )}
      <div className="grid gap-3 xl:grid-cols-[minmax(0,1fr)_22rem]">
        <div ref={main} className="min-w-0" data-testid="map-main">
          <LensBody lens={lens} map={map} drawing={drawing} />
        </div>
        <div
          ref={side}
          className="min-w-0 xl:sticky xl:top-3 xl:max-h-[calc(100vh-9rem)] xl:self-start xl:overflow-auto"
        >
          <SidePanel />
        </div>
      </div>
      {route.finding && (
        <FindingDialog
          projectId={projectId}
          id={route.finding}
          open={findings?.items}
          onShow={showOf(ctx.openCode)}
          onClose={() => updateMap((r) => ({ ...r, finding: undefined }))}
        />
      )}
      {code && <CodeViewer projectId={projectId} target={code} onClose={() => setCode(undefined)} />}
    </MapProvider>
  );
}

export function MapPage({ route }: { route: MapRoute }) {
  const t = useT();
  const { projectId } = route;
  const lens = route.lens ?? 'architecture';
  const summary = useMapSummary(projectId);
  const data = summary.data;
  return (
    <div className="flex flex-col gap-3" data-testid="map-page" data-lens={lens}>
      <LensTabs route={route} current={lens} />
      {summary.isError ? (
        <p className="text-bad" data-testid="map-error">
          {t('ui.error.load')}
        </p>
      ) : !data ? (
        <p className="text-muted">{t('ui.loading')}</p>
      ) : (
        <>
          <ScanBar projectId={projectId} summary={data} />
          {data.map && <MapBody route={route} lens={lens} map={data.map} />}
          {data.map && <CoverageLine map={data.map} />}
        </>
      )}
    </div>
  );
}
