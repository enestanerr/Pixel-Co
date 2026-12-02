// `setup [--agent <kind>] [--level 1|2|3] [--contract <dir>] [--undo] [--status-line] [--yes]` (docs/04 §5,
// docs/06 §7, docs/12 §6): the wizard's command line face. It shows the summary, the warnings and the
// difference, asks, and writes only after a yes. With an engine running it goes through the
// engine's routes; without one it runs the same setup code here, against the port the engine will
// listen on. `--agent` picks the agent whose files are set up (Claude Code when left out); the
// others have levels 1 and 2 only (decision 0032 annex 11).
//
// Two targets share the flow. The agent: hooks, the status line and (level 2) the MCP entry in the
// agent's own files; level 3 installs the plugin with the agent's own `plugin` commands, shown
// before the confirmation like the differences, and takes out of the files what the plugin brings. A project's contract section: `--contract <dir>` alone adds it to (with
// `--undo`, takes it out of) the instruction file in that folder; with `--level` as well, the agent
// is set up first and the contract after it, each with its own confirmation.
import path from 'node:path';
import {
  brand,
  commandFailedAt,
  commandFailedBackedUp,
  type Lang,
  SetupAgentKind,
  type SetupApplied,
  type SetupPlan,
  type SetupWritten,
  t,
  visibleControls,
} from '@seyir/core';
import {
  agentDisplayName,
  DB_FILE,
  EngineClient,
  ensureHome,
  findEngine,
  isRemotePath,
  loadOrCreateToken,
  type PlannedChange,
  PluginHeard,
  projectId,
  readConfig,
  renderSetupPlan,
  resolvePort,
  SetupService,
  SqliteStore,
  SystemClock,
  UlidSource,
} from '@seyir/engine';
import { agentLine, homeOf, shownAgents } from './common.ts';
import type { CliIo } from './main.ts';

type Ran = NonNullable<SetupApplied['commands']>;
/** The agent's files as they were before the commands ran (level 3). */
type Kept = NonNullable<SetupApplied['backups']>;

type Outcome =
  | { ok: true; files: SetupWritten[]; commands?: Ran; backups?: Kept }
  | { ok: false; reason: 'plan' | 'changed' | 'write' | 'engine'; commands?: Ran }
  /**
   * The command at `index` failed: those before it ran, the rest did not. `backedUp`: the agent's
   * files were copied first; `backups` names the copies when they are known (no engine in between).
   */
  | { ok: false; reason: 'command'; index: number; backedUp: boolean; backups?: Kept };

interface Backend {
  plan(statusLine: boolean, level: 1 | 2 | 3, agent: SetupAgentKind): Promise<SetupPlan | undefined>;
  undo(agent: SetupAgentKind): Promise<SetupPlan | undefined>;
  contractPlan(root: string): Promise<SetupPlan | undefined>;
  contractUndo(root: string): Promise<SetupPlan | undefined>;
  apply(planId: string): Promise<Outcome>;
  close(): void;
}

function written(out: {
  file: string;
  backup?: string | undefined;
  files?: SetupWritten[] | undefined;
}): SetupWritten[] {
  return out.files ?? [{ file: out.file, ...(out.backup ? { backup: out.backup } : {}) }];
}

function engineBackend(client: EngineClient, lang: Lang): Backend {
  return {
    plan: async (statusLine, level, agent) => {
      const r = await client.setupPlan({ agent, level, ...(statusLine ? { statusLine } : {}) }, lang);
      return r.ok ? r.data : undefined;
    },
    undo: async (agent) => {
      const r = await client.setupUndo(lang, agent);
      return r.ok ? r.data : undefined;
    },
    contractPlan: async (root) => {
      const r = await client.contractPlan(projectId(root), root, lang);
      return r.ok ? r.data : undefined;
    },
    contractUndo: async (root) => {
      const r = await client.contractUndo(projectId(root), root, lang);
      return r.ok ? r.data : undefined;
    },
    apply: async (planId) => {
      const r = await client.setupApply(planId);
      if (r.ok) {
        return {
          ok: true,
          files: written(r.data),
          ...(r.data.commands ? { commands: r.data.commands } : {}),
          ...(r.data.backups ? { backups: r.data.backups } : {}),
        };
      }
      const index = r.status === 503 ? commandFailedAt(r.detail) : undefined;
      if (index !== undefined) {
        return { ok: false, reason: 'command', index, backedUp: commandFailedBackedUp(r.detail) };
      }
      if (r.status === 409 && (r.detail === 'changed' || r.detail === 'plan')) return { ok: false, reason: r.detail };
      return { ok: false, reason: r.status === 503 ? 'write' : 'engine' };
    },
    close: () => {},
  };
}

