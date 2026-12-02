// What the desktop app and the package's desktop entry agree on (docs/21 §4, decision 0033). The app
// (apps/desktop) carries the published package and imports its `dist/desktop.js` at run time; the
// entry (apps/cli/src/desktop.ts) starts the engine in the app's own process with the options
// `start --foreground` gives it. Neither app may import the other (the dependency rules), so the
// shapes live here. Types only.
import type { Browser } from '../preview/browser.ts';
import type { LogEntry } from './log.ts';

export interface DesktopStart {
  env: Readonly<Record<string, string | undefined>>;
  locale: string | undefined;
  /** The user's home folder. */
  userHome: string;
  /** The package's public entry `bin/cli.js`, absolute: what the status line and the forwarder hooks run. */
  cli: string;
  /** Node 24 or later, absolute. Absent: the status line and the other agents' hooks are blocked. */
  node?: string;
  /** Takes the checkpoints' screenshots in the app's own browser (A13.3). */
  browser?: Browser;
}

/** One open session as the tray lists it: its project's name and whether it waits for the person. */
export interface DesktopSessionLine {
  project: string;
  waiting: boolean;
}

/** What the tray shows: counted from the engine's own routes. */
export interface DesktopGlance {
  openSessions: number;
  /** Open sessions waiting for the person (a permission or an answer). */
  waiting: number;
  /** The open sessions read, the waiting ones first (docs/21 §4: the tray lists them). */
  sessions: DesktopSessionLine[];
}

export interface DesktopEngine {
  port: number;
  /** The engine home: the app keeps its own settings file there. */
  home: string;
  /** Writes to the engine's log: the app's outside requests go there too (docs/20 §5–6). */
  log(entry: LogEntry): void;
  /** False when another engine (`npx seyir`, a second app) was running already: the app shows that one. */
  own: boolean;
  /** A one-time sign-in address of the workshop; undefined when the engine does not answer. */
  signIn(): Promise<string | undefined>;
  glance(): Promise<DesktopGlance | undefined>;
  /** Stops the engine this app started; does nothing for another one. */
  stop(): Promise<void>;
  /** Settles once the engine this app started has stopped; never for another one. */
  stopped: Promise<void>;
}

/** The module `dist/desktop.js` of the published package. */
export interface DesktopEntry {
  version: string;
  /** Node 24 or later on PATH, if any: its absolute path. */
  findNode(env: Readonly<Record<string, string | undefined>>): string | undefined;
  /** The engine log's absolute path: named when the engine cannot start, so the person can find it. */
  logFile(env: Readonly<Record<string, string | undefined>>, userHome: string): string;
  startDesktop(start: DesktopStart): Promise<DesktopEngine>;
}
