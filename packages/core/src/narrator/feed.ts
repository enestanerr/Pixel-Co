// The feed and the "now" card (docs/08 §5): narrated lines grouped by turn, repeated lines
// merged and counted, each tool start completed by its finish. Built from stored events, so
// the same events always give the same feed.
import {
  type FeedLine,
  type FeedTurn,
  type NowAgent,
  type NowCard,
  SUBAGENT_TREE_LEVELS,
  type Tone,
} from '../api/feed.ts';
import type { SeyirEvent } from '../events/schema.ts';
import type { MessageKey } from '../i18n/index.ts';
import { orderEvents } from '../session/reduce.ts';
import type { SessionSummary, SubagentNode } from '../session/schema.ts';
import { failureLine, type Line, messageKey, type NarrateOptions, narrate, sentence } from './narrate.ts';

interface Draft {
  line: FeedLine;
  kind: 'tool' | 'event';
  sentence: string;
  details: string[];
}

const MAX_DETAILS = 3;
const FILE_KEY = /^narrator\.(?:(?:read|edit|create)\.|fs\.changed$)/;

/**
 * The count after a merged line: "(12 dosya)" when each call touched another file, "(2 dosya,
 * 5 kez)" when some file came back, "(3 kez)" when the calls name no file.
 */
function counted(d: Draft, lang: NarrateOptions['lang']): string {
  const { line } = d;
  const files = d.details.length;
  if (!FILE_KEY.test(line.key) || files === 0) {
    return sentence('narrator.count.times', lang, { text: d.sentence, n: line.count });
  }
  if (files === line.count) return sentence('narrator.count.files', lang, { text: d.sentence, n: files });
  const key = files === 1 ? 'narrator.count.filesTimes.one' : 'narrator.count.filesTimes';
  return sentence(key, lang, { text: d.sentence, files, n: line.count });
}

function render(d: Draft, opts: NarrateOptions): void {
  const { line } = d;
  const base = line.count > 1 ? counted(d, opts.lang) : d.sentence;
  const shown = d.details.slice(0, MAX_DETAILS).join(', ') + (d.details.length > MAX_DETAILS ? '…' : '');
  line.text = opts.voice === 'expert' && shown.length > 0 ? `${base} · ${shown}` : base;
  if (shown.length > 0) line.detail = shown;
  else delete line.detail;
}

function draftOf(e: SeyirEvent, l: Line, kind: Draft['kind'], opts: NarrateOptions): Draft {
  const d: Draft = {
    kind,
    sentence: l.sentence,
    details: l.detail === undefined ? [] : [l.detail],
    line: {
      id: e.id,
      key: l.key,
      text: l.text,
      tone: l.tone,
      at: e.ts,
      lastAt: e.ts,
      count: 1,
      open: kind === 'tool' ? 1 : 0,
      failed: 0,
      ...(e.agentId === undefined ? {} : { agentId: e.agentId }),
    },
  };
  render(d, opts);
  return d;
}

/** Narrated lines of a session, grouped by turn, oldest first. */
/**
 * Lines the "changes only" filter keeps (docs/17 §2): ones that change the project's files, its
 * libraries, the programs on the computer, the database or the saved history, and every risky
 * one. Reading, searching, building, testing and looking at the history are left out.
 */
const CHANGE_KEY =
  /^narrator\.(?:edit|create)\.|^narrator\.fs\.changed$|^narrator\.cmd\.(?:delete|delete-recursive|files-(?:move|create|write|perm)|format|install|install-app|db-(?:migrate|prepare|reset|drop)|git-(?:stage|commit|push|force-push|pull|merge|stash|branch|reset-hard))(?:\.|$)/;

export function isChangeLine(line: Pick<FeedLine, 'key' | 'tone'>): boolean {
  return line.tone === 'risk' || CHANGE_KEY.test(line.key);
}

