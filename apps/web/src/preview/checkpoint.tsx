// What a checkpoint keeps besides its screenshots, and the files between two of them (docs/15 §4,
// decision 0031 items 8 and 18): the git record in plain words, the scorecard, the map and the usage
// of that moment, each missing part named; and between two points the files that differ, one file's
// lines, and what the person can give the agent or run to go back. Nothing here goes back by itself.
import {
  type CheckpointDiff,
  type CheckpointDiffFile,
  formatCount,
  formatList,
  formatUsd,
  type MessageKey,
  SCORE_CATEGORIES,
  type TimelineItem,
} from '@seyir/core';
import { type ReactNode, useState } from 'react';
import { agentName } from '../agents.ts';
import { catalogText } from '../findings-model.ts';
import { gitSentence, shortSha } from '../guard-model.ts';
import { useT } from '../i18n.ts';
import { Path, useNum } from '../map/common.tsx';
import { Hunks } from '../map/diff.tsx';
import { diffNotes } from '../map/model.ts';
import { useUi } from '../store.ts';
import { Button, ToneIcon } from '../ui.tsx';
import { useCheckpointDetail, useCheckpointDiff, useCheckpointFileDiff, useCheckpointSettled } from './data.ts';

const MISSING_KEYS = {
  git: 'ui.checkpoint.missing.git',
  scorecard: 'ui.checkpoint.missing.scorecard',
  map: 'ui.checkpoint.missing.map',
  usage: 'ui.checkpoint.missing.usage',
} as const;

function Part({ title, testId, children }: { title: string; testId: string; children: ReactNode }) {
  return (
    <div className="flex flex-col gap-1" data-testid={testId}>
      <p className="text-[12px] font-semibold text-muted">{title}</p>
      {children}
    </div>
  );
}

function Missing({ part }: { part: keyof typeof MISSING_KEYS }) {
  const t = useT();
  return (
    <p className="flex items-start gap-2 text-[13px] text-muted" data-testid={`checkpoint-missing-${part}`}>
      <ToneIcon tone="info" className="mt-[3px]" />
      <span>{t(MISSING_KEYS[part])}</span>
    </p>
  );
}

/** The usage line: tokens and the estimated cost; the count of sessions only in the expert voice. */
function usageKey(voice: 'simple' | 'expert', sessions: number): MessageKey {
  if (voice !== 'expert') return 'ui.checkpoint.usage.counts';
  return sessions === 1 ? 'ui.checkpoint.usage.countsExpert.one' : 'ui.checkpoint.usage.countsExpert';
}

