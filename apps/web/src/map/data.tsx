// The data lens (docs/10 §6.3, docs/17 §3): the tables in their final shape, and their foreign keys
// drawn as boxes and arrows. The page places the boxes in reading order (tables by name, then the
// tables the schema names but the map does not hold, drawn as dashed stubs) and routes the arrows;
// the drawing library only draws them. Row level security is said in words; a column some sources
// define and others lack is flagged as the model and the migration disagreeing.
import { type DataLens, formatList, type TableColumn, type TableRelation, type TableRow } from '@seyir/core';
import {
  type Node,
  type NodeChangeset,
  type NodeProps,
  ReactFlow,
  ReactFlowProvider,
  useNodesInitialized,
} from '@xyflow/react';
import { createContext, useCallback, useContext, useMemo, useState } from 'react';
import { useT } from '../i18n.ts';
import { useUi } from '../store.ts';
import { Card, Empty } from '../ui.tsx';
import { Chip, ItemButton, useItemName, useMap, useNum, Where } from './common.tsx';
import {
  type ArrowEdge,
  ArrowView,
  MAX_ZOOM,
  MIN_ZOOM,
  SideHandles,
  useDrawingLabels,
  useFitting,
  ZoomButtons,
} from './drawing.tsx';
import { LensEmpty, NotReadUnder } from './lenses.tsx';
import { drawingBounds, erLayout, gridPositions, gridRoute, stubId } from './model.ts';
import { type Column, LensTable } from './table.tsx';

/** A table box's width in the drawing. */
const ER_WIDTH = 208;
/** Columns a table box lists; the rest are counted. */
const ER_COLUMNS = 12;

type TableData = {
  name: string;
  /** The table's map id; absent for a stub. */
  id: string | undefined;
  columns: TableColumn[];
};
type TableNode = Node<TableData, 'table'>;

const Select = createContext<(id: string) => void>(() => undefined);

function TableView({ data }: NodeProps<TableNode>) {
  const t = useT();
  const num = useNum();
  const select = useContext(Select);
  const { item } = useMap();
  if (data.id === undefined) {
    return (
      <div
        className="flex flex-col gap-0.5 rounded-md border border-dashed border-line bg-panel px-3 py-2 text-muted"
        style={{ width: ER_WIDTH }}
        data-testid="er-stub"
        data-table={data.name}
      >
        <SideHandles />
        <span className="font-semibold [overflow-wrap:anywhere]">{data.name}</span>
        <span className="text-[12px]">{t('ui.data.stub')}</span>
      </div>
    );
  }
  const id = data.id;
  const shown = data.columns.slice(0, ER_COLUMNS);
  const more = data.columns.length - shown.length;
  return (
    <div className="flex rounded-md bg-panel" style={{ width: ER_WIDTH }} data-testid="er-table" data-table={data.name}>
      <SideHandles />
      <button
        type="button"
        onClick={() => select(id)}
        aria-current={item === id ? 'true' : undefined}
        className={`nopan nodrag pointer-events-auto flex w-full cursor-pointer flex-col items-start gap-0.5 rounded-md border bg-panel-2 px-3 py-2 text-left hover:border-ink ${
          item === id ? 'border-work ring-1 ring-work' : 'border-line'
        }`}
        data-testid="er-table-button"
      >
        <span className="font-semibold [overflow-wrap:anywhere]">{data.name}</span>
        <span className="flex w-full flex-col text-[12px]">
          {shown.map((c) => (
            <span key={c.name} className="[overflow-wrap:anywhere]">
              <span className={c.primaryKey ? 'font-semibold underline' : ''}>{c.name}</span>
              {c.primaryKey && <span className="sr-only"> ({t('ui.data.pk')})</span>}
              {c.type && <span className="font-mono text-muted"> {c.type}</span>}
              {c.references && <span className="text-muted"> → {c.references.table}</span>}
            </span>
          ))}
          {more > 0 && <span className="text-muted">{t('ui.map.moreItems', { count: num(more) })}</span>}
        </span>
      </button>
    </div>
  );
}

const NODE_TYPES = { table: TableView };
const EDGE_TYPES = { arrow: ArrowView };

