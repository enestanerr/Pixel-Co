// Engine data through TanStack Query (docs/17 §8). Reads go to the GET routes; the live stream
// (live.ts) writes into the same cache, so a screen shows the newest state without polling.
import {
  AgentList,
  AgentQuestion,
  AgentQuestionList,
  Alert,
  AlertList,
  DbFiles,
  DbRows,
  DbTables,
  EventPage,
  FeedPage,
  type FeedTurn,
  FileSlice,
  type FindingState,
  FindingsPage,
  FORECAST_EVERY_MS,
  ForecastAccuracy,
  Health,
  ImportResult,
  type Lang,
  type LayerId,
  type LensId,
  LensView,
  LimitsReport,
  MapHeat,
  MapImpact,
  MapSummary,
  NodeDetail,
  type NodeKind,
  NodePage,
  type NowCard,
  ProjectDetail,
  ProjectList,
  ProjectPlanReport,
  QueuedTask,
  type QueuedTaskBody,
  QueuedTaskList,
  type QueuedTaskSentBody,
  ScanAccepted,
  Scorecard,
  SessionDiff,
  SessionPace,
  SessionPage,
  SessionReport,
  SessionSummary,
  SessionTrail,
  Settings,
  type SettingsPatch,
  type SetupAgentKind,
  SetupApplied,
  SetupPlan,
  SetupStatus,
  TaskDraft,
  type Voice,
} from '@seyir/core';
import { keepPreviousData, QueryClient, useQuery } from '@tanstack/react-query';
import { anyBody, request } from './api.ts';
import { mergeQuestion, mergeTask, withoutQuestion } from './queue-model.ts';
import { useUi } from './store.ts';

export const queryClient = new QueryClient({
  defaultOptions: { queries: { staleTime: 10_000, retry: 1, refetchOnWindowFocus: false } },
});

export const keys = {
  projects: ['projects'] as const,
  project: (id: string) => ['project', id] as const,
  sessions: (projectId: string) => ['sessions', projectId] as const,
  session: (id: string) => ['session', id] as const,
  feed: (id: string, lang: Lang, voice: Voice) => ['feed', id, lang, voice] as const,
  summary: (id: string, lang: Lang, voice: Voice) => ['summary', id, lang, voice] as const,
  events: (id: string) => ['events', id] as const,
  limits: ['limits'] as const,
  agents: ['agents'] as const,
  setup: (lang: Lang) => ['setup', lang] as const,
  alerts: (projectId: string) => ['alerts', projectId] as const,
  plan: (projectId: string) => ['plan', projectId] as const,
  pace: (sessionId: string) => ['pace', sessionId] as const,
  accuracy: (projectId: string) => ['accuracy', projectId] as const,
  health: ['health'] as const,
  map: (projectId: string) => ['map', projectId] as const,
  lens: (projectId: string, lens: LensId) => ['lens', projectId, lens] as const,
  layerFiles: (projectId: string, layer: LayerId) => ['layerFiles', projectId, layer] as const,
  layerItems: (projectId: string, layer: LayerId, kind: NodeKind) => ['layerItems', projectId, layer, kind] as const,
  folderFiles: (projectId: string, layer: LayerId, folder: string) =>
    ['folderFiles', projectId, layer, folder] as const,
  node: (projectId: string, id: string) => ['node', projectId, id] as const,
  impact: (projectId: string, path: string) => ['impact', projectId, path] as const,
  search: (projectId: string, q: string) => ['search', projectId, q] as const,
  heat: (projectId: string) => ['heat', projectId] as const,
  trail: (projectId: string, sessionId: string) => ['trail', projectId, sessionId] as const,
  dbFiles: (projectId: string) => ['db-files', projectId] as const,
  dbTables: (projectId: string, path: string) => ['db-tables', projectId, path] as const,
  dbRows: (projectId: string, path: string, table: string, offset: number) =>
    ['db-rows', projectId, path, table, offset] as const,
  file: (projectId: string, path: string, from: number) => ['file', projectId, path, from] as const,
  diff: (projectId: string, sessionId: string) => ['diff', projectId, sessionId] as const,
  diffFile: (projectId: string, sessionId: string, path: string) => ['diffFile', projectId, sessionId, path] as const,
  findings: (projectId: string, state: FindingState | 'all') => ['findings', projectId, state] as const,
  scorecard: (projectId: string) => ['scorecard', projectId] as const,
  settings: ['settings'] as const,
  tasks: (projectId: string) => ['tasks', projectId] as const,
  questions: (projectId: string) => ['questions', projectId] as const,
};

