// D-18 · Run commands (docs/10 §6.1): how the project is run, tested and built, as its files say:
// `package.json` scripts, Makefile targets, pyproject scripts, docker-compose files and the shell
// blocks of a README. Each command line is filtered, so a key written on it is hidden, and loses the
// characters a terminal obeys (TH-11). Every file is split into lines once and read in one pass.
// A dev or start script also says its port when the script or the folder's Vite config sets one.
import { classifyCommand, type RunCommand, type RunKind, redactClip, withoutControls } from '@seyir/core';
import { baseOf, dirOf, jsonKeyLines, readPyProject } from '../scan/manifests.ts';
import { carried, carrier, SCAN } from './app/common.ts';
import { portOfCommand, runsVite, vitePortOf } from './app/ui.ts';
import type { Detector, Finding, ParsedFile, ScanContext } from './detector.ts';

const ID = 'D-18';

const MAX_COMMAND = 300;

/** The kind a script or target name says (docs/10 §6.4), or none when the name says nothing. */
function kindOfName(name: string): RunKind | undefined {
  const n = name.toLowerCase();
  if (/^(dev|develop|serve|watch)([:_-]|$)/.test(n)) return 'dev';
  if (/^(start|run)([:_-]|$)/.test(n)) return 'start';
  if (/^(test|tests|e2e|spec|coverage|cov)([:_-]|$)/.test(n)) return 'test';
  if (/^(build|compile|bundle|package|dist)([:_-]|$)/.test(n)) return 'build';
  if (/^(lint|format|fmt|check|typecheck|types|tsc|prettier|eslint|biome)([:_-]|$)/.test(n)) return 'lint';
  if (/^(install|setup|bootstrap|prepare|postinstall)([:_-]|$)/.test(n)) return 'install';
  return undefined;
}

/** A server started for development: it reloads on change, or it is a development server by design. */
const DEV_SERVER =
  /--reload\b|--watch\b|(?:^|\s)(?:dev|develop|watch)(?=\s|$)|^vite$|\bflask\s+run\b|\brunserver\b|\bnodemon\b/;

/** A program run once for a task rather than the app itself: seeding, a migration, a report, a backup. */
const ONE_OFF =
  /(?:^|[\s/\\.:_-])(?:scripts?|tools?|seed\w*|migrat\w*|reports?|backups?|fixtures?|cleanup)(?=$|[\s/\\.:_-])/i;

/** Settings in front of a command (`PORT=3000 npx …`) and a package runner (`npx`, `pnpm dlx`, `uvx`). */
const LEAD =
  /^(?:[A-Za-z_][A-Za-z0-9_]*=\S*\s+)*(?:(?:npx|bunx|uvx|(?:pnpm|yarn|bun)\s+(?:dlx|exec|x)|pipx\s+run)\s+)?/;

/** The command words of a tool that say a kind; only these few, so `gen types` or `db reset` say none. */
const TOOL_WORDS: Readonly<Record<string, RunKind>> = {
  dev: 'dev',
  develop: 'dev',
  serve: 'dev',
  watch: 'dev',
  start: 'start',
  test: 'test',
  build: 'build',
  lint: 'lint',
  check: 'lint',
  install: 'install',
  setup: 'install',
};

/**
 * A tool the classifier does not know, judged by its own command words: the first of the next
 * three that says a kind decides (`supabase start`, `supabase functions serve`, `wrangler dev`). A
 * program run once for a task (`prisma migrate dev`) says none.
 */
function kindOfToolWords(command: string): RunKind | undefined {
  if (ONE_OFF.test(command)) return undefined;
  const words = command.replace(LEAD, '').split(/\s+/);
  for (const w of words.slice(1, 4)) {
    if (w.startsWith('-') || /[/\\.=]/.test(w)) break;
    const kind = TOOL_WORDS[w.toLowerCase()];
    if (kind) return kind;
  }
  return undefined;
}

