// Process entry. `hook` takes a short way: an agent's command hook waits for it, and it must end
// within 300 ms (decision 0032 item 6, annex 3), while the rest of the CLI takes longer than that to
// load. Every other command goes through process.ts.
import { fileURLToPath } from 'node:url';

const self = fileURLToPath(import.meta.url);

if (process.argv[2] === 'hook') {
  const { runHook } = await import('./hook.ts');
  await runHook(
    process.argv.slice(3),
    process.env,
    (await import('node:os')).homedir(),
    process.stdin,
    performance.now(),
  );
  // Nothing may keep the agent waiting: an open standard input, a socket the engine left open.
  process.exit(0);
} else {
  const { runProcess } = await import('./process.ts');
  await runProcess(self);
}