function ErFlow({ view }: { view: DataLens }) {
  const t = useT();
  const { select } = useMap();
  const [sizes, setSizes] = useState<Record<string, { width: number; height: number }>>({});
  const layout = useMemo(() => erLayout(view.items, view.relations), [view.items, view.relations]);
  const columnsOf = useMemo(() => new Map(view.items.map((r) => [r.id, r.columns])), [view.items]);
  const nameOf = useMemo(() => new Map(view.items.map((r) => [r.id, r.name])), [view.items]);
  const positions = useMemo(() => {
    const heights: Record<string, number> = {};
    for (const [key, size] of Object.entries(sizes)) heights[key] = size.height;
    return gridPositions(
      layout.boxes.map((b) => b.key),
      (key) => layout.places.get(key) ?? { row: 0, col: 0 },
      heights,
      ER_WIDTH,
    );
  }, [layout, sizes]);
  const bounds = useMemo(
    () =>
      drawingBounds(
        layout.boxes.map((b) => ({
          ...(positions[b.key] ?? { x: 0, y: 0 }),
          width: sizes[b.key]?.width ?? ER_WIDTH,
          height: sizes[b.key]?.height ?? 80,
        })),
      ),
    [layout, positions, sizes],
  );
  const ready = useNodesInitialized();
  const { rf, wrap, moved, fit } = useFitting(bounds, ready);

  const nodes = useMemo<TableNode[]>(
    () =>
      layout.boxes.map((b) => {
        const size = sizes[b.key];
        return {
          id: b.key,
          type: 'table',
          position: positions[b.key] ?? { x: 0, y: 0 },
          data: { name: b.name, id: b.id, columns: b.id === undefined ? [] : (columnsOf.get(b.id) ?? []) },
          draggable: false,
          selectable: false,
          connectable: false,
          focusable: false,
          ariaRole: 'group',
          ariaLabel: b.id === undefined ? `${b.name}: ${t('ui.data.stub')}` : b.name,
          domAttributes: { 'aria-roledescription': t('ui.data.tableRole') },
          ...(size ? { measured: size } : {}),
        };
      }),
    [layout, positions, sizes, columnsOf, t],
  );

  const edges = useMemo<ArrowEdge[]>(() => {
    // One arrow per pair of tables; several keys between the same two are named together.
    const pairs = new Map<string, { from: string; to: string; relations: TableRelation[] }>();
    for (const r of view.relations) {
      const to = r.known ? r.to : stubId(r.to);
      if (!layout.places.has(r.from) || !layout.places.has(to)) continue;
      const key = `${r.from}>${to}`;
      const pair = pairs.get(key) ?? { from: r.from, to, relations: [] };
      pair.relations.push(r);
      pairs.set(key, pair);
    }
    return [...pairs.entries()].map(([key, pair]) => {
      const a = layout.places.get(pair.from) ?? { row: 0, col: 0 };
      const b = layout.places.get(pair.to) ?? { row: 0, col: 0 };
      const route = gridRoute(a, b, layout.grid.cols, layout.grid.rows, (row, col) =>
        layout.boxes.some((_, i) => {
          const p = layout.grid.place(i);
          return p.row === row && p.col === col;
        }),
      );
      const said = pair.relations.map((r) =>
        t('ui.data.relation', {
          from: nameOf.get(r.from) ?? r.from,
          column: r.column,
          to: r.known ? (nameOf.get(r.to) ?? r.to) : r.to,
        }),
      );
      return {
        id: key,
        source: pair.from,
        target: pair.to,
        sourceHandle: `out-${route.source}`,
        targetHandle: `in-${route.target}`,
        type: 'arrow',
        data: { label: pair.relations.map((r) => r.column).join(', ') },
        focusable: false,
        selectable: false,
        ariaRole: 'img',
        ariaLabel: said.join('; '),
        domAttributes: { 'aria-roledescription': t('ui.map.edgeRole') },
      };
    });
  }, [view.relations, layout, nameOf, t]);

  const onNodesChange = useCallback((changes: NodeChangeset<TableNode>) => {
    setSizes((old) => {
      let next = old;
      for (const c of changes.getByType('dimensions')) {
        if (!c.dimensions) continue;
        const was = next[c.id];
        if (was && was.width === c.dimensions.width && was.height === c.dimensions.height) continue;
        next = { ...next, [c.id]: { width: c.dimensions.width, height: c.dimensions.height } };
      }
      return next;
    });
  }, []);

  const help = t('ui.data.erHelp');
  const labels = useDrawingLabels(help);
  const zoom = (how: 'in' | 'out' | 'fit') => {
    if (how === 'fit') {
      moved.current = false;
      fit();
    } else {
      moved.current = true;
      void (how === 'in' ? rf.zoomIn({ duration: 0 }) : rf.zoomOut({ duration: 0 }));
    }
  };
  const height = Math.min(560, Math.max(280, bounds.height + 40));
  return (
    <div className="flex flex-col gap-2">
      <p className="text-[12px] text-muted">{help}</p>
      <div
        ref={wrap}
        className="relative w-full overflow-hidden rounded-md border border-line bg-bg"
        style={{ height }}
        data-testid="er-drawing"
      >
        <Select.Provider value={select}>
          <ReactFlow<TableNode, ArrowEdge>
            id="tables"
            aria-label={t('ui.data.er')}
            nodes={nodes}
            edges={edges}
            nodeTypes={NODE_TYPES}
            edgeTypes={EDGE_TYPES}
            onNodesChange={onNodesChange}
            onMoveStart={(event) => {
              if (event) moved.current = true;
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
        </Select.Provider>
      </div>
      <ZoomButtons prefix="er" onZoom={zoom} />
    </div>
  );
}

function TableDetails({ table }: { table: TableRow }) {
  const t = useT();
  const lang = useUi((s) => s.lang);
  return (
    <details className="text-[12px]">
      <summary className="cursor-pointer text-muted" data-testid="data-details">
        {t('ui.data.details')}
      </summary>
      <div className="mt-1 flex flex-col gap-1.5">
        <div>
          <h4 className="text-muted">{t('ui.data.columns')}</h4>
          <ul data-testid="data-column-list">
            {table.columns.map((c) => (
              <li key={c.name} className="[overflow-wrap:anywhere]" data-testid="data-column">
                <span className="font-mono font-medium">{c.name}</span>
                {c.type && <span className="font-mono text-muted"> {c.type}</span>}
                {c.primaryKey && <span> · {t('ui.data.pk')}</span>}
                {c.nullable && <span className="text-muted"> · {t('ui.data.nullable')}</span>}
                {c.references && (
                  <span className="text-muted">
                    {' · '}
                    {t('ui.data.refers', {
                      target: c.references.column ? `${c.references.table}.${c.references.column}` : c.references.table,
                    })}
                  </span>
                )}
              </li>
            ))}
          </ul>
        </div>
        {table.indexes.length > 0 && (
          <div>
            <h4 className="text-muted">{t('ui.data.indexes')}</h4>
            <ul>
              {table.indexes.map((ix) => (
                <li key={`${ix.name ?? ''}:${ix.columns.join(',')}`} className="font-mono [overflow-wrap:anywhere]">
                  {ix.name ?? '—'} ({ix.columns.join(', ')})
                  {ix.unique && <span className="font-sans"> · {t('ui.data.unique')}</span>}
                </li>
              ))}
            </ul>
          </div>
        )}
        {table.policies.length > 0 && (
          <ul data-testid="data-policies">
            {table.policies.map((p) => (
              <li key={`${p.path}:${p.line}:${p.name}`} className="[overflow-wrap:anywhere]">
                {t('ui.data.policy', { name: p.name, command: p.command })} ·{' '}
                {p.roles.length === 0 ? t('ui.data.allRoles') : t('ui.data.roles', { list: formatList(p.roles, lang) })}
                {(p.using ?? p.check) && <code className="block font-mono text-muted">{p.using ?? p.check}</code>}
              </li>
            ))}
          </ul>
        )}
        {table.mismatches.length > 0 && (
          <ul className="text-bad" data-testid="data-mismatch-list">
            {table.mismatches.map((m) => (
              <li key={m.column} className="[overflow-wrap:anywhere]">
                {t('ui.data.mismatchDetail', {
                  column: m.column,
                  in: formatList(m.in, lang),
                  missing: formatList(m.missingIn, lang),
                })}
              </li>
            ))}
          </ul>
        )}
        {table.definedIn.length > 0 && (
          <div>
            <h4 className="text-muted">{t('ui.data.definedIn')}</h4>
            <ul>
              {table.definedIn.map((d) => (
                <li key={`${d.path}:${d.line}`}>
                  <Where path={d.path} line={d.line} /> <span className="text-muted">({d.source})</span>
                </li>
              ))}
            </ul>
          </div>
        )}
        {table.models.length > 0 && (
          <p className="[overflow-wrap:anywhere]">
            <span className="text-muted">{t('ui.data.models')}: </span>
            <span className="font-mono">{table.models.join(', ')}</span>
          </p>
        )}
      </div>
    </details>
  );
}

export function Data({ view }: { view: DataLens }) {
  const t = useT();
  const num = useNum();
  const name = useItemName();
  const columns: Column<TableRow>[] = [
    {
      id: 'table',
      label: t('ui.data.table'),
      sort: (r) => r.name,
      cell: (r) => (
        <span className="flex flex-col items-start gap-1">
          <ItemButton id={r.id} testId="data-table">
            {name(r.name, 'table')}
          </ItemButton>
          <TableDetails table={r} />
        </span>
      ),
    },
    {
      id: 'columns',
      label: t('ui.data.columns'),
      align: 'right',
      sort: (r) => r.columns.length,
      testId: 'data-columns',
      cell: (r) => <span className="num">{num(r.columns.length)}</span>,
    },
    {
      id: 'rls',
      label: t('ui.data.rls'),
      sort: (r) => r.rls,
      testId: 'data-rls',
      cell: (r) => (
        <span className="flex flex-col">
          <span>{t(`ui.data.rls.${r.rls}`)}</span>
          {r.policies.length > 0 && (
            <span className="text-[12px] text-muted">{t('ui.data.policies', { count: num(r.policies.length) })}</span>
          )}
        </span>
      ),
    },
    {
      id: 'used',
      label: t('ui.data.usedBy'),
      sort: (r) => r.readBy.length + r.writtenBy.length,
      testId: 'data-used',
      cell: (r) => (
        <span className="num flex flex-col">
          <span>{t('ui.data.readBy', { count: num(r.readBy.length) })}</span>
          <span>{t('ui.data.writtenBy', { count: num(r.writtenBy.length) })}</span>
        </span>
      ),
    },
    {
      id: 'mismatch',
      label: t('ui.env.flags'),
      testId: 'data-flags',
      cell: (r) =>
        r.mismatches.length > 0 ? (
          <Chip tone="risk" testId="data-mismatch">
            {t('ui.data.mismatch', { columns: r.mismatches.map((m) => m.column).join(', ') })}
          </Chip>
        ) : (
          <span className="text-muted">—</span>
        ),
    },
    {
      id: 'provider',
      label: t('ui.data.provider'),
      expert: true,
      sort: (r) => r.provider,
      cell: (r) => r.provider ?? <span className="text-muted">—</span>,
    },
    {
      id: 'file',
      label: t('ui.api.file'),
      expert: true,
      sort: (r) => r.file,
      cell: (r) =>
        r.file === undefined ? <span className="text-muted">—</span> : <Where path={r.file} line={r.line} />,
    },
  ];
  return (
    <div className="flex flex-col gap-3" data-testid="lens-data-view">
      <Card
        title={t('ui.data.tables')}
        testId="data-tables"
        aside={
          <span className="text-[12px] text-muted" data-testid="data-count">
            {t('ui.data.count', { count: num(view.items.length) })}
          </span>
        }
      >
        <LensTable
          rows={view.items}
          columns={columns}
          rowKey={(r) => r.id}
          rowItem={(r) => r.id}
          text={(r) => `${r.name} ${r.columns.map((c) => c.name).join(' ')} ${r.models.join(' ')} ${r.provider ?? ''}`}
          caption={t('ui.data.tables')}
          prefix="data"
          empty={
            <LensEmpty notRead={view.notRead} prefix="data">
              {t('ui.data.none')}
            </LensEmpty>
          }
        />
        <NotReadUnder notRead={view.notRead} rows={view.items.length} prefix="data" />
      </Card>
      <Card title={t('ui.data.er')} testId="data-er">
        {view.relations.length === 0 ? (
          <Empty testId="data-er-none">{t('ui.data.erNone')}</Empty>
        ) : (
          <>
            <ReactFlowProvider>
              <ErFlow view={view} />
            </ReactFlowProvider>
            <ul className="mt-2 flex flex-col gap-0.5 text-[13px]" data-testid="data-relations">
              {view.relations.map((r) => (
                <li
                  key={`${r.from}.${r.column}>${r.to}`}
                  className="[overflow-wrap:anywhere]"
                  data-testid="data-relation"
                >
                  {t('ui.data.relation', {
                    from: view.items.find((x) => x.id === r.from)?.name ?? r.from,
                    column: r.column,
                    to: r.known ? (view.items.find((x) => x.id === r.to)?.name ?? r.to) : r.to,
                  })}
                  {r.toColumn && <span className="text-muted">.{r.toColumn}</span>}
                  {!r.known && <span className="text-muted"> ({t('ui.data.stub')})</span>}
                </li>
              ))}
            </ul>
          </>
        )}
      </Card>
    </div>
  );
}
