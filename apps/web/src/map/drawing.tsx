// The architecture drawing (docs/17 §3, decision 0023): the ten layer boxes in their fixed places
// and the imports between them as arrows. The page works out every place and every arrow's route
// (model.ts); the drawing library only draws them, pans and zooms. A box is a button that opens it
// below the drawing; the boxes are reached with Tab in their fixed order, and the arrows are named
// for screen readers. Nothing here moves on its own except "follow the agent", which centres the
// hottest box.
import type { ArchitectureLens, Layer, LayerFolders, LayerId, TrailLayer } from '@seyir/core';
import { LAYER_IDS } from '@seyir/core';
import {
  type Edge,
  EdgeLabelRenderer,
  type EdgeProps,
  getViewportForBounds,
  Handle,
  type Node,
  type NodeChangeset,
  type NodeProps,
  Position,
  ReactFlow,
  ReactFlowProvider,
  useNodesInitialized,
  useReactFlow,
} from '@xyflow/react';
import '@xyflow/react/dist/style.css';
import {
  createContext,
  type MutableRefObject,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { useT } from '../i18n.ts';
import { Button } from '../ui.tsx';
import { AGENT } from '../workshop/art.ts';
import { Portrait } from '../workshop/guide.tsx';
import { glowLook, HeatMark, useNum } from './common.tsx';
import { Blocks, DistrictIcon } from './district.tsx';
import {
  BOX_HEIGHT,
  BOX_WIDTH,
  drawingBounds,
  flowPath,
  flowRoute,
  type Glow,
  glowOf,
  IN_AT,
  layerPositions,
  OUT_AT,
  type Rect,
  SIDES,
  type Side,
} from './model.ts';

export const MIN_ZOOM = 0.35;
export const MAX_ZOOM = 2;

const POSITION: Readonly<Record<Side, Position>> = {
  top: Position.Top,
  right: Position.Right,
  bottom: Position.Bottom,
  left: Position.Left,
};
const SIDE_OF: Readonly<Record<Position, Side>> = {
  [Position.Top]: 'top',
  [Position.Right]: 'right',
  [Position.Bottom]: 'bottom',
  [Position.Left]: 'left',
};

/** Each side has a point where arrows leave and another where they arrive, so opposite arrows never overlap. */
export function SideHandles() {
  return (
    <>
      {SIDES.flatMap((side) =>
        (['out', 'in'] as const).map((way) => {
          const at = `${(way === 'out' ? OUT_AT : IN_AT) * 100}%`;
          return (
            <Handle
              key={`${way}-${side}`}
              id={`${way}-${side}`}
              type={way === 'out' ? 'source' : 'target'}
              position={POSITION[side]}
              isConnectable={false}
              className="map-handle"
              style={side === 'top' || side === 'bottom' ? { left: at } : { top: at }}
            />
          );
        }),
      )}
    </>
  );
}

export type ArrowData = { label: string; live?: boolean };
export type ArrowEdge = Edge<ArrowData, 'arrow'>;

/** An arrow along the route the page chose, with its own head and a small label in its middle. */
export function ArrowView({
  sourceX,
  sourceY,
  targetX,
  targetY,
  sourcePosition,
  targetPosition,
  data,
}: EdgeProps<ArrowEdge>) {
  const p = flowPath(
    { x: sourceX, y: sourceY },
    SIDE_OF[sourcePosition],
    { x: targetX, y: targetY },
    SIDE_OF[targetPosition],
  );
  return (
    <>
      <path d={p.line} className="map-flow-line" />
      {/* Packets on the road, from the importing layer to the imported; brisk while either end is at work. */}
      <path d={p.line} className="map-flow-packets" data-live={data?.live ? 'true' : undefined} />
      <path d={p.head} className="map-flow-head" />
      {data?.label && (
        <EdgeLabelRenderer>
          <div
            className="map-flow-label"
            style={{ transform: `translate(-50%, -50%) translate(${p.label.x}px, ${p.label.y}px)` }}
            aria-hidden="true"
          >
            {data.label}
          </div>
        </EdgeLabelRenderer>
      )}
    </>
  );
}

type BoxData = {
  layer: Layer;
  /** Folders of a crowded layer; 0 when its files are listed one by one. */
  folders: number;
  open: boolean;
  glow: Glow | undefined;
  trail: TrailLayer | undefined;
};
type BoxNode = Node<BoxData, 'box'>;

interface BoxActions {
  toggle: (id: LayerId) => void;
  focused: (id: LayerId) => void;
}
const Actions = createContext<BoxActions>({ toggle: () => undefined, focused: () => undefined });

function BoxView({ data }: NodeProps<BoxNode>) {
  const t = useT();
  const num = useNum();
  const actions = useContext(Actions);
  const { layer, folders, open, glow, trail } = data;
  const look = glowLook(glow);
  const body = (
    <>
      <span className="district-head">
        <DistrictIcon layer={layer.id} />
        <span className="district-name font-pixel">{t(`ui.layer.${layer.id}`)}</span>
        {glow && (
          <span className="district-agent" aria-hidden="true">
            <Portrait person={AGENT} />
          </span>
        )}
      </span>
      <Blocks files={layer.files} />
      <span className="num text-[13px]" data-testid={`layer-${layer.id}-files`}>
        {t('ui.map.files', { count: num(layer.files) })}
      </span>
      {folders > 0 && (
        <span className="text-[12px] text-muted" data-testid={`layer-${layer.id}-folders`}>
          {t('ui.map.folders', { count: num(folders) })}
        </span>
      )}
      <HeatMark glow={glow} testId={`layer-${layer.id}-heat`} />
      {trail && (
        <span className="num text-[12px] text-muted" data-testid={`layer-${layer.id}-trail`}>
          {t('ui.trail.counts', { reads: num(trail.reads), writes: num(trail.writes) })}
          {trail.runs > 0 && ` · ${t('ui.trail.runs', { count: num(trail.runs) })}`}
        </span>
      )}
    </>
  );
  return (
    <div
      className={`district flex ${look.className}`}
      style={{ width: BOX_WIDTH, ...look.style }}
      data-testid="layer-box"
      data-layer={layer.id}
      data-live={glow ? glow.touch : undefined}
    >
      <SideHandles />
      {layer.files === 0 ? (
        <div className="district-body district-empty" data-testid={`layer-${layer.id}`}>
          {body}
        </div>
      ) : (
        <button
          type="button"
          onClick={() => actions.toggle(layer.id)}
          onFocus={() => actions.focused(layer.id)}
          aria-expanded={open}
          className="district-body nopan nodrag pointer-events-auto cursor-pointer text-left"
          data-testid={`layer-${layer.id}`}
        >
          {body}
        </button>
      )}
    </div>
  );
}

const NODE_TYPES = { box: BoxView };
const EDGE_TYPES = { arrow: ArrowView };

const reducedMotion = (): boolean =>
  typeof window.matchMedia === 'function' && window.matchMedia('(prefers-reduced-motion: reduce)').matches;

/** The drawing's labels for the library's own hidden descriptions, in the page's language. */
export function useDrawingLabels(help: string) {
  return useMemo(
    () => ({
      'node.a11yDescription.default': help,
      'node.a11yDescription.keyboardDisabled': help,
      'edge.a11yDescription.default': help,
    }),
    [help],
  );
}

/** Zoom buttons under a drawing: zooming by hand stops "follow the agent". */
export function ZoomButtons({ prefix, onZoom }: { prefix: string; onZoom: (how: 'in' | 'out' | 'fit') => void }) {
  const t = useT();
  return (
    <div className="flex flex-wrap items-center gap-1">
      <Button kind="quiet" onClick={() => onZoom('in')} testId={`${prefix}-zoom-in`} label={t('ui.map.zoomIn')}>
        <span aria-hidden="true">+</span>
      </Button>
      <Button kind="quiet" onClick={() => onZoom('out')} testId={`${prefix}-zoom-out`} label={t('ui.map.zoomOut')}>
        <span aria-hidden="true">−</span>
      </Button>
      <Button kind="quiet" onClick={() => onZoom('fit')} testId={`${prefix}-zoom-fit`}>
        {t('ui.map.zoomFit')}
      </Button>
    </div>
  );
}

/**
 * Keeps a drawing fitted to its boxes until the person pans or zooms it; then it stays where they
 * left it. `fit` puts it back.
 */
export function useFitting(bounds: Rect, ready: boolean) {
  const rf = useReactFlow();
  const wrap = useRef<HTMLDivElement>(null);
  const moved = useRef(false);
  const fit = useCallback(() => {
    const el = wrap.current;
    if (!el || el.clientWidth === 0 || el.clientHeight === 0) return;
    void rf.setViewport(getViewportForBounds(bounds, el.clientWidth, el.clientHeight, MIN_ZOOM, 1, 0.02), {
      duration: 0,
    });
  }, [bounds, rf]);
  useEffect(() => {
    if (ready && !moved.current) fit();
  }, [ready, fit]);
  useEffect(() => {
    const el = wrap.current;
    if (!el || typeof ResizeObserver === 'undefined') return;
    const watch = new ResizeObserver(() => {
      if (!moved.current) fit();
    });
    watch.observe(el);
    return () => watch.disconnect();
  }, [fit]);
  return { rf, wrap, moved, fit };
}

export interface DrawingHandle {
  /** Centres the box of a layer, at the zoom it has. */
  centre: (id: LayerId) => void;
}

interface LayerDrawingProps {
  view: ArchitectureLens;
  open: LayerId | undefined;
  onToggle: (id: LayerId) => void;
  layerGlow: (id: LayerId) => Glow | undefined;
  trail: ReadonlyMap<LayerId, TrailLayer> | undefined;
  /** The person panned or zoomed by hand. */
  onHandMove: () => void;
  handle: MutableRefObject<DrawingHandle | undefined>;
}

function LayerFlow({ view, open, onToggle, layerGlow, trail, onHandMove, handle }: LayerDrawingProps) {
  const t = useT();
  const num = useNum();
  const [sizes, setSizes] = useState<Partial<Record<LayerId, { width: number; height: number }>>>({});
  const byId = useMemo(() => new Map(view.layers.map((l) => [l.id, l])), [view.layers]);
  const folders = useMemo(() => new Map<LayerId, LayerFolders>(view.folders.map((f) => [f.layer, f])), [view.folders]);
  const positions = useMemo(() => {
    const heights: Partial<Record<LayerId, number>> = {};
    for (const id of LAYER_IDS) {
      const h = sizes[id]?.height;
      if (h !== undefined) heights[id] = h;
    }
    return layerPositions(heights);
  }, [sizes]);
  const bounds = useMemo(
    () =>
      drawingBounds(
        LAYER_IDS.map((id) => ({
          ...positions[id],
          width: sizes[id]?.width ?? BOX_WIDTH,
          height: sizes[id]?.height ?? BOX_HEIGHT,
        })),
      ),
    [positions, sizes],
  );
  const ready = useNodesInitialized();
  const { rf, wrap, moved, fit } = useFitting(bounds, ready);

  const nodes = useMemo<BoxNode[]>(
    () =>
      LAYER_IDS.map((id) => {
        const layer = byId.get(id) ?? { id, files: 0, entryPoints: [] };
        const size = sizes[id];
        return {
          id,
          type: 'box',
          position: positions[id],
          data: {
            layer,
            folders: folders.get(id)?.folders.length ?? 0,
            open: open === id,
            glow: layerGlow(id),
            trail: trail?.get(id),
          },
          draggable: false,
          selectable: false,
          connectable: false,
          focusable: false,
          ariaRole: 'group',
          ariaLabel: t('ui.map.box', { layer: t(`ui.layer.${id}`), count: num(layer.files) }),
          domAttributes: { 'aria-roledescription': t('ui.map.boxRole') },
          ...(size ? { measured: size } : {}),
        };
      }),
    [byId, folders, open, layerGlow, trail, positions, sizes, t, num],
  );

  const edges = useMemo<ArrowEdge[]>(
    () =>
      view.flows
        .filter((f) => f.from !== f.to)
        .map((f) => {
          const route = flowRoute(f.from, f.to);
          return {
            id: `${f.from}>${f.to}`,
            source: f.from,
            target: f.to,
            sourceHandle: `out-${route.source}`,
            targetHandle: `in-${route.target}`,
            type: 'arrow',
            data: { label: num(f.imports), live: layerGlow(f.from) !== undefined || layerGlow(f.to) !== undefined },
            focusable: false,
            selectable: false,
            ariaRole: 'img',
            ariaLabel: t('ui.map.flow', {
              from: t(`ui.layer.${f.from}`),
              to: t(`ui.layer.${f.to}`),
              count: num(f.imports),
            }),
            domAttributes: { 'aria-roledescription': t('ui.map.edgeRole') },
          };
        }),
    [view.flows, layerGlow, t, num],
  );

  const onNodesChange = useCallback((changes: NodeChangeset<BoxNode>) => {
    setSizes((old) => {
      let next = old;
      for (const c of changes.getByType('dimensions')) {
        if (!c.dimensions) continue;
        const id = c.id as LayerId;
        const was = next[id];
        if (was && was.width === c.dimensions.width && was.height === c.dimensions.height) continue;
        next = { ...next, [id]: { width: c.dimensions.width, height: c.dimensions.height } };
      }
      return next;
    });
  }, []);

  const centreOn = useCallback(
    (id: LayerId, onlyIfHidden: boolean) => {
      const el = wrap.current;
      if (!el) return;
      const p = positions[id];
      const w = sizes[id]?.width ?? BOX_WIDTH;
      const h = sizes[id]?.height ?? BOX_HEIGHT;
      const vp = rf.getViewport();
      if (onlyIfHidden) {
        const left = p.x * vp.zoom + vp.x;
        const top = p.y * vp.zoom + vp.y;
        const inside =
          left >= 0 && top >= 0 && left + w * vp.zoom <= el.clientWidth && top + h * vp.zoom <= el.clientHeight;
        if (inside) return;
      }
      moved.current = true;
      void rf.setCenter(p.x + w / 2, p.y + h / 2, { zoom: vp.zoom, duration: reducedMotion() ? 0 : 300 });
    },
    [positions, sizes, rf, wrap, moved],
  );

  useEffect(() => {
    handle.current = { centre: (id) => centreOn(id, false) };
    return () => {
      handle.current = undefined;
    };
  }, [handle, centreOn]);

  const actions = useMemo<BoxActions>(
    () => ({ toggle: onToggle, focused: (id) => centreOn(id, true) }),
    [onToggle, centreOn],
  );
  const help = t('ui.map.drawingHelp');
  const labels = useDrawingLabels(help);

  const zoom = (how: 'in' | 'out' | 'fit') => {
    if (how === 'fit') {
      moved.current = false;
      fit();
    } else {
      moved.current = true;
      void (how === 'in' ? rf.zoomIn({ duration: 0 }) : rf.zoomOut({ duration: 0 }));
    }
    onHandMove();
  };

  return (
    <div className="flex flex-col gap-2">
      <p className="text-[12px] text-muted" id="layers-help">
        {help}
      </p>
      <div
        ref={wrap}
        className="map-board relative w-full overflow-hidden"
        style={{ height: 'clamp(380px, 66vh, 720px)' }}
        data-testid="layer-grid"
      >
        <Actions.Provider value={actions}>
          <ReactFlow<BoxNode, ArrowEdge>
            id="layers"
            aria-label={t('ui.map.drawing')}
            nodes={nodes}
            edges={edges}
            nodeTypes={NODE_TYPES}
            edgeTypes={EDGE_TYPES}
            onNodesChange={onNodesChange}
            onMoveStart={(event) => {
              if (event) {
                moved.current = true;
                onHandMove();
              }
            }}
            minZoom={MIN_ZOOM}
            maxZoom={MAX_ZOOM}
            nodesDraggable={false}
            nodesConnectable={false}
            nodesFocusable={false}
            edgesFocusable={false}
            elementsSelectable={false}
            zoomOnScroll={false}
            panOnScroll={false}
            preventScrolling={false}
            zoomOnPinch
            zoomOnDoubleClick={false}
            deleteKeyCode={null}
            selectionKeyCode={null}
            multiSelectionKeyCode={null}
            zoomActivationKeyCode={null}
            panActivationKeyCode={null}
            disableKeyboardA11y
            ariaLabelConfig={labels}
            proOptions={{ hideAttribution: true }}
          />
        </Actions.Provider>
      </div>
      <ZoomButtons prefix="map" onZoom={zoom} />
    </div>
  );
}

/** The drawing of the architecture lens; `handle` lets "follow the agent" centre a box. */
export function LayerDrawing(props: LayerDrawingProps) {
  return (
    <ReactFlowProvider>
      <LayerFlow {...props} />
    </ReactFlowProvider>
  );
}

/** A layer's glow from the live heat: its items' and its commands'. */
export function layerGlowOf(
  heat: { layers: ReadonlyArray<{ layer: LayerId; read?: number; write?: number; run?: number }> } | undefined,
) {
  const byLayer = new Map(heat?.layers.map((l) => [l.layer, l]));
  return (id: LayerId): Glow | undefined => glowOf(byLayer.get(id));
}
