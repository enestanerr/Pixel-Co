// `data export [--project <folder|id>] --out <file>` and `data delete [--project <folder|id>] [--yes]`
// (docs/20 §5, decision 0034).
// - Export reads the store, also while the engine runs; the workshop's button makes the same file
//   through the engine. The file is written new, never over another one.
// - Delete runs only while the engine is stopped. It says what goes and asks first; with nobody to
//   ask it wants `--yes`. Without a project it also removes the screenshots, the setup backups and
//   the logs, and reminds that the agents' settings still carry this tool's entries.
import fs from 'node:fs';
import path from 'node:path';
import { brand, type Lang, t, withoutControls } from '@seyir/core';
import {
  DB_FILE,
  deleteData,
  exportData,
  findProject,
  isAlive,
  type ProjectRow,
  readLock,
  SeyirError,
  SqliteStore,
  SystemClock,
} from '@seyir/engine';
import { homeOf } from './common.ts';
import { type CliIo, version } from './main.ts';

const YES = /^(e|evet|y|yes)$/i;

/** A name on one line: control characters go, line breaks and tabs become one space. */
const oneLine = (text: string) => withoutControls(text).replace(/\s+/g, ' ');

interface Asked {
  verb: 'export' | 'delete';
  project?: string;
  out?: string;
  yes: boolean;
}

function parse(args: readonly string[]): Asked | undefined {
  const [verb, ...rest] = args;
  if (verb !== 'export' && verb !== 'delete') return undefined;
  const asked: Asked = { verb, yes: false };
  for (let i = 0; i < rest.length; i++) {
    const a = rest[i];
    if (a === '--yes' && verb === 'delete') {
      asked.yes = true;
      continue;
    }
    if (a !== '--project' && !(a === '--out' && verb === 'export')) return undefined;
    const value = rest[i + 1];
    if (value === undefined || value.startsWith('--')) return undefined;
    if (a === '--project') asked.project = value;
    else asked.out = value;
    i++;
  }
  return asked;
}

function running(io: CliIo, lang: Lang, home: string): boolean {
  const lock = readLock(home);
  if (!lock || !isAlive(lock.pid)) return false;
  io.err(t(lang, 'cli.data.running', { cli: brand.cli }));
  return true;
}

function runExport(io: CliIo, lang: Lang, home: string, asked: Asked): number {
  if (asked.out === undefined) {
    io.err(t(lang, 'cli.data.usage', { cli: brand.cli }));
    return 2;
  }
  const db = path.join(home, DB_FILE);
  if (!fs.existsSync(db)) {
    io.out(t(lang, 'cli.data.empty'));
    return 0;
  }
  const clock = new SystemClock();
  const store = SqliteStore.open(db, { clock });
  try {
    let project: ProjectRow | undefined;
    if (asked.project !== undefined) {
      project = findProject(store.projects(), asked.project);
      if (!project) {
        io.err(t(lang, 'cli.data.noProject', { project: asked.project }));
        return 1;
      }
    }
    const made = exportData(store, { ...(project ? { projectId: project.id } : {}), now: clock.now(), version });
    if (!made) {
      io.err(t(lang, 'cli.data.noProject', { project: asked.project ?? '' }));
      return 1;
    }
    const out = path.resolve(asked.out);
    try {
      // Every record in one file: readable by its owner alone where the system has modes (security finding G8).
      fs.writeFileSync(out, `${JSON.stringify(made, null, 2)}\n`, { flag: 'wx', mode: 0o600 });
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code !== 'EEXIST') throw err;
      io.err(t(lang, 'cli.data.exists', { file: out }));
      return 1;
    }
    io.out(
      t(lang, 'cli.data.exported', {
        file: out,
        projects: made.projects.length,
        sessions: made.sessions.length,
        events: made.events.length,
      }),
    );
    return 0;
  } finally {
    store.close();
  }
}

/** What a deletion will take, read before asking. */
function preview(home: string, asked: Asked): { project?: ProjectRow; sessions: number; projects: number } | undefined {
  const db = path.join(home, DB_FILE);
  if (!fs.existsSync(db)) return asked.project === undefined ? { sessions: 0, projects: 0 } : undefined;
  const store = SqliteStore.open(db, { clock: new SystemClock() });
  try {
    if (asked.project === undefined) return { sessions: store.sessions().length, projects: store.projects().length };
    const project = findProject(store.projects(), asked.project);
    return project ? { project, sessions: store.sessions({ projectId: project.id }).length, projects: 1 } : undefined;
  } finally {
    store.close();
  }
}

async function runDelete(io: CliIo, lang: Lang, home: string, asked: Asked): Promise<number> {
  if (!fs.existsSync(home)) {
    io.out(t(lang, 'cli.data.empty'));
    return 0;
  }
  if (running(io, lang, home)) return 1;
  const what = preview(home, asked);
  if (!what) {
    io.err(t(lang, 'cli.data.noProject', { project: asked.project ?? '' }));
    return 1;
  }
  io.out(
    what.project
      ? t(lang, 'cli.data.willProject', {
          // A folder's name is the project's own text: no control character rewrites the question (security finding G9).
          name: oneLine(what.project.name),
          root: oneLine(what.project.root),
          sessions: what.sessions,
        })
      : t(lang, 'cli.data.willAll', { projects: what.projects, sessions: what.sessions, app: brand.name }),
  );
  if (!asked.yes) {
    const answer = io.ask ? await io.ask(`${t(lang, 'cli.data.confirm')} `) : undefined;
    if (answer === undefined) {
      io.err(t(lang, 'cli.data.needYes'));
      return 1;
    }
    if (!YES.test(answer.trim())) {
      io.out(t(lang, 'cli.data.cancelled'));
      return 0;
    }
  }
  let done: ReturnType<typeof deleteData>;
  try {
    done = deleteData(home, what.project ? { project: what.project.id } : {});
  } catch (err) {
    if (err instanceof SeyirError && err.code === 'already-running') {
      io.err(t(lang, 'cli.data.running', { cli: brand.cli }));
      return 1;
    }
    throw err;
  }
  if (!done.ok) {
    io.err(t(lang, 'cli.data.noProject', { project: asked.project ?? '' }));
    return 1;
  }
  io.out(t(lang, 'cli.data.deleted', { ...done.deleted }));
  if (done.folders.length > 0) io.out(t(lang, 'cli.data.folders', { folders: done.folders.join(', ') }));
  if (done.copies > 0) io.out(t(lang, 'cli.data.copies', { count: done.copies }));
  if (!what.project) io.out(t(lang, 'cli.data.undoHint', { cli: brand.cli }));
  return 0;
}

export async function runData(args: readonly string[], io: CliIo, lang: Lang): Promise<number> {
  const asked = parse(args);
  if (!asked) {
    io.err(t(lang, 'cli.data.usage', { cli: brand.cli }));
    return 2;
  }
  const home = homeOf(io);
  return asked.verb === 'export' ? runExport(io, lang, home, asked) : runDelete(io, lang, home, asked);
}
