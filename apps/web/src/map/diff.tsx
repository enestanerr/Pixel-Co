// The diff viewer (docs/17 §3, A6.9): what a session's writes changed, the last commit against the
// disk now, read-only. Each file says why it is not shown, or that it is new, gone, of an unknown
// past, compared coarsely or cut at the line limit; a project without a commit to compare with
// says so once. Files written outside the project are only counted. Nothing here changes a file.
import type { DiffFile, DiffHunk, SessionDiff } from '@seyir/core';
import { type ReactNode, useState } from 'react';
import { useDiffFile, useSessionDiff } from '../data.ts';
import { useT } from '../i18n.ts';
import { useUi } from '../store.ts';
import { Button, ToneIcon } from '../ui.tsx';
import { Path, useNum } from './common.tsx';
import { Viewer } from './dialog.tsx';
import { diffNotes } from './model.ts';

/** The lines of a hunk with keys from their line numbers on each side. */
function hunkLines(h: DiffHunk): Array<{ key: string; op: DiffHunk['lines'][number]['op']; text: string }> {
  let oldLine = h.oldStart;
  let newLine = h.newStart;
  return h.lines.map((l) => {
    const key = l.op === '+' ? `a${newLine++}` : l.op === '-' ? `d${oldLine++}` : `c${oldLine++}:${newLine++}`;
    return { key, op: l.op, text: l.text };
  });
}

/** The hunks of one file, line by line; the checkpoint comparison shows its files with it too. */
export function Hunks({ hunks }: { hunks: readonly DiffHunk[] }) {
  const t = useT();
  const voice = useUi((s) => s.voice);
  if (hunks.length === 0) {
    return (
      <p className="text-[12px] text-muted" data-testid="diff-no-hunks">
        {t('ui.diff.noHunks')}
      </p>
    );
  }
  return (
    <div className="mt-1 flex flex-col gap-2" data-testid="diff-hunks">
      {hunks.map((h) => (
        <div key={`${h.oldStart}:${h.newStart}`} className="rounded-md border border-line" data-testid="diff-hunk">
          <p className="num border-b border-line bg-panel-2 px-2 text-[12px] text-muted">
            {t('ui.diff.hunk', { line: Math.max(1, h.newStart) })}
            {voice === 'expert' && ` · @@ -${h.oldStart},${h.oldLines} +${h.newStart},${h.newLines} @@`}
          </p>
          <ol className="code-text py-0.5">
            {hunkLines(h).map((l) => (
              <li
                key={l.key}
                className={`px-2 ${l.op === '+' ? 'bg-good-bg' : l.op === '-' ? 'bg-bad-bg' : ''}`}
                data-testid="diff-line"
                data-op={l.op === '+' ? 'add' : l.op === '-' ? 'remove' : 'same'}
              >
                <span className={l.op === '+' ? 'text-good' : l.op === '-' ? 'text-bad' : 'text-muted'}>{l.op}</span>
                {l.text}
              </li>
            ))}
          </ol>
        </div>
      ))}
    </div>
  );
}

/**
 * A file whose hunks were cut: asked for alone, up to its own line limit (the file's note already
 * says where the lines stop).
 */
function FileHunks({ projectId, sessionId, path }: { projectId: string; sessionId: string; path: string }) {
  const t = useT();
  const one = useDiffFile(projectId, sessionId, path);
  const file = one.data?.files.find((f) => f.path === path);
  if (one.isError) return <p className="text-bad">{t('ui.error.load')}</p>;
  if (!one.data) return <p className="text-muted">{t('ui.loading')}</p>;
  return <Hunks hunks={file?.hunks ?? []} />;
}

