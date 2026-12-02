// The steps behind `pnpm check` (docs/19 §2): Biome, tsc --noEmit for every
// project, package boundaries (dependency-cruiser) and the fast unit tests.
import { existsSync } from 'node:fs';
import path from 'node:path';
import { root, runBin, walk } from './lib.ts';

export interface StepResult {
  name: string;
  ok: boolean;
  ms: number;
  output: string;
}

export function tsProjects(): string[] {
  const projects = ['tsconfig.json'];
  for (const dir of ['packages', 'apps', 'plugin']) {
    projects.push(
      ...walk(
        path.join(root, dir),
        (rel) =>
          /^(packages|apps)\/[^/]+\/tsconfig\.json$/.test(rel) ||
          rel === 'plugin/tsconfig.json' ||
          rel === 'apps/web/e2e/tsconfig.json',
      ),
    );
  }
  return projects.filter((p) => existsSync(path.join(root, p)));
}

function step(name: string, run: () => { status: number; stdout: string; stderr: string; ms: number }): StepResult {
  const res = run();
  return { name, ok: res.status === 0, ms: res.ms, output: `${res.stdout}${res.stderr}`.trim() };
}

export function biomeStep(fix: boolean): StepResult {
  const args = fix ? ['check', '--write', '.'] : ['check', '.'];
  return step('biome', () => runBin('@biomejs/biome', args, { quiet: true }));
}

export function tscSteps(): StepResult[] {
  return tsProjects().map((project) =>
    step(`tsc ${project}`, () => runBin('typescript', ['--noEmit', '-p', project], { bin: 'tsc', quiet: true })),
  );
}

/**
 * dependency-cruiser exits 0 when its parser cannot load and nothing was cruised
 * (decision 0002). A run counts only when it reports a non-zero module count.
 */
export function cruisedModules(output: string): number {
  const m = /(\d+) modules?, \d+ dependenc/.exec(output);
  return m ? Number(m[1]) : 0;
}

export function boundaryStep(): StepResult {
  const res = step('dependency-cruiser', () =>
    runBin(
      'dependency-cruiser',
      [
        '--config',
        '.dependency-cruiser.cjs',
        '--output-type',
        'err',
        'packages',
        'apps',
        ...(existsSync(path.join(root, 'plugin')) ? ['plugin'] : []),
      ],
      { bin: 'depcruise', quiet: true },
    ),
  );
  if (res.ok && (cruisedModules(res.output) === 0 || /missing-\w+-(transpiler|compiler)/.test(res.output))) {
    return { ...res, ok: false, output: `${res.output}\nno modules were cruised; is the swc parser installed?` };
  }
  return res;
}

export function unitTestStep(): StepResult {
  return step('unit tests (core, adapters, architecture)', () =>
    runBin(
      'vitest',
      [
        'run',
        '--reporter=dot',
        'packages/core',
        'packages/adapters',
        'tools/architecture.test.ts',
        'tools/groups.test.ts',
      ],
      { quiet: true },
    ),
  );
}

export function runChecks(opts: { fix?: boolean } = {}): StepResult[] {
  return [biomeStep(opts.fix ?? false), ...tscSteps(), boundaryStep(), unitTestStep()];
}
