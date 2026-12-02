// The read-only code viewer (docs/17 §3): a window of a file's lines through the file route, the
// line of the item marked. The route filters secrets before a line leaves the engine; the viewer
// shows what it is given and nothing else, and says in words why a file is not shown. A file the
// map knows as sensitive is never asked for at all.
import { FILE_REFUSALS, type MessageKey } from '@seyir/core';
import { useEffect, useRef, useState } from 'react';
import { ApiError } from '../api.ts';
import { FILE_WINDOW, useFileSlice } from '../data.ts';
import { useT } from '../i18n.ts';
import { Button, ToneIcon } from '../ui.tsx';
import { useNum } from './common.tsx';
import { Viewer } from './dialog.tsx';

/** What the viewer opens: a file, the line to mark, and whether the map knows it as sensitive. */
export interface CodeTarget {
  path: string;
  line?: number | undefined;
  sensitive?: boolean | undefined;
}

/** How far above the marked line the window starts. */
const LEAD = 100;

/** Why the route did not serve a file, in words; anything else is a failed read. */
export function refusalKey(error: unknown): MessageKey {
  if (error instanceof ApiError) {
    if (error.status === 404) return 'ui.code.missing';
    const reason = FILE_REFUSALS.find((r) => r === error.detail);
    if ((error.code === 'outside-project' || error.code === 'file-hidden') && reason)
      return `ui.code.refused.${reason}`;
  }
  return 'ui.error.load';
}

function Lines({ projectId, path, line }: { projectId: string; path: string; line: number | undefined }) {
  const t = useT();
  const num = useNum();
  const [from, setFrom] = useState(() => Math.max(1, (line ?? 1) - LEAD));
  const slice = useFileSlice(projectId, path, from);
  const list = useRef<HTMLOListElement>(null);
  const data = slice.data;
  useEffect(() => {
    if (!data) return;
    list.current?.querySelector('[aria-current="true"]')?.scrollIntoView({ block: 'center' });
  }, [data]);

  if (slice.isError) {
    const key = refusalKey(slice.error);
    return (
      <p
        className="flex items-start gap-2 text-wait"
        role="status"
        data-testid={key === 'ui.code.missing' ? 'code-missing' : 'code-refused'}
      >
        <ToneIcon tone="wait" className="mt-[3px]" />
        {t(key)}
      </p>
    );
  }
  if (!data) return <p className="text-muted">{t('ui.loading')}</p>;
  if (data.totalLines === 0) {
    return (
      <p className="text-muted" data-testid="code-empty">
        {t('ui.code.empty')}
      </p>
    );
  }
  return (
    <div className="flex flex-col gap-2">
      <div className="flex flex-wrap items-center gap-2">
        <span className="num text-[12px] text-muted" data-testid="code-range">
          {t('ui.code.lines', { from: num(data.from), to: num(data.to), total: num(data.totalLines) })}
        </span>
        {data.from > 1 && (
          <Button kind="quiet" onClick={() => setFrom(Math.max(1, data.from - FILE_WINDOW))} testId="code-earlier">
            {t('ui.code.earlier')}
          </Button>
        )}
        {data.to < data.totalLines && (
          <Button kind="quiet" onClick={() => setFrom(data.to + 1)} testId="code-later">
            {t('ui.code.later')}
          </Button>
        )}
      </div>
      <ol ref={list} className="code-text rounded-md border border-line bg-panel-2 py-1" data-testid="code-lines">
        {data.lines.map((text, i) => {
          const n = data.from + i;
          const marked = n === line;
          return (
            <li
              key={n}
              className={`grid grid-cols-[auto_minmax(0,1fr)] gap-3 px-2 ${marked ? 'bg-work-bg' : ''}`}
              aria-current={marked ? 'true' : undefined}
              data-line={n}
              data-testid="code-line"
            >
              <span className="num select-none text-right text-muted">{n}</span>
              <span>{text}</span>
            </li>
          );
        })}
      </ol>
    </div>
  );
}

/** The viewer of one project's file; the map and the health page open it. */
export function CodeViewer({
  projectId,
  target,
  onClose,
}: {
  projectId: string;
  target: CodeTarget;
  onClose: () => void;
}) {
  const t = useT();
  return (
    <Viewer title={t('ui.code.title', { path: target.path })} onClose={onClose} testId="code-viewer">
      <p className="mb-2 text-[12px] text-muted" data-testid="code-readonly">
        {t('ui.code.readOnly')}
      </p>
      {target.sensitive ? (
        <p className="flex items-start gap-2 text-wait" role="status" data-testid="code-refused">
          <ToneIcon tone="wait" className="mt-[3px]" />
          {t('ui.code.refused.sensitive')}
        </p>
      ) : (
        <Lines projectId={projectId} path={target.path} line={target.line} />
      )}
    </Viewer>
  );
}
