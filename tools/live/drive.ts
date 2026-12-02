// Drives tools/live/cnl-cc.test.ts against a throwaway engine and agent settings folder, playing
// the agent from a recorded flow (decision 0013). It checks the live test itself, not the agent:
// the real run is Enes's. Everything it writes lives in one temporary folder, removed at the end.
//
//   node tools/live/drive.ts
import { spawn, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { envVar, parseReplay } from '@seyir/core';
import { EngineClient, type EngineRef, findEngine } from '@seyir/engine';

const repo = fileURLToPath(new URL('../../', import.meta.url));
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'cnl-drive-'));
const home = path.join(tmp, 'home');
const agentDir = path.join(tmp, 'agent');
fs.mkdirSync(agentDir, { recursive: true });
// An existing settings file with keys of the user's own.
fs.writeFileSync(
  path.join(agentDir, 'settings.json'),
  JSON.stringify({ model: 'opus', permissions: { allow: ['Read'] } }, null, 2),
);
const env = {
  ...process.env,
  [envVar.home]: home,
  [envVar.port]: '0',
  [envVar.lang]: 'tr',
  CLAUDE_CONFIG_DIR: agentDir,
};
const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

const cli = (args: string[]) => {
  const r = spawnSync(process.execPath, ['apps/cli/src/bin.ts', ...args], { cwd: repo, env, encoding: 'utf8' });
  console.log(`[cli ${args.join(' ')}] rc=${r.status}`);
};

const engine = spawn(process.execPath, ['apps/cli/src/bin.ts', 'start', '--foreground', '--no-open'], {
  cwd: repo,
  env,
  stdio: 'ignore',
});
let ref: EngineRef | undefined;
for (let i = 0; i < 100 && !ref; i++) {
  await sleep(100);
  ref = findEngine(home);
}
if (!ref) throw new Error('the engine did not start');
const engineRef = ref;

// The recorded flow under a session id of its own.
const OLD = '7d1e2f30-0003-4a5b-8c6d-000000000003';
const NEW = '7d1e2f30-0009-4a5b-8c6d-000000000009';
const text = fs.readFileSync(path.join(repo, 'fixtures/replays/alt-ajan-izin.jsonl'), 'utf8');
const { lines } = parseReplay(text.split(OLD).join(NEW));

async function send(from: number, to: number): Promise<void> {
  for (const l of lines.slice(from, to)) {
    const r = await fetch(`http://127.0.0.1:${engineRef.port}${l.endpoint}`, {
      method: 'POST',
      headers: { authorization: `Bearer ${engineRef.token}`, 'content-type': l.contentType ?? 'application/json' },
      body: JSON.stringify(l.body),
    });
    await r.body?.cancel();
    if (r.status >= 300) console.log('send status', r.status, l.endpoint);
  }
}

// What happens at each Enter prompt: before it is answered, and after (the session opens after Enter).
const before: Record<number, () => unknown> = {
  1: () => cli(['setup', '--status-line', '--yes']),
  2: () => send(1, 13),
  3: () => send(13, 16),
  4: () => send(16, 21),
  5: () => cli(['setup', '--undo', '--yes']),
};
const after: Record<number, () => Promise<void>> = {
  1: async () => {
    await sleep(500);
    await send(0, 1);
  },
};

const live = spawn(process.execPath, ['tools/live/cnl-cc.test.ts'], {
  cwd: repo,
  env,
  stdio: ['pipe', 'pipe', 'inherit'],
});
let out = '';
let handled = 0;
let chain = Promise.resolve();
live.stdout.on('data', (chunk: Buffer) => {
  out += String(chunk);
  process.stdout.write(chunk);
  const prompts = out.split('[Enter] ').length - 1;
  while (handled < prompts) {
    handled++;
    const n = handled;
    chain = chain.then(async () => {
      await before[n]?.();
      live.stdin.write('\n');
      await after[n]?.();
    });
  }
});
const code = await new Promise<number | null>((r) => live.on('exit', r));
console.log(`\nlive test exit code ${code}`);
await new EngineClient(engineRef).stop();
await new Promise((r) => engine.on('exit', r));
fs.rmSync(tmp, { recursive: true, force: true });
process.exitCode = code ?? 1;
