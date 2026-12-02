// Small pieces every part of the map page shares: paths that wrap at a folder, chips, the heat mark,
// the page's own context (the selected item, the live heat, what opens the code viewer, the open
// risks and what shows a finding) and the button that selects an item. Text from the project is
// only ever rendered as text.
import {
  AgentKind,
  type Finding,
  type LensId,
  type MapHeat,
  type NodeHeat,
  type NodeKind,
  type SessionTrail,
  type Tone,
} from '@seyir/core';
import { type CSSProperties, createContext, Fragment, type ReactNode, useContext } from 'react';
import { useAgentName } from '../agents.ts';
import { formatNumber, useT } from '../i18n.ts';
import type { TableId, TableView } from '../router.ts';
import { useUi } from '../store.ts';
import { ToneIcon } from '../ui.tsx';
import { type Glow, glowOf, pathParts } from './model.ts';

export function useNum(): (n: number) => string {
  const lang = useUi((s) => s.lang);
  return (n) => formatNumber(n, lang);
}

/** Text in the order of the page's language (Turkish "ı" and "i" in their places). */
export function useCollator(): (a: string, b: string) => number {
  const lang = useUi((s) => s.lang);
  const collator = new Intl.Collator(lang === 'tr' ? 'tr-TR' : 'en-GB', { numeric: true, sensitivity: 'base' });
  return (a, b) => collator.compare(a, b);
}

/**
 * A path, or a sentence naming paths, with a break chance after each slash: a long one wraps at a
 * folder instead of inside a file name. The text itself is unchanged, so a copy gives the path.
 */
export function Path({ text }: { text: string }) {
  return (
    <>
      {pathParts(text).map((p) => (
        <Fragment key={p.at}>
          {p.at > 0 && (
            <>
              /<wbr />
            </>
          )}
          {p.part}
        </Fragment>
      ))}
    </>
  );
}

/** A path and its line: `apps/server/src/app.ts:12`. */
export function Where({ path, line }: { path: string; line?: number | undefined }) {
  return (
    <span className="[overflow-wrap:anywhere]">
      <Path text={path} />
      {line !== undefined && <span className="num">:{line}</span>}
    </span>
  );
}

/** A small label beside a name; a warning carries its shape as well as its colour. */
export function Chip({
  children,
  tone,
  testId,
}: {
  children: ReactNode;
  tone?: Extract<Tone, 'wait' | 'risk' | 'good'> | undefined;
  testId?: string;
}) {
  const look =
    tone === 'risk'
      ? 'border-bad/40 text-bad'
      : tone === 'wait'
        ? 'border-wait/40 text-wait'
        : tone === 'good'
          ? 'border-good/40 text-good'
          : 'border-line';
  return (
    <span className={`inline-flex items-center gap-1 rounded border px-1.5 text-[11px] ${look}`} data-testid={testId}>
      {tone && <ToneIcon tone={tone} />}
      {children}
    </span>
  );
}

/** What the page around a lens knows: the project, the selected item, the live heat and the trail. */
export interface MapContext {
  projectId: string;
  lens: LensId;
  item: string | undefined;
  /** Selects an item (or none); by hand, it also stops "follow the agent". */
  select: (id: string | undefined) => void;
  heat: MapHeat | undefined;
  heatOf: (id: string) => NodeHeat | undefined;
  trail: SessionTrail | undefined;
  /** Opens the read-only code viewer at a file's line; a sensitive file is never asked for. */
  openCode: (path: string, line?: number, sensitive?: boolean) => void;
  /** A lens table's filter and sort, kept in the address (docs/17 §8). */
  tableView: (id: TableId) => TableView;
  setTableView: (id: TableId, change: (view: TableView) => TableView) => void;
  /** The open risks of an item, most severe first: the item's risk mark. */
  risksOf: (id: string) => readonly Finding[] | undefined;
  /** Shows a finding over the map (its id goes into the address). */
  openFinding: (id: string) => void;
}

const Ctx = createContext<MapContext | undefined>(undefined);
export const MapProvider = Ctx.Provider;

export function useMap(): MapContext {
  const ctx = useContext(Ctx);
  if (!ctx) throw new Error('map context missing');
  return ctx;
}

/** The glow's classes and strength, for a box or a row. */
export function glowLook(glow: Glow | undefined): { className: string; style: CSSProperties | undefined } {
  if (!glow) return { className: '', style: undefined };
  const kind = glow.touch === 'write' ? 'glow glow-write' : glow.touch === 'run' ? 'glow glow-run' : 'glow';
  return { className: kind, style: { '--glow': Math.max(0.15, Math.min(1, glow.level)) } as CSSProperties };
}

