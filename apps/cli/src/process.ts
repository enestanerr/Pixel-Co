// The process behind every command but `hook`: wires the real console, environment, browser and child
// processes into runCli. Every child is started with an argument list and an absolute program path
// (programs.ts).
import { spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import { homedir } from 'node:os';
import { createInterface } from 'node:readline/promises';
import { demoFile as demo, webRoot as web } from './files.ts';
import { runCli } from './main.ts';
import { browserCommand, cliStatusCommand, guardProgramLookup, statusShell } from './programs.ts';

/** Opens the default browser without a shell parsing the address. */
function openUrl(url: string): void {
  const command = browserCommand(url, process.platform, process.env);
  if (command === undefined) return;
  const child = spawn(command[0], command[1], { detached: true, stdio: 'ignore', windowsHide: true, cwd: homedir() });
  child.on('error', () => {});
  child.unref();
}

/** Starts the engine in the background from the entry file. */
function startEngine(self: string) {
  const child = spawn(process.execPath, [...process.execArgv, self, 'start', '--foreground', '--no-open'], {
    detached: true,
    stdio: 'ignore',
    windowsHide: true,
    cwd: homedir(),
  });
  const exited = new Promise<number | null>((resolve) => {
    child.once('exit', (code) => resolve(code));
    child.once('error', () => resolve(null));
  });
  child.unref();
  return { exited };
}

async function readStdin(): Promise<string> {
  if (process.stdin.isTTY) return '';
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of process.stdin) {
    const b = chunk as Buffer;
    size += b.length;
    if (size > 1024 * 1024) break;
    chunks.push(b);
  }
  return Buffer.concat(chunks).toString('utf8');
}

/** The status line runs under a POSIX shell; on Windows the agent uses Git Bash (docs/06 §4). It keeps
 * the agent's folder: a status line often shows that folder's branch. */
function runShell(command: string, input: string): Promise<string> {
  return new Promise((resolve) => {
    const shell = statusShell(process.platform, process.env);
    if (shell === undefined) return resolve('');
    const child = spawn(shell, ['-c', command], {
      stdio: ['pipe', 'pipe', 'ignore'],
      windowsHide: true,
      timeout: 5000,
    });
    const out: Buffer[] = [];
    child.stdout.on('data', (b: Buffer) => out.push(b));
    child.on('error', () => resolve(''));
    child.on('close', () => resolve(Buffer.concat(out).toString('utf8')));
    child.stdin.on('error', () => {});
    child.stdin.end(input);
  });
}

async function ask(question: string): Promise<string | undefined> {
  if (!process.stdin.isTTY) return undefined;
  const rl = createInterface({ input: process.stdin, output: process.stdout });
  try {
    return await rl.question(question);
  } finally {
    rl.close();
  }
}

/** Runs the command line; `self` is the entry file (bin.ts) the status line and the engine start again. */
export async function runProcess(self: string): Promise<void> {
  guardProgramLookup(process.env, process.platform);
  const spawnEngine = () => startEngine(self);
  process.exitCode = await runCli(process.argv.slice(2), {
    out: (line) => process.stdout.write(`${line}\n`),
    err: (line) => process.stderr.write(`${line}\n`),
    write: (text) => process.stdout.write(text),
    env: process.env,
    locale: Intl.DateTimeFormat().resolvedOptions().locale,
    home: homedir(),
    ask,
    openUrl,
    spawnEngine,
    onInterrupt: (stop) => {
      process.once('SIGINT', stop);
      process.once('SIGTERM', stop);
    },
    readStdin,
    // Touched only by the command that reads it: an untouched stdin keeps nothing waiting.
    stdin: () => process.stdin,
    runShell,
    ...(existsSync(web) ? { webRoot: web } : {}),
    ...(existsSync(demo) ? { demoFile: demo } : {}),
    platform: process.platform,
    statusCommand: cliStatusCommand(process.execPath, self),
    hookCommand: { node: process.execPath, cli: self },
  });
  // The stdio bridge can end while its client keeps standard input open (the engine went away); the
  // read it leaves behind would keep this process alive.
  if (process.argv[2] === 'mcp') process.stdin.destroy();
}