/** The kind of a command line by what it runs (docs/10 §6.4); `other` when it is none of them. */
function kindOfCommand(command: string): RunKind {
  const c = classifyCommand(command);
  switch (c.key) {
    case 'cmd.test':
      return 'test';
    case 'cmd.lint':
    case 'cmd.format':
      return 'lint';
    case 'cmd.build':
      return 'build';
    case 'cmd.install':
    case 'cmd.install-app':
      return 'install';
    case 'cmd.serve':
      return DEV_SERVER.test(command) ? 'dev' : 'start';
    case 'cmd.docker': {
      const sub = c.subject?.toLowerCase();
      if (sub === 'build') return 'build';
      if (sub === 'up' || sub === 'run' || sub === 'start') return DEV_SERVER.test(command) ? 'dev' : 'start';
      return 'other';
    }
    case 'cmd.run-script':
      return ONE_OFF.test(command) ? 'other' : 'start';
    case 'cmd.run-task':
      return c.subject ? (kindOfName(c.subject) ?? 'other') : 'other';
    case 'cmd.other':
      return kindOfToolWords(command) ?? 'other';
    default:
      return 'other';
  }
}

/** What a script or target does: from its name first, then from the command it runs (docs/10 §6.4). */
export function runKind(name: string, command: string): RunKind {
  return kindOfName(name) ?? kindOfCommand(command);
}

function pmFor(dir: string, ctx: ScanContext): string {
  let d = dir;
  for (;;) {
    const pm = ctx.packageManagers[d];
    if (pm) return pm;
    if (d === '') return 'npm';
    d = dirOf(d);
  }
}

const clip = (s: string): string => redactClip(withoutControls(s).trim(), MAX_COMMAND);

function run(
  kind: RunKind,
  name: string,
  command: string,
  source: RunCommand['source'],
  file: ParsedFile,
  line: number,
  lines: readonly string[],
): Finding {
  return {
    type: 'run',
    command: {
      kind,
      name: clip(name),
      command: clip(command),
      source,
      path: dirOf(file.rel),
      evidence: { path: file.rel, line, excerpt: redactClip(withoutControls(lines[line - 1] ?? '').trim(), 160) },
    },
  };
}

function packageScripts(file: ParsedFile, ctx: ScanContext): Finding[] {
  let json: { scripts?: unknown };
  try {
    json = JSON.parse(file.text) as { scripts?: unknown };
  } catch {
    return [];
  }
  if (!json.scripts || typeof json.scripts !== 'object') return [];
  const pm = pmFor(dirOf(file.rel), ctx);
  const lines = file.text.split(/\r?\n/);
  const where = jsonKeyLines(lines, 'scripts');
  const out: Finding[] = [];
  for (const [name, script] of Object.entries(json.scripts as Record<string, unknown>)) {
    if (typeof script !== 'string') continue;
    const kind = runKind(name, script);
    const found = run(kind, name, `${pm} run ${name}`, 'package.json', file, where.line(name), lines);
    if (found.type === 'run' && (kind === 'dev' || kind === 'start')) {
      const port = portOfCommand(script);
      if (port !== undefined) found.command.port = port;
      // The port is in the Vite config, another file: `finalize` joins the two.
      else if (runsVite(script)) out.push(carrier(ID, `${file.rel}#${found.command.name}`, 'file', { vite: true }));
    }
    out.push(found);
  }
  return out;
}

const isViteConfig = (rel: string): boolean => /^vite\.config\.[cm]?[jt]s$/.test(baseOf(rel));

/** Each Vite script without a port of its own takes `server.port` of its folder's Vite config. */
function finalizeRuns(all: Finding[]): Finding[] {
  const ports = new Map<string, number>();
  const vite = new Set<string>();
  for (const { rel, data } of carried<{ vite?: boolean; port?: number }>(all, ID)) {
    if (typeof data.port === 'number' && !ports.has(dirOf(rel))) ports.set(dirOf(rel), data.port);
    if (data.vite === true) vite.add(rel);
  }
  const out: Finding[] = [];
  for (const f of all) {
    if (f.type === 'node' && f.node.id.startsWith(SCAN)) continue;
    const port = f.type === 'run' ? ports.get(f.command.path) : undefined;
    if (f.type === 'run' && port !== undefined && vite.has(`${f.command.evidence.path}#${f.command.name}`))
      out.push({ type: 'run', command: { ...f.command, port } });
    else out.push(f);
  }
  return out;
}

