// group: ENT-BAGDASTIRICI
// The adapter contract (docs/16 §7): the same suite runs on every adapter in the registry. Each adapter
// has a case below, written by hand: a folder that makes it "installed", one hook body of an event the
// setup installs with the drafts it must give, and the person's own files the setup must leave as they
// were after undo. An adapter without a case fails the suite.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { type Draft, SeyirEvent, ToolCategory } from '@seyir/core';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { AdapterEnv, AdapterKind, AgentAdapter, SetupInput, SetupPlan } from './adapter.ts';
import { ADAPTERS } from './registry.ts';

interface ContractCase {
  /** The environment that points the agent's folders into the temporary home. */
  env: (home: string) => Record<string, string>;
  /** Makes the agent's folder, so `detect` sees it installed. */
  install: (home: string) => void;
  /** A hook body of an installed event and the drafts it gives (fields that must match). */
  hook: { body: unknown; drafts: Partial<Draft>[] };
  /** Hook events that carry the prompt or the whole model request: never installed (decision 0032 item 5). */
  neverInstalled: readonly string[];
  /** The person's own files before setup, by absolute path. */
  personFiles: (home: string) => Record<string, string>;
  /** Whether a file is back as it was after setup and undo. */
  same: (before: string | undefined, after: string | undefined) => boolean;
}

const jsonEqual = (a: string | undefined, b: string | undefined): boolean => {
  if (a === undefined || b === undefined) return a === b;
  try {
    return JSON.stringify(JSON.parse(a)) === JSON.stringify(JSON.parse(b));
  } catch {
    return false;
  }
};

const CASES: Record<AdapterKind, ContractCase | undefined> = {
  'claude-code': {
    env: (home) => ({ CLAUDE_CONFIG_DIR: path.join(home, 'cc') }),
    install: (home) => fs.mkdirSync(path.join(home, 'cc'), { recursive: true }),
    hook: {
      body: {
        session_id: 's-1',
        hook_event_name: 'PreToolUse',
        cwd: '/work/shop',
        tool_name: 'Read',
        tool_use_id: 'tu-1',
        tool_input: { file_path: 'src/a.ts' },
      },
      drafts: [
        {
          kind: 'tool.started',
          sessionId: 's-1',
          agent: 'claude-code',
          channel: 'hook',
          toolUseId: 'tu-1',
          tool: 'Read',
          category: 'read',
        },
      ],
    },
    // Claude Code's prompt hook carries only the length and a filtered preview (docs/06 §2).
    neverInstalled: [],
    personFiles: (home) => ({
      [path.join(home, 'cc', 'settings.json')]:
        '{\n  "model": "opus",\n  "permissions": { "allow": ["Bash(ls)"] }\n}\n',
    }),
    same: jsonEqual,
  },
  codex: {
    env: (home) => ({ CODEX_HOME: path.join(home, 'codex') }),
    install: (home) => fs.mkdirSync(path.join(home, 'codex'), { recursive: true }),
    hook: {
      body: {
        session_id: 's-1',
        transcript_path: '/home/demo/.codex/sessions/2026/11/22/rollout-2026-11-22T10-15-03-s-1.jsonl',
        cwd: '/work/shop',
        hook_event_name: 'PreToolUse',
        model: 'gpt-5-codex',
        turn_id: 't-1',
        tool_name: 'apply_patch',
        tool_use_id: 'call-1',
        tool_input: { command: '*** Begin Patch\n*** Update File: src/a.ts\n@@\n-a\n+b\n*** End Patch\n' },
      },
      drafts: [
        {
          kind: 'tool.started',
          sessionId: 's-1',
          agent: 'codex',
          channel: 'hook',
          toolUseId: 'call-1',
          tool: 'apply_patch',
          category: 'edit',
          target: 'src/a.ts',
          paths: ['src/a.ts'],
        },
      ],
    },
    neverInstalled: ['UserPromptSubmit', 'PreModelRequest', 'PostModelRequest'],
    personFiles: (home) => ({
      [path.join(home, 'codex', 'hooks.json')]: JSON.stringify(
        {
          hooks: {
            PreToolUse: [
              {
                matcher: '^Bash$',
                hooks: [{ type: 'command', command: '/home/demo/bin/audit.sh', timeout: 5 }],
              },
            ],
          },
        },
        null,
        2,
      ),
      [path.join(home, 'codex', 'config.toml')]:
        '# my settings\nmodel = "gpt-5-codex"\n\n[mcp_servers.docs]\nurl = "https://docs.example/mcp"\n',
    }),
    // config.toml is edited line by line, so it must come back byte for byte; hooks.json as the same JSON.
    same: (a, b) => (a?.trimStart().startsWith('{') ? jsonEqual(a, b) : a === b),
  },
  'gemini-cli': {
    env: (home) => ({ GEMINI_CLI_HOME: path.join(home, 'gh') }),
    install: (home) => fs.mkdirSync(path.join(home, 'gh', '.gemini'), { recursive: true }),
    hook: {
      body: {
        session_id: 's-1',
        transcript_path: '/home/demo/.gemini/tmp/shop/chats/session-2026-11-22T10-15-8f2c1a7e.jsonl',
        cwd: '/work/shop',
        hook_event_name: 'BeforeTool',
        timestamp: '2026-11-22T10:15:20.123Z',
        tool_name: 'read_file',
        tool_input: { file_path: 'src/a.ts' },
      },
      // The body names no call: the id comes from the adapter's own matcher and is not compared here.
      drafts: [
        {
          kind: 'tool.started',
          sessionId: 's-1',
          agent: 'gemini-cli',
          channel: 'hook',
          tool: 'read_file',
          category: 'read',
          target: 'src/a.ts',
          paths: ['src/a.ts'],
        },
      ],
    },
    neverInstalled: ['BeforeAgent', 'BeforeModel', 'AfterModel', 'BeforeToolSelection'],
    personFiles: (home) => ({
      [path.join(home, 'gh', '.gemini', 'settings.json')]: JSON.stringify(
        {
          general: { vimMode: true },
          hooks: {
            BeforeTool: [
              {
                matcher: 'run_shell_command',
                hooks: [{ type: 'command', name: 'audit', command: '/home/demo/bin/audit.sh', timeout: 5000 }],
              },
            ],
          },
          mcpServers: { docs: { httpUrl: 'https://docs.example/mcp' } },
        },
        null,
        2,
      ),
    }),
    same: jsonEqual,
  },
};