function localBackend(io: CliIo, lang: Lang, home: string): Backend {
  const clock = new SystemClock();
  const store = SqliteStore.open(path.join(home, DB_FILE), { clock });
  const port = resolvePort(io.env, readConfig(home)).port;
  // What the engine last heard from the plugin's own hooks and MCP entry, as it kept it.
  const heard = new PluginHeard({ clock, store });
  const svc = new SetupService({
    store,
    clock,
    ids: new UlidSource(clock),
    token: loadOrCreateToken(home),
    port: () => port,
    home,
    env: io.env,
    userHome: io.home,
    ...(io.statusCommand ? { statusCommand: io.statusCommand } : {}),
    ...(io.hookCommand ? { hookCommand: io.hookCommand } : {}),
    ...(io.commandRunner ? { runner: io.commandRunner } : {}),
    ...(io.pluginRoot !== undefined ? { pluginRoot: io.pluginRoot } : {}),
    heard: (route) => heard.last('claude-code', route),
  });
  const shown = (p: PlannedChange | undefined) => (p ? renderSetupPlan(lang, p) : undefined);
  return {
    plan: async (statusLine, level, agent) =>
      shown(
        agent === 'claude-code'
          ? svc.plan({ statusLine, level })
          : level === 3
            ? undefined
            : svc.planAgent(agent, level),
      ),
    undo: async (agent) => shown(agent === 'claude-code' ? svc.undo() : svc.undoAgent(agent)),
    contractPlan: async (root) => renderSetupPlan(lang, svc.planContract(root, lang)),
    contractUndo: async (root) => renderSetupPlan(lang, svc.undoContract(root)),
    apply: async (planId) => {
      const out = await svc.applyPlan(planId);
      if (out.ok) {
        return {
          ok: true,
          files: written(out),
          ...(out.commands ? { commands: out.commands } : {}),
          ...(out.backups ? { backups: out.backups } : {}),
        };
      }
      if (out.reason !== 'command') return out;
      const backups = out.backups ?? [];
      return {
        ok: false,
        reason: 'command',
        index: out.index,
        backedUp: backups.length > 0,
        ...(backups.length > 0 ? { backups } : {}),
      };
    },
    close: () => store.close(),
  };
}

const YES = /^(e|evet|y|yes)$/i;

/**
 * Writes a text the plan carries, line by line, with every control character shown as `\uXXXX`:
 * a difference shows what a project's file holds, and an escape sequence in it (a terminal command,
 * a clipboard write) must reach the terminal as text, never run there.
 */
function say(write: (line: string) => void, text: string): void {
  for (const line of text.split('\n')) write(visibleControls(line));
}

/** Shows one plan, asks, applies it. 0 when it was applied, cancelled or had nothing to do. */
async function runPlan(
  plan: SetupPlan | undefined,
  backend: Backend,
  io: CliIo,
  lang: Lang,
  yes: boolean,
): Promise<{ code: number; applied: boolean }> {
  if (!plan) {
    io.err(t(lang, 'cli.engine.noAnswer'));
    return { code: 1, applied: false };
  }
  const out = (text: string) => say(io.out, text);
  const err = (text: string) => say(io.err, text);
  for (const w of plan.warnings) err(t(lang, 'cli.setup.warning', { text: w.text }));
  if (plan.blocked) {
    err(plan.blocked.text);
    // What is left to do by hand: the part to add, with a placeholder for the key.
    for (const n of plan.after ?? []) out(n.text);
    return { code: 1, applied: false };
  }
  for (const s of plan.summary) out(s.text);
  // Level 3: the commands, each with what it does; the person runs them when the engine cannot.
  const commands = plan.commands ?? [];
  if (commands.length > 0) {
    io.out('');
    out(
      plan.commandsBy === 'person'
        ? t(lang, 'cli.setup.commandsByPerson', { app: brand.name })
        : t(lang, 'cli.setup.commands'),
    );
    for (const c of commands) {
      // Indented under the heading: the command as typed, then what it does.
      out(`  ${c.text}`);
      out(`    ${c.note.text}`);
    }
  }
  if (plan.planId === undefined) return { code: 0, applied: false };
  for (const change of plan.changes) {
    io.out('');
    out(t(lang, 'cli.setup.file', { file: change.file }));
    out(change.diff.replace(/\n$/, ''));
  }
  io.out('');
  if (!yes) {
    const answer = io.ask ? await io.ask(`${t(lang, 'cli.setup.confirm')} `) : undefined;
    if (answer === undefined) {
      io.err(t(lang, 'cli.setup.needYes'));
      return { code: 1, applied: false };
    }
    if (!YES.test(answer.trim())) {
      io.out(t(lang, 'cli.setup.cancelled'));
      return { code: 0, applied: false };
    }
  }
  const done = await backend.apply(plan.planId);
  const ran = (list: Ran | undefined) => {
    for (const c of list ?? []) if (c.ok) out(t(lang, 'cli.setup.ran', { command: c.argv.join(' ') }));
  };
  const kept = (list: Kept | undefined) => {
    for (const k of list ?? []) out(t(lang, 'cli.setup.backup', { backup: k.backup }));
  };
  if (!done.ok) {
    if (done.reason === 'command') {
      // What ran, the one that failed, and what was never started: exactly what was done.
      const failed = done.backedUp ? 'cli.setup.commandFailed.backup' : 'cli.setup.commandFailed';
      commands.forEach((c, i) => {
        if (i < done.index) out(t(lang, 'cli.setup.ran', { command: c.text }));
        else if (i === done.index) err(t(lang, failed, { command: c.text }));
        else err(t(lang, 'cli.setup.notRun', { command: c.text }));
      });
      kept(done.backups);
      return { code: 1, applied: false };
    }
    ran(done.commands);
    const key =
      done.reason === 'changed'
        ? 'cli.setup.changed'
        : done.reason === 'plan'
          ? 'cli.setup.expired'
          : done.reason === 'write'
            ? 'cli.setup.writeFailed'
            : 'cli.engine.noAnswer';
    io.err(t(lang, key));
    return { code: 1, applied: false };
  }
  ran(done.commands);
  kept(done.backups);
  for (const f of done.files) {
    out(t(lang, f.removed ? 'cli.setup.removed' : 'cli.setup.applied', { file: f.file }));
    if (f.backup) out(t(lang, 'cli.setup.backup', { backup: f.backup }));
  }
  // What the person still does inside the agent (Codex: approve the new hooks).
  for (const n of plan.after ?? []) out(n.text);
  return { code: 0, applied: true };
}

