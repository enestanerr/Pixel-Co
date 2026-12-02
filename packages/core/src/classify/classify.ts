// Shell command classifier ("komut sınıflandırıcı"). Turns a command line into a
// category plus a stable key the narrator has a sentence for.
// Rule order matters: the first match wins. See docs/08-anlatici.md §3.
import type { ToolCategory } from '../events/schema.ts';
import { sendsSecretFile } from './words.ts';

export interface CommandClass {
  category: ToolCategory;
  /** Narrator message key, e.g. `cmd.test`. */
  key: string;
  /** The thing the sentence is about: a package list, a script name, a branch. */
  subject?: string;
  /** True for commands that delete data or rewrite history. Feeds the seat belt (docs/15). */
  risky: boolean;
  /** The project task looked through: `npm run deploy` classified by what `deploy` runs. */
  task?: string;
  /** Every package an install names (at most 20); `subject` shows the first three. */
  packages?: string[];
}

/** Where a project task is defined: `package.json` scripts or a Makefile. */
export type TaskRunner = 'npm' | 'make';

export interface ClassifyOptions {
  /**
   * The command line a project task runs, when the caller can read it (docs/08 §3): the
   * `package.json` script for `npm run x`, the recipe for `make x`. Core reads no files.
   */
  task?: (runner: TaskRunner, name: string) => string | undefined;
}

interface Rule {
  key: string;
  category: ToolCategory;
  re: RegExp;
  /** Index of the capture group holding the subject. */
  subject?: number;
  risky?: boolean;
}

// Wrappers that do not change what the command does.
const KNOWN_BINS =
  'vitest|jest|eslint|tsc|prisma|playwright|biome|next|vite|drizzle-kit|tsx|turbo|nuxt|astro|prettier|oxlint|tsup|tsdown|supabase';
const WRAPPERS = new RegExp(
  String.raw`^(?:(?:sudo|time|nohup|env|command|exec)\s+|timeout\s+(?:-\S+\s+)*\S+\s+|(?:pnpm|yarn|bun)\s+(?=(?:${KNOWN_BINS})\b)|[A-Za-z_][A-Za-z0-9_]*=(?:"[^"]*"|'[^']*'|\S*)\s+|(?:uv|poetry|pdm|pipenv|hatch|rye)\s+run\s+|(?:npx|pnpx|bunx)\s+(?:(?:-y|--yes)\s+)?|(?:pnpm|yarn|bun)\s+(?:exec|dlx)\s+|python[0-9.]*\s+-m\s+)+`,
);