export function buildFeed(events: readonly SeyirEvent[], opts: NarrateOptions): FeedTurn[] {
  const turns: FeedTurn[] = [];
  let turn: FeedTurn | undefined;
  /** The last line of each actor ('' for the main agent) in the current turn. */
  const last = new Map<string, Draft>();
  const byTool = new Map<string, Draft>();
  /** Step titles as the session's plan reports gave them, newest report last. */
  const titles = new Map<string, string>();
  const stepOpts: NarrateOptions = {
    ...opts,
    stepTitle: (id) => titles.get(id) ?? opts.stepTitle?.(id),
  };

  const open = (e: SeyirEvent, prompt?: string): FeedTurn => {
    const t: FeedTurn = { id: e.id, at: e.ts, ...(prompt === undefined ? {} : { prompt }), lines: [] };
    turns.push(t);
    last.clear();
    return t;
  };
  const push = (d: Draft, actor: string) => {
    turn?.lines.push(d.line);
    last.set(actor, d);
  };

  for (const e of orderEvents(events)) {
    if (e.kind === 'prompt.submitted') {
      turn = open(e, e.preview);
      continue;
    }
    if (!turn) turn = open(e);
    const actor = e.agentId ?? '';
    const prev = last.get(actor);

    if (e.kind === 'tool.started') {
      const l = narrate(e, opts);
      if (!l) continue;
      if (prev && prev.kind === 'tool' && prev.line.key === l.key && prev.line.tone === l.tone) {
        // "Kodu okuyor (12 dosya)": one line, counted.
        prev.line.count += 1;
        prev.line.open += 1;
        prev.line.lastAt = e.ts;
        delete prev.line.endAt;
        if (l.detail !== undefined && !prev.details.includes(l.detail)) prev.details.push(l.detail);
        render(prev, opts);
        byTool.set(e.toolUseId, prev);
      } else {
        const d = draftOf(e, l, 'tool', opts);
        push(d, actor);
        byTool.set(e.toolUseId, d);
      }
      continue;
    }

    if (e.kind === 'tool.finished') {
      const started = byTool.get(e.toolUseId);
      if (started) {
        byTool.delete(e.toolUseId);
        started.line.open = Math.max(0, started.line.open - 1);
        if (!e.ok) started.line.failed += 1;
        if (e.testSummary) started.line.tests = e.testSummary;
        if (started.line.open === 0) started.line.endAt = Math.max(e.ts, started.line.lastAt);
      }
      const fail = failureLine(e, opts);
      if (fail) push(draftOf(e, fail, 'event', opts), actor);
      continue;
    }

    if (e.kind === 'plan.reported') for (const s of e.steps) titles.set(s.id, s.title);
    const l = narrate(e, e.kind === 'plan.step' ? stepOpts : opts);
    if (!l) continue;
    // The same signal twice in a row (a permission request and its notification) is one line; two
    // notes or two finished steps say different things and stay two.
    if (prev && prev.kind === 'event' && prev.line.key === l.key && prev.sentence === l.sentence) {
      // Files the watcher saw change one after another are one line, counted by file: "(3 dosya)".
      if (e.kind === 'file.changed') {
        prev.line.count += 1;
        prev.line.lastAt = e.ts;
        if (l.detail !== undefined && !prev.details.includes(l.detail)) prev.details.push(l.detail);
        render(prev, opts);
      }
      continue;
    }
    push(draftOf(e, l, 'event', opts), actor);
  }
  return turns;
}

export interface FeedPageOptions {
  /** Turns per page, newest last. */
  limit: number;
  /** Only turns before the turn with this id. */
  before?: string;
}

/** A page of turns ending just before `before` (or at the newest), oldest first. */
export function feedPage(turns: readonly FeedTurn[], opts: FeedPageOptions): { items: FeedTurn[]; next?: string } {
  const end = opts.before === undefined ? turns.length : turns.findIndex((t) => t.id === opts.before);
  if (end < 0) return { items: [] };
  const start = Math.max(0, end - opts.limit);
  const items = turns.slice(start, end);
  return { items, ...(start > 0 && items[0] ? { next: items[0].id } : {}) };
}

function openLine(turns: readonly FeedTurn[], agentId: string | undefined): FeedLine | undefined {
  for (let t = turns.length - 1; t >= 0; t--) {
    const lines = turns[t]?.lines ?? [];
    for (let i = lines.length - 1; i >= 0; i--) {
      const l = lines[i];
      if (l && l.open > 0 && l.agentId === agentId) return l;
    }
  }
  return undefined;
}

