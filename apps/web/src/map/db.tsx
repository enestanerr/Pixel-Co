// The database lens's browser (decision 0043 §7, decision 0044): the project's SQLite files, read
// without changing them. The tables down the left with their row counts, the chosen table's rows on
// the right a page at a time under a header that stays in view, like a database program, but with no
// way to write. Every cell is the engine's typed value printed as plain text: an empty one says NULL,
// a blob its size, a column that may hold a secret is never shown, and a text the secret filter
// touched says so. A view shows its columns alone: it is the project's own query, and it is not run.
// A file's path is shown in the expert voice; the simple voice names the file alone.
import type { DbCell, DbColumn, DbTable } from '@seyir/core';
import { type ReactNode, useState } from 'react';
import { DB_PAGE, useDbFiles, useDbRows, useDbTables } from '../data.ts';
import { useT } from '../i18n.ts';
import { pathOf } from '../signs.tsx';
import { useUi } from '../store.ts';
import { Button, Card, Empty, ScrollBox } from '../ui.tsx';
import { Path, useMap, useNum } from './common.tsx';

/** A padlock, 8 × 8 cells: the lens reads and never writes. */
const LOCK = ['..####..', '.#....#.', '.#....#.', '########', '###..###', '###..###', '########', '........'];

function Lock() {
  return (
    <svg width={14} height={14} viewBox="0 0 8 8" shapeRendering="crispEdges" aria-hidden="true" focusable="false">
      <path d={pathOf(LOCK)} fill="currentColor" />
    </svg>
  );
}

const baseName = (p: string): string => p.slice(p.lastIndexOf('/') + 1);

function FileName({ path }: { path: string }) {
  const voice = useUi((s) => s.voice);
  return voice === 'expert' ? <Path text={path} /> : <span>{baseName(path)}</span>;
}

function Cell({ cell }: { cell: DbCell }) {
  const t = useT();
  const num = useNum();
  switch (cell.k) {
    case 'null':
      return <span className="db-null">{t('ui.db.null')}</span>;
    case 'hidden':
      return (
        <span className="db-null" title={t('ui.db.hiddenColumn')}>
          <span aria-hidden="true">••••</span>
          <span className="sr-only">{t('ui.db.hidden')}</span>
        </span>
      );
    case 'num':
      return <span className="num">{cell.v}</span>;
    case 'blob':
      return <span className="db-null">{t('ui.db.blob', { count: num(cell.bytes) })}</span>;
    case 'text':
      return (
        <span title={cell.redacted ? t('ui.db.redacted') : undefined}>
          {cell.v}
          {cell.cut && <span className="db-null"> … {t('ui.db.cut')}</span>}
        </span>
      );
  }
}

function ColumnHead({ column }: { column: DbColumn }) {
  const t = useT();
  return (
    <th scope="col" title={column.hidden ? t('ui.db.hiddenColumn') : undefined}>
      <span className="flex items-center gap-1.5">
        {column.pk && (
          <span className="db-key" title={t('ui.db.pk')}>
            <span aria-hidden="true">#</span>
            <span className="sr-only">{t('ui.db.pk')}</span>
          </span>
        )}
        <span>{column.name}</span>
        {column.hidden && <Lock />}
      </span>
      <span className="db-type">{column.type === '' ? '—' : column.type}</span>
    </th>
  );
}