/** The git record, the scores, the map and the usage a checkpoint kept; a part it lacks says so. */
export function CheckpointParts({ projectId, cid }: { projectId: string; cid: string }) {
  const t = useT();
  const lang = useUi((s) => s.lang);
  const voice = useUi((s) => s.voice);
  const num = useNum();
  const detail = useCheckpointDetail(projectId, cid);
  if (detail.isError) {
    return (
      <p className="text-[13px] text-bad" data-testid="checkpoint-parts-failed">
        {t('ui.checkpoint.failed')}
      </p>
    );
  }
  const d = detail.data;
  if (!d) return <p className="text-[13px] text-muted">{t('ui.loading')}</p>;
  const git = d.git;
  const kinds = Object.entries(d.map?.kinds ?? {}).filter(([, n]) => n > 0);
  return (
    <section className="flex flex-col gap-3 border-t border-line pt-2" data-testid="checkpoint-parts">
      <p className="text-[12px] font-semibold">{t('ui.checkpoint.parts')}</p>
      <Part title={t('ui.checkpoint.git')} testId="checkpoint-git">
        {git ? (
          <div className="flex flex-col gap-0.5 text-[13px]" data-kind={git.kind} data-testid="checkpoint-git-state">
            <p>{t(gitSentence(git))}</p>
            {git.untracked > 0 && (
              <p className="flex items-start gap-2 text-wait" data-testid="checkpoint-untracked">
                <ToneIcon tone="wait" className="mt-[3px]" />
                <span>
                  {git.untracked === 1
                    ? t('ui.checkpoint.git.untracked.one')
                    : t('ui.checkpoint.git.untracked', { count: num(git.untracked) })}
                </span>
              </p>
            )}
            {voice === 'expert' && (
              <p className="flex flex-col font-mono text-[12px] text-muted [overflow-wrap:anywhere]">
                {git.head && <span>{t('ui.checkpoint.git.commit', { sha: shortSha(git.head) })}</span>}
                {git.object && git.object !== git.head && (
                  <span>{t('ui.checkpoint.git.object', { sha: shortSha(git.object) })}</span>
                )}
                {git.ref && <span>{t('ui.checkpoint.git.ref', { ref: git.ref })}</span>}
              </p>
            )}
          </div>
        ) : (
          <Missing part="git" />
        )}
      </Part>
      <Part title={t('ui.checkpoint.scores')} testId="checkpoint-scores">
        {d.scorecard ? (
          <dl className="grid grid-cols-[repeat(auto-fill,minmax(9rem,1fr))] gap-x-3 gap-y-1 text-[13px]">
            {SCORE_CATEGORIES.map((c, i) => {
              const s = d.scorecard?.scores[i] ?? null;
              return (
                <div
                  key={c}
                  className="flex items-baseline justify-between gap-2"
                  data-testid="checkpoint-score"
                  data-cat={c}
                >
                  <dt>{catalogText(lang, `score.cat.${c}`, undefined, c)}</dt>
                  <dd className={s === null ? 'text-muted' : 'num font-medium'}>
                    {s === null ? t('ui.checkpoint.score.na') : num(s)}
                  </dd>
                </div>
              );
            })}
          </dl>
        ) : (
          <Missing part="scorecard" />
        )}
      </Part>
      <Part title={t('ui.checkpoint.map')} testId="checkpoint-map">
        {d.map ? (
          <div className="flex flex-col gap-0.5 text-[13px]">
            {/* Two numbers in the simple voice; the links are expert detail. */}
            <p data-testid="checkpoint-map-counts">
              {t(voice === 'expert' ? 'ui.checkpoint.map.countsExpert' : 'ui.checkpoint.map.counts', {
                files: num(d.map.files),
                items: num(d.map.items),
                edges: num(d.map.edges),
              })}
            </p>
            {voice === 'expert' && kinds.length > 0 && (
              <p className="text-[12px] text-muted [overflow-wrap:anywhere]">
                {t('ui.checkpoint.map.kinds', {
                  list: formatList(
                    kinds.map(([k, n]) => `${k} ${num(n)}`),
                    lang,
                  ),
                })}
              </p>
            )}
          </div>
        ) : (
          <Missing part="map" />
        )}
      </Part>
      <Part title={t('ui.checkpoint.usage')} testId="checkpoint-usage">
        {d.usage ? (
          <p className="text-[13px]" data-testid="checkpoint-usage-counts">
            {t(usageKey(voice, d.usage.sessions), {
              tokens: formatCount(d.usage.tokens, lang),
              cost: formatUsd(d.usage.costUsd, lang),
              sessions: num(d.usage.sessions),
            })}
          </p>
        ) : (
          <Missing part="usage" />
        )}
      </Part>
    </section>
  );
}

const STATUS_KEYS = {
  added: 'ui.checkpoint.status.added',
  modified: 'ui.checkpoint.status.modified',
  deleted: 'ui.checkpoint.status.deleted',
  renamed: 'ui.checkpoint.status.renamed',
} as const;

const STATUS_CLASS: Readonly<Record<CheckpointDiffFile['status'], string>> = {
  added: 'text-good',
  modified: 'text-work',
  deleted: 'text-bad',
  renamed: 'text-muted',
};

/** One file between the two points, line by line, as the map's diff viewer shows a session's file. */
function FileLines({ projectId, from, to, path }: { projectId: string; from: string; to: string; path: string }) {
  const t = useT();
  const num = useNum();
  const one = useCheckpointFileDiff(projectId, from, to, path);
  if (one.isError) {
    return (
      <p className="text-[12px] text-bad" data-testid="checkpoint-file-failed">
        {t('ui.checkpoint.files.failed')}
      </p>
    );
  }
  const file = one.data;
  if (!file) return <p className="text-[12px] text-muted">{t('ui.loading')}</p>;
  const notes = diffNotes(file, 'head');
  return (
    <div className="flex flex-col gap-1" data-testid="checkpoint-file-lines">
      {!file.refused && (
        <p className="num text-[12px]" data-testid="checkpoint-file-counts">
          <span aria-hidden="true">
            <span className="text-good">+{num(file.added)}</span> <span className="text-bad">−{num(file.removed)}</span>
          </span>
          <span className="sr-only">
            {t('ui.diff.linesSaid', { added: num(file.added), removed: num(file.removed) })}
          </span>
        </p>
      )}
      {notes.length > 0 && (
        <ul className="flex flex-col gap-0.5 text-[12px]">
          {notes.map((n) => (
            <li
              key={n.key}
              className={`flex items-start gap-1.5 ${n.tone === 'risk' ? 'text-bad' : n.tone === 'wait' ? 'text-wait' : 'text-muted'}`}
              data-testid="checkpoint-file-note"
              data-note={n.key}
            >
              <ToneIcon tone={n.tone} className="mt-[2px]" />
              {t(n.key, n.params)}
            </li>
          ))}
        </ul>
      )}
      {!file.refused && <Hunks hunks={file.hunks} />}
    </div>
  );
}

