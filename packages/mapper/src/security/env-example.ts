// G-03 · The example environment file (docs/11 §3.1): a `.env.example` (or `.sample`, `.template`)
// exists and names every variable the code reads. The reads and the names come from D-15's own
// reading (names only, never values); a variable the platform sets (`NODE_ENV`, `PATH`) and a read
// in a test are not asked for. One finding for the project: a risk (`low`) with the reads the
// example lacks, or a safeguard with the example's place.
import { type Evidence, fileRole } from '@seyir/core';
import { excerpt } from '../detectors/app/common.ts';
import type { Detector, Finding } from '../detectors/detector.ts';
import { type EnvVarFacts, envVars } from '../detectors/env-vars.ts';
import { baseOf } from '../scan/manifests.ts';
import { issue } from './common.ts';

/** Variables the system, the platform or the tooling sets: no example names them. */
const PLATFORM = new Set([
  'NODE_ENV',
  'PATH',
  'HOME',
  'PWD',
  'CI',
  'TZ',
  'LANG',
  'USER',
  'SHELL',
  'TERM',
  'HOSTNAME',
  'TMPDIR',
  'TEMP',
  'TMP',
  'VERCEL',
  'VERCEL_ENV',
  'VERCEL_URL',
  'NEXT_RUNTIME',
  'GITHUB_ACTIONS',
  'PYTHONPATH',
  'VIRTUAL_ENV',
  'npm_package_version',
  'npm_lifecycle_event',
]);

const EXAMPLE_ENDS = ['.example', '.sample', '.template', '.ornek', '.dist', '.defaults'];
export const isExampleEnv = (rel: string): boolean => {
  const name = baseOf(rel).toLowerCase();
  return name.startsWith('.env') && EXAMPLE_ENDS.some((e) => name.endsWith(e));
};

export const envExample: Detector = {
  id: 'G-03',
  title: 'Example environment file',
  applies: () => true,
  files: (ctx) => envVars.files(ctx),
  detect: (file, ctx) => envVars.detect(file, ctx),
  finalize(all, ctx) {
    const vars = (envVars.finalize?.(all, ctx) ?? [])
      .filter((f) => f.type === 'node')
      .map((f) => (f.type === 'node' ? (f.node.facts as unknown as EnvVarFacts) : undefined))
      .filter((v): v is EnvVarFacts => v !== undefined && typeof v.name === 'string');
    const read = vars.filter((v) => !PLATFORM.has(v.name) && (v.usedIn ?? []).some((u) => fileRole(u.path) !== 'test'));
    if (read.length === 0) return [];
    const examples = ctx.files.filter((f) => isExampleEnv(f.rel)).map((f) => f.rel);
    const declared = new Set(
      vars.filter((v) => (v.declaredIn ?? []).some((d) => d.source === 'example')).map((v) => v.name),
    );
    const missing = read.filter((v) => examples.length === 0 || !declared.has(v.name));
    const out: Finding[] = [];
    if (missing.length === 0) {
      const evidence: Evidence[] = [];
      for (const v of vars) {
        const d = (v.declaredIn ?? []).find((x) => x.source === 'example');
        if (d && evidence.length < 10) evidence.push({ path: d.path, line: d.line, excerpt: excerpt(v.name) });
      }
      out.push(
        issue({
          rule: 'G-03',
          kind: 'safeguard',
          confidence: 'certain',
          evidence,
          params: { count: read.length },
          at: 'project',
        }),
      );
      return out;
    }
    const evidence: Evidence[] = [];
    for (const v of missing) {
      const u = (v.usedIn ?? []).find((x) => fileRole(x.path) !== 'test');
      if (u && evidence.length < 10) evidence.push({ path: u.path, line: u.line, excerpt: excerpt(v.name) });
    }
    out.push(
      issue({
        rule: 'G-03',
        kind: 'risk',
        severity: 'low',
        confidence: 'likely',
        evidence,
        params: {
          count: missing.length,
          names: missing
            .slice(0, 8)
            .map((v) => v.name)
            .join(', '),
        },
        effort: 'small',
        at: 'project',
      }),
    );
    return out;
  },
};
