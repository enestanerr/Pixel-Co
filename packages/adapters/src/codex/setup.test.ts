// group: ENT-BAGDASTIRICI
// Codex setup (decision 0032 items 9–12): what levels 1 and 2 write into a temporary CODEX_HOME's
// `hooks.json` and `config.toml`, the files a plan refuses, and an undo that leaves the person's files
// as they were. Every expected text is written out by hand.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { brand } from '@seyir/core';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { HookCommand, SetupInput, SetupPlan } from '../adapter.ts';
import type { PlanNote } from '../claude-code/setup.ts';
import {
  codexSetupWarnings,
  codexTomlHasHooks,
  codexTomlHooksOff,
  inspectCodexSetup,
  maskCodexText,
  planCodexSetup,
  planCodexUndo,
} from './setup.ts';

const PORT = 47_831;
const TOKEN = 'tok-codex-0123456789abcdef';
const COMMAND: HookCommand = { node: '/opt/node/bin/node', cli: '/opt/tool/cli.js' };
const POSIX_CMD = `'/opt/node/bin/node' '/opt/tool/cli.js' hook codex >/dev/null 2>&1; exit 0`;
const WIN_COMMAND: HookCommand = { node: 'C:\\Program Files\\nodejs\\node.exe', cli: 'C:\\tool\\cli.js' };
const WIN_CMD = `"C:\\Program Files\\nodejs\\node.exe" "C:\\tool\\cli.js" hook codex >NUL 2>NUL & exit 0`;
const NAME = brand.mcpServerName;

const ours = (command: string) => ({ type: 'command', command, timeout: 2 });
const TABLE = (port = PORT, token = TOKEN, eol = '\n') =>
  [
    `[mcp_servers.${NAME}]`,
    `url = "http://127.0.0.1:${port}/mcp"`,
    `http_headers = { Authorization = "Bearer ${token}" }`,
  ].join(eol);

/** Our hooks object, written out by hand: one matcherless entry per installed event. */
const OUR_HOOKS = {
  hooks: {
    SessionStart: [{ hooks: [ours(POSIX_CMD)] }],
    PreToolUse: [{ hooks: [ours(POSIX_CMD)] }],
    PostToolUse: [{ hooks: [ours(POSIX_CMD)] }],
    SubagentStart: [{ hooks: [ours(POSIX_CMD)] }],
    SubagentStop: [{ hooks: [ours(POSIX_CMD)] }],
    Stop: [{ hooks: [ours(POSIX_CMD)] }],
    SessionEnd: [{ hooks: [ours(POSIX_CMD)] }],
  },
};
/** The parts a person adds by hand: the key is always the placeholder `<token>`. */
const MANUAL_HOOKS = () => ({
  key: 'setup.manual.part',
  params: { file: HOOKS, text: JSON.stringify(OUR_HOOKS, null, 2) },
});
const MANUAL_TABLE = (port = PORT) => ({
  key: 'setup.manual.part',
  params: {
    file: CONFIG,
    text: [
      `[mcp_servers.${NAME}]`,
      `url = "http://127.0.0.1:${port}/mcp"`,
      'http_headers = { Authorization = "Bearer <token>" }',
    ].join('\n'),
  },
});
/** Every note a plan shows the person, as one text. */
const notesOf = (plan: SetupPlan) => JSON.stringify([plan.summary, plan.warnings, plan.blocked, plan.after]);

let home: string;
let HOOKS: string;
let CONFIG: string;
beforeEach(() => {
  home = fs.mkdtempSync(path.join(os.tmpdir(), 'adapter-codex-setup-'));
  HOOKS = path.join(home, 'codex', 'hooks.json');
  CONFIG = path.join(home, 'codex', 'config.toml');
});
afterEach(() => {
  fs.rmSync(home, { recursive: true, force: true });
});

function input(
  texts: Record<string, string | undefined>,
  opts: { platform?: string; port?: number; token?: string; command?: HookCommand } = {},
): SetupInput {
  return {
    env: { env: { CODEX_HOME: path.join(home, 'codex') }, home, platform: opts.platform ?? 'linux' },
    port: opts.port ?? PORT,
    token: opts.token ?? TOKEN,
    command: opts.command ?? COMMAND,
    texts,
  };
}