function FileRow({ projectId, diff, file }: { projectId: string; diff: CheckpointDiff; file: CheckpointDiffFile }) {
  const t = useT();
  const [open, setOpen] = useState(false);
  return (
    <li
      className="flex flex-col gap-1 border-b border-line py-2 last:border-b-0"
      data-testid="checkpoint-file"
      data-path={file.path}
      data-status={file.status}
    >
      <div className="flex flex-wrap items-baseline gap-x-3 gap-y-0.5">
        <span className="font-mono text-[13px] font-medium [overflow-wrap:anywhere]">
          <Path text={file.path} />
        </span>
        <span className={`text-[12px] ${STATUS_CLASS[file.status]}`} data-testid="checkpoint-file-status">
          {t(STATUS_KEYS[file.status], { from: file.from ?? '' })}
        </span>
      </div>
      <div>
        <button
          type="button"
          onClick={() => setOpen(!open)}
          aria-expanded={open}
          className="text-[12px] text-work underline underline-offset-2"
          data-testid="checkpoint-file-toggle"
        >
          {open ? t('ui.diff.hide') : t('ui.diff.show')}
        </button>
        {open && <FileLines projectId={projectId} from={diff.from} to={diff.to} path={file.path} />}
      </div>
    </li>
  );
}

/**
 * The ready request and the command to go back to the older point; the person runs them, or not. The
 * simple voice offers only the request to copy, said in one sentence; the request's text, the command
 * and what it writes over are expert detail.
 */
function Restore({ restore }: { restore: CheckpointDiff['restore'] }) {
  const t = useT();
  const voice = useUi((s) => s.voice);
  const [copied, setCopied] = useState<'prompt' | 'command' | 'failed'>();
  const copy = (text: string, what: 'prompt' | 'command') => {
    const clipboard = navigator.clipboard;
    if (!clipboard) {
      setCopied('failed');
      return;
    }
    clipboard.writeText(text).then(
      () => setCopied(what),
      () => setCopied('failed'),
    );
  };
  return (
    <section
      className="flex flex-col gap-2 rounded-md border border-line bg-panel-2 p-3"
      data-testid="checkpoint-restore"
    >
      <p className="font-medium">{t('ui.checkpoint.restore.title')}</p>
      {voice !== 'expert' ? (
        <>
          <p className="flex items-start gap-2 text-[13px]" data-testid="checkpoint-restore-simple">
            <ToneIcon tone="info" className="mt-[3px]" />
            <span>{t('ui.checkpoint.restore.simple')}</span>
          </p>
          <div>
            <Button onClick={() => copy(restore.prompt, 'prompt')} testId="checkpoint-copy-prompt">
              {t('ui.checkpoint.copyPrompt')}
            </Button>
          </div>
        </>
      ) : (
        <>
          <p className="flex items-start gap-2 text-[13px]" data-testid="checkpoint-restore-never">
            <ToneIcon tone="info" className="mt-[3px]" />
            <span>{t('ui.checkpoint.restore.never')}</span>
          </p>
          <div className="flex flex-col gap-1">
            <p className="text-[12px] font-semibold text-muted">{t('ui.checkpoint.restore.prompt')}</p>
            <pre
              className="rounded-md border border-line bg-panel p-2 text-[12px] whitespace-pre-wrap [overflow-wrap:anywhere] select-all"
              data-testid="checkpoint-restore-prompt"
            >
              {restore.prompt}
            </pre>
            <div>
              <Button onClick={() => copy(restore.prompt, 'prompt')} testId="checkpoint-copy-prompt">
                {t('ui.checkpoint.copyPrompt')}
              </Button>
            </div>
          </div>
          {restore.command ? (
            <div className="flex flex-col gap-1">
              <p className="text-[12px] font-semibold text-muted">{t('ui.checkpoint.restore.command')}</p>
              <code
                className="rounded-md border border-line bg-panel px-2 py-1 font-mono text-[12px] break-all select-all"
                data-testid="checkpoint-restore-command"
              >
                {restore.command}
              </code>
              {/* What the command writes over does not come back: said in the waiting colour, with its icon. */}
              <p className="flex items-start gap-2 text-[13px] text-wait" data-testid="checkpoint-restore-keeps">
                <ToneIcon tone="wait" className="mt-[3px]" />
                <span>{t('ui.checkpoint.restore.keeps')}</span>
              </p>
              <div>
                <Button onClick={() => copy(restore.command ?? '', 'command')} testId="checkpoint-copy-command">
                  {t('ui.checkpoint.copyCommand')}
                </Button>
              </div>
            </div>
          ) : (
            <p className="text-[13px] text-muted" data-testid="checkpoint-restore-no-command">
              {t('ui.checkpoint.restore.noCommand')}
            </p>
          )}
          <p className="text-[12px] text-muted">
            {t('ui.checkpoint.restore.rewind', { agent: agentName('claude-code') })}
          </p>
        </>
      )}
      <p className="text-[12px]" role="status" data-testid="checkpoint-copy-status" data-state={copied ?? 'idle'}>
        {(copied === 'prompt' || copied === 'command') && (
          <span className="text-good">{t('ui.checkpoint.copied')}</span>
        )}
        {copied === 'failed' && <span className="text-bad">{t('ui.checkpoint.copyFailed')}</span>}
      </p>
    </section>
  );
}

