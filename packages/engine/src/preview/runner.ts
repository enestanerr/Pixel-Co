// The `ProcessRunner` port (docs/04 §4, decision 0030 items 2–3): starts a development server without a
// shell, hands its output over line by line, and stops it with its whole process tree. `NodeRunner`
// runs on `node:child_process`; on Windows the tree goes with `taskkill.exe /pid <pid> /T /F` from
// System32 by its absolute path, elsewhere the child leads its own process group and the group gets
// the signal. Only a process this runner started is ever stopped, by its pid, never by name or port.
// `FakeRunner` is for tests: it starts nothing.
import { type ChildProcess, execFile, spawn } from 'node:child_process';
import path from 'node:path';
import { isLocalAbsoluteDir } from '../setup/detect.ts';
import { FILTER_OVERLAP, SHOWN_MAX } from './output.ts';

export type Env = Readonly<Record<string, string | undefined>>;

/** What to run: an absolute program and its arguments, in a folder, without a shell. */
export interface SpawnSpec {
  file: string;
  args: readonly string[];
  cwd: string;
  env: Env;
  /** Windows: the arguments reach the program as written (`cmd.exe /d /s /c "…"`, decision 0030 item 2). */
  verbatim?: boolean;
}

export interface RunningProcess {
  readonly pid: number | undefined;
  /** Each line of standard output and standard error, as it comes; earlier lines are not replayed. */
  onLine(listener: (line: string) => void): void;
  /** Once, when the process has ended (or could not start): its exit code, null when a signal ended it. */
  onExit(listener: (code: number | null) => void): void;
  readonly exited: boolean;
  /** Stops the process with its tree; settles when it has ended or the wait ran out. Safe to call twice. */
  stop(): Promise<void>;
}

export interface ProcessRunner {
  start(spec: SpawnSpec): RunningProcess;
}

/**
 * A line longer than this is cut: a minified bundle printed whole is not a line to read. It is the
 * shown length plus the secret filter's overlap, so the filter reads past the cut before it is made.
 */
export const LINE_MAX = SHOWN_MAX + FILTER_OVERLAP;
/** How long a stop waits for the process to end. */
const STOP_WAIT_MS = 5000;

/**
 * Splits a stream of text into lines (`\n`, `\r\n` or a lone `\r`), keeping the unfinished tail across
 * chunks. A line past LINE_MAX is cut there and the rest of it, up to its end, is dropped: never
 * handed on as a line of its own, where the second half of a key would show without its first.
 */
export class LineSplitter {
  private tail = '';
  /** The rest of a line already cut is being dropped. */
  private dropping = false;
  /** The last chunk ended in `\r`: a `\n` that starts the next one ends no other line. */
  private afterCr = false;
  private readonly emit: (line: string) => void;

  constructor(emit: (line: string) => void) {
    this.emit = emit;
  }

  push(chunk: string): void {
    const text = this.tail + chunk;
    this.tail = '';
    let start = this.afterCr && text.charCodeAt(0) === 10 ? 1 : 0;
    this.afterCr = false;
    for (let i = start; i < text.length; i++) {
      const c = text.charCodeAt(i);
      if (c !== 10 && c !== 13) continue;
      if (this.dropping) this.dropping = false;
      else this.emit(text.slice(start, Math.min(i, start + LINE_MAX)));
      if (c === 13) {
        if (i + 1 === text.length) this.afterCr = true;
        else if (text.charCodeAt(i + 1) === 10) i++;
      }
      start = i + 1;
    }
    if (this.dropping) return;
    const rest = text.slice(start);
    if (rest.length > LINE_MAX) {
      this.emit(rest.slice(0, LINE_MAX));
      this.dropping = true;
      return;
    }
    this.tail = rest;
  }

  end(): void {
    if (this.tail !== '' && !this.dropping) this.emit(this.tail);
    this.tail = '';
    this.dropping = false;
  }
}

/** `%SystemRoot%`, when it is an absolute folder of this machine; `C:\Windows` otherwise. */
export function systemRoot(env: Env): string {
  const key = Object.keys(env).find((k) => k.toUpperCase() === 'SYSTEMROOT');
  const value = key === undefined ? undefined : env[key];
  return value !== undefined && /^[A-Za-z]:[\\/]/.test(value) && isLocalAbsoluteDir(value) ? value : 'C:\\Windows';
}

/** A program of Windows' own System32 folder, by its absolute path. */
export const system32 = (env: Env, file: string): string => path.win32.join(systemRoot(env), 'System32', file);

class NodeProcess implements RunningProcess {
  private readonly lineListeners: Array<(line: string) => void> = [];
  private readonly exitListeners: Array<(code: number | null) => void> = [];
  private ended = false;
  private code: number | null = null;
  private stopping: Promise<void> | undefined;
  private readonly settled: Promise<void>;
  private settle: () => void = () => {};
  private readonly child: ChildProcess | undefined;
  private readonly env: Env;