/** The text a plan leaves in a file; the Codex setup never removes one, so a removal fails the test. */
const afterOf = (plan: SetupPlan, file: string): string | undefined => {
  const after = plan.files.find((f) => f.file === file)?.after;
  if (after === null) throw new Error(`the plan removes ${file}`);
  return after;
};
function apply(texts: Record<string, string | undefined>, plan: SetupPlan): Record<string, string | undefined> {
  const out = { ...texts };
  for (const f of plan.files) {
    if (f.after === null) out[f.file] = undefined;
    else if (f.after !== undefined) out[f.file] = f.after;
  }
  return out;
}

describe('[ENT-BAGDASTIRICI] Codex setup: a CODEX_HOME that is no one folder, and the shell (A12 gate)', () => {
  const withHome = (value: string): SetupInput => {
    const base = input({});
    return { ...base, env: { ...base.env, env: { CODEX_HOME: value } } };
  };

  it('a relative, drive-relative or network CODEX_HOME blocks both levels and undo, and nothing is written', () => {
    for (const value of ['.codex', 'sub/codex', 'C:codex', '//server/share/codex', '\\\\server\\share\\codex']) {
      for (const plan of [
        planCodexSetup(1, withHome(value)),
        planCodexSetup(2, withHome(value)),
        planCodexUndo(withHome(value)),
      ]) {
        expect(plan.blocked, value).toEqual({ key: 'setup.blocked.agentHome', params: { name: 'CODEX_HOME' } });
        expect(plan.files, value).toEqual([]);
        expect(plan.after, value).toBeUndefined();
      }
    }
  });

  it('an absolute CODEX_HOME, or none, is not blocked for that reason', () => {
    expect(planCodexSetup(1, input({})).blocked).toBeUndefined();
    const none = input({});
    expect(planCodexSetup(1, { ...none, env: { ...none.env, env: {} } }).blocked).toBeUndefined();
    expect(planCodexSetup(1, { ...none, env: { ...none.env, env: { CODEX_HOME: '  ' } } }).blocked).toBeUndefined();
  });

  it('outside Windows a shell other than sh, bash, zsh, dash or ksh is warned about, by its name only', () => {
    const shelled = (shell: string | undefined, platform = 'linux'): PlanNote[] => {
      const base = input({}, { platform });
      return codexSetupWarnings({ ...base, env: { ...base.env, env: { ...base.env.env, SHELL: shell } } });
    };
    for (const shell of ['/bin/sh', '/bin/bash', '/usr/bin/zsh', '/bin/dash', '/bin/ksh', undefined, '']) {
      expect(shelled(shell), String(shell)).toEqual([]);
    }
    expect(shelled('/usr/bin/tcsh')).toEqual([{ key: 'setup.warn.shell', params: { shell: 'tcsh' } }]);
    expect(shelled('/opt/homebrew/bin/fish')).toEqual([{ key: 'setup.warn.shell', params: { shell: 'fish' } }]);
    expect(shelled('/usr/bin/pwsh')).toEqual([{ key: 'setup.warn.shell', params: { shell: 'pwsh' } }]);
    // Only the characters a program name holds reach the note.
    expect(shelled('/x/n<u>`$(id)')).toEqual([{ key: 'setup.warn.shell', params: { shell: 'nuid' } }]);
    // Windows runs hooks with cmd, whatever SHELL says.
    expect(shelled('/usr/bin/tcsh', 'win32')).toEqual([]);
    const plan = planCodexSetup(
      1,
      (() => {
        const base = input({});
        return { ...base, env: { ...base.env, env: { ...base.env.env, SHELL: '/bin/tcsh' } } };
      })(),
    );
    expect(plan.warnings).toEqual([{ key: 'setup.warn.shell', params: { shell: 'tcsh' } }]);
  });
});