export async function runSetup(args: readonly string[], io: CliIo, lang: Lang): Promise<number> {
  let undo = false;
  let statusLine = false;
  let yes = false;
  let level: 1 | 2 | 3 | undefined;
  let contract: string | undefined;
  let kind: SetupAgentKind = 'claude-code';
  for (let i = 0; i < args.length; i++) {
    const a = args[i];
    if (a === '--agent' && args[i + 1] !== undefined) {
      const value = SetupAgentKind.safeParse(args[++i]);
      if (!value.success) {
        io.err(t(lang, 'cli.setup.agent', { agent: args[i] ?? '', choices: SetupAgentKind.options.join(', ') }));
        return 2;
      }
      kind = value.data;
    } else if (a === '--undo') undo = true;
    else if (a === '--status-line') statusLine = true;
    else if (a === '--yes' || a === '-y') yes = true;
    else if (a === '--level' && args[i + 1] !== undefined) {
      const value = args[++i];
      if (value !== '1' && value !== '2' && value !== '3') {
        io.err(t(lang, 'cli.setup.level', { level: value ?? '' }));
        return 2;
      }
      level = value === '1' ? 1 : value === '2' ? 2 : 3;
    } else if (a === '--contract' && args[i + 1] !== undefined && contract === undefined) {
      contract = args[++i];
    } else {
      io.err(t(lang, 'cli.error.unknownOption', { option: a ?? '' }));
      return 2;
    }
  }
  // A network path is passed on as written: resolving it would fold `//server` into `/server`.
  const root = contract === undefined ? undefined : isRemotePath(contract) ? contract : path.resolve(contract);
  // `--contract` alone is about the project only; the agent part runs when asked for, or by default.
  const agent = root === undefined || (!undo && (level !== undefined || statusLine));
  // The plugin and the status line are Claude Code's alone.
  if (kind !== 'claude-code' && (level === 3 || statusLine)) {
    io.err(t(lang, 'cli.setup.agentLevel', { agent: agentDisplayName(kind) }));
    return 2;
  }

  const home = ensureHome(homeOf(io));
  const ref = findEngine(home);
  const backend = ref ? engineBackend(new EngineClient(ref), lang) : localBackend(io, lang, home);
  try {
    if (agent) {
      const plan = undo ? await backend.undo(kind) : await backend.plan(statusLine, level ?? 1, kind);
      const done = await runPlan(plan, backend, io, lang, yes);
      if (done.code !== 0) return done.code;
      if (done.applied && ref) {
        const status = await new EngineClient(ref).setupStatus(lang);
        if (status.ok) for (const a of shownAgents(status.data.agents)) io.out(agentLine(lang, a));
      }
    }
    if (root !== undefined) {
      if (agent) io.out('');
      const plan = undo ? await backend.contractUndo(root) : await backend.contractPlan(root);
      return (await runPlan(plan, backend, io, lang, yes)).code;
    }
    return 0;
  } finally {
    backend.close();
  }
}
