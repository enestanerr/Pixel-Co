// The side panel (docs/17 §3): the selected item's facts, its open findings, the evidence it was
// found by (path, line and the filtered excerpt), the items it is tied to, what a change to it would
// reach, and its heat while the agent's touch is warm. "Kodu göster" opens the read-only code
// viewer; "Ajana sor" builds a request for the agent, shows it and copies it. Nothing is sent and no
// agent is started.
import { formatList, LAYER_IDS, type MapEdge, type MapNode, type NodeDetail, type NodeRef } from '@seyir/core';
import { type ReactNode, useEffect, useState } from 'react';
import { ApiError } from '../api.ts';
import { useImpact, useNodeDetail } from '../data.ts';
import { SeverityChip, useFindingText } from '../findings.tsx';
import { type Translate, useT } from '../i18n.ts';
import { useUi } from '../store.ts';
import { Button, Card, Empty } from '../ui.tsx';
import {
  AgentMarks,
  Chip,
  HeatMark,
  ItemButton,
  idLabel,
  Path,
  useItemName,
  useMap,
  useNum,
  Where,
} from './common.tsx';
import { askText, glowOf, handlingFile } from './model.ts';

/** Facts the simple voice names, with their labels; the expert voice shows every plain fact. */
const FACT_LABELS = {
  lines: 'ui.fact.lines',
  entry: 'ui.fact.entry',
  importedBy: 'ui.fact.importedBy',
  skipped: 'ui.fact.skipped',
  partial: 'ui.fact.partial',
  sensitive: 'ui.fact.sensitive',
  method: 'ui.fact.method',
  path: 'ui.fact.path',
  framework: 'ui.fact.framework',
  handler: 'ui.fact.handler',
  version: 'ui.fact.version',
  ecosystem: 'ui.fact.ecosystem',
  usedIn: 'ui.fact.usedIn',
  provider: 'ui.fact.provider',
  model: 'ui.fact.model',
  route: 'ui.fact.route',
  tests: 'ui.fact.tests',
  files: 'ui.fact.files',
} as const;
const isFactKey = (k: string): k is keyof typeof FACT_LABELS => Object.hasOwn(FACT_LABELS, k);

/** Why a file was not read, in words (the map's `skipped` fact). */
const SKIPPED = {
  large: 'ui.fact.skip.large',
  binary: 'ui.fact.skip.binary',
  sensitive: 'ui.fact.skip.sensitive',
} as const;
const isSkipped = (v: unknown): v is keyof typeof SKIPPED => typeof v === 'string' && Object.hasOwn(SKIPPED, v);

/** Most characters a fact's value shows. */
const FACT_MAX = 300;

/** A fact's value as text: a word for yes and no, numbers in the language's form, short lists joined. */
function factText(
  key: string,
  value: unknown,
  t: Translate,
  num: (n: number) => string,
  list: (xs: string[]) => string,
) {
  if (key === 'skipped' && isSkipped(value)) return t(SKIPPED[value]);
  if (typeof value === 'boolean') return t(value ? 'ui.panel.yes' : 'ui.panel.no');
  if (typeof value === 'number') return Number.isFinite(value) ? num(value) : undefined;
  if (typeof value === 'string') return value === '' ? undefined : value.slice(0, FACT_MAX);
  if (Array.isArray(value) && value.length > 0 && value.every((v) => typeof v === 'string')) {
    return list(value as string[]).slice(0, FACT_MAX);
  }
  return undefined;
}

function Row({ label, children, testId }: { label: string; children: ReactNode; testId?: string }) {
  return (
    <div className="grid grid-cols-[minmax(0,8rem)_minmax(0,1fr)] gap-x-3" data-testid={testId}>
      <dt className="text-muted">{label}</dt>
      <dd className="[overflow-wrap:anywhere]">{children}</dd>
    </div>
  );
}

