// The live stream (docs/18 §5) feeding the query cache. The token is the first message; the
// subscription names the language and voice the feed lines should come in. After a drop the
// client reconnects with a growing wait and reads every screen again (nothing is replayed).
import {
  type AgentQuestionList,
  type AlertList,
  type Lang,
  LEVEL_ORDER,
  type MapSummary,
  type QueuedTaskList,
  STREAM_CLOSE,
  STREAM_PATH,
  StreamServerMessage,
  type Voice,
} from '@seyir/core';
import type { QueryKey } from '@tanstack/react-query';
import { useEffect, useRef } from 'react';
import { notifyAlert } from './alerts.tsx';
import { forgetToken, readToken } from './api.ts';
import { type FeedData, keys, queryClient } from './data.ts';
import { mergeQuestion, mergeTask } from './queue-model.ts';
import { useUi } from './store.ts';

/** Puts changed turns in place and new ones at the end; the card is replaced when one came. */
export function mergeFeed(old: FeedData, msg: Extract<StreamServerMessage, { type: 'feed.appended' }>): FeedData {
  const turns = [...old.turns];
  for (const turn of msg.turns) {
    const at = turns.findIndex((t) => t.id === turn.id);
    if (at >= 0) turns[at] = turn;
    else turns.push(turn);
  }
  return { ...old, turns, ...(msg.now ? { now: msg.now } : {}) };
}

const PROJECTS_EVERY_MS = 2000;
let lastProjectsRefresh = 0;
let projectsLater: ReturnType<typeof setTimeout> | undefined;

/**
 * Project cards (open sessions, last activity) follow at most every two seconds. A change inside
 * the two seconds is read when they end, not dropped: a session started in a second project
 * right after the first would otherwise never get its card.
 */
function refreshProjects(now: number): void {
  if (projectsLater !== undefined) return;
  const wait = lastProjectsRefresh + PROJECTS_EVERY_MS - now;
  if (wait <= 0) {
    lastProjectsRefresh = now;
    refresh(keys.projects);
    return;
  }
  projectsLater = setTimeout(() => {
    projectsLater = undefined;
    lastProjectsRefresh = Date.now();
    refresh(keys.projects);
  }, wait);
}

/**
 * Asks again for a reading that was on its way when a change came: it was asked for before the
 * change and would put the old state on screen when it lands (a project page opened as an alert
 * was raised showed the list without it). A refetch does not cancel a first reading, it waits
 * for it, so the reading is cancelled here first.
 */
function reread(key: QueryKey): void {
  void queryClient
    .cancelQueries({ queryKey: key, exact: true })
    .finally(() => queryClient.invalidateQueries({ queryKey: key, exact: true, refetchType: 'all' }));
}

const reading = (key: QueryKey) => queryClient.getQueryState(key)?.fetchStatus === 'fetching';

/**
 * Reads a screen again after a change it cannot be patched with (a session it does not list
 * yet). A reading already on its way is asked again: invalidating would wait for it and keep the
 * old list (an open session missed by a project page opened as the session started).
 */
function refresh(key: QueryKey): void {
  if (reading(key)) reread(key);
  else void queryClient.invalidateQueries({ queryKey: key });
}

/** Puts a live change into a reading in the cache; a screen not read yet reads its own when opened. */
function intoCache<T>(key: QueryKey, change: (old: T) => T): void {
  if (reading(key)) {
    reread(key);
    return;
  }
  queryClient.setQueryData<T>(key, (old) => (old === undefined ? old : change(old)));
}

/** The readings that show findings: the lists, the scorecard, the lenses and an item's detail. */
const FINDINGS_READINGS = ['findings', 'scorecard', 'lens', 'node'] as const;

/**
 * The readings made from a project's map, by the first part of their key (see `keys` in data.ts).
 * The findings and the scorecard are worked out again after every scan, so they follow it too.
 */
const MAP_READINGS = [
  'findings',
  'scorecard',
  'lens',
  'layerFiles',
  'layerItems',
  'folderFiles',
  'node',
  'impact',
  'search',
  'file',
  'heat',
  'trail',
] as const;

