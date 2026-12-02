// The programs the CLI starts, by absolute path. On Windows a bare program name is looked up in the
// current folder first, so a cloned project could ship its own `powershell.exe` or `bash.exe` and
// have it run the moment someone types the CLI's name in that folder (TH-11).
import { existsSync } from 'node:fs';
import { posix, win32 } from 'node:path';

export type Exists = (path: string) => boolean;
type Env = Readonly<Record<string, string | undefined>>;

/** Turns the current-folder lookup off for this process and everything it starts (Windows only). */
export function guardProgramLookup(env: Record<string, string | undefined>, platform: string): void {
  if (platform === 'win32') env.NoDefaultCurrentDirectoryInExePath = '1';
}

const pathOf = (env: Env) => env.PATH ?? env.Path ?? '';

/** Windows PowerShell under the system folder; never a `powershell.exe` found by name. */
export function windowsPowerShell(env: Env): string {
  const root = env.SystemRoot ?? env.windir;
  const base = root !== undefined && /^[a-z]:\\/i.test(root) ? root : 'C:\\Windows';
  return win32.join(base, 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe');
}

/** A program on PATH, looking only at absolute entries: `.` or an empty entry is the current folder. */
export function findOnPath(name: string, env: Env, exists: Exists = existsSync): string | undefined {
  for (const dir of pathOf(env).split(':')) {
    if (!posix.isAbsolute(dir)) continue;
    const file = posix.join(dir, name);
    if (exists(file)) return file;
  }
  return undefined;
}

/** Git Bash, found the way the agent finds it: the configured path, next to `git` on PATH, then the
 * usual install folders. `bash.exe` on PATH alone is not enough: in System32 it starts WSL instead. */
export function findGitBash(env: Env, exists: Exists = existsSync): string | undefined {
  const absolute = (p: string | undefined): p is string => p !== undefined && /^[a-z]:\\/i.test(p);
  const candidates: string[] = [];
  if (absolute(env.CLAUDE_CODE_GIT_BASH_PATH)) candidates.push(env.CLAUDE_CODE_GIT_BASH_PATH);
  for (const dir of pathOf(env).split(';')) {
    if (!absolute(dir) || !exists(win32.join(dir, 'git.exe'))) continue;
    candidates.push(win32.join(dir, '..', 'bin', 'bash.exe'), win32.join(dir, 'bash.exe'));
  }
  const local = env.LOCALAPPDATA === undefined ? undefined : win32.join(env.LOCALAPPDATA, 'Programs');
  for (const base of [env.ProgramFiles, env['ProgramFiles(x86)'], local]) {
    if (absolute(base)) candidates.push(win32.join(base, 'Git', 'bin', 'bash.exe'));
  }
  return candidates.find((c) => exists(c));
}

/** How the default browser is opened, without a shell parsing the address; nothing when no opener exists. */
export function browserCommand(
  url: string,
  platform: string,
  env: Env,
  exists: Exists = existsSync,
): [string, string[]] | undefined {
  if (platform === 'win32') {
    const script = `Start-Process '${url.replaceAll("'", "''")}'`;
    return [
      windowsPowerShell(env),
      ['-NoProfile', '-NonInteractive', '-EncodedCommand', Buffer.from(script, 'utf16le').toString('base64')],
    ];
  }
  if (platform === 'darwin') return ['/usr/bin/open', [url]];
  const opener = findOnPath('xdg-open', env, exists);
  return opener === undefined ? undefined : [opener, [url]];
}

/** POSIX single quotes, for a command a POSIX shell (Git Bash on Windows) will run. */
export function posixQuote(s: string): string {
  return `'${s.replaceAll("'", `'\\''`)}'`;
}

/**
 * How the agent's status line runs this CLI. Until the package puts a command on PATH (A13), the
 * name alone would not be found: the command is node and this file, by absolute path, with
 * forward slashes so Git Bash reads them on Windows too.
 */
export function cliStatusCommand(node: string, cli: string): string {
  const slash = (p: string) => p.replaceAll('\\', '/');
  return `${posixQuote(slash(node))} ${posixQuote(slash(cli))} statusline`;
}

/** The shell the status line runs under: Git Bash on Windows (docs/06 §4), `/bin/sh` elsewhere. */
export function statusShell(platform: string, env: Env, exists: Exists = existsSync): string | undefined {
  return platform === 'win32' ? findGitBash(env, exists) : '/bin/sh';
}