describe('[ENT-BAGDASTIRICI] Codex setup level 1: hooks.json', () => {
  it('in an empty home writes one entry for each of the seven events, no matcher, two seconds', () => {
    const plan = planCodexSetup(1, input({}));
    const expected = {
      hooks: {
        SessionStart: [{ hooks: [ours(POSIX_CMD)] }],
        PreToolUse: [{ hooks: [ours(POSIX_CMD)] }],
        PostToolUse: [{ hooks: [ours(POSIX_CMD)] }],
        SubagentStart: [{ hooks: [ours(POSIX_CMD)] }],
        SubagentStop: [{ hooks: [ours(POSIX_CMD)] }],
        Stop: [{ hooks: [ours(POSIX_CMD)] }],
        SessionEnd: [{ hooks: [ours(POSIX_CMD)] }],
      },
    };
    expect(plan).toEqual({
      files: [{ file: HOOKS, after: `${JSON.stringify(expected, null, 2)}\n` }],
      summary: [{ key: 'setup.plan.hooks.add', params: { events: 7 } }],
      warnings: [],
      after: [{ key: 'setup.plan.approveHooks' }],
    });
    expect(afterOf(plan, CONFIG)).toBeUndefined();
  });

  it('on Windows the entry is the cmd form Codex runs with cmd.exe /C', () => {
    const plan = planCodexSetup(1, input({}, { platform: 'win32', command: WIN_COMMAND }));
    const root = JSON.parse(afterOf(plan, HOOKS) ?? '{}');
    expect(root.hooks.Stop).toEqual([{ hooks: [ours(WIN_CMD)] }]);
  });

  it('keeps the person’s own hooks, file layout and other keys; a second plan changes nothing', () => {
    const person = [
      '{',
      '    "description": "demo hooks",',
      '    "hooks": {',
      '        "PreToolUse": [',
      '            {',
      '                "matcher": "^Bash$",',
      '                "hooks": [{ "type": "command", "command": "/home/demo/bin/audit.sh", "timeout": 5 }]',
      '            }',
      '        ]',
      '    }',
      '}',
      '',
    ].join('\r\n');
    const plan = planCodexSetup(1, input({ [HOOKS]: person }));
    const after = afterOf(plan, HOOKS) ?? '';
    const audit = { matcher: '^Bash$', hooks: [{ type: 'command', command: '/home/demo/bin/audit.sh', timeout: 5 }] };
    expect(JSON.parse(after)).toEqual({
      description: 'demo hooks',
      hooks: {
        PreToolUse: [audit, { hooks: [ours(POSIX_CMD)] }],
        SessionStart: [{ hooks: [ours(POSIX_CMD)] }],
        PostToolUse: [{ hooks: [ours(POSIX_CMD)] }],
        SubagentStart: [{ hooks: [ours(POSIX_CMD)] }],
        SubagentStop: [{ hooks: [ours(POSIX_CMD)] }],
        Stop: [{ hooks: [ours(POSIX_CMD)] }],
        SessionEnd: [{ hooks: [ours(POSIX_CMD)] }],
      },
    });
    expect(after).toContain('\r\n    "hooks": {\r\n        "PreToolUse": [');
    expect(after.replaceAll('\r\n', '')).not.toContain('\n');
    expect(after.endsWith('}\r\n')).toBe(true);
    const again = planCodexSetup(1, input({ [HOOKS]: after }));
    expect(again.files).toEqual([{ file: HOOKS, after: undefined }]);
    expect(again.summary).toEqual([{ key: 'setup.plan.nothing' }]);
  });

  it('an entry of ours written from another path is brought to this one, not added twice', () => {
    const old = `'/old/node' '/old/cli.js' hook codex >/dev/null 2>&1; exit 0`;
    const text = JSON.stringify({ hooks: { Stop: [{ hooks: [{ type: 'command', command: old, timeout: 9 }] }] } });
    const root = JSON.parse(afterOf(planCodexSetup(1, input({ [HOOKS]: text })), HOOKS) ?? '{}');
    expect(root.hooks.Stop).toEqual([{ hooks: [ours(POSIX_CMD)] }]);
  });

  it('a file that is not strict JSON, or of another shape, is not written', () => {
    for (const text of ['{ // mine\n "hooks": {} }', '{ "hooks": {}, }', '{ "hooks": ']) {
      const blocked = { key: 'setup.blocked.invalidJsonFile', params: { file: HOOKS } };
      expect(planCodexSetup(1, input({ [HOOKS]: text }))).toEqual({
        files: [],
        summary: [],
        warnings: [],
        blocked,
        after: [MANUAL_HOOKS()],
      });
      expect(planCodexUndo(input({ [HOOKS]: text })).blocked).toEqual(blocked);
    }
    const shape = (text: string) => planCodexSetup(1, input({ [HOOKS]: text })).blocked;
    expect(shape('[]')).toEqual({ key: 'setup.blocked.shapeFile', params: { file: HOOKS, field: 'hooks' } });
    expect(shape('{"hooks": []}')).toEqual({ key: 'setup.blocked.shapeFile', params: { file: HOOKS, field: 'hooks' } });
    expect(shape('{"hooks": {"Stop": {}}}')).toEqual({
      key: 'setup.blocked.shapeFile',
      params: { file: HOOKS, field: 'hooks.Stop' },
    });
    expect(shape('{"hooks": {"Notify": {}}}')).toBeUndefined();
  });

  it('hooks written inline in config.toml block level 1; a hooks switch or a quoted mention does not', () => {
    for (const toml of [
      '[hooks]\n',
      ' [ hooks ] # mine\n',
      '[[hooks.PreToolUse]]\nmatcher = "^Bash$"\n',
      '[hooks.SessionStart]\n',
      'hooks.SessionStart = []\n',
      'hooks = { }\n',
      '"hooks" = {}\n',
    ]) {
      expect(codexTomlHasHooks(toml), toml).toBe(true);
      expect(planCodexSetup(1, input({ [CONFIG]: toml })).blocked).toEqual({
        key: 'setup.blocked.inlineHooks',
        params: { file: CONFIG, hooksFile: HOOKS },
      });
    }
    for (const toml of [
      '[features]\nhooks = false\n',
      '# [hooks]\n',
      'notes = """\n[hooks]\n"""\n',
      '[mcp_servers.hooks]\nurl = "http://x"\n',
      'model = "hooks"\n',
    ]) {
      expect(codexTomlHasHooks(toml), toml).toBe(false);
      expect(planCodexSetup(1, input({ [CONFIG]: toml })).blocked, toml).toBeUndefined();
    }
  });

  it('a path cmd cannot quote safely blocks the plan', () => {
    const bad = { node: 'C:\\100%\\node.exe', cli: 'C:\\tool\\cli.js' };
    expect(planCodexSetup(1, input({}, { platform: 'win32', command: bad })).blocked).toEqual({
      key: 'setup.blocked.hookCommand',
      params: { root: 'C:\\tool\\cli.js' },
    });
  });
});