const enc = encodeURIComponent;

export const useProjects = () =>
  useQuery({ queryKey: keys.projects, queryFn: () => request('/api/v1/projects', ProjectList) });

export const useProject = (id: string) =>
  useQuery({ queryKey: keys.project(id), queryFn: () => request(`/api/v1/projects/${enc(id)}`, ProjectDetail) });

/** The newest sessions of a project (100); older ones page in on the history screen. */
export const useSessions = (projectId: string) =>
  useQuery({
    queryKey: keys.sessions(projectId),
    queryFn: () => request(`/api/v1/projects/${enc(projectId)}/sessions`, SessionPage, { query: { limit: 100 } }),
  });

export const useSession = (id: string | undefined) =>
  useQuery({
    queryKey: keys.session(id ?? ''),
    queryFn: () => request(`/api/v1/sessions/${enc(id ?? '')}`, SessionSummary),
    enabled: id !== undefined,
  });

/** A feed in the cache: turns oldest first, the id to page back from, and the "now" card. */
export interface FeedData {
  turns: FeedTurn[];
  next?: string;
  now?: NowCard;
}

const feedData = (p: FeedPage): FeedData => ({
  turns: p.items,
  ...(p.next === undefined ? {} : { next: p.next }),
  ...(p.now === undefined ? {} : { now: p.now }),
});

export function useFeed(id: string | undefined) {
  const { lang, voice } = useUi();
  return useQuery({
    queryKey: keys.feed(id ?? '', lang, voice),
    queryFn: async () =>
      feedData(await request(`/api/v1/sessions/${enc(id ?? '')}/feed`, FeedPage, { query: { lang, voice } })),
    enabled: id !== undefined,
  });
}

/** Pages back one step and puts the older turns before the ones shown. */
export async function loadOlderTurns(id: string, lang: Lang, voice: Voice): Promise<void> {
  const key = keys.feed(id, lang, voice);
  const current = queryClient.getQueryData<FeedData>(key);
  if (!current?.next) return;
  const page = await request(`/api/v1/sessions/${enc(id)}/feed`, FeedPage, {
    query: { lang, voice, before: current.next },
  });
  queryClient.setQueryData<FeedData>(key, (old) => {
    if (!old) return old;
    const known = new Set(old.turns.map((t) => t.id));
    const { next: _drop, ...rest } = old;
    return {
      ...rest,
      turns: [...page.items.filter((t) => !known.has(t.id)), ...old.turns],
      ...(page.next === undefined ? {} : { next: page.next }),
    };
  });
}

export function useSummary(id: string | undefined) {
  const lang = useUi((s) => s.lang);
  const voice = useUi((s) => s.voice);
  return useQuery({
    queryKey: keys.summary(id ?? '', lang, voice),
    queryFn: () => request(`/api/v1/sessions/${enc(id ?? '')}/summary`, SessionReport, { query: { lang, voice } }),
    enabled: id !== undefined,
  });
}

export const useEvents = (id: string | undefined, enabled: boolean) =>
  useQuery({
    queryKey: keys.events(id ?? ''),
    queryFn: () => request(`/api/v1/sessions/${enc(id ?? '')}/events`, EventPage, { query: { limit: 200 } }),
    enabled: enabled && id !== undefined,
  });