const PORT = 47_831;
const TOKEN = 'tok-contract-0123456789abcdef';
const COMMAND = { node: '/opt/node/bin/node', cli: '/opt/tool/cli.js' };

let home: string;
beforeEach(() => {
  home = fs.mkdtempSync(path.join(os.tmpdir(), 'adapter-contract-'));
});
afterEach(() => {
  fs.rmSync(home, { recursive: true, force: true });
});

const envOf = (c: ContractCase): AdapterEnv => ({ env: c.env(home), home, platform: 'linux' });

/** Writes a plan into the texts as the engine would, without touching a disk. */
function apply(texts: Record<string, string | undefined>, plan: SetupPlan): Record<string, string | undefined> {
  const out = { ...texts };
  for (const f of plan.files) {
    if (f.after === null) out[f.file] = undefined;
    else if (f.after !== undefined) out[f.file] = f.after;
  }
  return out;
}

const changes = (plan: SetupPlan) => plan.files.filter((f) => f.after !== undefined);

/** Every draft is a valid event once the engine stamps it. */
function valid(drafts: readonly Draft[]): boolean {
  return drafts.every((d) => SeyirEvent.safeParse({ ...d, id: 'e-1', ts: 1 }).success);
}

const GARBAGE: unknown[] = [
  null,
  undefined,
  42,
  'text',
  [],
  {},
  { hook_event_name: 'NoSuchEvent', session_id: 's-1' },
  { hook_event_name: 42, session_id: {} },
];

describe('[ENT-BAGDASTIRICI] every adapter in the registry has a contract case', () => {
  it('the registry holds Claude Code and no kind twice', () => {
    const kinds = ADAPTERS.map((a) => a.kind);
    expect(kinds).toContain('claude-code');
    expect(new Set(kinds).size).toBe(kinds.length);
  });

  for (const a of ADAPTERS) {
    it(`${a.kind} has a hand-written case`, () => {
      expect(CASES[a.kind]).toBeDefined();
    });
  }
});

for (const adapter of ADAPTERS) {
  const c = CASES[adapter.kind];
  if (!c) continue;
  describeAdapter(adapter, c);
}