/** Reads again every screen whose key starts with `prefix` (each lens, each open layer box). */
function refreshAll(prefix: QueryKey): void {
  for (const q of queryClient.getQueryCache().findAll({ queryKey: prefix })) refresh(q.queryKey);
}

/** The alert lists a change belongs in: its project's, or every list read for the account's (U-04). */
function alertLists(projectId: string, account: boolean | undefined): QueryKey[] {
  if (!account) return [keys.alerts(projectId)];
  return queryClient
    .getQueryCache()
    .findAll({ queryKey: ['alerts'] })
    .map((q) => q.queryKey);
}

export function applyMessage(msg: StreamServerMessage, lang: Lang, voice: Voice, now: number): void {
  switch (msg.type) {
    case 'subscribed':
      // Messages may have been missed while away: every screen is read again. A reading on its
      // way was asked for before them, so it is asked again rather than waited for.
      for (const q of queryClient.getQueryCache().findAll({ fetchStatus: 'fetching' })) reread(q.queryKey);
      void queryClient.invalidateQueries({ predicate: (q) => q.state.fetchStatus !== 'fetching' });
      return;
    case 'session.updated': {
      const s = msg.session;
      if (reading(keys.session(s.id))) reread(keys.session(s.id));
      else queryClient.setQueryData(keys.session(s.id), s);
      const list = queryClient.getQueryData<{ items: (typeof s)[] }>(keys.sessions(s.projectId));
      if (list?.items.some((x) => x.id === s.id)) {
        intoCache<{ items: (typeof s)[] }>(keys.sessions(s.projectId), (old) => ({
          ...old,
          items: old.items.map((x) => (x.id === s.id ? s : x)),
        }));
      } else {
        refresh(keys.sessions(s.projectId));
      }
      refreshProjects(now);
      return;
    }
    case 'feed.appended':
      intoCache<FeedData>(keys.feed(msg.sessionId, lang, voice), (old) => mergeFeed(old, msg));
      return;
    case 'limits.updated':
      if (reading(keys.limits)) reread(keys.limits);
      else queryClient.setQueryData(keys.limits, { windows: msg.windows });
      return;
    case 'plan.updated': {
      const key = keys.plan(msg.plan.projectId);
      if (reading(key)) reread(key);
      else queryClient.setQueryData(key, msg.plan);
      return;
    }
    case 'alert.raised': {
      const a = msg.alert;
      for (const key of alertLists(a.projectId, a.account)) {
        intoCache<AlertList>(key, (old) => ({
          items: [...old.items.filter((x) => x.id !== a.id), a].sort(
            (x, y) => LEVEL_ORDER[x.level] - LEVEL_ORDER[y.level] || y.raisedAt - x.raisedAt,
          ),
        }));
      }
      notifyAlert(a, msg.notify, lang);
      return;
    }
    case 'alert.cleared':
      for (const key of alertLists(msg.projectId, msg.account)) {
        intoCache<AlertList>(key, (old) => ({ items: old.items.filter((x) => x.id !== msg.id) }));
      }
      return;
    case 'scan.progress':
      intoCache<MapSummary>(keys.map(msg.projectId), (old) => ({ ...old, scanning: msg.progress }));
      return;
    case 'map.changed':
      // The diff names the items; the page shows layers and lenses, so it reads them again. A
      // truncated diff (too many ids) means the same here. Everything read from the map follows:
      // an open box, the selected item, a search, the file shown, the heat and the trail.
      refresh(keys.map(msg.projectId));
      for (const prefix of MAP_READINGS) refreshAll([prefix, msg.projectId]);
      return;
    case 'heat': {
      // The newest heat replaces the last; a first reading still on its way is older than it.
      const key = keys.heat(msg.heat.projectId);
      if (reading(key)) void queryClient.cancelQueries({ queryKey: key, exact: true });
      queryClient.setQueryData(key, msg.heat);
      return;
    }
    case 'scan.failed':
      refresh(keys.map(msg.projectId));
      return;
    case 'findings.changed':
      // The check runs a moment after the scan: its findings show in the lists, the scorecard, the
      // security lens and the items they mark.
      for (const prefix of FINDINGS_READINGS) refreshAll([prefix, msg.projectId]);
      return;
    case 'task.updated':
      // Queued, sent (by the agent or by the person in another tab), done or taken back: the task
      // takes its place in the queue the page holds.
      intoCache<QueuedTaskList>(keys.tasks(msg.task.projectId), (old) => mergeTask(old, msg.task));
      return;
    case 'question':
      // Asked, answered or run out of time: the workshop's card follows. A page that has not read
      // the questions yet reads them, the new one with them, when it opens.
      intoCache<AgentQuestionList>(keys.questions(msg.question.projectId), (old) => mergeQuestion(old, msg.question));
      return;
  }
}