export const useLimits = () =>
  useQuery({ queryKey: keys.limits, queryFn: () => request('/api/v1/limits', LimitsReport) });

/**
 * Every agent the engine knows and what each gives (decision 0032 annex 12). It changes only with the
 * engine's version, so it is read once.
 */
export const useAgents = () =>
  useQuery({
    queryKey: keys.agents,
    queryFn: () => request('/api/v1/agents', AgentList),
    staleTime: Number.POSITIVE_INFINITY,
  });

export function useSetup() {
  const lang = useUi((s) => s.lang);
  return useQuery({
    queryKey: keys.setup(lang),
    queryFn: () => request('/api/v1/setup', SetupStatus, { query: { lang } }),
  });
}

export const importHistory = () => request('/api/v1/import', ImportResult, { method: 'POST', body: {} });

/** Open alerts of a project, most pressing first (the engine sorts them). */
export const useAlerts = (projectId: string | undefined) =>
  useQuery({
    queryKey: keys.alerts(projectId ?? ''),
    queryFn: () => request(`/api/v1/projects/${enc(projectId ?? '')}/alerts`, AlertList),
    enabled: projectId !== undefined,
  });

/** The project's plan, progress and forecast; the stream puts each change in (`plan.updated`). */
export const usePlan = (projectId: string) =>
  useQuery({
    queryKey: keys.plan(projectId),
    queryFn: () => request(`/api/v1/projects/${enc(projectId)}/plan`, ProjectPlanReport),
  });

/**
 * A session's pace and context forecast. The engine works them out when asked, and works them
 * out again at most every 30 s (docs/09 §1.5): an open session's are asked for as often.
 */
export const usePace = (sessionId: string, live: boolean) =>
  useQuery({
    queryKey: keys.pace(sessionId),
    queryFn: () => request(`/api/v1/sessions/${enc(sessionId)}/pace`, SessionPace),
    refetchInterval: live ? FORECAST_EVERY_MS : false,
  });

/** How well the forecasts held (docs/09 §9): the project's step times and the account's limits. */
export const useAccuracy = (projectId: string) =>
  useQuery({
    queryKey: keys.accuracy(projectId),
    queryFn: () => request(`/api/v1/projects/${enc(projectId)}/accuracy`, ForecastAccuracy),
  });

/** The map summary: layers, stacks, run commands and coverage; `scanning` while a scan runs. */
export const useMapSummary = (projectId: string) =>
  useQuery({
    queryKey: keys.map(projectId),
    queryFn: () => request(`/api/v1/projects/${enc(projectId)}/map`, MapSummary),
  });

/** One lens of the map; asked only once the project has a map (before that the engine answers 409). */
export const useLens = (projectId: string, lens: LensId) =>
  useQuery({
    queryKey: keys.lens(projectId, lens),
    queryFn: () => request(`/api/v1/projects/${enc(projectId)}/map/lens/${enc(lens)}`, LensView),
  });

/** How many files of a layer the open box lists; the rest are counted. */
export const LAYER_FILES_SHOWN = 200;

/** The files of one layer, in path order. */
export const useLayerFiles = (projectId: string, layer: LayerId) =>
  useQuery({
    queryKey: keys.layerFiles(projectId, layer),
    queryFn: () =>
      request(`/api/v1/projects/${enc(projectId)}/map/nodes`, NodePage, {
        query: { layer, kind: 'file', limit: LAYER_FILES_SHOWN },
      }),
  });

/** How many items of one kind an open box lists; the rest are counted. */
export const LAYER_ITEMS_SHOWN = 200;

/** The items of one kind in one layer (the endpoints of the API layer, the tables of the data layer). */
export const useLayerItems = (projectId: string, layer: LayerId, kind: NodeKind) =>
  useQuery({
    queryKey: keys.layerItems(projectId, layer, kind),
    queryFn: () =>
      request(`/api/v1/projects/${enc(projectId)}/map/nodes`, NodePage, {
        query: { layer, kind, limit: LAYER_ITEMS_SHOWN },
      }),
  });