function FileEntry({ file, diff, projectId }: { file: DiffFile; diff: SessionDiff; projectId: string }) {
  const t = useT();
  const num = useNum();
  const [open, setOpen] = useState(false);
  const notes = diffNotes(file, diff.base);
  const comparable = diff.base === 'head' && !file.refused && file.before !== 'unknown';
  const showable = comparable && (file.hunks.length > 0 || file.truncated === true);
  return (
    <li
      className="flex flex-col gap-1 border-b border-line py-2 last:border-b-0"
      data-testid="diff-file"
      data-path={file.path}
    >
      <div className="flex flex-wrap items-baseline gap-x-3 gap-y-0.5">
        <span className="font-mono text-[13px] font-medium [overflow-wrap:anywhere]" data-testid="diff-file-path">
          <Path text={file.path} />
        </span>
        {comparable && (
          <span className="num text-[12px]" data-testid="diff-file-counts">
            <span aria-hidden="true">
              <span className="text-good">+{num(file.added)}</span>{' '}
              <span className="text-bad">−{num(file.removed)}</span>
            </span>
            <span className="sr-only">
              {t('ui.diff.linesSaid', { added: num(file.added), removed: num(file.removed) })}
            </span>
          </span>
        )}
        <span className="text-[12px] text-muted" data-testid="diff-file-writes">
          {t('ui.diff.writes', { count: num(file.writes) })}
        </span>
      </div>
      {notes.length > 0 && (
        <ul className="flex flex-col gap-0.5 text-[12px]">
          {notes.map((n) => (
            <li
              key={n.key}
              className={`flex items-start gap-1.5 ${n.tone === 'risk' ? 'text-bad' : n.tone === 'wait' ? 'text-wait' : 'text-muted'}`}
              data-testid="diff-note"
              data-note={n.key}
            >
              <ToneIcon tone={n.tone} className="mt-[2px]" />
              {t(n.key, n.params)}
            </li>
          ))}
        </ul>
      )}
      {showable && (
        <div>
          <button
            type="button"
            onClick={() => setOpen(!open)}
            aria-expanded={open}
            className="text-[12px] text-work underline underline-offset-2"
            data-testid="diff-toggle"
          >
            {open ? t('ui.diff.hide') : t('ui.diff.show')}
          </button>
          {open &&
            (file.truncated ? (
              <FileHunks projectId={projectId} sessionId={diff.sessionId} path={file.path} />
            ) : (
              <Hunks hunks={file.hunks} />
            ))}
        </div>
      )}
    </li>
  );
}

function Notice({ children, testId, tone = 'info' }: { children: ReactNode; testId: string; tone?: 'info' | 'wait' }) {
  return (
    <p
      className={`flex items-start gap-2 text-[13px] ${tone === 'wait' ? 'text-wait' : 'text-muted'}`}
      data-testid={testId}
    >
      <ToneIcon tone={tone} className="mt-[3px]" />
      <span>{children}</span>
    </p>
  );
}

export function DiffViewer({
  projectId,
  sessionId,
  sessionName,
  onClose,
}: {
  projectId: string;
  sessionId: string;
  sessionName: string;
  onClose: () => void;
}) {
  const t = useT();
  const num = useNum();
  const diff = useSessionDiff(projectId, sessionId);
  const d = diff.data;
  return (
    <Viewer
      title={t('ui.diff.title')}
      aside={
        <span className="text-[12px] text-muted [overflow-wrap:anywhere]">
          {t('ui.trail.session', { name: sessionName })}
        </span>
      }
      onClose={onClose}
      testId="diff-viewer"
    >
      <p className="mb-2 text-[12px] text-muted" data-testid="diff-readonly">
        {t('ui.diff.readOnly')}
      </p>
      {diff.isError ? (
        <p className="text-bad" data-testid="diff-error">
          {t('ui.error.load')}
        </p>
      ) : !d ? (
        <p className="text-muted">{t('ui.loading')}</p>
      ) : (
        <div className="flex flex-col gap-2">
          {d.base === 'none' && (
            <Notice testId="diff-nobase" tone="wait">
              {t('ui.diff.noBase')}
            </Notice>
          )}
          {d.more && <Notice testId="diff-more">{t('ui.diff.more')}</Notice>}
          {d.outside > 0 && <Notice testId="diff-outside">{t('ui.diff.outside', { count: num(d.outside) })}</Notice>}
          {d.files.length === 0 ? (
            <p className="text-muted" data-testid="diff-none">
              {t('ui.diff.none')}
            </p>
          ) : (
            <ul data-testid="diff-files">
              {d.files.map((f) => (
                <FileEntry key={f.path} file={f} diff={d} projectId={projectId} />
              ))}
            </ul>
          )}
        </div>
      )}
    </Viewer>
  );
}

/** "Oturumun değişiklikleri": a button that opens the diff viewer of one session. */
export function DiffButton({
  projectId,
  sessionId,
  sessionName,
  testId,
  label,
  kind = 'plain',
}: {
  projectId: string;
  sessionId: string;
  sessionName: string;
  testId: string;
  label?: string;
  kind?: 'plain' | 'quiet';
}) {
  const t = useT();
  const [open, setOpen] = useState(false);
  return (
    <>
      <Button onClick={() => setOpen(true)} testId={testId} kind={kind}>
        {label ?? t('ui.diff.open')}
      </Button>
      {open && (
        <DiffViewer
          projectId={projectId}
          sessionId={sessionId}
          sessionName={sessionName}
          onClose={() => setOpen(false)}
        />
      )}
    </>
  );
}
