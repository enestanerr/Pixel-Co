// group: GUV-YEREL
// Programs are started by absolute path: a project folder cannot slip its own powershell.exe or
// bash.exe in front of the system's (TH-11). Paths below are made up; nothing is started.
import { describe, expect, it } from 'vitest';
import {
  browserCommand,
  cliStatusCommand,
  findGitBash,
  findOnPath,
  guardProgramLookup,
  statusShell,
  windowsPowerShell,
} from '../src/programs.ts';

const files = (...present: string[]) => {
  const set = new Set(present.map((p) => p.toLowerCase()));
  return (p: string) => set.has(p.toLowerCase());
};

describe('[GUV-YEREL] programs are found by absolute path', () => {
  it('on Windows the current folder is taken out of program lookup for the CLI and its children', () => {
    const env: Record<string, string | undefined> = { PATH: 'x' };
    guardProgramLookup(env, 'win32');
    expect(env.NoDefaultCurrentDirectoryInExePath).toBe('1');
    const other: Record<string, string | undefined> = {};
    guardProgramLookup(other, 'linux');
    expect(other).toEqual({});
  });

  it('PowerShell comes from the system folder, never by bare name', () => {
    expect(windowsPowerShell({ SystemRoot: 'D:\\Win' })).toBe(
      'D:\\Win\\System32\\WindowsPowerShell\\v1.0\\powershell.exe',
    );
    expect(windowsPowerShell({ SystemRoot: '.\\evil' })).toBe(
      'C:\\Windows\\System32\\WindowsPowerShell\\v1.0\\powershell.exe',
    );
    expect(windowsPowerShell({})).toBe('C:\\Windows\\System32\\WindowsPowerShell\\v1.0\\powershell.exe');
  });

  it('the browser opener is an absolute program on every platform, or nothing', () => {
    const [cmd, args] =
      browserCommand("http://127.0.0.1:47318/?code=a'b", 'win32', { SystemRoot: 'C:\\Windows' }) ?? [];
    expect(cmd).toBe('C:\\Windows\\System32\\WindowsPowerShell\\v1.0\\powershell.exe');
    const script = Buffer.from(args?.[3] ?? '', 'base64').toString('utf16le');
    expect(script).toBe("Start-Process 'http://127.0.0.1:47318/?code=a''b'");
    expect(browserCommand('http://x', 'darwin', {})?.[0]).toBe('/usr/bin/open');
    expect(browserCommand('http://x', 'linux', { PATH: '.:/usr/bin' }, files('/usr/bin/xdg-open'))?.[0]).toBe(
      '/usr/bin/xdg-open',
    );
    expect(browserCommand('http://x', 'linux', { PATH: '.:bin' }, files('xdg-open', 'bin/xdg-open'))).toBeUndefined();
  });

  it('a relative or empty PATH entry is never searched', () => {
    expect(findOnPath('xdg-open', { PATH: ':.:tools:/opt/x' }, files('xdg-open', 'tools/xdg-open'))).toBeUndefined();
    expect(findOnPath('xdg-open', { PATH: ':.:/opt/x' }, files('/opt/x/xdg-open'))).toBe('/opt/x/xdg-open');
  });

  it('Git Bash: the configured path, then next to git, then the usual folders; never WSL or a relative folder', () => {
    const git = 'C:\\Program Files\\Git';
    expect(findGitBash({ CLAUDE_CODE_GIT_BASH_PATH: 'E:\\Tools\\bash.exe' }, files('E:\\Tools\\bash.exe'))).toBe(
      'E:\\Tools\\bash.exe',
    );
    expect(
      findGitBash(
        { PATH: `.;C:\\Windows\\System32;${git}\\cmd` },
        files(`${git}\\cmd\\git.exe`, `${git}\\bin\\bash.exe`),
      ),
    ).toBe(`${git}\\bin\\bash.exe`);
    // bash.exe in System32 is the WSL launcher; a project folder on PATH is skipped.
    expect(
      findGitBash(
        { PATH: '.;repo\\bin;C:\\Windows\\System32' },
        files('bash.exe', 'repo\\bin\\git.exe', 'repo\\bin\\bash.exe', 'C:\\Windows\\System32\\bash.exe'),
      ),
    ).toBeUndefined();
    expect(findGitBash({ ProgramFiles: 'C:\\Program Files' }, files(`${git}\\bin\\bash.exe`))).toBe(
      `${git}\\bin\\bash.exe`,
    );
    expect(findGitBash({ CLAUDE_CODE_GIT_BASH_PATH: 'bash.exe' }, files('bash.exe'))).toBeUndefined();
  });

  it('the status line runs node and the CLI file by absolute path, quoted, with forward slashes', () => {
    expect(
      cliStatusCommand('C:\\Program Files\\nodejs\\node.exe', 'C:\\Users\\demo\\tool\\apps\\cli\\src\\bin.ts'),
    ).toBe("'C:/Program Files/nodejs/node.exe' 'C:/Users/demo/tool/apps/cli/src/bin.ts' statusline");
    expect(cliStatusCommand('/usr/bin/node', "/home/o'neil/apps/cli/src/bin.ts")).toBe(
      "'/usr/bin/node' '/home/o'\\''neil/apps/cli/src/bin.ts' statusline",
    );
  });

  it('the status line shell is Git Bash on Windows and /bin/sh elsewhere', () => {
    expect(statusShell('linux', {})).toBe('/bin/sh');
    expect(statusShell('win32', {}, files())).toBeUndefined();
  });
});