/** How many files of one folder of a crowded layer are asked for at once. */
export const FOLDER_FILES_SHOWN = 500;

/**
 * Files of a crowded layer under one folder. The search matches a path anywhere, so the page keeps
 * the files that really start there; the root folder (`''`) takes the layer's files in path order.
 */
export const useFolderFiles = (projectId: string, layer: LayerId, folder: string) =>
  useQuery({
    queryKey: keys.folderFiles(projectId, layer, folder),
    queryFn: () =>
      request(`/api/v1/projects/${enc(projectId)}/map/nodes`, NodePage, {
        query: { layer, kind: 'file', limit: FOLDER_FILES_SHOWN, q: folder === '' ? undefined : `${folder}/` },
      }),
  });

/** One item with its edges and the items at their other ends; a gone item is a 404, asked once. */
export const useNodeDetail = (projectId: string, id: string | undefined) =>
  useQuery({
    queryKey: keys.node(projectId, id ?? ''),
    queryFn: () => request(`/api/v1/projects/${enc(projectId)}/map/nodes/${enc(id ?? '')}`, NodeDetail),
    enabled: id !== undefined,
    retry: false,
  });

/** What a change to a file reaches; the route takes files of the map only. */
export const useImpact = (projectId: string, path: string | undefined) =>
  useQuery({
    queryKey: keys.impact(projectId, path ?? ''),
    queryFn: () => request(`/api/v1/projects/${enc(projectId)}/map/impact`, MapImpact, { query: { path } }),
    enabled: path !== undefined,
    retry: false,
  });

/** Results the search box lists. */
export const SEARCH_SHOWN = 20;

/** Items whose title, path or id holds the text; the last answer stays while the next is asked. */
export const useSearch = (projectId: string, q: string) =>
  useQuery({
    queryKey: keys.search(projectId, q),
    queryFn: () =>
      request(`/api/v1/projects/${enc(projectId)}/map/nodes`, NodePage, { query: { q, limit: SEARCH_SHOWN } }),
    enabled: q !== '',
    placeholderData: keepPreviousData,
  });

/** Where the agent works now; the stream replaces it with every `heat` message. */
export const useHeat = (projectId: string, enabled: boolean) =>
  useQuery({
    queryKey: keys.heat(projectId),
    queryFn: () => request(`/api/v1/projects/${enc(projectId)}/map/heat`, MapHeat),
    enabled,
  });

/** How often the trail of a session that still runs is read again. */
export const TRAIL_EVERY_MS = 5000;

/** Where one session went on the map; a running session's trail is read again as it grows. */
export const useTrail = (projectId: string, sessionId: string | undefined, live: boolean) =>
  useQuery({
    queryKey: keys.trail(projectId, sessionId ?? ''),
    queryFn: () =>
      request(`/api/v1/projects/${enc(projectId)}/map/heat`, SessionTrail, { query: { session: sessionId } }),
    enabled: sessionId !== undefined,
    refetchInterval: live ? TRAIL_EVERY_MS : false,
    retry: false,
  });

/** How many lines the code viewer asks for at once. */
export const FILE_WINDOW = 400;

/** Lines `from` … `from + FILE_WINDOW - 1` of a file; a refusal is final, so it is asked once. */
export const useFileSlice = (projectId: string, path: string | undefined, from: number) =>
  useQuery({
    queryKey: keys.file(projectId, path ?? '', from),
    queryFn: () =>
      request(`/api/v1/projects/${enc(projectId)}/file`, FileSlice, {
        query: { path, from, to: from + FILE_WINDOW - 1 },
      }),
    enabled: path !== undefined,
    retry: false,
  });

