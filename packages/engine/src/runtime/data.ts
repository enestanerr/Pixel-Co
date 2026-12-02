// Deleting and exporting what the engine recorded (docs/20 §5, docs/18, decision 0034).
// - Deleting runs only while the engine is stopped, as `doctor --rebuild` does: a running engine keeps
//   open sessions, maps and preview lanes in memory that would point at the deleted rows. It holds the
//   engine's lock meanwhile, so an engine started then is refused. Without a project it also removes
//   the screenshots, the preview's journey frames, the setup backups and the logs; with one, that
//   project's screenshots and journey frames. Settings, the token and the setup records stay, so
//   `setup --undo` still finds what it added to the agents' settings; the settings kept for a project
//   (the findings' and the preview's) and the import's record of which history files it read go with
//   the records, as they name the project and its folders (security finding G4 at the A13 gate). The
//   store's copies from before an upgrade go with any delete: they hold every project's records.
// - Exporting only reads; the engine's route and the command line make the same file.
import fs from 'node:fs';
import path from 'node:path';
import { brand, type Clock, type SeyirEvent } from '@seyir/core';
import { SeyirError } from '../errors.ts';
import { BACKUPS_DIR, DB_FILE, LOG_DIR } from '../files.ts';
import { findingsSettingKeys } from '../findings/service.ts';
import { SystemClock } from '../ids.ts';
import { IMPORT_PROGRESS_KEY } from '../import/transcripts.ts';
import { JOURNEY_DIR } from '../preview/journey.ts';
import { previewSettingKeys } from '../preview/manager.ts';
import { SHOTS_DIR } from '../preview/shots.ts';
import { type DeletedRows, SqliteStore, storeCopies } from '../store/sqlite-store.ts';
import type { ProjectRow, SessionRow, Store } from '../store/store.ts';
import { releaseLock, takeLock } from './lock.ts';

/** A project id that can name a folder (the screenshots' own rule). */
const SAFE_ID = /^[A-Za-z0-9][A-Za-z0-9_-]{0,199}$/;

/** A project by its id, or by its folder: resolved, and without case on Windows. */
export function findProject(
  projects: readonly ProjectRow[],
  asked: string,
  platform: NodeJS.Platform = process.platform,
): ProjectRow | undefined {
  const byId = projects.find((p) => p.id === asked);
  if (byId) return byId;
  const norm = (p: string) => {
    const r = path.resolve(p);
    return platform === 'win32' ? r.toLowerCase() : r;
  };
  const wanted = norm(asked);
  return projects.find((p) => norm(p.root) === wanted);
}

export type DeleteOutcome =
  | { ok: true; deleted: DeletedRows; project?: ProjectRow; folders: string[]; copies: number }
  | { ok: false; reason: 'no-project' };

/** The settings kept for one project, by their own builders. */
const projectKeys = (projectId: string) => [...findingsSettingKeys(projectId), ...previewSettingKeys(projectId)];
/** Their key with no project: what every one of them starts with. */
const PROJECT_KEY_PREFIXES = projectKeys('');

/**
 * Removes the settings that belong to the records deleted: one project's keys and the import entries
 * of its sessions' files (a file's name carries the session id), or every project's keys and the whole
 * import record.
 */
function deleteSettings(store: SqliteStore, project: ProjectRow | undefined, sessionIds: readonly string[]): void {
  if (project === undefined) {
    for (const key of store.settingKeys()) {
      if (key === IMPORT_PROGRESS_KEY || PROJECT_KEY_PREFIXES.some((p) => key.startsWith(p))) store.deleteSetting(key);
    }
    return;
  }
  for (const key of projectKeys(project.id)) store.deleteSetting(key);
  const progress = store.getSetting(IMPORT_PROGRESS_KEY);
  if (progress === null || typeof progress !== 'object' || sessionIds.length === 0) return;
  const kept = Object.fromEntries(
    Object.entries(progress as Record<string, unknown>).filter(
      ([file]) => !sessionIds.some((id) => path.basename(file).includes(id)),
    ),
  );
  store.setSetting(IMPORT_PROGRESS_KEY, kept);
}

