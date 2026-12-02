// The engine's MCP server (docs/12, A8.1–A8.6; decision 0028). Protocol 2026-07-28, stateless: one
// factory makes a server for each request, so no state is kept per agent; the tools read what the
// engine keeps and write into its pipeline. Every text the agent reads from here before a call is a
// fixed constant: the instructions, the tool descriptions, the prompts. Nothing from a project
// reaches them; project values come only in tool answers and resources, inside the data markers.

import {
  type CallToolResult,
  createMcpHandler,
  type GetPromptResult,
  type McpHttpHandler,
  McpServer,
} from '@modelcontextprotocol/server';
import { brand, catalogs, SCORE_CATEGORIES } from '@seyir/core';
import { z } from 'zod';
import { type McpDeps, resolveTarget } from './context.ts';
import { Reply } from './data.ts';
import { mapSummary, registerReadTools } from './read-tools.ts';
import { registerWriteTools } from './write-tools.ts';

/** The server's instructions (docs/12 §1): two sentences, the same for every project. */
export const INSTRUCTIONS = `${brand.name} keeps the map of this project and the dashboard of the person watching it. Before searching the repository, look at the project_map and find tools; when you start a task of several steps, report your plan with plan_report.`;

/** The largest request body `/mcp` reads (decision 0028 item 1). */
export const MCP_BODY_MAX = 512 * 1024;

/** The resources' addresses: the scheme is the command's name (docs/12 §4). */
export const RESOURCE_URIS = {
  map: `${brand.cli}://map`,
  health: `${brand.cli}://health`,
  plan: `${brand.cli}://plan`,
} as const;

const text = (result: CallToolResult): string =>
  result.content
    .map((c) => (c.type === 'text' ? c.text : ''))
    .filter((t) => t !== '')
    .join('\n');

/** `<cli>://map`: the map summary of the default project, as `project_map` gives it. */
function mapResource(deps: McpDeps): string {
  const target = resolveTarget(deps, undefined);
  if (!target.ok) return text(target.result);
  const map = deps.maps.current(target.project.id);
  if (!map) {
    const r = new Reply();
    deps.maps.ensure(target.project.id);
    r.add(`Project ${r.d(target.project.root)}: there is no map yet. Call project_map in a moment.`);
    return r.text();
  }
  return mapSummary(target.project, map).reply.text();
}

/** `<cli>://health`: the scorecard in eight lines and the open findings counted. */
async function healthResource(deps: McpDeps): Promise<string> {
  const target = resolveTarget(deps, undefined);
  if (!target.ok) return text(target.result);
  const { project } = target;
  const r = new Reply();
  if (!deps.maps.current(project.id)) {
    deps.maps.ensure(project.id);
    r.add(`Project ${r.d(project.root)}: there is no map yet, so no scorecard. Ask again in a moment.`);
    return r.text();
  }
  await deps.findings.ensure(project.id);
  const card = await deps.findings.scorecard(project.id);
  const names: Readonly<Record<string, string>> = catalogs.en;
  r.add(`Scorecard of ${r.d(project.root)} (0 to 100 a category; no overall score):`);
  for (const id of SCORE_CATEGORIES) {
    const c = card?.categories.find((x) => x.id === id);
    const score = c?.score === null || c?.score === undefined ? 'not applicable' : String(Math.round(c.score));
    r.add(`- ${id} ${names[`score.cat.${id}`] ?? id}: ${score}`);
  }
  const open = deps.findings.list(project.id, { state: 'open' }).items.filter((f) => f.kind !== 'safeguard');
  const risks = open.filter((f) => f.kind === 'risk').length;
  r.add(`Open: ${risks} security risks, ${open.length - risks} unmet criteria. The gaps tool lists them.`);
  return r.text();
}

/** `<cli>://plan`: the active plan, its steps and where it stands. */
function planResource(deps: McpDeps): string {
  const target = resolveTarget(deps, undefined);
  if (!target.ok) return text(target.result);
  const { project } = target;
  const report = deps.plans.report(project.id);
  const r = new Reply();
  if (!report.plan) {
    r.add(`Project ${r.d(project.root)} has no plan yet. Report one with plan_report.`);
    return r.text();
  }
  const progress = report.progress === undefined ? '' : `, ${Math.round(report.progress * 100)}% done`;
  r.add(`Plan of ${r.d(project.root)} (source: ${report.plan.source}${progress}):`);
  const steps = report.plan.steps;
  const shown = steps.slice(0, 60);
  for (const s of shown) r.add(`- [${s.status}] ${r.d(s.id, 100)} ${r.d(s.title)}`);
  if (steps.length > shown.length) r.add(`- … ${steps.length - shown.length} more steps`);
  return r.text();
}