/** What a session changed in the files it wrote: the disk now against the last commit. */
export const useSessionDiff = (projectId: string, sessionId: string | undefined) =>
  useQuery({
    queryKey: keys.diff(projectId, sessionId ?? ''),
    queryFn: () => request(`/api/v1/projects/${enc(projectId)}/diff`, SessionDiff, { query: { session: sessionId } }),
    enabled: sessionId !== undefined,
    staleTime: 0,
    retry: false,
  });

/** One file of a session's changes, with its hunks up to the file's own line limit. */
export const useDiffFile = (projectId: string, sessionId: string, path: string | undefined) =>
  useQuery({
    queryKey: keys.diffFile(projectId, sessionId, path ?? ''),
    queryFn: () =>
      request(`/api/v1/projects/${enc(projectId)}/diff`, SessionDiff, { query: { session: sessionId, path } }),
    enabled: path !== undefined,
    staleTime: 0,
    retry: false,
  });

/** Starts a scan; the summary is read again, and the stream reports how far it is. */
export async function scanProject(projectId: string): Promise<void> {
  await request(`/api/v1/projects/${enc(projectId)}/scan`, ScanAccepted, { method: 'POST', body: {} });
  await queryClient.invalidateQueries({ queryKey: keys.map(projectId) });
}

export const dismissAlert = (id: string) =>
  request(`/api/v1/alerts/${enc(id)}/dismiss`, Alert, { method: 'POST', body: {} });

const fetchHealth = () => request('/api/v1/health', Health);

/** Health, asked again every `every` ms; a function decides from the last reading (false: stop). */
export const useHealth = (every: number | ((h: Health | undefined) => number | false) = 30_000) =>
  useQuery({
    queryKey: keys.health,
    queryFn: fetchHealth,
    refetchInterval: typeof every === 'number' ? every : (q) => every(q.state.data),
  });

/** A fresh reading, not the cached one: the wizard's check measures from it. */
export const readHealth = () => queryClient.fetchQuery({ queryKey: keys.health, queryFn: fetchHealth, staleTime: 0 });

/**
 * What connecting at level 1, going up to level 2 (the MCP entry) or to level 3 (the plugin, with the
 * commands it runs) would write; nothing is written or run yet.
 */
export const planSetup = (
  lang: Lang,
  statusLine: boolean,
  level: 1 | 2 | 3 = 1,
  agent: SetupAgentKind = 'claude-code',
) =>
  request('/api/v1/setup/plan', SetupPlan, {
    method: 'POST',
    // The status line and level 3 are the first agent's alone (decision 0032 annex 11).
    body: agent === 'claude-code' ? { agent, level, statusLine } : { agent, level },
    query: { lang },
  });

/**
 * What adding the contract section to a project's instruction file (docs/12 §6), or taking it out,
 * would write; nothing is written yet. The engine knows the project's folder by its id.
 */
export const planContract = (projectId: string, kind: 'setup' | 'undo', lang: Lang) =>
  request(`/api/v1/projects/${enc(projectId)}/contract/${kind === 'setup' ? 'plan' : 'undo'}`, SetupPlan, {
    method: 'POST',
    body: {},
    query: { lang },
  });

/** What removing the connection would write; nothing is written yet. */
export const planUndo = (lang: Lang, agent: SetupAgentKind = 'claude-code') =>
  request('/api/v1/setup/undo', SetupPlan, { method: 'POST', body: { agent }, query: { lang } });

/** Writes a plan the person approved; its id is the confirmation code. */
export const applyPlan = (planId: string) =>
  request('/api/v1/setup/apply', SetupApplied, { method: 'POST', body: { planId } });

/**
 * A project's findings, most severe and least work first (the engine sorts them). The map reads the
 * open ones once per load and again on `map.changed` (live.ts), never on a timer; the health page
 * reads them all and splits them by state.
 */
export const useFindings = (projectId: string, state: FindingState | 'all', enabled = true) =>
  useQuery({
    queryKey: keys.findings(projectId, state),
    queryFn: () =>
      request(`/api/v1/projects/${enc(projectId)}/findings`, FindingsPage, {
        query: { state: state === 'all' ? undefined : state },
      }),
    staleTime: state === 'open' ? Number.POSITIVE_INFINITY : 10_000,
    enabled,
  });