function Rows({ path, table, info }: { path: string; table: string; info: DbTable | undefined }) {
  const t = useT();
  const num = useNum();
  const { projectId } = useMap();
  const [offset, setOffset] = useState(0);
  const rows = useDbRows(projectId, path, table, offset);
  const page = rows.data;
  if (rows.isError) return <p className="text-bad">{t('ui.error.load')}</p>;
  if (!page) return <p className="text-muted">{t('ui.loading')}</p>;
  const columns = page.columns.length > 0 ? page.columns : (info?.columns ?? []);
  const last = Math.min(page.offset + page.rows.length, page.total);
  return (
    <div className="flex min-w-0 flex-col gap-2">
      {page.rows.length === 0 ? (
        <Empty testId="db-no-rows">{t('ui.db.empty')}</Empty>
      ) : (
        <ScrollBox label={t('ui.db.grid', { table })} className="db-grid-wrap" testId="db-grid">
          <table className="db-grid">
            <thead>
              <tr>
                {columns.map((c, i) => (
                  // biome-ignore lint/suspicious/noArrayIndexKey: the filter can make two shown names alike; a column keeps its place
                  <ColumnHead key={`${i}:${c.name}`} column={c} />
                ))}
              </tr>
            </thead>
            <tbody>
              {page.rows.map((row, i) => (
                // biome-ignore lint/suspicious/noArrayIndexKey: rows of one page in the file's order
                <tr key={page.offset + i} data-testid="db-row">
                  {row.map((cell, j) => (
                    // biome-ignore lint/suspicious/noArrayIndexKey: cells in their column's place
                    <td key={j}>
                      <Cell cell={cell} />
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </ScrollBox>
      )}
      <div className="flex flex-wrap items-center gap-2 text-[13px]">
        <span className="num text-muted" data-testid="db-range">
          {t('ui.db.range', {
            from: num(page.rows.length === 0 ? 0 : page.offset + 1),
            to: num(last),
            total: num(page.total),
          })}
        </span>
        <Button
          kind="quiet"
          onClick={() => setOffset(Math.max(0, offset - DB_PAGE))}
          disabled={offset === 0}
          testId="db-prev"
        >
          {t('ui.db.prev')}
        </Button>
        <Button kind="quiet" onClick={() => setOffset(offset + DB_PAGE)} disabled={last >= page.total} testId="db-next">
          {t('ui.db.next')}
        </Button>
      </div>
    </div>
  );
}

/** A view: its columns only. A view is the project's own query, and the engine does not run it. */
function ViewInfo({ info }: { info: DbTable }) {
  const t = useT();
  return (
    <div className="flex min-w-0 flex-col gap-2">
      {info.columns.length > 0 && (
        <ScrollBox label={t('ui.db.grid', { table: info.name })} className="db-grid-wrap" testId="db-view-columns">
          <table className="db-grid">
            <thead>
              <tr>
                {info.columns.map((c, i) => (
                  // biome-ignore lint/suspicious/noArrayIndexKey: the filter can make two shown names alike; a column keeps its place
                  <ColumnHead key={`${i}:${c.name}`} column={c} />
                ))}
              </tr>
            </thead>
          </table>
        </ScrollBox>
      )}
      <Empty testId="db-view">{t('ui.db.viewNote')}</Empty>
    </div>
  );
}

function Tables({ path }: { path: string }) {
  const t = useT();
  const num = useNum();
  const { projectId } = useMap();
  const tables = useDbTables(projectId, path);
  const [picked, setPicked] = useState<string | undefined>(undefined);
  if (tables.isError) return <p className="text-bad">{t('ui.db.refused')}</p>;
  if (!tables.data) return <p className="text-muted">{t('ui.loading')}</p>;
  const list = tables.data.tables;
  if (list.length === 0) return <Empty testId="db-no-tables">{t('ui.db.noTables')}</Empty>;
  const chosen = list.find((x) => x.name === picked) ?? list.find((x) => x.kind === 'table') ?? list[0];
  return (
    <div className="db-body">
      <nav aria-label={t('ui.db.tables')}>
        <ul className="db-tables" data-testid="db-tables">
          {list.map((x) => (
            <li key={x.name}>
              <button
                type="button"
                onClick={() => setPicked(x.name)}
                aria-current={x.name === chosen?.name ? 'true' : undefined}
                className="db-table"
                data-testid="db-table"
                data-table={x.name}
              >
                <span className="min-w-0 flex-1 [overflow-wrap:anywhere]">{x.name}</span>
                {x.kind === 'view' ? (
                  <span className="text-[12px] text-muted">{t('ui.db.view')}</span>
                ) : (
                  x.rows !== undefined && <span className="num text-[12px] text-muted">{num(x.rows)}</span>
                )}
              </button>
            </li>
          ))}
        </ul>
      </nav>
      {chosen &&
        (chosen.kind === 'view' ? (
          <ViewInfo key={`${path}:${chosen.name}`} info={chosen} />
        ) : (
          <Rows key={`${path}:${chosen.name}`} path={path} table={chosen.name} info={chosen} />
        ))}
    </div>
  );
}

export function DbBrowser() {
  const t = useT();
  const { projectId } = useMap();
  const files = useDbFiles(projectId);
  const [picked, setPicked] = useState<string | undefined>(undefined);
  const list = files.data?.files ?? [];
  const chosen = list.find((f) => f.path === picked)?.path ?? list[0]?.path;
  const aside = (
    <span className="db-lock" data-testid="db-read-only">
      <Lock />
      {t('ui.db.readOnly')}
    </span>
  );
  let body: ReactNode;
  if (files.isError) body = <p className="text-bad">{t('ui.error.load')}</p>;
  else if (!files.data) body = <p className="text-muted">{t('ui.loading')}</p>;
  else if (list.length === 0) body = <Empty testId="db-none">{t('ui.db.none')}</Empty>;
  else
    body = (
      <div className="flex flex-col gap-3">
        {list.length > 1 && (
          <ul className="seg flex-wrap" data-testid="db-files" aria-label={t('ui.db.files')}>
            {list.map((f) => (
              <li key={f.path}>
                <button
                  type="button"
                  onClick={() => setPicked(f.path)}
                  aria-pressed={f.path === chosen}
                  className="seg-opt"
                  data-testid="db-file"
                >
                  <FileName path={f.path} />
                </button>
              </li>
            ))}
          </ul>
        )}
        {list.length === 1 && chosen && (
          <p className="text-[13px] text-muted" data-testid="db-file-name">
            <FileName path={chosen} />
          </p>
        )}
        {files.data.truncated && <p className="text-[12px] text-muted">{t('ui.db.truncated')}</p>}
        {chosen && <Tables key={chosen} path={chosen} />}
      </div>
    );
  return (
    <Card title={t('ui.db.title')} testId="db-lens" aside={aside}>
      <p className="mb-3 text-[13px] text-muted">{t('ui.db.sub')}</p>
      {body}
    </Card>
  );
}