describe('[ENT-BAGDASTIRICI] Codex setup level 2: config.toml', () => {
  it('in an empty or missing file writes the one table', () => {
    for (const text of [undefined, '']) {
      const plan = planCodexSetup(2, input({ [CONFIG]: text }));
      expect(plan).toEqual({
        files: [{ file: CONFIG, after: `${TABLE()}\n` }],
        summary: [{ key: 'setup.plan.mcp.add', params: { file: CONFIG } }, { key: 'setup.plan.restart' }],
        warnings: [],
      });
    }
  });

  it('adds the table after the person’s file, byte for byte, in its line endings; undo gives the file back', () => {
    const person =
      '# Codex settings\r\nmodel = "gpt-5-codex"\r\n\r\n[mcp_servers.docs]\r\nurl = "https://docs.example.com/mcp"  # docs\r\n';
    const plan = planCodexSetup(2, input({ [CONFIG]: person }));
    const after = afterOf(plan, CONFIG);
    expect(after).toBe(`${person}\r\n${TABLE(PORT, TOKEN, '\r\n')}\r\n`);
    expect(planCodexSetup(2, input({ [CONFIG]: after })).files).toEqual([{ file: CONFIG, after: undefined }]);
    expect(afterOf(planCodexUndo(input({ [CONFIG]: after })), CONFIG)).toBe(person);
  });

  it('a file without a final line break keeps having none, before and after undo', () => {
    const person = 'model = "gpt-5-codex"';
    const after = afterOf(planCodexSetup(2, input({ [CONFIG]: person })), CONFIG);
    expect(after).toBe(`model = "gpt-5-codex"\n\n${TABLE()}`);
    expect(afterOf(planCodexUndo(input({ [CONFIG]: after })), CONFIG)).toBe(person);
  });

  it('brings its own table to the new port and key, and leaves every other line of it alone', () => {
    const before = [
      'model = "x"',
      '',
      `[mcp_servers.${NAME}]`,
      '# added by setup',
      'url = "http://127.0.0.1:40000/mcp"',
      'tool_timeout_sec = 30',
      'http_headers = { Authorization = "Bearer old-token" }',
      '',
      '[profiles.fast]',
      'model = "y"',
      '',
    ].join('\n');
    expect(inspectCodexSetup(input({ [CONFIG]: before })).mcp).toBe('partial');
    const plan = planCodexSetup(2, input({ [CONFIG]: before }));
    expect(plan.summary).toEqual([{ key: 'setup.plan.mcp.update' }, { key: 'setup.plan.restart' }]);
    const after = afterOf(plan, CONFIG);
    expect(after).toBe(
      [
        'model = "x"',
        '',
        `[mcp_servers.${NAME}]`,
        '# added by setup',
        `url = "http://127.0.0.1:${PORT}/mcp"`,
        'tool_timeout_sec = 30',
        `http_headers = { Authorization = "Bearer ${TOKEN}" }`,
        '',
        '[profiles.fast]',
        'model = "y"',
        '',
      ].join('\n'),
    );
    expect(inspectCodexSetup(input({ [CONFIG]: after })).mcp).toBe('on');
    expect(planCodexSetup(2, input({ [CONFIG]: after })).summary).toEqual([{ key: 'setup.plan.nothing' }]);
    // Undo takes the table from its header to its last key, and the blank line before it.
    expect(afterOf(planCodexUndo(input({ [CONFIG]: after })), CONFIG)).toBe(
      'model = "x"\n\n[profiles.fast]\nmodel = "y"\n',
    );
  });

  it('adds the key header right after the address when its own table lacks it', () => {
    const before = `[mcp_servers.${NAME}]\nurl = "http://127.0.0.1:${PORT}/mcp"\nenabled = true\n`;
    expect(afterOf(planCodexSetup(2, input({ [CONFIG]: before })), CONFIG)).toBe(
      `[mcp_servers.${NAME}]\nurl = "http://127.0.0.1:${PORT}/mcp"\nhttp_headers = { Authorization = "Bearer ${TOKEN}" }\nenabled = true\n`,
    );
  });

  it('a table of that name with another address is someone else’s: nothing is written', () => {
    for (const text of [
      `[mcp_servers.${NAME}]\ncommand = "other-mcp"\nargs = ["--stdio"]\n`,
      `[mcp_servers.${NAME}]\nurl = "https://example.com/mcp"\n`,
      `[mcp_servers.${NAME}]\nurl = "http://127.0.0.1:47831/other"\n`,
    ]) {
      expect(planCodexSetup(2, input({ [CONFIG]: text })).blocked).toEqual({
        key: 'setup.plan.mcp.conflict',
        params: { name: NAME },
      });
      expect(inspectCodexSetup(input({ [CONFIG]: text })).mcp).toBe('foreign');
      expect(afterOf(planCodexUndo(input({ [CONFIG]: text })), CONFIG)).toBeUndefined();
    }
  });

  it('a table the lines cannot be sure of is not written', () => {
    const url = `"http://127.0.0.1:${PORT}/mcp"`;
    for (const text of [
      `mcp_servers = { ${NAME} = { url = ${url} } }\n`,
      `[mcp_servers]\n${NAME} = { url = ${url} }\n`,
      `[mcp_servers]\n"${NAME}".url = ${url}\n`,
      `mcp_servers.${NAME}.url = ${url}\n`,
      `[mcp_servers.${NAME}]\nurl = "http://127.0.0.1:1/mcp"\n\n[mcp_servers.${NAME}]\nurl = "http://127.0.0.1:2/mcp"\n`,
      `[mcp_servers.${NAME}]\nurl = ${url}\n[mcp_servers.${NAME}.http_headers]\nAuthorization = "Bearer x"\n`,
      `[[mcp_servers]]\nname = "${NAME}"\n`,
      `[mcp_servers.${NAME}]\nurl = """\nhttp://127.0.0.1:${PORT}/mcp"""\n`,
      `[mcp_servers.${NAME}]\nurl = ${url}\nhttp_headers = { Authorization = "Bearer a", "X-Other" = "b" }\n`,
      `[mcp_servers.${NAME}]\nurl = ${url}\nhttp_headers.Authorization = "Bearer a"\n`,
      'notes = """\nnever closed\n',
      'args = [\n"a",\n',
    ]) {
      expect(planCodexSetup(2, input({ [CONFIG]: text })).blocked, text).toEqual({
        key: 'setup.blocked.shapeFile',
        params: { file: CONFIG, field: `mcp_servers.${NAME}` },
      });
      expect(inspectCodexSetup(input({ [CONFIG]: text })).mcp, text).toBe('foreign');
    }
  });

  it('what only looks like the table is not it: a string, an array, another server’s dotted keys', () => {
    for (const text of [
      `notes = """\n[mcp_servers.${NAME}]\nurl = "x"\n"""\n`,
      `mcp_servers.docs.url = "http://127.0.0.1:9100/mcp"\n`,
      `[mcp_servers.docs]\nargs = [\n  ["a"]\n]\n`,
      `[mcp_servers.${NAME}x]\nurl = "http://127.0.0.1:9100/mcp"\n`,
    ]) {
      expect(afterOf(planCodexSetup(2, input({ [CONFIG]: text })), CONFIG), text).toBe(`${text}\n${TABLE()}\n`);
    }
  });
});