/**
 * The scorecard (docs/11 §4); a project with no map yet is a 409, asked once. A page that only uses
 * it beside the map (the workshop's building) asks once the map is there, so it never sees the 409.
 */
export const useScorecard = (projectId: string, enabled = true) =>
  useQuery({
    queryKey: keys.scorecard(projectId),
    queryFn: () => request(`/api/v1/projects/${enc(projectId)}/scorecard`, Scorecard),
    retry: false,
    enabled,
  });

/** After a finding changed: every reading made from the project's findings is read again. */
export async function findingsChanged(projectId: string): Promise<void> {
  await Promise.all([
    queryClient.invalidateQueries({ queryKey: ['findings', projectId] }),
    queryClient.invalidateQueries({ queryKey: keys.lens(projectId, 'security') }),
    queryClient.invalidateQueries({ queryKey: keys.scorecard(projectId) }),
    queryClient.invalidateQueries({ queryKey: ['node', projectId] }),
  ]);
}

/** Closes a finding with the person's reason (decision 0025); a safeguard or a closed one is a 409. */
export async function dismissFinding(projectId: string, id: string, reason: string): Promise<void> {
  // A project-wide id (`KR-T2:project`) is the same in every project: the project says which.
  await request(`/api/v1/findings/${enc(id)}/dismiss`, anyBody, {
    method: 'POST',
    body: { reason },
    query: { project: projectId },
  });
  await findingsChanged(projectId);
}

/** Undoes the person's closing. */
export async function reopenFinding(projectId: string, id: string): Promise<void> {
  await request(`/api/v1/findings/${enc(id)}/reopen`, anyBody, {
    method: 'POST',
    body: {},
    query: { project: projectId },
  });
  await findingsChanged(projectId);
}

/** A task text from up to five findings, in the page's language; nothing is sent. */
export const draftTask = (projectId: string, ids: readonly string[], lang: Lang) =>
  request(`/api/v1/projects/${enc(projectId)}/tasks/draft`, TaskDraft, {
    method: 'POST',
    body: { ids, lang },
  });

/**
 * The task text a dialog shows, asked once when it opens and dropped when it closes. Asking for it
 * changes nothing in the engine.
 */
export const useTaskDraft = (projectId: string, ids: readonly string[], lang: Lang) =>
  useQuery({
    queryKey: ['taskDraft', projectId, lang, ...ids],
    queryFn: () => draftTask(projectId, ids, lang),
    staleTime: Number.POSITIVE_INFINITY,
    gcTime: 0,
    retry: false,
  });

/** The task text of these findings was copied or written to a prompt box. */
export async function markSent(projectId: string, ids: readonly string[]): Promise<void> {
  await request(`/api/v1/projects/${enc(projectId)}/findings/sent`, anyBody, { method: 'POST', body: { ids } });
  await queryClient.invalidateQueries({ queryKey: ['findings', projectId] });
}

/**
 * The project's task queue (docs/12 §5): the waiting tasks always, the others of the last 7 days,
 * newest first. The stream puts each change in (`task.updated`).
 */
export const useTasks = (projectId: string) =>
  useQuery({
    queryKey: keys.tasks(projectId),
    queryFn: () => request(`/api/v1/projects/${enc(projectId)}/tasks`, QueuedTaskList),
  });

function putTask(task: QueuedTask): void {
  queryClient.setQueryData<QueuedTaskList>(keys.tasks(task.projectId), (old) => (old ? mergeTask(old, task) : old));
}

/** Puts the person's own text, or a task drafted from findings, in the queue; nothing is sent. */
export async function queueTask(projectId: string, body: QueuedTaskBody): Promise<QueuedTask> {
  const task = await request(`/api/v1/projects/${enc(projectId)}/tasks`, QueuedTask, { method: 'POST', body });
  putTask(task);
  return task;
}