/** The files between two points, older first: the list, one file's lines, and the way back. */
export function CheckpointFiles({
  projectId,
  before,
  after,
}: {
  projectId: string;
  before: TimelineItem;
  after: TimelineItem;
}) {
  const t = useT();
  // Asked once both points' git references came (or will not): the route then says what one lacks.
  const olderSettled = useCheckpointSettled(projectId, before.checkpoint.id);
  const newerSettled = useCheckpointSettled(projectId, after.checkpoint.id);
  const diff = useCheckpointDiff(projectId, before.checkpoint.id, after.checkpoint.id, olderSettled && newerSettled);
  const d = diff.data;
  let body: ReactNode;
  if (diff.isError) {
    body = (
      <p className="text-[13px] text-bad" data-testid="checkpoint-files-failed">
        {t('ui.checkpoint.files.failed')}
      </p>
    );
  } else if (!d) {
    body = <p className="text-[13px] text-muted">{t('ui.loading')}</p>;
  } else {
    body = (
      <>
        {d.base === 'none' ? (
          <p className="flex items-start gap-2 text-[13px]" data-testid="checkpoint-files-nogit">
            <ToneIcon tone="wait" className="mt-[3px]" />
            <span>{t(`ui.checkpoint.files.noGit.${d.reason ?? 'no-git'}`)}</span>
          </p>
        ) : d.files.length === 0 ? (
          <p className="text-[13px] text-muted" data-testid="checkpoint-files-none">
            {t('ui.checkpoint.files.none')}
          </p>
        ) : (
          <ul className="flex flex-col" data-testid="checkpoint-file-list">
            {d.files.map((f) => (
              <FileRow key={f.path} projectId={projectId} diff={d} file={f} />
            ))}
          </ul>
        )}
        {d.truncated && (
          <p className="text-[12px] text-muted" data-testid="checkpoint-files-truncated">
            {t('ui.checkpoint.files.truncated', { max: d.files.length })}
          </p>
        )}
        <Restore restore={d.restore} />
      </>
    );
  }
  return (
    <section className="flex flex-col gap-2" data-testid="checkpoint-files" data-base={d?.base ?? 'loading'}>
      <p className="font-medium">{t('ui.checkpoint.files.title')}</p>
      <p className="text-[12px] text-muted [overflow-wrap:anywhere]">
        {t('ui.checkpoint.files.between', { before: before.checkpoint.label, after: after.checkpoint.label })}
      </p>
      {body}
    </section>
  );
}