function Facts({ node }: { node: MapNode }) {
  const t = useT();
  const num = useNum();
  const lang = useUi((s) => s.lang);
  const voice = useUi((s) => s.voice);
  const facts = Object.entries(node.facts).flatMap(([key, value]) => {
    if (voice === 'simple' && !isFactKey(key)) return [];
    const text = factText(key, value, t, num, (xs) => formatList(xs, lang));
    return text === undefined ? [] : [{ key, label: isFactKey(key) ? t(FACT_LABELS[key]) : key, text }];
  });
  return (
    <dl className="flex flex-col gap-0.5 text-[13px]" data-testid="map-panel-facts">
      <Row label={t('ui.panel.kind')}>{t(`ui.role.${node.kind}`)}</Row>
      <Row label={t('ui.panel.layer')}>{t(`ui.layer.${node.layer}`)}</Row>
      {node.path !== undefined && (
        <Row label={t('ui.panel.where')} testId="map-panel-where">
          <Where path={node.path} line={node.line} />
        </Row>
      )}
      <Row label={t('ui.panel.confidence')}>{t(`ui.conf.${node.confidence}`)}</Row>
      {facts.map((f) => (
        <Row key={f.key} label={f.label} testId="map-panel-fact">
          {f.text}
        </Row>
      ))}
    </dl>
  );
}

function Evidence({ node }: { node: MapNode }) {
  const t = useT();
  return (
    <section aria-label={t('ui.panel.evidence')} className="flex flex-col gap-1">
      <h3 className="text-[12px] font-semibold text-muted">{t('ui.panel.evidence')}</h3>
      <ul className="flex flex-col gap-1.5" data-testid="map-panel-evidence">
        {node.evidence.map((e) => (
          <li key={`${e.path}:${e.line}`} className="text-[12px]" data-testid="map-panel-evidence-item">
            <Where path={e.path} line={e.line} />
            {e.excerpt !== '' && (
              <code className="code-text mt-0.5 block rounded border border-line bg-panel-2 px-2 py-1">
                {e.excerpt}
              </code>
            )}
          </li>
        ))}
      </ul>
    </section>
  );
}

/** Each edge as a phrase from this item's side: "içe aktarır: x", "içe aktaran: y". */
function Related({ detail }: { detail: NodeDetail }) {
  const t = useT();
  const num = useNum();
  const name = useItemName();
  const refs = new Map<string, NodeRef>(detail.neighbors.map((n) => [n.id, n]));
  const lines = [
    ...detail.outgoing.map((e) => ({ edge: e, other: e.to, way: 'out' as const })),
    ...detail.incoming.map((e) => ({ edge: e, other: e.from, way: 'in' as const })),
  ];
  const more = detail.outgoingTotal - detail.outgoing.length + (detail.incomingTotal - detail.incoming.length);
  const key = (e: MapEdge, way: 'out' | 'in') => `${way}:${e.kind}:${e.from}>${e.to}`;
  return (
    <section aria-label={t('ui.panel.related')} className="flex flex-col gap-1">
      <h3 className="text-[12px] font-semibold text-muted">{t('ui.panel.related')}</h3>
      {lines.length === 0 ? (
        <Empty testId="map-panel-related-none">{t('ui.panel.relatedNone')}</Empty>
      ) : (
        <ul className="flex max-h-72 flex-col gap-0.5 overflow-auto text-[13px]" data-testid="map-panel-related">
          {lines.map(({ edge, other, way }) => {
            const ref = refs.get(other);
            return (
              <li
                key={key(edge, way)}
                className="[overflow-wrap:anywhere]"
                data-testid="map-panel-edge"
                data-edge={`${way}:${edge.kind}`}
              >
                <span className="text-muted">{t(`ui.edge.${way}.${edge.kind}`)}: </span>
                <ItemButton id={other} testId="map-panel-neighbor" className="font-normal">
                  {ref ? name(ref.title, ref.kind) : idLabel(other)}
                </ItemButton>
              </li>
            );
          })}
        </ul>
      )}
      {more > 0 && (
        <p className="text-[12px] text-muted" data-testid="map-panel-related-more">
          {t('ui.panel.relatedMore', { count: num(more) })}
        </p>
      )}
    </section>
  );
}

/**
 * What a change reaches (docs/10 §5). For an item that is not a file (an endpoint) it is the impact
 * of the file that handles it, and the panel says which file that is.
 */
