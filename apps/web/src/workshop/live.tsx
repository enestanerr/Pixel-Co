// The live strip beside the building (decision 0043): the last few steps as they happen, newest on
// top, each with the face of whoever took it (the same face as in the building) and the engine's own
// sentence. A new step slides in; the full story stays in the feed tab below.
import type { FeedLine, NowCard } from '@seyir/core';
import { formatDuration } from '@seyir/core';
import type { FeedData } from '../data.ts';
import { useT } from '../i18n.ts';
import { useNow } from '../shell.tsx';
import { useUi } from '../store.ts';
import { Card, ToneIcon } from '../ui.tsx';
import { AGENT, castOf } from './art.ts';
import { Portrait } from './guide.tsx';

/** Steps the strip shows. */
export const LIVE_LINES = 4;

/** The newest steps of the session, newest first: by when each last moved, across its turns. */
export function latestLines(feed: FeedData | undefined, n = LIVE_LINES): FeedLine[] {
  const lines = (feed?.turns ?? []).flatMap((turn) => turn.lines);
  return [...lines].sort((a, b) => b.lastAt - a.lastAt || b.at - a.at).slice(0, n);
}

/** Who took a step, in words, for screen readers: the face says it to the eye. */
function whoOf(line: FeedLine, now: NowCard | undefined, main: string, helper: string): string {
  if (line.agentId === undefined) return main;
  return now?.subagents.find((a) => a.id === line.agentId)?.actor ?? helper;
}

export function LiveStrip({ feed }: { feed: FeedData | undefined }) {
  const t = useT();
  const lang = useUi((s) => s.lang);
  const tick = useNow();
  const lines = latestLines(feed);
  return (
    <Card title={t('ui.live.title')} testId="live-strip">
      {lines.length === 0 ? (
        <p className="text-muted" data-testid="live-empty">
          {t('ui.live.empty')}
        </p>
      ) : (
        <ol className="flex flex-col gap-2" aria-live="polite" aria-relevant="additions">
          {lines.map((line) => {
            const age = Math.max(0, tick - line.lastAt);
            return (
              <li key={line.id} className="live-row" data-testid="live-line">
                <Portrait person={line.agentId === undefined ? AGENT : castOf(line.agentId)} />
                <p className="min-w-0 flex-1">
                  <span className="sr-only">{whoOf(line, feed?.now, t('ui.guide.main'), t('ui.live.helper'))}: </span>
                  <span className="flex items-start gap-1.5">
                    <ToneIcon tone={line.tone} className="mt-px" />
                    <span className="min-w-0 [overflow-wrap:anywhere]">{line.text}</span>
                  </span>
                  <span className="block text-[12px] text-muted">
                    {age < 5000 ? t('ui.time.justNow') : t('ui.time.ago', { d: formatDuration(age, lang) })}
                  </span>
                </p>
              </li>
            );
          })}
        </ol>
      )}
    </Card>
  );
}
