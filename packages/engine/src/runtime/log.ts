// The engine log (docs/04 §11): JSON lines in `<home>/logs/engine.log`, readable by the user
// only. Entries carry fixed message names and codes; never a command, a file's contents, a
// path the user did not choose, or a token. An outside request is one line: where it went and
// what it carried (docs/20 §6).
import fs from 'node:fs';
import path from 'node:path';
import { type Clock, envVar } from '@seyir/core';
import { LOG_DIR, LOG_FILE } from '../files.ts';

export interface LogEntry {
  level: 'debug' | 'info' | 'warn' | 'error';
  msg: string;
  code?: string;
  port?: number;
  ms?: number;
  /** Debug lines for accepted events: the event kind, its channel and the agent's session id. */
  kind?: string;
  channel?: string;
  session?: string;
  /** Setup writes (docs/20 §5): the file, the change id and digests of the text before and after. */
  file?: string;
  change?: string;
  before?: string;
  after?: string;
  /** A level 3 setup command (decision 0029 item 27): which one, by a fixed name; never its arguments. */
  step?: string;
  /** An outside request (docs/20 §6): the address asked and the `name@version` of each package it sent. */
  url?: string;
  packages?: string[];
  /**
   * A change any holder of the token can make (the agent too, decision 0026): a switch and its new
   * value, or the project and the finding dismissed or opened again. Never the reason given.
   */
  setting?: string;
  /** A switch's new value, a guard level, or a count (decision 0031); never a threshold or a branch name. */
  value?: boolean | string | number;
  project?: string;
  finding?: string;
}

export type Logger = (entry: LogEntry) => void;

export type LogLevel = LogEntry['level'];

const RANK: Record<LogLevel, number> = { debug: 0, info: 1, warn: 2, error: 3 };

/** The lowest level written, from the log level variable; `info` when unset or unknown. */
export function logLevel(env: Readonly<Record<string, string | undefined>>): LogLevel {
  const v = env[envVar.logLevel]?.trim().toLowerCase();
  return v === 'debug' || v === 'warn' || v === 'error' ? v : 'info';
}

/** Past this size the log is started again (the old one is kept as `engine.log.1`). */
const MAX_BYTES = 5 * 1024 * 1024;

export function fileLogger(home: string, clock: Clock, min: LogLevel = 'info'): Logger {
  const dir = path.join(home, LOG_DIR);
  const file = path.join(dir, LOG_FILE);
  return (entry) => {
    if (RANK[entry.level] < RANK[min]) return;
    try {
      fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
      try {
        if (fs.statSync(file).size > MAX_BYTES) fs.renameSync(file, `${file}.1`);
      } catch {
        // no log yet
      }
      fs.appendFileSync(file, `${JSON.stringify({ ts: clock.now(), ...entry })}\n`, { mode: 0o600 });
    } catch {
      // A log that cannot be written never stops the engine.
    }
  };
}

/** The error code worth logging: a known code, or the error's class name, never its message. */
export function errorCode(err: unknown): string {
  if (err && typeof err === 'object') {
    const code = (err as { code?: unknown }).code;
    if (typeof code === 'string' && /^[A-Za-z0-9_-]{1,40}$/.test(code)) return code;
    const name = (err as { name?: unknown }).name;
    if (typeof name === 'string' && /^[A-Za-z0-9_]{1,40}$/.test(name)) return name;
  }
  return 'unknown';
}