/** Removes a folder of the engine home; a link is removed itself, never what it points at. */
function removeFolder(home: string, rel: string): boolean {
  const p = path.join(home, rel);
  let st: fs.Stats;
  try {
    st = fs.lstatSync(p);
  } catch {
    return false;
  }
  if (st.isSymbolicLink()) fs.unlinkSync(p);
  else fs.rmSync(p, { recursive: true, force: true });
  return true;
}

/**
 * Deletes the recorded data in `home`: one project's (by id or folder) or, without one, all of it.
 * Throws `already-running` while an engine runs.
 */
export function deleteData(
  home: string,
  opts: { project?: string; clock?: Clock; platform?: NodeJS.Platform; onLocked?: () => void } = {},
): DeleteOutcome {
  const clock = opts.clock ?? new SystemClock();
  const lock = takeLock(home, {
    pid: process.pid,
    port: 0,
    startedAt: clock.now(),
    version: 'data',
    maintenance: true,
  });
  if (!lock.ok) {
    throw new SeyirError('already-running', 'an engine is already running', String(lock.holder?.port ?? ''));
  }
  try {
    opts.onLocked?.();
    const file = path.join(home, DB_FILE);
    const store = fs.existsSync(file) ? SqliteStore.open(file, { clock }) : undefined;
    try {
      let project: ProjectRow | undefined;
      if (opts.project !== undefined) {
        project = store ? findProject(store.projects(), opts.project, opts.platform) : undefined;
        if (!project) return { ok: false, reason: 'no-project' };
      }
      const sessionIds = project && store ? store.sessionIdsOf(project.id) : [];
      if (store) deleteSettings(store, project, sessionIds);
      const deleted = store?.deleteData(project?.id) ?? { projects: 0, sessions: 0, events: 0 };
      const folders =
        project === undefined
          ? [SHOTS_DIR, JOURNEY_DIR, BACKUPS_DIR, LOG_DIR]
          : SAFE_ID.test(project.id)
            ? [path.join(SHOTS_DIR, project.id), path.join(JOURNEY_DIR, project.id)]
            : [];
      // The copies from before an upgrade hold every project's records, the deleted ones too.
      let copies = 0;
      for (const copy of storeCopies(file)) {
        fs.rmSync(copy, { force: true });
        copies += 1;
      }
      return {
        ok: true,
        deleted,
        ...(project ? { project } : {}),
        folders: folders.filter((f) => removeFolder(home, f)),
        copies,
      };
    } finally {
      store?.close();
    }
  } finally {
    releaseLock(home, process.pid);
  }
}

/** The export file (docs/20 §5): what was recorded, as the store keeps it; texts were cleaned on the way in. */
export interface DataExport {
  format: 1;
  app: string;
  version: string;
  /** ISO 8601, UTC. */
  exportedAt: string;
  /** The project's id when one project was exported. */
  project?: string;
  projects: ProjectRow[];
  sessions: SessionRow[];
  events: SeyirEvent[];
}

/** Every project's data, or one project's; undefined when that project is not known. */
export function exportData(
  store: Store,
  opts: { projectId?: string; now: number; version: string },
): DataExport | undefined {
  const one = opts.projectId === undefined ? undefined : store.getProject(opts.projectId);
  if (opts.projectId !== undefined && !one) return undefined;
  const projects = one ? [one] : store.projects();
  const sessions = one ? store.sessions({ projectId: one.id }) : store.sessions();
  const events = one ? sessions.flatMap((s) => store.events({ sessionId: s.id })) : store.events();
  return {
    format: 1,
    app: brand.name,
    version: opts.version,
    exportedAt: new Date(opts.now).toISOString(),
    ...(one ? { project: one.id } : {}),
    projects,
    sessions,
    events,
  };
}

/** Events read and written per step of a streamed export. */
export const EXPORT_PAGE = 500;

