// `pnpm check` — Biome, tsc --noEmit, package boundaries, core and adapter unit tests.
// `pnpm check --fix` lets Biome rewrite formatting first.
import { runChecks } from './checks.ts';

const fix = process.argv.includes('--fix');
const results = runChecks({ fix });
let failed = 0;
for (const r of results) {
  const mark = r.ok ? 'ok  ' : 'FAIL';
  process.stdout.write(`${mark} ${r.name} (${r.ms} ms)\n`);
  if (!r.ok) {
    failed++;
    process.stdout.write(`${r.output.split('\n').slice(-60).join('\n')}\n\n`);
  }
}
process.stdout.write(failed === 0 ? 'check: all steps passed\n' : `check: ${failed} step(s) failed\n`);
process.exitCode = failed === 0 ? 0 : 1;