function makeTargets(file: ParsedFile): Finding[] {
  const out: Finding[] = [];
  const lines = file.text.split(/\r?\n/);
  lines.forEach((line, i) => {
    const m = /^([A-Za-z0-9][A-Za-z0-9_.\-/]*)\s*:(?![:=])/.exec(line);
    if (!m?.[1] || m[1].includes('%')) return;
    const recipe: string[] = [];
    for (let j = i + 1; j < lines.length && (lines[j] ?? '').startsWith('\t'); j++)
      recipe.push((lines[j] ?? '').trim());
    out.push(run(runKind(m[1], recipe.join(' && ')), m[1], `make ${m[1]}`, 'Makefile', file, i + 1, lines));
  });
  return out;
}

const PY_RUNNER: Record<string, (name: string) => string> = {
  console: (n) => n,
  poetry: (n) => `poetry run ${n}`,
  pdm: (n) => `pdm run ${n}`,
  taskipy: (n) => `task ${n}`,
  hatch: (n) => `hatch run ${n}`,
};

function pyScripts(file: ParsedFile): Finding[] {
  const lines = file.text.split(/\r?\n/);
  // The first line that sets each key (`name = ...` or `"name" = ...`), found in one pass.
  const first = new Map<string, number>();
  lines.forEach((l, i) => {
    const m = /^\s*"?([^"=\s]{1,256})"?\s*=/.exec(l);
    if (m?.[1] && !first.has(m[1])) first.set(m[1], i + 1);
  });
  return readPyProject(file.rel, file.text).scripts.map((s) => {
    const command = (PY_RUNNER[s.runner] ?? PY_RUNNER.console ?? ((n: string) => n))(s.name);
    return run(runKind(s.name, s.command), s.name, command, 'pyproject', file, first.get(s.name) ?? 1, lines);
  });
}

function compose(file: ParsedFile): Finding[] {
  const name = baseOf(file.rel);
  const plain = /^(docker-)?compose\.ya?ml$/i.test(name);
  const lines = file.text.split(/\r?\n/);
  const at = lines.findIndex((l) => /^services\s*:/.test(l));
  return [
    run(
      'start',
      name,
      plain ? 'docker compose up' : `docker compose -f ${name} up`,
      'docker-compose',
      file,
      at < 0 ? 1 : at + 1,
      lines,
    ),
  ];
}

const SHELL_FENCE = /^(|bash|sh|shell|console|zsh|powershell|pwsh|ps1|ps|cmd|bat|terminal)$/i;
const PROMPT = /^(\$|>|PS[^>]*>|%)\s+/;

/** README lines kept as run commands: they install, run, test, build, check or touch the database. */
const README_CATEGORIES = new Set(['install', 'test', 'build', 'serve', 'run', 'database']);

/** Shell steps that move around, set the shell up or copy files: none runs the project. */
const SHELL_STEP =
  /^(cd|pushd|popd|source|\.|export|set|setx|unset|alias|echo|printf|cat|type|ls|dir|mkdir|md|cp|copy|mv|move|rm|del|touch|chmod|chown|pwd|which|where|open|start|code|git|curl|wget|clear|cls|exit|call)$/i;
/** Making a virtual environment is part of installing. */
const VENV = /^(python3?|py)(\s+-\d(\.\d+)?)?\s+-m\s+venv\b|^uv\s+venv\b|^virtualenv\b/;