function Impact({ path, via }: { path: string; via?: boolean }) {
  const t = useT();
  const num = useNum();
  const lang = useUi((s) => s.lang);
  const { projectId } = useMap();
  const impact = useImpact(projectId, path);
  const d = impact.data;
  let body: ReactNode;
  if (impact.isError) body = <p className="text-bad">{t('ui.error.load')}</p>;
  else if (!d) body = <p className="text-muted">{t('ui.loading')}</p>;
  else if (d.direct + d.indirect === 0) body = <p data-testid="map-panel-impact-none">{t('ui.panel.impactNone')}</p>;
  else {
    const layers = LAYER_IDS.flatMap((id) => {
      const n = d.byLayer[id];
      return n ? [`${t(`ui.layer.${id}`)} ${num(n)}`] : [];
    });
    body = (
      <div className="flex flex-col gap-0.5">
        <p className="num" data-testid="map-panel-impact-line">
          {t('ui.panel.impactLine', { direct: num(d.direct), indirect: num(d.indirect) })}
        </p>
        <ul className="text-[12px] text-muted">
          {d.steps.map((s) => (
            <li key={s.depth}>{t('ui.panel.impactStep', { depth: num(s.depth), count: num(s.files.length) })}</li>
          ))}
        </ul>
        {layers.length > 0 && (
          <p className="text-[12px] text-muted">{t('ui.panel.impactLayers', { list: formatList(layers, lang) })}</p>
        )}
      </div>
    );
  }
  return (
    <section
      aria-label={t('ui.panel.impact')}
      className="flex flex-col gap-1 text-[13px]"
      data-testid="map-panel-impact"
    >
      <h3 className="text-[12px] font-semibold text-muted">{t('ui.panel.impact')}</h3>
      {via && (
        <p className="[overflow-wrap:anywhere]" data-testid="map-panel-impact-via">
          {t('ui.panel.impactVia')} <Path text={path} />
        </p>
      )}
      {body}
    </section>
  );
}

/** The request for the agent: shown, and copied on the click. The page never sends it anywhere. */
function Ask({ node }: { node: MapNode }) {
  const t = useT();
  const [shown, setShown] = useState(false);
  const [copy, setCopy] = useState<'idle' | 'copied' | 'failed'>('idle');
  const text = askText(t, { kind: node.kind, title: node.title, path: node.path, line: node.line });
  useEffect(() => {
    if (copy !== 'copied') return;
    const wait = setTimeout(() => setCopy('idle'), 4000);
    return () => clearTimeout(wait);
  }, [copy]);
  const onAsk = () => {
    setShown(true);
    const clipboard = navigator.clipboard;
    if (!clipboard) {
      setCopy('failed');
      return;
    }
    void clipboard.writeText(text).then(
      () => setCopy('copied'),
      () => setCopy('failed'),
    );
  };
  return (
    <>
      <Button onClick={onAsk} testId="map-ask">
        {t('ui.panel.ask')}
      </Button>
      {shown && (
        <div className="w-full">
          <blockquote
            className="select-all rounded-md border border-line bg-panel-2 px-3 py-2 text-[13px] [overflow-wrap:anywhere]"
            data-testid="map-ask-text"
          >
            {text}
          </blockquote>
          <p className="mt-1 text-[12px] text-muted" data-testid="map-ask-note">
            {t('ui.panel.askNote')}
          </p>
        </div>
      )}
      <span
        className={`text-[12px] ${copy === 'failed' ? 'text-wait' : 'text-good'}`}
        role="status"
        data-testid="map-ask-copied"
      >
        {copy === 'copied' ? t('ui.progress.copied') : copy === 'failed' ? t('ui.progress.copyFailed') : ''}
      </span>
    </>
  );
}

/**
 * The item's open findings: those the engine names for it, and the open risks whose evidence is in
 * its file. Each name shows the finding over the map.
 */