describe('[ENT-BAGDASTIRICI] Codex setup: the part to add by hand when a file is not written', () => {
  it('a hooks.json it may not write comes with our hooks object to add by hand', () => {
    for (const text of ['{ "hooks": {}, }', '[]', '{"hooks": {"Stop": {}}}']) {
      const plan = planCodexSetup(1, input({ [HOOKS]: text }));
      expect(plan.blocked?.params?.file, text).toBe(HOOKS);
      expect(plan.after, text).toEqual([MANUAL_HOOKS()]);
    }
  });

  it('the hooks part is the cmd form on Windows', () => {
    const plan = planCodexSetup(1, input({ [HOOKS]: '{ "hooks": ' }, { platform: 'win32', command: WIN_COMMAND }));
    const text = String(plan.after?.[0]?.params?.text);
    expect(JSON.parse(text).hooks.SessionEnd).toEqual([{ hooks: [ours(WIN_CMD)] }]);
  });

  it('a file it may not read line by line, and that names no such server, comes with our table and `<token>`', () => {
    for (const text of ['notes = """\nnever closed\n', 'args = [\n"a",\n']) {
      const plan = planCodexSetup(2, input({ [CONFIG]: text }));
      expect(plan.blocked, text).toBeDefined();
      expect(plan.after, text).toEqual([MANUAL_TABLE()]);
    }
    const other = planCodexSetup(2, input({ [CONFIG]: 'notes = """\nnever closed\n' }, { port: 50_000 }));
    expect(other.after).toEqual([MANUAL_TABLE(50_000)]);
  });

  it('no part when the file already names the server: a second table of that name would break the file', () => {
    const url = `"http://127.0.0.1:${PORT}/mcp"`;
    for (const text of [
      `mcp_servers.${NAME}.url = ${url}\n`,
      `[mcp_servers.${NAME}]\nurl = ${url}\n\n[mcp_servers.${NAME}]\nurl = ${url}\n`,
      `[mcp_servers]\n${NAME} = { url = ${url} }\n`,
      `[mcp_servers.${NAME}]\nurl = "https://example.com/mcp"\n`,
      `[mcp_servers.${NAME}]\ncommand = "other-mcp"\n`,
    ]) {
      const plan = planCodexSetup(2, input({ [CONFIG]: text }));
      expect(plan.blocked, text).toBeDefined();
      expect(plan.after, text).toBeUndefined();
    }
  });

  it('the real key reaches no note, not even when the person’s file already holds it', () => {
    const withPart = [
      planCodexSetup(1, input({ [HOOKS]: '{ "hooks": ' })),
      planCodexSetup(2, input({ [CONFIG]: `notes = """\nBearer ${TOKEN}\n` })),
    ];
    const named = [
      planCodexSetup(2, input({ [CONFIG]: `[mcp_servers.${NAME}]\nurl = """\nx"""\n` })),
      planCodexSetup(
        2,
        input({
          [CONFIG]: `[mcp_servers.${NAME}]\nurl = "https://example.com/mcp"\nhttp_headers = { Authorization = "Bearer ${TOKEN}" }\n`,
        }),
      ),
    ];
    for (const plan of withPart) expect(plan.after?.length).toBe(1);
    for (const plan of named) expect(plan.after).toBeUndefined();
    for (const plan of [...withPart, ...named]) {
      expect(plan.blocked).toBeDefined();
      expect(notesOf(plan)).not.toContain(TOKEN);
      expect(notesOf(plan)).not.toContain('tok-');
    }
  });

  it('a plan that writes, or is blocked for another reason, has no part to add by hand', () => {
    const manual = (plan: SetupPlan) => (plan.after ?? []).filter((n) => n.key === 'setup.manual.part');
    expect(manual(planCodexSetup(1, input({})))).toEqual([]);
    expect(manual(planCodexSetup(2, input({})))).toEqual([]);
    expect(manual(planCodexSetup(1, input({ [CONFIG]: '[hooks]\n' })))).toEqual([]);
    const bad = { node: 'C:\\100%\\node.exe', cli: 'C:\\tool\\cli.js' };
    expect(manual(planCodexSetup(1, input({}, { platform: 'win32', command: bad })))).toEqual([]);
  });
});

