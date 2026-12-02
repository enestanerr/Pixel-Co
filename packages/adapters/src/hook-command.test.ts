// group: ENT-BAGDASTIRICI
// The forwarder's hook command (decision 0032 items 6, 7): each shell's text is written out by hand,
// and the recognizer knows exactly those shapes and nothing looser.
import { describe, expect, it } from 'vitest';
import { forwarderCommand, isForwarderCommand } from './hook-command.ts';

const WIN = { node: 'C:\\Program Files\\nodejs\\node.exe', cli: 'C:\\Users\\Ada Lovelace\\tool\\cli.js' };
const UNIX = { node: '/usr/local/bin/node', cli: "/home/o'neil/tool/cli.js" };

describe('[ENT-BAGDASTIRICI] the forwarder command is silent and ends with exit 0 in every shell', () => {
  it('cmd quotes both paths and sends both outputs to NUL', () => {
    expect(forwarderCommand(WIN, 'codex', 'cmd')).toBe(
      '"C:\\Program Files\\nodejs\\node.exe" "C:\\Users\\Ada Lovelace\\tool\\cli.js" hook codex >NUL 2>NUL & exit 0',
    );
  });

  it('PowerShell runs the call inside try, sends every stream to $null and doubles a single quote', () => {
    expect(forwarderCommand({ node: "C:\\it's\\node.exe", cli: 'C:\\s\\cli.js' }, 'gemini-cli', 'powershell')).toBe(
      "try { & 'C:\\it''s\\node.exe' 'C:\\s\\cli.js' hook gemini-cli *> $null } catch {}; exit 0",
    );
  });

  it('a POSIX shell gets single-quoted paths with the quote escaped', () => {
    expect(forwarderCommand(UNIX, 'codex', 'posix')).toBe(
      "'/usr/local/bin/node' '/home/o'\\''neil/tool/cli.js' hook codex >/dev/null 2>&1; exit 0",
    );
  });

  it('a path cmd would expand or cut is refused, and a line break is refused everywhere', () => {
    expect(forwarderCommand({ node: 'C:\\100%\\node.exe', cli: 'C:\\cli.js' }, 'codex', 'cmd')).toBeUndefined();
    expect(forwarderCommand({ node: 'C:\\a"b\\node.exe', cli: 'C:\\cli.js' }, 'codex', 'cmd')).toBeUndefined();
    for (const shell of ['cmd', 'powershell', 'posix'] as const) {
      expect(forwarderCommand({ node: '/bin/node', cli: '/a\nb/cli.js' }, 'codex', shell)).toBeUndefined();
    }
  });

  it('PowerShell refuses a path with a typographic single quote, which it would take as a quote (A12 gate)', () => {
    for (const q of ['\u2018', '\u2019', '\u201A', '\u201B']) {
      const cli = `C:\\Users\\O${q}Brien\\cli.js`;
      expect(forwarderCommand({ node: 'C:\\node.exe', cli }, 'gemini-cli', 'powershell'), q).toBeUndefined();
      expect(forwarderCommand({ node: cli, cli: 'C:\\cli.js' }, 'gemini-cli', 'powershell'), q).toBeUndefined();
      // The recognizer does not take such a command as ours either.
      const written = `try { & 'C:\\node.exe' '${cli}' hook gemini-cli *> $null } catch {}; exit 0`;
      expect(isForwarderCommand(written, 'gemini-cli'), q).toBe(false);
    }
    // A typographic double quote is no quote to PowerShell's single-quoted string, nor to a POSIX shell.
    expect(forwarderCommand({ node: 'C:\\node.exe', cli: 'C:\\a\u201Cb\\cli.js' }, 'gemini-cli', 'powershell')).toBe(
      "try { & 'C:\\node.exe' 'C:\\a\u201Cb\\cli.js' hook gemini-cli *> $null } catch {}; exit 0",
    );
    expect(forwarderCommand({ node: '/bin/node', cli: '/o\u2019b/cli.js' }, 'codex', 'posix')).toBe(
      "'/bin/node' '/o\u2019b/cli.js' hook codex >/dev/null 2>&1; exit 0",
    );
  });

  it('the recognizer knows the three written shapes for the same agent', () => {
    for (const shell of ['cmd', 'powershell', 'posix'] as const) {
      const cmd = forwarderCommand(shell === 'posix' ? UNIX : WIN, 'codex', shell);
      expect(isForwarderCommand(cmd, 'codex')).toBe(true);
      expect(isForwarderCommand(cmd, 'gemini-cli')).toBe(false);
    }
  });

  it('the recognizer refuses a look-alike the person wrote', () => {
    for (const other of [
      '"C:\\node.exe" "C:\\cli.js" hook codex',
      '"C:\\node.exe" "C:\\cli.js" hook codex >NUL 2>NUL & exit 0 & del x',
      "'/bin/node' '/cli.js' hook codex >/dev/null 2>&1; exit 0; rm -rf ~",
      "try { & 'node' 'cli' hook codex *> $null } catch {}; exit 0; Remove-Item x",
      'node my-own-hook.js',
      42,
      undefined,
    ]) {
      expect(isForwarderCommand(other, 'codex')).toBe(false);
    }
  });
});