const heard = new Set<(msg: StreamServerMessage) => void>();

/**
 * Hears every stream message once it is in the cache: for a page that acts on a change rather than
 * shows it (the preview reloads its frame when an interface file changes).
 */
export function onStreamMessage(listener: (msg: StreamServerMessage) => void): () => void {
  heard.add(listener);
  return () => {
    heard.delete(listener);
  };
}

function tell(msg: StreamServerMessage): void {
  for (const l of heard) {
    try {
      l(msg);
    } catch {
      // A listener's fault is its own.
    }
  }
}

/** A message from the engine, or undefined when it is not one this page knows. */
function parseMessage(data: unknown): StreamServerMessage | undefined {
  try {
    const parsed = StreamServerMessage.safeParse(JSON.parse(String(data)));
    return parsed.success ? parsed.data : undefined;
  } catch {
    return undefined;
  }
}

const WAITS = [1000, 2000, 5000, 10_000];

/** Keeps one stream open while the page has a token; re-subscribes when language or voice change. */
export function useLiveStream(enabled: boolean): void {
  const lang = useUi((s) => s.lang);
  const voice = useUi((s) => s.voice);
  const socket = useRef<WebSocket | undefined>(undefined);
  const prefs = useRef({ lang, voice });
  prefs.current = { lang, voice };

  useEffect(() => {
    if (!enabled) return;
    const ui = useUi.getState();
    let closed = false;
    let attempt = 0;
    let timer: ReturnType<typeof setTimeout> | undefined;

    const connect = () => {
      const token = readToken();
      if (!token || closed) return;
      ui.setStream('connecting');
      const ws = new WebSocket(`ws://${location.host}${STREAM_PATH}`);
      socket.current = ws;
      ws.onopen = () => {
        ws.send(JSON.stringify({ type: 'auth', token }));
        ws.send(JSON.stringify({ type: 'subscribe', ...prefs.current }));
      };
      ws.onmessage = (event) => {
        const msg = parseMessage(event.data);
        if (!msg) return;
        attempt = 0;
        const now = Date.now();
        useUi.getState().setStream('live');
        useUi.getState().touch(now);
        applyMessage(msg, prefs.current.lang, prefs.current.voice, now);
        tell(msg);
      };
      ws.onclose = (event) => {
        if (socket.current === ws) socket.current = undefined;
        if (closed) return;
        // The engine refused the token (a new run has a new one): sign in again from the command line.
        if (event.code === STREAM_CLOSE.auth) {
          forgetToken();
          return;
        }
        useUi.getState().setStream('lost');
        timer = setTimeout(connect, WAITS[Math.min(attempt, WAITS.length - 1)]);
        attempt += 1;
      };
    };
    connect();
    return () => {
      closed = true;
      if (timer) clearTimeout(timer);
      socket.current?.close(1000);
    };
  }, [enabled]);

  useEffect(() => {
    const ws = socket.current;
    if (ws && ws.readyState === WebSocket.OPEN) ws.send(JSON.stringify({ type: 'subscribe', lang, voice }));
  }, [lang, voice]);
}