describe('[ENT-BAGDASTIRICI] Codex setup: hooks switched off in config.toml', () => {
  it('`hooks = false` in [features] is read, in its table or as a dotted key', () => {
    for (const toml of [
      '[features]\nhooks = false\n',
      ' [ features ] # flags\nweb_search = true\nhooks = false # off for now\n',
      'features.hooks = false\n',
      'model = "x"\n[features]\n"hooks" = false\n',
      '[profiles.fast]\nmodel = "y"\n\n[features]\r\nhooks = false\r\n',
    ]) {
      expect(codexTomlHooksOff(toml), toml).toBe(true);
    }
  });

  it('a hooks switch that is on, elsewhere or only written in a string is not read as off', () => {
    for (const toml of [
      undefined,
      '',
      '[features]\nhooks = true\n',
      '[features]\nhooks = "false"\n',
      '[features]\nhooks_extra = false\n',
      '[features.extra]\nhooks = false\n',
      '[profiles.fast.features]\nhooks = false\n',
      '[features]\n[other]\nhooks = false\n',
      '[[features]]\nhooks = false\n',
      'notes = """\n[features]\nhooks = false\n"""\n',
      '# [features]\n# hooks = false\n',
    ]) {
      expect(codexTomlHooksOff(toml), String(toml)).toBe(false);
    }
  });

  it('level 1 still writes its hooks and warns; the warning is also there to read without a plan', () => {
    const config = '[features]\nhooks = false\n';
    const plan = planCodexSetup(1, input({ [CONFIG]: config }));
    expect(plan.blocked).toBeUndefined();
    expect(JSON.parse(afterOf(plan, HOOKS) ?? '{}')).toEqual(OUR_HOOKS);
    expect(plan.warnings).toEqual([{ key: 'setup.warn.hooksOff' }]);
    expect(codexSetupWarnings(input({ [CONFIG]: config }))).toEqual([{ key: 'setup.warn.hooksOff' }]);
    // Nothing left to write, or a hooks.json it may not write: the warning stays.
    const written = { [CONFIG]: config, [HOOKS]: afterOf(plan, HOOKS) };
    expect(planCodexSetup(1, input(written)).warnings).toEqual([{ key: 'setup.warn.hooksOff' }]);
    expect(planCodexSetup(1, input({ [CONFIG]: config, [HOOKS]: '{,}' })).warnings).toEqual([
      { key: 'setup.warn.hooksOff' },
    ]);
  });

  it('with hooks on, or no config.toml, there is no warning', () => {
    expect(planCodexSetup(1, input({})).warnings).toEqual([]);
    expect(planCodexSetup(1, input({ [CONFIG]: '[features]\nhooks = true\n' })).warnings).toEqual([]);
    expect(codexSetupWarnings(input({ [CONFIG]: '[profiles.fast.features]\nhooks = false\n' }))).toEqual([]);
  });
});