/** The kind of one README line, or none when it is a shell step rather than a command of the project. */
function readmeKind(cmd: string, program: string): RunKind | undefined {
  if (VENV.test(cmd)) return 'install';
  if (SHELL_STEP.test(program)) return undefined;
  // A task by name (`make run`, `npm run serve`) gets the kind its name gives in its own file.
  const task =
    /^(?:make|just|task|(?:npm|pnpm|yarn|bun)\s+run)\s+(?:-\S+\s+)*([A-Za-z0-9][A-Za-z0-9_.:\-/]*)/.exec(cmd) ??
    /^(?:pnpm|yarn|bun)\s+((?:dev|develop|serve|watch|start)(?:[:_-][\w:-]*)?)(?=\s|$)/.exec(cmd);
  if (task?.[1]) return kindOfName(task[1]) ?? 'other';
  if (!README_CATEGORIES.has(classifyCommand(cmd).category)) return undefined;
  return kindOfCommand(cmd);
}

/** Shell lines of a README's fenced blocks that install, run, test or build. */
function readmeCommands(file: ParsedFile): Finding[] {
  const out: Finding[] = [];
  const lines = file.text.split(/\r?\n/);
  let fence: string | undefined;
  let block: Array<{ text: string; line: number }> = [];
  const flush = () => {
    const prompted = block.some((b) => PROMPT.test(b.text));
    for (const b of block) {
      if (prompted && !PROMPT.test(b.text)) continue; // output under a prompt line
      const cmd = b.text
        .replace(PROMPT, '')
        .replace(/^sudo\s+/, '')
        .trim();
      if (cmd === '' || cmd.startsWith('#') || cmd.startsWith('//')) continue;
      const program = cmd.split(/\s+/).find((w) => !/^[A-Za-z_][A-Za-z0-9_]*=/.test(w)) ?? cmd;
      const kind = readmeKind(cmd, program);
      if (!kind) continue;
      out.push(run(kind, program, cmd, 'README', file, b.line, lines));
    }
    block = [];
  };
  lines.forEach((raw, i) => {
    const m = /^\s*(```+|~~~+)\s*([^\s`]*)/.exec(raw);
    if (m) {
      if (fence === undefined) {
        fence = SHELL_FENCE.test(m[2] ?? '') ? 'shell' : 'other';
        block = [];
      } else {
        if (fence === 'shell') flush();
        fence = undefined;
      }
      return;
    }
    if (fence === 'shell') block.push({ text: raw.trim(), line: i + 1 });
  });
  return out;
}

const isCompose = (rel: string): boolean => /^(docker-)?compose(\.[^/]+)?\.ya?ml$/i.test(baseOf(rel));
const isMake = (rel: string): boolean => /^(GNUmakefile|makefile|Makefile)$/.test(baseOf(rel));
const isReadme = (rel: string): boolean => /^readme(\.[a-z]+)?$/i.test(baseOf(rel));

export const runCommands: Detector = {
  id: ID,
  title: 'Run commands',
  applies: () => true,
  files: (ctx) => {
    const projects = new Set(ctx.projectDirs);
    return ctx.files
      .map((f) => f.rel)
      .filter(
        (rel) =>
          baseOf(rel) === 'package.json' ||
          baseOf(rel) === 'pyproject.toml' ||
          isMake(rel) ||
          isCompose(rel) ||
          isViteConfig(rel) ||
          (isReadme(rel) && projects.has(dirOf(rel))),
      );
  },
  detect(file, ctx) {
    const name = baseOf(file.rel);
    if (name === 'package.json') return packageScripts(file, ctx);
    if (isViteConfig(file.rel)) {
      const vite = vitePortOf(file.text);
      return vite ? [carrier(ID, file.rel, 'file', { port: vite.port })] : [];
    }
    if (name === 'pyproject.toml') return pyScripts(file);
    if (isMake(file.rel)) return makeTargets(file);
    if (isCompose(file.rel)) return compose(file);
    if (isReadme(file.rel)) return readmeCommands(file);
    return [];
  },
  finalize: finalizeRuns,
};