export interface ExportStream {
  /** The project exported, when one was. */
  project?: ProjectRow;
  /** The file's text in pieces, the same text as `JSON.stringify(exportData(...), null, 2)` and a newline. */
  chunks: AsyncGenerator<string, void, undefined>;
}

const nextTurn = (): Promise<void> => new Promise((resolve) => setImmediate(resolve));

/**
 * The export file a page at a time, for the engine's route: it reads `EXPORT_PAGE` events, writes
 * them, and waits for `pause` before the next page, so a large store does not hold every other
 * request up while it is copied (docs/20 §5). Undefined when that project is not known.
 */
export function exportStream(
  store: Store,
  opts: { projectId?: string; now: number; version: string },
  pause: () => Promise<void> = nextTurn,
): ExportStream | undefined {
  const one = opts.projectId === undefined ? undefined : store.getProject(opts.projectId);
  if (opts.projectId !== undefined && !one) return undefined;
  return { ...(one ? { project: one } : {}), chunks: exportChunks(store, one, opts, pause) };
}

async function* exportChunks(
  store: Store,
  one: ProjectRow | undefined,
  opts: { now: number; version: string },
  pause: () => Promise<void>,
): AsyncGenerator<string, void, undefined> {
  const head = JSON.stringify(
    {
      format: 1,
      app: brand.name,
      version: opts.version,
      exportedAt: new Date(opts.now).toISOString(),
      ...(one ? { project: one.id } : {}),
    },
    null,
    2,
  );
  // The head without its closing "\n}", so the three lists follow as its last fields.
  yield `${head.slice(0, -2)},\n`;
  yield* exportList('projects', [one ? [one] : store.projects()], pause, false);
  const sessions = one ? store.sessions({ projectId: one.id }) : store.sessions();
  yield* exportList('sessions', [sessions], pause, false);
  const scopes = one ? sessions.map((s) => s.id) : [undefined];
  yield* exportList('events', eventPages(store, scopes), pause, true);
  yield '}\n';
}

/** Every event of each scope (a session's, or all for `undefined`) in time order, a page at a time. */
function* eventPages(store: Store, scopes: (string | undefined)[]): Generator<SeyirEvent[]> {
  for (const sessionId of scopes) {
    let after: { ts: number; id: string } | undefined;
    for (;;) {
      const page = store.events({
        ...(sessionId === undefined ? {} : { sessionId }),
        ...(after === undefined ? {} : { after }),
        limit: EXPORT_PAGE,
      });
      if (page.length > 0) yield page;
      const last = page.at(-1);
      if (!last || page.length < EXPORT_PAGE) break;
      after = { ts: last.ts, id: last.id };
    }
  }
}

/** One list field of the file, indented as `JSON.stringify(…, null, 2)` indents it two levels down. */
async function* exportList(
  name: string,
  pages: Iterable<readonly unknown[]>,
  pause: () => Promise<void>,
  last: boolean,
): AsyncGenerator<string, void, undefined> {
  let empty = true;
  yield `  ${JSON.stringify(name)}: [`;
  for (const page of pages) {
    let text = '';
    for (const item of page) {
      // JSON escapes a newline inside a string, so every raw newline here is the indenter's own.
      text += `${empty ? '' : ','}\n    ${JSON.stringify(item, null, 2).replace(/\n/g, '\n    ')}`;
      empty = false;
    }
    if (text !== '') yield text;
    await pause();
  }
  yield `${empty ? '' : '\n  '}]${last ? '\n' : ',\n'}`;
}

/** `<cli>-data-<UTC day>.json`, or with the project's name for one project. */
export function exportFileName(now: number, project?: ProjectRow): string {
  const day = new Date(now).toISOString().slice(0, 10);
  const name = project?.name
    .replace(/[^A-Za-z0-9_-]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 40);
  return name ? `${brand.cli}-data-${name}-${day}.json` : `${brand.cli}-data-${day}.json`;
}