const RULES: Rule[] = [
  // Destructive first, so `git push --force` is never reported as a plain push.
  {
    key: 'cmd.delete-recursive',
    category: 'run',
    re: /^(?:rm\s+(?:-[a-zA-Z]*[rR][a-zA-Z]*f?|-[a-zA-Z]*f[a-zA-Z]*[rR]|--recursive)\b|rimraf\b|Remove-Item\b.*-Recurse|rd\s+\/s|rmdir\s+\/s)\s*(.*)$/i,
    subject: 1,
    risky: true,
  },
  {
    key: 'cmd.git-force-push',
    category: 'vcs',
    re: /^git\s+push\b.*(?:--force\b|--force-with-lease\b|\s-f\b)/,
    risky: true,
  },
  {
    key: 'cmd.git-reset-hard',
    category: 'vcs',
    // `git checkout -- <path>`, `git checkout .` and `git restore <path>` throw away unsaved edits too;
    // `git restore --staged` only unstages. `git checkout <name>` is read as a branch switch.
    re: /^git\s+(?:reset\s+--hard|clean\s+-[a-z]*f|checkout\s+(?:--\s+\S|\.(?:\s|$))|restore\b(?!.*--staged)(?=\s+\S))/,
    risky: true,
  },
  {
    key: 'cmd.db-drop',
    category: 'database',
    // Not in git, gh or search commands: a commit message or a search may mention dropping a table.
    re: /^(?!(?:git|gh|grep|egrep|rg|ag|ack|findstr|Select-String|sls)\b).*?\b(?:drop\s+(?:table|database|schema)|truncate\s+table)\b/is,
    risky: true,
  },
  {
    key: 'cmd.db-reset',
    category: 'database',
    re: /^(?:prisma\s+migrate\s+reset|supabase\s+db\s+reset|alembic\s+downgrade\s+base|(?:python[0-9.]*\s+)?(?:\S*manage\.py)\s+flush)\b/,
    risky: true,
  },
  {
    key: 'cmd.pipe-to-shell',
    category: 'run',
    // From the last downloader before the pipe only, so `curl curl curl …` stays linear.
    // `iex` only after a download: Elixir's shell is also called iex.
    re: /\b(?:curl|wget|iwr|irm|Invoke-WebRequest|Invoke-RestMethod)\b(?:(?!\b(?:curl|wget|iwr|irm|Invoke-WebRequest|Invoke-RestMethod)\b)[^|])*\|\s*(?:sudo\s+)?(?:(?:ba|z|k)?sh|iex|Invoke-Expression)\b|^(?:iex|Invoke-Expression)\s*\(+\s*(?:iwr|irm|Invoke-WebRequest|Invoke-RestMethod|New-Object\s+(?:System\.)?Net\.WebClient)\b/i,
    risky: true,
  },
  {
    // E-08 (docs/15 §2.2, decision 0031 item 5): the work goes to a public place. A trial run sends
    // nothing. A `git push` to a publish branch is the guard's to judge: it needs the settings.
    key: 'cmd.publish',
    category: 'vcs',
    re: /^(?!.*\s--dry-run\b)(?:(?:npm|pnpm|yarn|bun)\s+publish|twine\s+upload|(?:docker|podman)\s+(?:image\s+)?push|vercel\b.*\s--prod\b|fly(?:ctl)?\s+deploy)\b/,
    risky: true,
  },

  {
    key: 'cmd.test',
    category: 'test',
    re: /^(?:pytest|py\.test|vitest|jest|mocha|ava|tox|nox|gotestsum|(?:node|tsx)(?:\s+--[\w-]{1,40}(?:=\S{1,200})?){0,8}\s+--test|playwright\s+test|cypress\s+run|go\s+test|cargo\s+test|dotnet\s+test|phpunit|rspec|unittest|Invoke-Pester|(?:npm|pnpm|yarn|bun)\s+(?:run\s+)?test(?::\S+)?|make\s+test\S*)\b/,
  },
  {
    key: 'cmd.format',
    category: 'build',
    // `--check` only looks; it is a check, below.
    re: /^(?!.*\s--check\b)(?:black|isort|prettier|ruff\s+format|biome\s+format|cargo\s+fmt|gofmt|go\s+fmt|dotnet\s+format|(?:npm|pnpm|yarn|bun)\s+(?:run\s+)?(?:format|fmt)(?::\S+)?)\b/,
  },
  {
    key: 'cmd.lint',
    category: 'build',
    re: /^(?:ruff(?:\s+(?:check|format))?|black|isort|flake8|pylint|mypy|pyright|eslint|biome(?:\s+\w+)?|prettier|oxlint|tsc\b.*--noEmit|stylelint|golangci-lint|Invoke-ScriptAnalyzer|cargo\s+(?:clippy|fmt)|(?:npm|pnpm|yarn|bun)\s+(?:run\s+)?(?:lint|format|typecheck|check)(?::\S+)?)\b/,
  },
  {
    // A program for this computer, not a library for the project.
    key: 'cmd.install-app',
    category: 'install',
    re: /^(?:brew\s+(?:install|reinstall)|apt(?:-get)?\s+install|dnf\s+install|yum\s+install|pacman\s+-S\w*|snap\s+install|winget\s+install|choco\s+install|scoop\s+install)\b\s*(.*)$/i,
    subject: 1,
  },
  {
    key: 'cmd.install',
    category: 'install',
    re: /^(?:(?:npm|pnpm|yarn|bun)\s+(?:install|i|add|ci)|pip[0-9.]*\s+install|uv\s+(?:add|sync|pip\s+install|tool\s+install)|poetry\s+(?:add|install)|cargo\s+(?:add|install)|go\s+(?:get|install)|gem\s+install|composer\s+(?:require|install)|Install-Module|Install-Package)\b\s*(.*)$/i,
    subject: 1,
  },
  {
    // Writes a migration file; the database itself is not touched yet.
    key: 'cmd.db-prepare',
    category: 'database',
    re: /^(?:alembic\s+revision|drizzle-kit\s+(?:generate|check)|supabase\s+migration\s+new|(?:python[0-9.]*\s+)?(?:\S*manage\.py)\s+makemigrations|knex\s+migrate:make|sequelize\s+migration:\S+|rails\s+(?:g|generate)\s+migration)\b/,
  },
  {
    key: 'cmd.db-migrate',
    category: 'database',
    re: /^(?:alembic\s+(?:upgrade|downgrade)|prisma\s+(?:migrate|db\s+push)|drizzle-kit\s+(?:push|migrate|up)|supabase\s+(?:db|migration)\s+\w+|(?:python[0-9.]*\s+)?(?:\S*manage\.py)\s+migrate|knex\s+migrate\S*|sequelize\s+db:\S+|flyway\s+\w+|rails\s+db:\S+)\b/,
  },
  {
    key: 'cmd.db-query',
    category: 'database',
    re: /^(?:psql|mysql|sqlite3|mongosh|redis-cli|sqlcmd|Invoke-Sqlcmd)\b/i,
  },
  {
    key: 'cmd.serve',
    category: 'serve',
    re: /^(?:(?:npm|pnpm|yarn|bun)\s+(?:run\s+)?(?:dev|start|serve|preview)(?::\S+)?|vite(?:\s+(?:dev|preview))?$|next\s+(?:dev|start)|nuxt\s+dev|astro\s+dev|uvicorn|gunicorn|hypercorn|flask\s+run|fastapi\s+(?:dev|run)|(?:python[0-9.]*\s+)?(?:\S*manage\.py)\s+runserver|streamlit\s+run|rails\s+s(?:erver)?|php\s+artisan\s+serve|http-server|http\.server|serve\b)\b/,
  },
  {
    key: 'cmd.build',
    category: 'build',
    re: /^(?:(?:npm|pnpm|yarn|bun)\s+(?:run\s+)?build(?::\S+)?|vite\s+build|next\s+build|tsc\b|tsup|tsdown|esbuild|rollup|webpack|prisma\s+generate|cargo\s+build|go\s+build|dotnet\s+build|mvn\s+\w+|gradle\w*\s+\w+|make(?:\s+-\S+)*$|cmake)\b/,
  },
  { key: 'cmd.docker', category: 'serve', re: /^(?:docker(?:\s+compose|-compose)?|podman)\s+(\w+)/, subject: 1 },

  { key: 'cmd.git-commit', category: 'vcs', re: /^git\s+commit\b/ },
  { key: 'cmd.git-push', category: 'vcs', re: /^git\s+push\b/ },
  { key: 'cmd.git-pull', category: 'vcs', re: /^git\s+(?:pull|fetch|clone)\b/ },
  { key: 'cmd.git-branch', category: 'vcs', re: /^git\s+(?:checkout|switch|branch|worktree)\b/ },
  { key: 'cmd.git-merge', category: 'vcs', re: /^git\s+(?:merge|rebase|cherry-pick)\b/ },
  { key: 'cmd.git-stash', category: 'vcs', re: /^git\s+stash\b/ },
  { key: 'cmd.git-inspect', category: 'vcs', re: /^git\s+(?:status|diff|log|show|blame|ls-files|rev-parse|remote)\b/ },
  { key: 'cmd.git-stage', category: 'vcs', re: /^git\s+(?:add|restore\s+--staged|rm\b(?=.*\s--cached\b))/ },
  { key: 'cmd.delete', category: 'edit', re: /^git\s+rm\b/ },
  { key: 'cmd.files-move', category: 'edit', re: /^git\s+mv\b/ },
  { key: 'cmd.gh', category: 'vcs', re: /^gh\s+(\w+)/, subject: 1 },

  {
    key: 'cmd.http',
    category: 'web',
    re: /^(?:curl|wget|http|https|xh|Invoke-WebRequest|Invoke-RestMethod|iwr|irm)\b/i,
  },
  {
    key: 'cmd.search',
    category: 'search',
    re: /^(?:rg|grep|ag|ack|fd|find|findstr|Select-String|sls|where|which|Get-Command)\b/i,
  },
  {
    key: 'cmd.read',
    category: 'read',
    re: /^(?:cat|bat|less|more|head|tail|type|Get-Content|gc|ls|dir|tree|pwd|wc|stat|file|du|df|Get-ChildItem|gci|Get-Item|Get-Location|Test-Path)\b/i,
  },
  { key: 'cmd.delete', category: 'edit', re: /^(?:rm|del|erase|rmdir|rd|unlink|Remove-Item|ri)\b/i },
  {
    key: 'cmd.files-move',
    category: 'edit',
    re: /^(?:cp|mv|ln|copy|move|ren|Copy-Item|cpi|Move-Item|mi|Rename-Item|rni)\b/i,
  },
  { key: 'cmd.files-create', category: 'create', re: /^(?:mkdir|md|touch|New-Item|ni)\b/i },
  { key: 'cmd.files-write', category: 'edit', re: /^(?:Set-Content|Add-Content|Out-File)\b/i },
  { key: 'cmd.files-perm', category: 'edit', re: /^(?:chmod|chown|icacls|attrib)\b/i },
  {
    // A PowerShell script, called directly, with `&` or through pwsh with up to six flags.
    key: 'cmd.run-script',
    category: 'run',
    re: /^(?:(?:pwsh|powershell)(?:\.exe)?(?:\s+-\w+(?:\s+(?![-.&])[^\s'".]+)?){0,6}\s+|&\s*)?['"]?((?:\.{1,2}[\\/])?[\w\\/.:-]+\.ps1)\b/i,
    subject: 1,
  },
  {
    key: 'cmd.run-script',
    category: 'run',
    re: /^(?:python[0-9.]*|node|deno|bun|tsx|ts-node|ruby|php|go\s+run|cargo\s+run|dotnet\s+run|java|bash|sh|pwsh|powershell)\s+(?:-\S+\s+)*([^\s-]\S*)/,
    subject: 1,
  },
  {
    key: 'cmd.run-task',
    category: 'run',
    re: /^(?:(?:npm|pnpm|yarn|bun)\s+run|make|just|task)\s+(?:-\S+\s+)*([\w:.-]+)/,
    subject: 1,
  },
];

/** Splits on unquoted separators. `seps` are tried longest first. */
function splitOutsideQuotes(line: string, seps: ReadonlyArray<string>): string[] {
  const out: string[] = [];
  let cur = '';
  let quote: '"' | "'" | null = null;
  for (let i = 0; i < line.length; i++) {
    const c = line[i] ?? '';
    if (quote) {
      cur += c;
      if (c === quote && line[i - 1] !== '\\') quote = null;
      continue;
    }
    if (c === '"' || c === "'") {
      quote = c;
      cur += c;
      continue;
    }
    const sep = seps.find((s) => line.startsWith(s, i));
    if (sep) {
      out.push(cur);
      cur = '';
      i += sep.length - 1;
      continue;
    }
    cur += c;
  }
  out.push(cur);
  return out.map((s) => s.trim()).filter(Boolean);
}

/** Splits `a && b; c` into its commands. Pipelines stay whole; quotes are respected. */
export function splitCommands(line: string): string[] {
  return splitOutsideQuotes(line, ['&&', '||', ';', '\n']);
}

/** The command that produces the data in `a | b | c`: the first one. */
const pipelineHead = (command: string): string =>
  splitOutsideQuotes(command.replaceAll('||', '\u0000'), ['|'])[0]?.replaceAll('\u0000', '||') ?? command;

/** The stages of `a | b | c`; quotes are respected and `||` is not a pipe. */
export function pipelineStages(command: string): string[] {
  return splitOutsideQuotes(command.replaceAll('||', '\u0000'), ['|']).map((s) => s.replaceAll('\u0000', '||'));
}

function match(rules: ReadonlyArray<Rule>, text: string): CommandClass | undefined {
  for (const rule of rules) {
    const m = rule.re.exec(text);
    if (!m) continue;
    const subject = rule.subject ? m[rule.subject]?.trim() : undefined;
    return { category: rule.category, key: rule.key, risky: rule.risky ?? false, ...(subject ? { subject } : {}) };
  }
  return undefined;
}

const RISKY_RULES = RULES.filter((r) => r.risky);
const PLAIN_RULES = RULES.filter((r) => !r.risky);
const strip = (command: string): string => command.replace(WRAPPERS, '').trim();

/** A command without the wrappers that do not change what it does (`sudo`, `npx`, `VAR=x`…). */
export const stripWrappers = strip;

const OTHER: CommandClass = { category: 'run', key: 'cmd.other', risky: false };
/** E-09 (decision 0031 item 5): judged on the whole line, since the file and the sender may be two commands. */
const SECRET_SEND: CommandClass = { category: 'web', key: 'cmd.secret-send', risky: true };

/** `npm run x`, `pnpm run x`, `make x`: the runner and the task name. */
const TASK = /^(?:(npm|pnpm|yarn|bun)\s+run|(make))\s+(?:-\S+\s+)*([\w:.-]+)/;

/** Package names from what follows `npm install`, `pip install`…: flags, versions and extras dropped. */
export function installNames(rest: string): string[] {
  const names: string[] = [];
  let skipNext = false;
  for (const raw of rest.split(/\s+/)) {
    const word = raw.replace(/^['"]|['"]$/g, '');
    if (skipNext) {
      skipNext = false;
      continue;
    }
    if (word === '' || /[<>|&;$`]/.test(word)) continue;
    if (word.startsWith('-')) {
      // `pip install -r requirements.txt`, `npm i --prefix dir`: the flag's value is not a package.
      skipNext = /^-(?:r|c|e|-requirement|-constraint|-editable|-prefix|-registry|-index-url|-target|-filter)$/.test(
        word,
      );
      continue;
    }
    // `uvicorn[standard]`, `fastapi==0.1`, `@types/node@20`, `left-pad@^1`.
    const name = word
      .replace(/\[.*$/, '')
      .replace(/(?<=.)@[^@/]*$/, '')
      .replace(/[=<>~!].*$/, '');
    if (/^[@\w][\w./@-]*$/.test(name) && !names.includes(name)) names.push(name);
    if (names.length === 20) break;
  }
  return names;
}

/** The first three package names, for the sentence ("Kütüphane kuruyor: fastapi, uvicorn"). */
export function installSubject(rest: string): string | undefined {
  const names = installNames(rest);
  if (names.length === 0) return undefined;
  const shown = names.slice(0, 3).join(', ');
  return names.length > 3 ? `${shown}…` : shown;
}

function classifyOne(command: string, opts: ClassifyOptions, depth: number): CommandClass {
  // Risk is judged on the whole pipeline (`curl … | sh`) and on each of its stages
  // (`cat list | xargs rm -rf`); the sentence comes from the pipeline's first command.
  const stages = splitOutsideQuotes(command.replaceAll('||', '\u0000'), ['|']).map((st) =>
    strip(st.replace(/^xargs\s+(?:-\S+\s+)*/, '')),
  );
  const risky = match(RISKY_RULES, strip(command)) ?? stages.map((st) => match(RISKY_RULES, st)).find(Boolean);
  if (risky) return risky;
  const head = strip(pipelineHead(command));
  const found = match(PLAIN_RULES, head) ?? OTHER;
  if (found.key === 'cmd.install' || found.key === 'cmd.install-app') {
    const { subject, ...rest } = found;
    const names = subject === undefined ? [] : installNames(subject);
    const shown = subject === undefined ? undefined : installSubject(subject);
    return shown === undefined ? rest : { ...rest, subject: shown, packages: names };
  }
  // A project task is told by what it runs; two levels at most, so `"a": "npm run a"` ends.
  const task = found.key === 'cmd.run-task' && opts.task && depth < 2 ? TASK.exec(head) : null;
  if (task && opts.task) {
    const name = task[3] ?? '';
    const body = opts.task(task[2] ? 'make' : 'npm', name);
    if (body !== undefined) {
      const inner = classifyLine(body, opts, depth + 1);
      if (inner.risky || (inner.key !== 'cmd.other' && inner.key !== 'cmd.run-task')) return { ...inner, task: name };
    }
  }
  return found;
}

// Housekeeping commands lose to whatever they accompany: `git add -A && git commit`
// is a commit, `cd app && ls && npm test` is a test run.
const RANK: Record<string, number> = {
  'cmd.other': 0,
  'cmd.read': 1,
  'cmd.delete': 1,
  'cmd.files-move': 1,
  'cmd.files-create': 1,
  'cmd.files-write': 1,
  'cmd.files-perm': 1,
  'cmd.search': 1,
  'cmd.git-inspect': 1,
  'cmd.git-stage': 1,
};
const rank = (c: CommandClass): number => RANK[c.key] ?? 2;

/** Only this much of a command is classified. */
export const MAX_COMMAND = 8192;

/** Parts that only set up the shell: changing folder, setting a variable. */
const SETUP = /^(?:(?:cd|pushd|popd|set|export|source|\.|Set-Location|sl)\s|\$env:\w+\s*=)/i;

function classifyLine(command: string, opts: ClassifyOptions, depth: number): CommandClass {
  // A command's kind shows in its start; a megabyte heredoc must not stall the ingest request.
  const line = command.length > MAX_COMMAND ? command.slice(0, MAX_COMMAND) : command;
  const parts = splitCommands(line).filter((p) => !SETUP.test(`${p} `));
  if (parts.length === 0) return OTHER;
  const classes = parts.map((p) => classifyOne(p, opts, depth));
  return (
    classes.find((c) => c.risky) ??
    (sendsSecretFile(line) ? SECRET_SEND : undefined) ??
    classes.reduce((best, c) => (rank(c) >= rank(best) ? c : best))
  );
}

/**
 * Classifies a whole command line. A risky part always wins; otherwise the most
 * meaningful part wins, and among equals the last one (the goal usually comes last).
 */
export function classifyCommand(command: string, opts: ClassifyOptions = {}): CommandClass {
  return classifyLine(command, opts, 0);
}