/** The touch in words, with its own mark: a dot for a read, a pencil-like bar for a write, a dashed ring for a command. */
export function HeatMark({ glow, testId }: { glow: Glow | undefined; testId?: string }) {
  const t = useT();
  if (!glow) return null;
  const color = glow.touch === 'write' ? 'text-write' : 'text-work';
  return (
    <span className={`inline-flex items-center gap-1 text-[12px] font-medium ${color}`} data-testid={testId}>
      <svg className="inline-block h-[1em] w-[1em] shrink-0" viewBox="0 0 16 16" aria-hidden="true" focusable="false">
        {glow.touch === 'write' ? (
          <path d="M3 13l1-3.5L10.5 3 13 5.5 6.5 12z" fill="currentColor" />
        ) : glow.touch === 'run' ? (
          <circle cx="8" cy="8" r="5" fill="none" stroke="currentColor" strokeWidth="1.8" strokeDasharray="2.5 2" />
        ) : (
          <circle cx="8" cy="8" r="4.5" fill="currentColor" />
        )}
      </svg>
      {t(`ui.heat.${glow.touch}`)}
      <AgentMarks agents={glow.agents} testId={testId === undefined ? undefined : `${testId}-agents`} />
    </span>
  );
}

/**
 * Each agent's own mark while two work in one project (docs/16 §6): a shape, outlined, in the order of
 * the agent kinds; its name is its label, and `named` writes the name beside it.
 */
const AGENT_SHAPES = [
  <circle key="circle" cx="8" cy="8" r="4.5" />,
  <path key="triangle" d="M8 2.5l5.5 10h-11z" />,
  <path key="diamond" d="M8 2l6 6-6 6-6-6z" />,
  <rect key="square" x="3.5" y="3.5" width="9" height="9" />,
];

export function AgentMarks({
  agents,
  named = false,
  testId,
}: {
  agents: readonly AgentKind[] | undefined;
  named?: boolean;
  testId?: string | undefined;
}) {
  const name = useAgentName();
  if (!agents || agents.length === 0) return null;
  return (
    <span className="inline-flex flex-wrap items-center gap-x-2 text-[12px]" data-testid={testId}>
      {agents.map((a) => (
        <span key={a} className="inline-flex items-center gap-1" data-agent={a} title={named ? undefined : name(a)}>
          <svg className="inline-block h-[1em] w-[1em] shrink-0" viewBox="0 0 16 16" role="img" aria-label={name(a)}>
            <g fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinejoin="round">
              {AGENT_SHAPES[AgentKind.options.indexOf(a)]}
            </g>
          </svg>
          {named && <span>{name(a)}</span>}
        </span>
      ))}
    </span>
  );
}

/** The heat of an item now, from the live heat: a write over a read. */
export function useItemGlow(id: string | undefined): Glow | undefined {
  const { heatOf } = useMap();
  return id === undefined ? undefined : glowOf(heatOf(id));
}

/** How an item is named in the simple voice: "x — sunucu ucu"; the expert voice gives the name alone. */
export function useItemName(): (name: string, kind: NodeKind) => string {
  const t = useT();
  const voice = useUi((s) => s.voice);
  return (name, kind) => (voice === 'simple' ? t('ui.role.named', { name, role: t(`ui.role.${kind}`) }) : name);
}

/**
 * A name in a list that selects its item: the side panel shows it. The selected one says so to
 * screen readers (`aria-current`) and carries a ring; a warm one its heat in a word.
 */
export function ItemButton({
  id,
  children,
  testId,
  className = '',
}: {
  id: string;
  children: ReactNode;
  testId: string;
  className?: string;
}) {
  const { item, select } = useMap();
  const current = item === id;
  return (
    <button
      type="button"
      onClick={() => select(id)}
      aria-current={current ? 'true' : undefined}
      className={`rounded px-0.5 text-left font-medium underline decoration-line underline-offset-2 hover:decoration-ink [overflow-wrap:anywhere] ${
        current ? 'bg-work-bg ring-1 ring-work' : ''
      } ${className}`}
      data-testid={testId}
      data-item={id}
    >
      {children}
    </button>
  );
}

/** A short name for an item known by its id only (a trail line): what follows the kind, after the file's `#`. */
export function idLabel(id: string): string {
  const colon = id.indexOf(':');
  const rest = colon < 0 ? id : id.slice(colon + 1);
  const hash = rest.lastIndexOf('#');
  return hash < 0 ? rest : rest.slice(hash + 1);
}
