// group: BRM-KARNE
// The scorecard of each sample project whose expected.json says `"scorecard": { "inputs": "no-git" }`
// (decision 0025; the expectations are written by hand from the sample's files). The sample is scanned
// as it is and scored as the engine would score a folder with no repository: no git, no session, no
// test run, the map's own findings as the open ones, and a plan only when the sample has a plan file
// (in the root or a PLAN_DIRS folder; it was never moved in a session). Every one of the 36 criteria
// and the 8 scores is compared, and every difference is listed. The samples scored with a commit
// (`git-one-commit`) are the engine's test, which runs the real git reading.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { CRITERION_IDS, type Finding, PLAN_DIRS, PLAN_FILES, SCORE_CATEGORIES } from '@seyir/core';
import { afterAll, describe, expect, it } from 'vitest';
import { inThreadAnalyzer, scan, scorecard } from '../src/index.ts';

const SAMPLES = fileURLToPath(new URL('../../../samples/', import.meta.url));

interface Expectation {
  inputs?: unknown;
  criteria?: Record<string, unknown>;
  scores?: Record<string, unknown>;
}

function samplesScoredWithout(inputs: string): Array<{ name: string; root: string; expected: Expectation }> {
  return fs
    .readdirSync(SAMPLES)
    .sort()
    .flatMap((name) => {
      const file = path.join(SAMPLES, name, 'expected.json');
      if (!fs.existsSync(file)) return [];
      const json = JSON.parse(fs.readFileSync(file, 'utf8')) as { scorecard?: Expectation };
      return json.scorecard?.inputs === inputs
        ? [{ name, root: path.join(SAMPLES, name), expected: json.scorecard }]
        : [];
    });
}

/** Whether the sample holds a plan file where the engine looks for one (docs/09 §3.2). */
function hasPlanFile(root: string): boolean {
  const names = new Set<string>(PLAN_FILES);
  const holds = (dir: string): boolean => {
    try {
      return fs.readdirSync(dir, { withFileTypes: true }).some((e) => e.isFile() && names.has(e.name));
    } catch {
      return false;
    }
  };
  const subdirs = (dir: string): string[] => {
    try {
      return fs
        .readdirSync(dir, { withFileTypes: true })
        .filter((e) => e.isDirectory())
        .map((e) => path.join(dir, e.name));
    } catch {
      return [];
    }
  };
  const folders = PLAN_DIRS.flatMap((p) => {
    const parts = p.split('/');
    const base = path.join(root, ...parts.filter((x) => x !== '*'));
    return parts.at(-1) === '*' ? subdirs(base) : [base];
  });
  return [root, ...folders].some(holds);
}

const analyzer = inThreadAnalyzer();
afterAll(() => analyzer.close());

describe('[BRM-KARNE] sample scorecards scored without git', () => {
  const samples = samplesScoredWithout('no-git');

  it('at least one sample expects a scorecard scored without git', () => {
    expect(
      samples.map((s) => s.name),
      'no samples/*/expected.json has "scorecard": { "inputs": "no-git" }',
    ).not.toEqual([]);
  });

  for (const s of samples) {
    it(`${s.name}: every criterion and every score as expected.json says`, { timeout: 120_000 }, async () => {
      const map = await scan(s.root, { analyzer });
      const findings: Finding[] = (map.findings ?? []).map((f) => ({ ...f, state: 'open', firstSeen: 0, lastSeen: 0 }));
      const card = scorecard(map, {
        projectId: s.name,
        at: 0,
        findings,
        ...(hasPlanFile(s.root) ? { plan: { changedInLatestSession: false } } : {}),
      });
      const got = new Map(card.categories.flatMap((c) => c.criteria).map((c) => [c.id as string, c]));
      const diffs: string[] = [];
      const criteria = s.expected.criteria ?? {};
      for (const id of CRITERION_IDS) {
        const want = criteria[id];
        const have = got.get(id);
        if (want === undefined) diffs.push(`${id}: not in expected.json (the card says ${have?.state})`);
        else if (have?.state !== want) {
          const shown = have?.evidence.map((e) => `${e.path}:${e.line}`).join(', ') ?? '';
          diffs.push(`${id}: expected ${String(want)}, got ${have?.state}${shown ? ` (${shown})` : ''}`);
        }
      }
      for (const id of Object.keys(criteria)) if (!got.has(id)) diffs.push(`${id}: no such criterion`);
      const scores = s.expected.scores ?? {};
      for (const c of card.categories) {
        if (!(c.id in scores)) diffs.push(`score ${c.id}: not in expected.json (the card says ${c.score})`);
        else if (scores[c.id] !== c.score)
          diffs.push(`score ${c.id}: expected ${String(scores[c.id])}, got ${c.score}`);
      }
      for (const id of Object.keys(scores)) {
        if (!(SCORE_CATEGORIES as readonly string[]).includes(id)) diffs.push(`score ${id}: no such category`);
      }
      expect(diffs).toEqual([]);
    });
  }
});