describe('[ENT-BAGDASTIRICI] Codex setup inspection and undo', () => {
  const personHooks = `${JSON.stringify(
    {
      hooks: { PreToolUse: [{ matcher: '^Bash$', hooks: [{ type: 'command', command: '/home/demo/bin/audit.sh' }] }] },
    },
    null,
    2,
  )}\n`;
  const personToml = '# mine\nmodel = "gpt-5-codex"\n\n[mcp_servers.docs]\nurl = "https://docs.example.com/mcp"\n';

  it('reads off, on, and partial when the path or the port is not this engine’s', () => {
    expect(inspectCodexSetup(input({}))).toEqual({ hooks: 'off', mcp: 'off' });
    let texts: Record<string, string | undefined> = { [HOOKS]: personHooks, [CONFIG]: personToml };
    expect(inspectCodexSetup(input(texts))).toEqual({ hooks: 'off', mcp: 'off' });
    texts = apply(texts, planCodexSetup(1, input(texts)));
    texts = apply(texts, planCodexSetup(2, input(texts)));
    expect(inspectCodexSetup(input(texts))).toEqual({ hooks: 'on', mcp: 'on' });
    expect(inspectCodexSetup(input(texts, { port: 50_000 }))).toEqual({ hooks: 'on', mcp: 'partial' });
    expect(inspectCodexSetup(input(texts, { token: 'tok-other' })).mcp).toBe('partial');
    const moved = { node: '/usr/bin/node', cli: '/srv/tool/cli.js' };
    expect(inspectCodexSetup(input(texts, { command: moved })).hooks).toBe('partial');
    const one = JSON.stringify({ hooks: { Stop: [{ hooks: [ours(POSIX_CMD)] }] } });
    expect(inspectCodexSetup(input({ [HOOKS]: one })).hooks).toBe('partial');
    expect(inspectCodexSetup(input({ [HOOKS]: '{ not json' })).hooks).toBe('off');
  });

  it('undo takes out only its own entries and table; the person’s files come back as they were', () => {
    let texts: Record<string, string | undefined> = { [HOOKS]: personHooks, [CONFIG]: personToml };
    texts = apply(texts, planCodexSetup(1, input(texts)));
    texts = apply(texts, planCodexSetup(2, input(texts)));
    const undo = planCodexUndo(input(texts));
    expect(undo.summary).toEqual([
      { key: 'setup.undo.hooks', params: { count: 7 } },
      { key: 'setup.undo.mcp', params: { file: CONFIG } },
      { key: 'setup.plan.restart' },
    ]);
    texts = apply(texts, undo);
    expect(texts[HOOKS]).toBe(personHooks);
    expect(texts[CONFIG]).toBe(personToml);
    expect(planCodexUndo(input(texts)).files.filter((f) => f.after !== undefined)).toEqual([]);
  });

  it('an undo in an empty home has nothing to do; a file it cannot read safely is left with a warning', () => {
    expect(planCodexUndo(input({}))).toEqual({ files: [], summary: [{ key: 'setup.undo.nothing' }], warnings: [] });
    const twice = `${TABLE()}\n\n${TABLE(1)}\n`;
    const undo = planCodexUndo(input({ [CONFIG]: twice }));
    expect(undo.files).toEqual([{ file: CONFIG, after: undefined }]);
    expect(undo.warnings).toEqual([
      { key: 'setup.blocked.shapeFile', params: { file: CONFIG, field: `mcp_servers.${NAME}` } },
    ]);
  });
});