  constructor(child: ChildProcess | undefined, env: Env) {
    this.child = child;
    this.env = env;
    this.settled = new Promise((resolve) => {
      this.settle = resolve;
    });
    if (!child) {
      queueMicrotask(() => this.finish(null));
      return;
    }
    for (const stream of [child.stdout, child.stderr]) {
      if (!stream) continue;
      stream.setEncoding('utf8');
      const lines = new LineSplitter((line) => this.line(line));
      stream.on('data', (chunk: string) => lines.push(chunk));
      stream.on('end', () => lines.end());
      stream.on('error', () => {});
    }
    child.on('error', () => this.finish(null));
    child.on('exit', (code) => this.finish(code));
  }

  get pid(): number | undefined {
    return this.child?.pid;
  }

  get exited(): boolean {
    return this.ended;
  }

  onLine(listener: (line: string) => void): void {
    this.lineListeners.push(listener);
  }

  onExit(listener: (code: number | null) => void): void {
    if (this.ended) queueMicrotask(() => listener(this.code));
    else this.exitListeners.push(listener);
  }

  stop(): Promise<void> {
    this.stopping ??= this.kill();
    return this.stopping;
  }

  private line(text: string): void {
    for (const l of this.lineListeners) {
      try {
        l(text);
      } catch {
        // a listener's fault is its own
      }
    }
  }

  private finish(code: number | null): void {
    if (this.ended) return;
    this.ended = true;
    this.code = code;
    this.settle();
    for (const l of this.exitListeners.splice(0)) {
      try {
        l(code);
      } catch {
        // a listener's fault is its own
      }
    }
  }

  private async kill(): Promise<void> {
    const pid = this.child?.pid;
    // An ended process's pid may already be another's: nothing is sent to it.
    if (pid === undefined || this.ended) return;
    if (process.platform === 'win32') {
      await new Promise<void>((resolve) => {
        try {
          execFile(
            system32(this.env, 'taskkill.exe'),
            ['/pid', String(pid), '/T', '/F'],
            { windowsHide: true, timeout: STOP_WAIT_MS, shell: false },
            () => resolve(),
          );
        } catch {
          resolve();
        }
      });
    } else {
      signalGroup(pid, 'SIGTERM');
    }
    const ended = await Promise.race([
      this.settled.then(() => true),
      new Promise<boolean>((resolve) => setTimeout(() => resolve(false), STOP_WAIT_MS).unref()),
    ]);
    // What is left of the group (a grandchild that ignored the first signal) goes for good.
    if (process.platform !== 'win32') signalGroup(pid, 'SIGKILL');
    if (!ended && process.platform === 'win32') {
      try {
        this.child?.kill('SIGKILL');
      } catch {
        // already gone
      }
    }
  }
}

function signalGroup(pid: number, signal: NodeJS.Signals): void {
  try {
    process.kill(-pid, signal);
  } catch {
    // the group is gone
  }
}

/** Runs programs on `node:child_process`: never a shell, output piped, no window on Windows. */
export class NodeRunner implements ProcessRunner {
  start(spec: SpawnSpec): RunningProcess {
    let child: ChildProcess | undefined;
    try {
      child = spawn(spec.file, [...spec.args], {
        cwd: spec.cwd,
        env: { ...spec.env },
        shell: false,
        windowsHide: true,
        // Its own process group, so the stop reaches its children too (POSIX; Windows uses the tree).
        detached: process.platform !== 'win32',
        stdio: ['ignore', 'pipe', 'pipe'],
        ...(spec.verbatim ? { windowsVerbatimArguments: true } : {}),
      });
    } catch {
      child = undefined;
    }
    return new NodeProcess(child, spec.env);
  }
}

/** A process `FakeRunner` made: the test says what it prints and when it ends. */
export class FakeProcess implements RunningProcess {
  readonly pid: number | undefined;
  private readonly lineListeners: Array<(line: string) => void> = [];
  private readonly exitListeners: Array<(code: number | null) => void> = [];
  private ended = false;
  readonly spec: SpawnSpec;
  stopped = false;

  constructor(spec: SpawnSpec, pid: number) {
    this.spec = spec;
    this.pid = pid;
  }

  get exited(): boolean {
    return this.ended;
  }

  onLine(listener: (line: string) => void): void {
    this.lineListeners.push(listener);
  }

  onExit(listener: (code: number | null) => void): void {
    this.exitListeners.push(listener);
  }

  /** Prints one or more lines. */
  print(...lines: string[]): void {
    for (const line of lines) for (const l of this.lineListeners) l(line);
  }

  /** Ends the process with `code`. */
  exit(code: number | null): void {
    if (this.ended) return;
    this.ended = true;
    for (const l of this.exitListeners.splice(0)) l(code);
  }

  stop(): Promise<void> {
    this.stopped = true;
    this.exit(null);
    return Promise.resolve();
  }
}

/** Starts nothing: records what it was asked to run and hands back a `FakeProcess`. */
export class FakeRunner implements ProcessRunner {
  readonly started: FakeProcess[] = [];
  /** Called with each new process, so a test can make it print or open a port. */
  onStart: ((p: FakeProcess) => void) | undefined;

  start(spec: SpawnSpec): RunningProcess {
    const p = new FakeProcess(spec, 90_000 + this.started.length);
    this.started.push(p);
    this.onStart?.(p);
    return p;
  }
}