function describeAdapter(a: AgentAdapter, c: ContractCase): void {
  describe(`[ENT-BAGDASTIRICI] ${a.kind} keeps the adapter contract`, () => {
    it('its capabilities match the channels it has', () => {
      expect(a.capabilities.hooks).toBe(a.hooks !== undefined);
      expect(a.capabilities.history).toBe(a.history !== undefined);
      if (a.hooks) expect(a.hooks.path).toBe(`/ingest/${a.kind}/hooks`);
      // Claude Code's telemetry keeps its first path; any other agent's comes on its own (decision 0032 item 3).
      if (a.otlp) expect(a.otlp.path).toBe(a.kind === 'claude-code' ? '/ingest/otlp' : `/ingest/${a.kind}/otlp`);
      if (a.capabilities.guard) expect(a.kind).toBe('claude-code');
    });

    it('is not installed in an empty home, and is once its folder is there', () => {
      expect(a.detect(envOf(c)).installed).toBe(false);
      c.install(home);
      const seen = a.detect(envOf(c));
      expect(seen.installed).toBe(true);
      expect(path.resolve(seen.configDir).startsWith(path.resolve(home))).toBe(true);
    });

    it('maps a hook body of an installed event into valid drafts of its own kind', () => {
      if (!a.hooks) return;
      const drafts = a.hooks.map(c.hook.body);
      expect(drafts).toHaveLength(c.hook.drafts.length);
      c.hook.drafts.forEach((want, i) => {
        expect(drafts[i]).toMatchObject(want);
      });
      expect(valid(drafts)).toBe(true);
      expect(drafts.every((d) => d.agent === a.kind)).toBe(true);
      const check = a.hooks.check(c.hook.body);
      expect(check.unknown).toBeUndefined();
      expect(check.missing).toBeUndefined();
      const name = (c.hook.body as { hook_event_name?: string }).hook_event_name;
      expect(a.hooks.events).toContain(name);
    });

    it('skips what it does not know and never throws', () => {
      for (const body of GARBAGE) {
        expect(() => a.hooks?.check(body)).not.toThrow();
        expect(a.hooks?.map(body) ?? []).toEqual([]);
        expect(() => a.otlp?.checkLogs(body)).not.toThrow();
        expect(a.otlp?.mapLogs(body) ?? []).toEqual([]);
        expect(() => a.describeTool('NoSuchTool', (body ?? {}) as never)).not.toThrow();
      }
      expect(ToolCategory.safeParse(a.describeTool('NoSuchTool', {}).category).success).toBe(true);
    });

    it('never installs the hooks that carry the prompt or the model request', () => {
      for (const name of c.neverInstalled) expect(a.hooks?.events ?? []).not.toContain(name);
    });

    it('reads history lines it does not know as unrecognized, without events', () => {
      if (!a.history) return;
      const file = { path: path.join(home, 'x.jsonl'), sessionId: 's-9', size: 0, mtimeMs: 0 };
      const parser = a.history.parser(file, false);
      for (const line of ['not json', '{}', '[1,2]', '{"type":"no-such-type"}']) parser.push(line);
      const { events, stats } = parser.finish();
      expect(events).toEqual([]);
      expect(stats.lines).toBe(4);
      expect(stats.recognized).toBe(0);
    });

    it('a setup plan made twice changes nothing the second time, and undo leaves the person’s files as they were', () => {
      if (!a.setup) return;
      c.install(home);
      const env = envOf(c);
      const before: Record<string, string | undefined> = c.personFiles(home);
      const input = (texts: Record<string, string | undefined>): SetupInput => ({
        env,
        port: PORT,
        token: TOKEN,
        command: COMMAND,
        texts,
      });
      for (const file of Object.keys(before)) expect(a.setup.files(env)).toContain(file);

      let texts = { ...before };
      for (const level of a.setup.levels) {
        const plan = a.setup.plan(level, input(texts));
        expect(plan.blocked).toBeUndefined();
        expect(changes(plan).length).toBeGreaterThan(0);
        for (const f of changes(plan)) {
          expect(a.setup.files(env)).toContain(f.file);
          if (typeof f.after === 'string') expect(a.setup.mask(f.after, TOKEN)).not.toContain(TOKEN);
        }
        texts = apply(texts, plan);
        expect(changes(a.setup.plan(level, input(texts)))).toEqual([]);
      }
      expect(a.setup.inspect(input(texts)).hooks).toBe('on');

      const undo = a.setup.undo(input(texts));
      expect(undo.blocked).toBeUndefined();
      texts = apply(texts, undo);
      for (const [file, text] of Object.entries(before)) expect(c.same(text, texts[file])).toBe(true);
      expect(a.setup.inspect(input(texts)).hooks).toBe('off');
      expect(changes(a.setup.undo(input(texts)))).toEqual([]);
    });
  });
}