describe('[ENT-BAGDASTIRICI] Codex setup difference on screen', () => {
  it('hides the token and every string value of the person in config.toml, but the names and our address', () => {
    const text = [
      '# mine',
      '[mcp_servers.docs]',
      'url = "https://docs.example.com/mcp"',
      'http_headers = { Authorization = "Bearer person-secret" }',
      "env = { API_KEY = 'sk-person' }",
      '"quoted.key" = "v"',
      '',
      `[mcp_servers.${NAME}]`,
      `url = "http://127.0.0.1:${PORT}/mcp"`,
      `http_headers = { Authorization = "Bearer ${TOKEN}" }`,
      '',
    ].join('\n');
    expect(maskCodexText(text, TOKEN)).toBe(
      [
        '# mine',
        '[mcp_servers.docs]',
        'url = "«gizli»"',
        'http_headers = { Authorization = "«gizli»" }',
        'env = { API_KEY = "«gizli»" }',
        '"quoted.key" = "«gizli»"',
        '',
        `[mcp_servers.${NAME}]`,
        `url = "http://127.0.0.1:${PORT}/mcp"`,
        'http_headers = { Authorization = "«gizli»" }',
        '',
      ].join('\n'),
    );
  });

  it('hides the person’s hook commands and matchers in hooks.json, not the names or our command', () => {
    const text = JSON.stringify({
      hooks: {
        Stop: [
          {
            matcher: 'x',
            hooks: [
              { type: 'command', command: `/home/demo/bin/audit.sh --key ${TOKEN}`, timeout: 5 },
              { type: 'command', command: POSIX_CMD, timeout: 2 },
            ],
          },
        ],
      },
    });
    expect(maskCodexText(text, TOKEN)).toBe(
      JSON.stringify({
        hooks: {
          Stop: [
            {
              matcher: '«gizli»',
              hooks: [
                { type: 'command', command: '«gizli»', timeout: 5 },
                { type: 'command', command: POSIX_CMD, timeout: 2 },
              ],
            },
          ],
        },
      }),
    );
  });
});
