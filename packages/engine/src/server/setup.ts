// Setup routes (docs/18 §6). All of them need the token; `apply` also needs the plan's one-time
// id, which only a plan the caller has fetched carries. Plan and undo write nothing. Lines are
// in the caller's language; the difference has its secrets hidden by the service. The contract
// routes (docs/12 §6) plan the section of one project's instruction file the same way.
import path from 'node:path';
import { adapterFor, agentDisplayName, type PlanNote } from '@seyir/adapters';
import {
  brand,
  CommonQuery,
  ContractPlanRequest,
  commandFailedDetail,
  GuardSetupRequest,
  type Lang,
  type SetupApplied,
  SetupApplyRequest,
  type SetupCommand,
  type SetupNote,
  type SetupPlan,
  SetupPlanRequest,
  type SetupStatus,
  SetupUndoRequest,
  t,
} from '@seyir/core';
import type { Context, Hono, MiddlewareHandler } from 'hono';
import { isRemotePath, projectId } from '../sessions/project.ts';
import type { PlannedChange, PlannedCommand, SetupService } from '../setup/service.ts';
import { body, langOf, problem, query } from './http.ts';

export const SETUP_PATH = '/api/v1/setup';
const CONTRACT_PATH = '/api/v1/projects/:id/contract';
const MAX_BODY = 4096;

/** The contract routes of a project: `<base>/plan` and `<base>/undo`. */
export function contractPath(projectId: string): string {
  return `/api/v1/projects/${encodeURIComponent(projectId)}/contract`;
}

export interface SetupDeps {
  setup: SetupService;
}

const noStore: MiddlewareHandler = async (c, next) => {
  await next();
  c.header('cache-control', 'no-store');
};

/** A note in `lang`; `{agent}` is the name of the agent whose files the plan or state is about. */
export function renderSetupNote(lang: Lang, n: PlanNote, agent = 'claude-code'): SetupNote {
  const text = t(lang, n.key, { app: brand.name, cli: brand.cli, agent: agentDisplayName(agent), ...n.params });
  return { key: n.key, ...(n.params ? { params: n.params } : {}), text };
}

/**
 * An argument as it is typed in a terminal: in double quotes when it holds a space, which every shell
 * the person may use reads the same way. A Windows path keeps its backslashes. Inside double quotes
 * bash and PowerShell still read `$` and the backtick, and cmd reads `%`: a plan whose commands the
 * person runs is blocked when its folder holds one of those (`shellUnsafe`, service.ts). The engine's
 * own commands run without a shell; for them the line is only shown.
 */