const prompt = (body: string): GetPromptResult => ({
  messages: [{ role: 'user', content: { type: 'text', text: body } }],
});

/** The prompts (docs/12 §4): fixed texts that name the tools; the request is the person's own words. */
export const PROMPTS = {
  orient: `Get to know this project before changing anything. Call the project_map tool and read ${RESOURCE_URIS.health} (or call the gaps tool), then write one paragraph for the person: what the project is, how it is built and run, and its two weakest areas. Do not read files for this unless the map is missing something you need.`,
  plan: (request: string): string =>
    `Break the request below into steps a non-developer can follow, each with a short title and a stable id, then report them with the plan_report tool before you start. Call step_update as each step starts and ends.\n\nRequest:\n${request}`,
  closeGaps: `Call the gaps tool and choose the three most important gaps you can close safely. Report them as a plan with plan_report, then close them one at a time: call step_update when you start and finish each, and run the related tests (the impact tool names them). Ask the person with ask_user before any change you are not sure they want.`,
  makeTrackable: `Make this project easy to follow. Ask the person first and show them each file before you write it: a plan file (PLAN.md: phases and work items) and a progress file with a status table, both filled in from what the person wants the project to do. Write them only once the person approves. Do not write the tracking section of the instruction file (CLAUDE.md or AGENTS.md) yourself: ask the person to add it with \`${brand.cli} setup --contract <project folder>\` or on the Connection page of ${brand.name}, which show the change, ask for their approval and keep a backup.`,
} as const;

function registerResources(server: McpServer, deps: McpDeps): void {
  const read = (uri: string, body: () => Promise<string> | string) => async () => ({
    contents: [{ uri, mimeType: 'text/markdown', text: await safe(deps, body) }],
  });
  server.registerResource(
    'map',
    RESOURCE_URIS.map,
    { title: 'Project map', description: 'The map of the project in short.', mimeType: 'text/markdown' },
    read(RESOURCE_URIS.map, () => mapResource(deps)),
  );
  server.registerResource(
    'health',
    RESOURCE_URIS.health,
    {
      title: 'Scorecard',
      description: 'The scorecard of the project and its open findings.',
      mimeType: 'text/markdown',
    },
    read(RESOURCE_URIS.health, () => healthResource(deps)),
  );
  server.registerResource(
    'plan',
    RESOURCE_URIS.plan,
    { title: 'Plan', description: 'The active plan of the project and its progress.', mimeType: 'text/markdown' },
    read(RESOURCE_URIS.plan, () => planResource(deps)),
  );
}

async function safe(deps: McpDeps, body: () => Promise<string> | string): Promise<string> {
  try {
    return await body();
  } catch (err) {
    deps.onError?.(err);
    return `${brand.name} could not read this now.`;
  }
}

function registerPrompts(server: McpServer): void {
  server.registerPrompt(
    'orient',
    { title: 'Get to know the project', description: 'Reads the map and the scorecard and sums the project up.' },
    () => prompt(PROMPTS.orient),
  );
  server.registerPrompt(
    'plan',
    {
      title: 'Plan a request',
      description: 'Breaks a request into steps and reports them as the plan.',
      argsSchema: z.object({ request: z.string().min(1).max(4000).describe('What the person wants done.') }),
    },
    ({ request }) => prompt(PROMPTS.plan(request)),
  );
  server.registerPrompt(
    'close-gaps',
    { title: 'Close the top gaps', description: 'Chooses the three most important gaps and closes them in turn.' },
    () => prompt(PROMPTS.closeGaps),
  );
  server.registerPrompt(
    'make-trackable',
    {
      title: 'Make the project trackable',
      description: "Adds a plan file and a progress file, with the person's approval.",
    },
    () => prompt(PROMPTS.makeTrackable),
  );
}

/** One server, as the factory makes it for a request. */
export function buildServer(deps: McpDeps): McpServer {
  const server = new McpServer({ name: brand.mcpServerName, version: deps.version }, { instructions: INSTRUCTIONS });
  registerReadTools(server, deps);
  registerWriteTools(server, deps);
  registerResources(server, deps);
  registerPrompts(server);
  return server;
}

/** The MCP handler `POST /mcp` hands its requests to (A8.1). */
export function createSeyirMcp(deps: McpDeps): McpHttpHandler {
  return createMcpHandler(() => buildServer(deps), {
    maxRequestBodySize: MCP_BODY_MAX,
    onerror: (err) => deps.onError?.(err),
  });
}
