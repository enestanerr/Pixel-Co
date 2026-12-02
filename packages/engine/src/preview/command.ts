// How a candidate's command becomes something to run (decision 0030 item 2): the program is found as an
// absolute file (PATH with the rule of decision 0029 item 33, or a path inside the project), and runs
// without a shell. On Windows a `.cmd` or `.bat` wrapper (`npm.cmd`, `pnpm.cmd`) can only run through
// `cmd.exe /d /s /c`, which reads its line; that way opens only when every argument is a safe word.
// Anything else that needs a shell to mean what it says is blocked: the person runs it and connects.
import fs from 'node:fs';
import path from 'node:path';
import { inside } from '../map/paths.ts';
import { isRemotePath } from '../sessions/project.ts';
import { findOnPath, isLocalAbsoluteDir } from '../setup/detect.ts';
import { type Env, system32 } from './runner.ts';

/** A word `cmd.exe` reads as it is (decision 0030 item 2): ASCII letters, digits and `-_.:/=@+,`. */
export const SAFE_WORD = /^[A-Za-z0-9_.:/=@+,-]+$/;

/** Where programs are looked for and how: injectable, so tests decide what is on PATH. */
export interface CommandHost {
  env: Env;
  platform: string;
  isFile: (file: string) => boolean;
}

export const isFileOnDisk = (file: string): boolean => {
  try {
    return fs.statSync(file).isFile();
  } catch {
    return false;
  }
};

export type Resolved = { ok: true; file: string } | { ok: false; why: 'not-found' | 'outside' };

/** Windows' endings for a program named without one. */
function endings(host: CommandHost): string[] {
  if (host.platform !== 'win32') return [''];
  const key = Object.keys(host.env).find((k) => k.toUpperCase() === 'PATHEXT');
  const raw = (key === undefined ? undefined : host.env[key]) ?? '.COM;.EXE;.BAT;.CMD';
  return ['', ...raw.split(';').filter((e) => e !== '')];
}

function firstFile(file: string, host: CommandHost): string | undefined {
  const exts = path.extname(file) === '' ? endings(host) : [''];
  for (const ext of exts) {
    const f = file + ext;
    if (host.isFile(f)) return f;
  }
  return undefined;
}

/**
 * The absolute file of `program`: a bare name from PATH's absolute local folders; a path relative to
 * `cwd` only inside the project's `root`; an absolute path only on this machine. Never a network path.
 */
export function resolveProgram(program: string, cwd: string, root: string, host: CommandHost): Resolved {
  if (program === '' || program.includes('\0') || isRemotePath(program)) return { ok: false, why: 'not-found' };
  if (!/[\\/]/.test(program)) {
    const found = findOnPath(program, host.env, host.platform, host.isFile);
    return found ? { ok: true, file: found } : { ok: false, why: 'not-found' };
  }
  if (path.isAbsolute(program)) {
    if (!isLocalAbsoluteDir(program)) return { ok: false, why: 'not-found' };
    const found = firstFile(program, host);
    return found ? { ok: true, file: found } : { ok: false, why: 'not-found' };
  }
  const abs = path.resolve(cwd, program);
  if (!inside(root, abs)) return { ok: false, why: 'outside' };
  const found = firstFile(abs, host);
  return found ? { ok: true, file: found } : { ok: false, why: 'not-found' };
}

export type Runnable =
  | { ok: true; file: string; args: string[]; verbatim?: true }
  | { ok: false; why: 'shell'; detail: 'wrapper' | 'script' };

/**
 * How `argv` (an absolute program first) is started. Windows: an `.exe` or `.com` directly; a `.cmd`
 * or `.bat` through `%SystemRoot%\System32\cmd.exe /d /s /c ""<program>" <args>"` when every argument
 * is a safe word and the program's path holds neither `%` nor `"`; any other file needs a shell and is
 * blocked. Elsewhere the program runs as it is.
 */
export function runnable(argv: readonly string[], host: Pick<CommandHost, 'env' | 'platform'>): Runnable {
  const [file, ...args] = argv;
  if (file === undefined) return { ok: false, why: 'shell', detail: 'script' };
  if (host.platform !== 'win32') return { ok: true, file, args };
  const ext = path.win32.extname(file).toLowerCase();
  if (ext === '.exe' || ext === '.com') return { ok: true, file, args };
  if (ext !== '.cmd' && ext !== '.bat') return { ok: false, why: 'shell', detail: 'script' };
  if (/[%"]/.test(file) || !args.every((a) => SAFE_WORD.test(a))) return { ok: false, why: 'shell', detail: 'wrapper' };
  const line = [`"${file}"`, ...args].join(' ');
  return { ok: true, file: system32(host.env, 'cmd.exe'), args: ['/d', '/s', '/c', `"${line}"`], verbatim: true };
}

/** An argument as a person reads it in one line: in double quotes when it holds a space or a quote. */
export function shownWord(arg: string): string {
  return /[\s"'&;|<>()$`^%]/.test(arg) ? `"${arg.replaceAll('"', '\\"')}"` : arg;
}

/** Words of a command line split on spaces; undefined when it needs a shell to mean what it says. */
export function plainWords(command: string): string[] | undefined {
  const words = command
    .trim()
    .split(/\s+/)
    .filter((w) => w !== '');
  if (words.length === 0) return undefined;
  // Quotes, pipes, redirections, chaining, expansions and globs are a shell's to read.
  if (words.some((w) => /["'`|&;<>()$*?{}\\]/.test(w))) return undefined;
  // `NAME=value cmd` sets the environment through the shell.
  if (/^[A-Za-z_][A-Za-z0-9_]*=/.test(words[0] ?? '')) return undefined;
  return words;
}

/** The port a command line names: `--port 8001`, `--port=8001`, `-p 8001`, `PORT=8001`, `runserver 8001`. */
export function portOfWords(words: readonly string[]): number | undefined {
  const num = (s: string | undefined): number | undefined => {
    if (s === undefined || !/^\d{2,5}$/.test(s)) return undefined;
    const n = Number(s);
    return n >= 1 && n <= 65_535 ? n : undefined;
  };
  for (let i = 0; i < words.length; i++) {
    const w = words[i] ?? '';
    if (w === '--port' || w === '-p') {
      const n = num(words[i + 1]);
      if (n !== undefined) return n;
    }
    for (const prefix of ['--port=', 'PORT=', '-p=']) {
      if (w.startsWith(prefix)) {
        const n = num(w.slice(prefix.length));
        if (n !== undefined) return n;
      }
    }
    if (w === 'runserver') {
      const next = words[i + 1] ?? '';
      const n = num(next.slice(next.lastIndexOf(':') + 1));
      if (n !== undefined) return n;
    }
  }
  return undefined;
}
