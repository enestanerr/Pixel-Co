// The command an agent's hook runs to reach the forwarder (decision 0032 items 6, 7). Whatever goes
// wrong (no Node, no CLI, no engine) the agent sees an empty output and exit code 0: the wrapper sends
// both outputs nowhere and ends with `exit 0`, so a missing program cannot reach the model's context
// (Codex) or stop a tool (Gemini). The paths are quoted for the shell the agent runs the command with:
// - `cmd`: Codex on Windows runs `%COMSPEC% /C "<command>"`; cmd strips the outer quotes.
// - `powershell`: Gemini on Windows runs `powershell.exe -NoProfile -NonInteractive -Command <command>`.
// - `posix`: Codex runs `$SHELL -lc <command>`, Gemini `bash -c <command>`.
// The token is never in the command: the forwarder reads it from Seyir's own folder.
import type { AdapterKind, HookCommand } from './adapter.ts';

export type HookShell = 'cmd' | 'powershell' | 'posix';

/** Characters no path in a hook command may hold: line breaks, and for cmd its variable sign and quote. */
const NEVER = /[\r\n\0]/;
const CMD_UNSAFE = /[%"]/;
/**
 * PowerShell takes the typographic single quotes as quotes too (A12 gate, security finding 4): one
 * would end the string early and the rest of the path would run as code. Such a path is refused.
 */
const PS_UNSAFE = /[\u2018-\u201B]/;

const posixQuote = (s: string) => `'${s.replaceAll("'", `'\\''`)}'`;
const psQuote = (s: string) => `'${s.replaceAll("'", "''")}'`;

/** The forwarder command for this shell; undefined when a path cannot be quoted safely for it. */
export function forwarderCommand(cmd: HookCommand, kind: AdapterKind, shell: HookShell): string | undefined {
  if (NEVER.test(cmd.node) || NEVER.test(cmd.cli)) return undefined;
  switch (shell) {
    case 'cmd':
      if (CMD_UNSAFE.test(cmd.node) || CMD_UNSAFE.test(cmd.cli)) return undefined;
      return `"${cmd.node}" "${cmd.cli}" hook ${kind} >NUL 2>NUL & exit 0`;
    case 'powershell':
      if (PS_UNSAFE.test(cmd.node) || PS_UNSAFE.test(cmd.cli)) return undefined;
      return `try { & ${psQuote(cmd.node)} ${psQuote(cmd.cli)} hook ${kind} *> $null } catch {}; exit 0`;
    case 'posix':
      return `${posixQuote(cmd.node)} ${posixQuote(cmd.cli)} hook ${kind} >/dev/null 2>&1; exit 0`;
  }
}

const SHAPES: Readonly<Record<HookShell, (kind: string) => RegExp>> = {
  cmd: (kind) => new RegExp(`^"[^"%\\r\\n]*" "[^"%\\r\\n]*" hook ${kind} >NUL 2>NUL & exit 0$`),
  powershell: (kind) =>
    new RegExp(
      `^try \\{ & '(?:[^'\\u2018-\\u201B\\r\\n]|'')*' '(?:[^'\\u2018-\\u201B\\r\\n]|'')*' hook ${kind} \\*> \\$null \\} catch \\{\\}; exit 0$`,
    ),
  posix: (kind) =>
    new RegExp(`^'(?:[^'\\r\\n]|'\\\\'')*' '(?:[^'\\r\\n]|'\\\\'')*' hook ${kind} >/dev/null 2>&1; exit 0$`),
};

/** Whether a hook command is one this CLI wrote for this agent, in any of the three shapes. */
export function isForwarderCommand(command: unknown, kind: AdapterKind): boolean {
  if (typeof command !== 'string') return false;
  return (Object.keys(SHAPES) as HookShell[]).some((s) => SHAPES[s](kind).test(command));
}