function shellWord(arg: string): string {
  return /[\s"'&;|<>()$`]/.test(arg) ? `"${arg.replaceAll('"', '\\"')}"` : arg;
}

/** A level 3 command as shown: its arguments, one line to copy, and what it does. */
export function renderSetupCommand(lang: Lang, c: PlannedCommand): SetupCommand {
  return {
    argv: [...c.argv],
    text: c.argv.map(shellWord).join(' '),
    note: renderSetupNote(lang, c.note),
    ...(c.stdin ? { stdin: [...c.stdin] } : {}),
  };
}

/** A plan as the routes and the command line show it, in `lang`. */
export function renderSetupPlan(lang: Lang, p: PlannedChange): SetupPlan {
  const note = (n: PlanNote) => renderSetupNote(lang, n, p.agent);
  return {
    agent: p.agent,
    kind: p.kind,
    ...(p.target ? { target: p.target } : {}),
    ...(p.planId !== undefined && p.expiresAt !== undefined ? { planId: p.planId, expiresAt: p.expiresAt } : {}),
    changes: p.files.filter((f) => f.diff !== '').map((f) => ({ file: f.file, diff: f.diff, created: f.created })),
    ...(p.commands ? { commands: p.commands.map((c) => renderSetupCommand(lang, c)) } : {}),
    ...(p.commandsBy ? { commandsBy: p.commandsBy } : {}),
    summary: p.summary.map(note),
    warnings: p.warnings.map(note),
    ...(p.blocked ? { blocked: note(p.blocked) } : {}),
    ...(p.after && p.after.length > 0 ? { after: p.after.map(note) } : {}),
  };
}

/**
 * The project root a contract route is about: the one the engine knows by the id, or the `root`
 * the caller sent (the command line, for a folder no session has opened yet), which must be an
 * absolute local path whose id is the one in the route.
 */
async function contractRoot(
  c: Context,
  setup: SetupService,
): Promise<{ ok: true; root: string } | { ok: false; response: Response }> {
  const req = await body(c, ContractPlanRequest, MAX_BODY);
  if (!req.ok) return req;
  const id = c.req.param('id') ?? '';
  const given = req.data.root;
  if (given === undefined) {
    const root = setup.projectRoot(id);
    return root === undefined ? { ok: false, response: problem(c, 'not-found') } : { ok: true, root };
  }
  // A network path is refused as a string, before anything asks the file system about it.
  if (isRemotePath(given) || !path.isAbsolute(given) || given.includes('\0')) {
    return { ok: false, response: problem(c, 'invalid-request', 'root') };
  }
  const root = path.resolve(given);
  if (projectId(root) !== id) return { ok: false, response: problem(c, 'invalid-request', 'root') };
  return { ok: true, root };
}

export function mountSetup(app: Hono, deps: SetupDeps): void {
  app.use(SETUP_PATH, noStore);
  app.use(`${SETUP_PATH}/*`, noStore);
  app.use(`${CONTRACT_PATH}/*`, noStore);

  app.get(SETUP_PATH, (c) => {
    const q = query(c, CommonQuery);
    if (!q.ok) return q.response;
    const lang = langOf(c);
    const s = deps.setup.status();
    // Claude Code first, then every agent set up through its adapter (decision 0032 annex 11).
    const res: SetupStatus = {
      agents: [
        {
          agent: s.agent,
          installed: s.installed,
          configDir: s.configDir,
          settingsFile: s.settingsFile,
          file: s.file,
          level: s.level,
          channels: s.channels,
          ...(s.pluginVersion !== undefined ? { pluginVersion: s.pluginVersion } : {}),
          warnings: s.warnings.map((n) => renderSetupNote(lang, n)),
        },
        ...deps.setup.agentStatuses().map((o) => ({
          agent: o.agent,
          installed: o.installed,
          configDir: o.configDir,
          settingsFile: o.settingsFile,
          file: o.file,
          level: o.level,
          channels: o.channels,
          warnings: o.warnings.map((n) => renderSetupNote(lang, n, o.agent)),
        })),
      ],
    };
    return c.json(res);
  });

  app.post(`${SETUP_PATH}/plan`, async (c) => {
    const q = query(c, CommonQuery);
    if (!q.ok) return q.response;
    const req = await body(c, SetupPlanRequest, MAX_BODY);
    if (!req.ok) return req.response;
    const { agent, level } = req.data;
    // Level 3 and the status line are Claude Code's alone; any other agent has the levels its adapter
    // plans (decision 0032 annex 11). The core does not know this (İ-10; A12 gate, test finding 9).
    const levels: readonly number[] = adapterFor(agent)?.setup?.levels ?? [];
    if (agent !== 'claude-code' && (!levels.includes(level) || req.data.statusLine === true)) {
      return problem(c, 'invalid-request', 'level');
    }
    const plan =
      agent === 'claude-code'
        ? deps.setup.plan({ statusLine: req.data.statusLine ?? false, level })
        : level !== 3
          ? deps.setup.planAgent(agent, level)
          : undefined;
    if (!plan) return problem(c, 'invalid-request', 'agent');
    return c.json(renderSetupPlan(langOf(c), plan));
  });

  // The guard hooks' own plan (decision 0031 item 3), applied by `/apply` like the others.
  app.post(`${SETUP_PATH}/guard/plan`, async (c) => {
    const q = query(c, CommonQuery);
    if (!q.ok) return q.response;
    const req = await body(c, GuardSetupRequest, MAX_BODY);
    if (!req.ok) return req.response;
    // Only an agent that can ask the person before a tool runs has a guard (docs/16 §1).
    if (adapterFor(req.data.agent)?.capabilities.guard !== true) return problem(c, 'invalid-request', 'agent');
    return c.json(renderSetupPlan(langOf(c), deps.setup.planGuard(req.data.on)));
  });

  app.post(`${SETUP_PATH}/undo`, async (c) => {
    const q = query(c, CommonQuery);
    if (!q.ok) return q.response;
    const req = await body(c, SetupUndoRequest, MAX_BODY);
    if (!req.ok) return req.response;
    const agent = req.data.agent;
    const plan = agent === 'claude-code' ? deps.setup.undo() : deps.setup.undoAgent(agent);
    if (!plan) return problem(c, 'invalid-request', 'agent');
    return c.json(renderSetupPlan(langOf(c), plan));
  });

  app.post(`${CONTRACT_PATH}/plan`, async (c) => {
    const q = query(c, CommonQuery);
    if (!q.ok) return q.response;
    const root = await contractRoot(c, deps.setup);
    if (!root.ok) return root.response;
    const lang = langOf(c);
    return c.json(renderSetupPlan(lang, deps.setup.planContract(root.root, lang)));
  });

  app.post(`${CONTRACT_PATH}/undo`, async (c) => {
    const q = query(c, CommonQuery);
    if (!q.ok) return q.response;
    const root = await contractRoot(c, deps.setup);
    if (!root.ok) return root.response;
    return c.json(renderSetupPlan(langOf(c), deps.setup.undoContract(root.root)));
  });

  app.post(`${SETUP_PATH}/apply`, async (c) => {
    const req = await body(c, SetupApplyRequest, MAX_BODY);
    if (!req.ok) return req.response;
    const out = await deps.setup.applyPlan(req.data.planId);
    if (!out.ok) {
      if (out.reason === 'command') {
        return problem(c, 'unavailable', commandFailedDetail(out.index, (out.backups ?? []).length > 0));
      }
      return out.reason === 'write' ? problem(c, 'unavailable') : problem(c, 'conflict', out.reason);
    }
    const res: SetupApplied = {
      agent: out.agent,
      kind: out.kind,
      ...(out.target ? { target: out.target } : {}),
      file: out.file,
      ...(out.backup ? { backup: out.backup } : {}),
      changeId: out.changeId,
      ...(out.files ? { files: out.files } : {}),
      ...(out.commands ? { commands: out.commands } : {}),
      ...(out.backups && out.backups.length > 0 ? { backups: out.backups } : {}),
    };
    return c.json(res);
  });
}