/** Takes a waiting task back; one that already left the queue is a 409. */
export async function cancelTask(id: string): Promise<void> {
  putTask(await request(`/api/v1/tasks/${enc(id)}/cancel`, QueuedTask, { method: 'POST', body: {} }));
}

/** The person sent a waiting task themselves; it is closed to every other route. */
export async function markTaskSent(id: string, via: QueuedTaskSentBody['via']): Promise<void> {
  putTask(await request(`/api/v1/tasks/${enc(id)}/sent`, QueuedTask, { method: 'POST', body: { via } }));
}

/**
 * The agent's waiting questions in a project, oldest first (`ask_user`). The stream adds new ones and
 * says when one is answered or runs out of time (`question`); such a card stays until it is closed.
 */
export const useQuestions = (projectId: string) =>
  useQuery({
    queryKey: keys.questions(projectId),
    queryFn: () => request(`/api/v1/projects/${enc(projectId)}/questions`, AgentQuestionList),
  });

/** The person's answer; a question that no longer waits is a 409, a forgotten one a 404. */
export async function answerQuestion(question: AgentQuestion, answer: string): Promise<void> {
  const done = await request(`/api/v1/questions/${enc(question.id)}/answer`, AgentQuestion, {
    method: 'POST',
    body: { answer },
  });
  queryClient.setQueryData<AgentQuestionList>(keys.questions(done.projectId), (old) =>
    old ? mergeQuestion(old, done) : old,
  );
}

/** Closes the card of a question that was answered or ran out of time. */
export function forgetQuestion(projectId: string, id: string): void {
  queryClient.setQueryData<AgentQuestionList>(keys.questions(projectId), (old) =>
    old ? withoutQuestion(old, id) : old,
  );
}

/** The outbound switches and other settings (docs/20 §6); all off at the start. */
export const useSettings = () =>
  useQuery({ queryKey: keys.settings, queryFn: () => request('/api/v1/settings', Settings) });

/** Changes a setting; the settings are read again afterwards, so the switch shows what the engine keeps. */
export async function patchSettings(patch: SettingsPatch): Promise<void> {
  await request('/api/v1/settings', anyBody, { method: 'PATCH', body: patch });
  await Promise.all([
    queryClient.invalidateQueries({ queryKey: keys.settings }),
    // The security lens says whether the advisory query looked.
    queryClient.invalidateQueries({ predicate: (q) => q.queryKey[0] === 'lens' && q.queryKey[2] === 'security' }),
  ]);
}

/** The project's SQLite files (decision 0044): asked when the database lens opens. */
export const useDbFiles = (projectId: string) =>
  useQuery({
    queryKey: keys.dbFiles(projectId),
    queryFn: () => request(`/api/v1/projects/${enc(projectId)}/db`, DbFiles),
    retry: false,
  });

/** A SQLite file's tables and views, with their columns and row counts. */
export const useDbTables = (projectId: string, path: string | undefined) =>
  useQuery({
    queryKey: keys.dbTables(projectId, path ?? ''),
    queryFn: () => request(`/api/v1/projects/${enc(projectId)}/db/sqlite/tables`, DbTables, { query: { path } }),
    enabled: path !== undefined,
    retry: false,
  });

/** Rows the database lens asks for at once. */
export const DB_PAGE = 50;

/** One page of a table's rows; the page shown stays while the next one comes. */
export const useDbRows = (projectId: string, path: string | undefined, table: string | undefined, offset: number) =>
  useQuery({
    queryKey: keys.dbRows(projectId, path ?? '', table ?? '', offset),
    queryFn: () =>
      request(`/api/v1/projects/${enc(projectId)}/db/sqlite/rows`, DbRows, {
        query: { path, table, offset: String(offset), limit: String(DB_PAGE) },
      }),
    enabled: path !== undefined && table !== undefined,
    placeholderData: keepPreviousData,
    retry: false,
  });
