// A lens list (docs/17 §3): a table whose columns the lens chooses, sorted by a header and filtered
// by what is typed. Technical columns are left out in the simple voice. The header stays in view
// while a long list scrolls inside its box; the box takes keyboard focus so the keys scroll it.
// The filter and the sort live in the address (docs/17 §8), so a reload and the back button keep
// them; a sort the address names but the table cannot use (no such column, not sortable, or hidden
// in this voice) is ignored. A row whose item has open risks carries the risk mark in its first cell.
import { type ReactNode, useId, useMemo } from 'react';
import { RiskMark } from '../findings.tsx';
import { useT } from '../i18n.ts';
import { FILTER_MAX, type TableId } from '../router.ts';
import { useUi } from '../store.ts';
import { ScrollBox } from '../ui.tsx';
import { HeatMark, useCollator, useMap, useNum } from './common.tsx';
import { filterRows, glowOf, type SortValue, sortRows } from './model.ts';

export interface Column<R> {
  id: string;
  label: string;
  cell: (row: R) => ReactNode;
  /** Sortable by this value. */
  sort?: (row: R) => SortValue;
  /** Shown in the expert voice only. */
  expert?: boolean;
  align?: 'left' | 'right';
  testId?: string;
}

export function LensTable<R>({
  rows,
  columns,
  rowKey,
  rowItem,
  text,
  caption,
  prefix,
  empty,
  maxHeight = 'max-h-[min(70vh,44rem)]',
}: {
  rows: readonly R[];
  columns: ReadonlyArray<Column<R>>;
  rowKey: (row: R) => string;
  /** The map item a row is, for its glow and the selection ring. */
  rowItem?: (row: R) => string | undefined;
  /** The text the filter looks in. */
  text: (row: R) => string;
  caption: string;
  /**
   * The table's key in the address, and its test ids: `<prefix>-filter`, `-shown`, `-scroll`,
   * `-row`, `-sort-<column>`, `-nomatch`.
   */
  prefix: TableId;
  empty: ReactNode;
  maxHeight?: string;
}) {
  const t = useT();
  const num = useNum();
  const voice = useUi((s) => s.voice);
  const compare = useCollator();
  const { item, heatOf, tableView, setTableView } = useMap();
  const filterId = useId();
  const view = tableView(prefix);
  const query = view.q ?? '';
  const shown = columns.filter((c) => voice === 'expert' || !c.expert);
  const asked = view.sort;
  const sorter = asked ? shown.find((c) => c.id === asked.column)?.sort : undefined;
  const sort = asked && sorter ? asked : undefined;
  const sortColumn = sort?.column;
  const sortDir = sort?.dir;
  const visible = useMemo(() => {
    const kept = filterRows(rows, text, query);
    return sortDir && sorter ? sortRows(kept, sorter, sortDir, compare) : kept;
  }, [rows, text, query, sortDir, sorter, compare]);

  if (rows.length === 0) return <>{empty}</>;
  const toggle = (column: string) =>
    setTableView(prefix, (v) => ({
      ...v,
      sort: sortColumn === column ? { column, dir: sortDir === 'asc' ? 'desc' : 'asc' } : { column, dir: 'asc' },
    }));
  return (
    <div className="flex flex-col gap-2">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
        <label htmlFor={filterId} className="text-[12px] text-muted">
          {t('ui.table.filter')}
        </label>
        <input
          id={filterId}
          type="search"
          value={query}
          maxLength={FILTER_MAX}
          onChange={(e) => {
            const q = e.target.value;
            setTableView(prefix, (v) => ({ ...v, q: q === '' ? undefined : q }));
          }}
          className="min-w-[10rem] flex-1 rounded-md border border-line bg-panel px-2 py-1 text-[13px] sm:max-w-xs"
          data-testid={`${prefix}-filter`}
        />
        <span className="num text-[12px] text-muted" data-testid={`${prefix}-shown`}>
          {t('ui.table.shown', { shown: num(visible.length), count: num(rows.length) })}
        </span>
      </div>
      <ScrollBox label={caption} className={`overflow-auto ${maxHeight}`} testId={`${prefix}-scroll`}>
        <table className="lens-table w-full border-collapse text-left text-[13px]">
          <caption className="sr-only">{caption}</caption>
          <thead className="text-[12px] text-muted">
            <tr className="border-b border-line">
              {shown.map((c) => {
                const dir = sort?.column === c.id ? sort.dir : undefined;
                return (
                  <th
                    key={c.id}
                    scope="col"
                    aria-sort={
                      dir === 'asc' ? 'ascending' : dir === 'desc' ? 'descending' : c.sort ? 'none' : undefined
                    }
                    className={`py-1.5 pr-3 font-medium ${c.align === 'right' ? 'text-right' : ''}`}
                  >
                    {c.sort ? (
                      <button
                        type="button"
                        onClick={() => toggle(c.id)}
                        className="inline-flex items-center gap-1 rounded hover:text-ink"
                        data-testid={`${prefix}-sort-${c.id}`}
                      >
                        {c.label}
                        <span aria-hidden="true" className="text-[10px]">
                          {dir === 'asc' ? '▲' : dir === 'desc' ? '▼' : '↕'}
                        </span>
                      </button>
                    ) : (
                      c.label
                    )}
                  </th>
                );
              })}
            </tr>
          </thead>
          <tbody>
            {visible.map((row) => {
              const id = rowItem?.(row);
              const glow = id === undefined ? undefined : glowOf(heatOf(id));
              const heat = glow ? (glow.touch === 'write' ? 'row-write' : 'row-read') : '';
              return (
                <tr
                  key={rowKey(row)}
                  className={`border-b border-line align-top last:border-b-0 ${id !== undefined && id === item ? 'bg-work-bg' : ''} ${heat}`}
                  data-testid={`${prefix}-row`}
                  data-item={id}
                >
                  {shown.map((c, i) => (
                    <td
                      key={c.id}
                      className={`py-1.5 pr-3 [overflow-wrap:anywhere] ${i === 0 ? 'pl-1.5' : ''} ${c.align === 'right' ? 'text-right' : ''}`}
                      data-testid={c.testId}
                    >
                      {c.cell(row)}
                      {i === 0 && glow && (
                        <span className="ml-1.5">
                          <HeatMark glow={glow} testId={`${prefix}-heat`} />
                        </span>
                      )}
                      {i === 0 && id !== undefined && <RiskMark id={id} className="ml-1.5" />}
                    </td>
                  ))}
                </tr>
              );
            })}
          </tbody>
        </table>
        {visible.length === 0 && (
          <p className="py-2 text-muted" data-testid={`${prefix}-nomatch`}>
            {t('ui.table.noMatch')}
          </p>
        )}
      </ScrollBox>
    </div>
  );
}
