// `pnpm test:live [GROUP]`: runs the live checks in this folder one after another (docs/19 §7).
// Each one is interactive and needs a real agent session on this machine, so the gate never runs
// them; it reports their groups as not run.
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { groupsOf } from '../lib.ts';

const dir = import.meta.dirname;
const want = process.argv[2];
const files = fs
  .readdirSync(dir)
  .filter((f) => f.endsWith('.test.ts'))
  .sort()
  .filter((f) => !want || groupsOf(fs.readFileSync(path.join(dir, f), 'utf8')).includes(want));
if (files.length === 0) {
  console.error(want ? `${want} grubunun canlı testi yok.` : 'Canlı test yok.');
  process.exit(2);
}
let code = 0;
for (const f of files) {
  console.log(`\n== ${f} ==`);
  const r = spawnSync(process.execPath, [path.join(dir, f)], { stdio: 'inherit' });
  if (r.status !== 0) code = 1;
}
process.exit(code);