function Findings({ detail }: { detail: NodeDetail }) {
  const t = useT();
  const text = useFindingText();
  const { risksOf, openFinding } = useMap();
  const seen = new Set<string>();
  const list = [...(detail.findings ?? []), ...(risksOf(detail.node.id) ?? [])].filter((f) => {
    if (seen.has(f.id)) return false;
    seen.add(f.id);
    return true;
  });
  if (list.length === 0) return null;
  return (
    <section aria-label={t('ui.panel.findings')} className="flex flex-col gap-1">
      <h3 className="text-[12px] font-semibold text-muted">{t('ui.panel.findings')}</h3>
      <ul className="flex flex-col gap-1 text-[13px]" data-testid="map-panel-findings">
        {list.map((f) => (
          <li key={f.id} className="flex flex-wrap items-baseline gap-x-1.5 [overflow-wrap:anywhere]">
            <SeverityChip finding={f} testId="map-panel-finding-severity" />
            <button
              type="button"
              onClick={() => openFinding(f.id)}
              className="rounded px-0.5 text-left underline decoration-line underline-offset-2 hover:decoration-ink"
              data-testid="map-panel-finding"
              data-finding={f.id}
            >
              {text.title(f)}
            </button>
          </li>
        ))}
      </ul>
    </section>
  );
}

function Selected({ detail }: { detail: NodeDetail }) {
  const t = useT();
  const num = useNum();
  const voice = useUi((s) => s.voice);
  const name = useItemName();
  const { heatOf, openCode } = useMap();
  const node = detail.node;
  const heat = heatOf(node.id) ?? detail.heat;
  const glow = glowOf(heat);
  const sensitive = node.facts.sensitive === true;
  const handler = node.kind === 'file' ? undefined : handlingFile(detail);
  return (
    <div className="flex flex-col gap-3" data-testid="map-panel-item" data-item={node.id}>
      <div className="flex flex-col gap-1">
        <h3 className="font-semibold [overflow-wrap:anywhere]" data-testid="map-panel-title">
          {name(node.title, node.kind)}
        </h3>
        {voice === 'expert' && (
          <span className="flex flex-wrap gap-1">
            <Chip>{node.kind}</Chip>
            <code className="font-mono text-[11px] text-muted [overflow-wrap:anywhere]">{node.id}</code>
          </span>
        )}
        {glow && (
          <p className="flex flex-wrap items-center gap-x-2 text-[13px]" data-testid="map-panel-heat">
            <HeatMark glow={{ touch: glow.touch, level: glow.level }} />
            <span>{t(glow.touch === 'write' ? 'ui.heat.itemWrite' : 'ui.heat.itemRead')}</span>
            <span className="num text-[12px] text-muted">{t('ui.heat.level', { value: num(glow.level) })}</span>
            {glow.agents && (
              <span className="inline-flex items-center gap-1 text-[12px]" data-testid="map-panel-heat-agents">
                {t('ui.heat.touchedBy')} <AgentMarks agents={glow.agents} named />
              </span>
            )}
          </p>
        )}
      </div>
      <Facts node={node} />
      <div className="flex flex-wrap items-center gap-2">
        {node.path !== undefined && (
          <Button onClick={() => openCode(node.path ?? '', node.line, sensitive)} testId="map-show-code">
            {t('ui.panel.showCode')}
          </Button>
        )}
        <Ask key={node.id} node={node} />
      </div>
      <Findings detail={detail} />
      <Evidence node={node} />
      <Related detail={detail} />
      {node.kind === 'file' && node.path !== undefined ? (
        <Impact path={node.path} />
      ) : (
        handler && <Impact path={handler.path} via />
      )}
    </div>
  );
}

export function SidePanel() {
  const t = useT();
  const { projectId, item, select } = useMap();
  const detail = useNodeDetail(projectId, item);
  let body: ReactNode;
  if (item === undefined) {
    body = (
      <p className="text-[13px] text-muted" data-testid="map-panel-empty">
        {t('ui.panel.empty')}
      </p>
    );
  } else if (detail.isError) {
    const gone = detail.error instanceof ApiError && detail.error.status === 404;
    body = (
      <p className={gone ? 'text-wait' : 'text-bad'} data-testid={gone ? 'map-panel-gone' : 'map-panel-error'}>
        {t(gone ? 'ui.panel.gone' : 'ui.error.load')}
      </p>
    );
  } else if (!detail.data) {
    body = <p className="text-muted">{t('ui.loading')}</p>;
  } else {
    body = <Selected detail={detail.data} />;
  }
  return (
    <Card
      title={t('ui.panel.title')}
      testId="map-panel"
      aside={
        item !== undefined && (
          <Button kind="quiet" onClick={() => select(undefined)} testId="map-panel-clear">
            {t('ui.panel.clear')}
          </Button>
        )
      }
    >
      {body}
    </Card>
  );
}