/**
 * The subagents at work as a tree (docs/07 §3), parents before their children, siblings by start.
 * A subagent whose parent finished hangs under the nearest ancestor still at work. Levels past
 * the drawn ones are only counted.
 */
export function subagentTree(s: SessionSummary): { nodes: Array<{ node: SubagentNode; depth: number }>; more: number } {
  const all = new Map(s.subagents.map((a) => [a.id, a]));
  const working = s.subagents.filter((a) => a.state === 'working');
  const atWork = new Set(working.map((a) => a.id));
  const children = new Map<string | undefined, SubagentNode[]>();
  for (const a of working) {
    let parent = a.parentId;
    const seen = new Set([a.id]);
    while (parent !== undefined && !atWork.has(parent) && !seen.has(parent)) {
      seen.add(parent);
      parent = all.get(parent)?.parentId;
    }
    const at = parent !== undefined && atWork.has(parent) ? parent : undefined;
    children.set(at, [...(children.get(at) ?? []), a]);
  }
  const nodes: Array<{ node: SubagentNode; depth: number }> = [];
  const visited = new Set<string>();
  let more = 0;
  const visit = (a: SubagentNode, depth: number): void => {
    if (visited.has(a.id)) return;
    visited.add(a.id);
    if (depth < SUBAGENT_TREE_LEVELS) nodes.push({ node: a, depth });
    else more++;
    for (const c of children.get(a.id) ?? []) visit(c, depth + 1);
  };
  for (const a of children.get(undefined) ?? []) visit(a, 0);
  // parents that point at each other reach no root; they start their own tree
  for (const a of working) visit(a, 0);
  return { nodes, more };
}

/** The "now" card (docs/08 §5): the newest unfinished step, or what the session is waiting for. */
export function nowCard(turns: readonly FeedTurn[], s: SessionSummary, now: number, opts: NarrateOptions): NowCard {
  const phase = s.phase;
  const tree = subagentTree(s);
  const common = {
    phase,
    phaseText: sentence(messageKey(`narrator.phase.${phase}`) ?? 'narrator.phase.idle', opts.lang),
    actor: sentence('narrator.actor.main', opts.lang),
    subagents: tree.nodes.map(({ node: a, depth }): NowAgent => {
      const l = openLine(turns, a.id);
      const key = l?.key ?? 'narrator.state.working';
      return {
        id: a.id,
        key,
        text: l?.text ?? sentence(key, opts.lang),
        actor:
          a.type === undefined
            ? sentence('narrator.actor.subagent', opts.lang)
            : sentence('narrator.actor.subagent.typed', opts.lang, { type: a.type }),
        since: l?.lastAt ?? a.startedAt,
        depth,
      };
    }),
    ...(tree.more > 0 ? { moreSubagents: tree.more } : {}),
  };
  const state = (key: MessageKey, tone: Tone, since: number, params?: Record<string, number>): NowCard => ({
    key,
    text: sentence(key, opts.lang, params),
    tone,
    since,
    ...common,
  });
  switch (s.state) {
    case 'ended':
      return state('narrator.state.ended', 'info', s.endedAt ?? s.lastEventAt);
    case 'waiting-permission':
      return state('narrator.state.waiting-permission', 'wait', s.waitingSince ?? s.lastEventAt);
    case 'waiting-user':
      return state('narrator.state.waiting-user', 'good', s.waitingSince ?? s.lastEventAt);
    case 'failed':
      return state('narrator.state.failed', 'bad', s.lastFailure?.ts ?? s.lastEventAt);
    case 'silent':
      return state('narrator.state.silent', 'info', s.lastEventAt, {
        minutes: Math.max(1, Math.floor((now - s.lastEventAt) / 60_000)),
      });
    case 'compacting':
      return state('narrator.state.compacting', 'info', s.lastEventAt);
    case 'working':
    case 'background': {
      const l = openLine(turns, undefined);
      if (l) {
        return {
          key: l.key,
          text: l.text,
          ...(l.detail === undefined ? {} : { detail: l.detail }),
          tone: l.tone,
          since: l.lastAt,
          ...common,
        };
      }
      return s.state === 'background'
        ? state('narrator.state.background', 'wait', s.lastEventAt)
        : state('narrator.state.working', 'work', s.lastEventAt);
    }
  }
}
