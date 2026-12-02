// group: BRM-KARNE
// The scorecard's arithmetic and its gaps (decision 0025, "Karne"): a category's score is the passed
// weight over the applicable weight, rounded; a criterion that does not apply leaves the denominator;
// a category with nothing applicable is null; the two weakest scored categories come first, a tie in
// the order of SCORE_CATEGORIES; each failed criterion outside security is one gap. Also: the card
// and its gaps fit the core schemas, an old map without a profile still scores, and a scan kept
// current file by file reads the same profile as a full scan. Every number was worked out by hand
// from the weights (C1 3, C2 2, C3 2, C4 2, C5 1; T1 2, T2 3, T3 3, T4 2, T5 1; G1 5, G2 3, G3–G5 1;
// B1 2, B2 1, B3 1, B4 2; Y1 2, Y2 2, Y3–Y5 1; S1 3, S2 2, S3 1, S4 1; I1 3, I2 2, I3 1, I4 1;
// D1–D3 2, D4 1).
import { FindingCore, type ProjectMap, Scorecard } from '@seyir/core';
import { afterAll, describe, expect, it } from 'vitest';
import { ProjectIndex } from '../src/index/project-index.ts';
import { gapsOf, scorecard } from '../src/index.ts';
import { cleanup, project, write } from './helpers.ts';
import {
  BASE,
  card,
  EMPTY,
  FULL,
  finding,
  fullInputs,
  GIT,
  judged,
  lines,
  once,
  result,
  scan,
} from './scorecard-fixtures.ts';

afterAll(cleanup);

const emptyMap = once(EMPTY);
const fullMap = once(FULL);
const scores = (c: Scorecard): Record<string, number | null> =>
  Object.fromEntries(c.categories.map((x) => [x.id, x.score]));

describe('[BRM-KARNE] category scores', () => {
  it('EMPTY: only what applies counts; deployment, all not applicable for a script, is null', async () => {
    // C: C1 and C5 fail (3 + 1), the rest do not apply → 0 of 4. G: G1 and G2 pass (5 + 3) → 100.
    // Y: Y1 alone applies and fails. D: a script project → null.
    expect(scores(card(await emptyMap()))).toEqual({ C: 0, T: 0, G: 100, B: 0, Y: 0, S: 0, I: 0, D: null });
  });

  it('FULL with its inputs scores 100 everywhere', async () => {
    expect(scores(card(await fullMap(), fullInputs()))).toEqual({
      C: 100,
      T: 100,
      G: 100,
      B: 100,
      Y: 100,
      S: 100,
      I: 100,
      D: 100,
    });
  });

  it('a criterion that does not apply leaves the denominator: T3 without a session, against a failed run', async () => {
    const map = await fullMap();
    // No session: T3 drops out, T1 T2 T4 T5 pass → 8 of 8.
    expect(card(map).categories.find((x) => x.id === 'T')?.score).toBe(100);
    // A session whose run failed: 8 of 11 = 72.7… → 73.
    const failed = card(map, { latestSessionId: 's1', lastRun: { sessionId: 's1', at: 2, ok: false } });
    expect(failed.categories.find((x) => x.id === 'T')?.score).toBe(73);
  });

  it('rounding: one open critical risk leaves G2 alone, 3 of 8 = 37.5 → 38', async () => {
    const c = card(await emptyMap(), { findings: [finding('G-01', 'risk', 'critical')] });
    expect(c.categories.find((x) => x.id === 'G')?.score).toBe(38);
  });

  it('one README line, two scores: C1 (3) passes of C1 and C5 (4) → 75; B1 passes of B1, B3, B4 (5) → 40', async () => {
    const c = await judged({
      'README.md': lines('# Shop', '', '## Usage', '', 'A small shop service that keeps the orders of a market.'),
    });
    expect(scores(c)).toMatchObject({ C: 75, B: 40 });
  });

  it('C2 failing and C3 passing in one web project: (3 + 2 + 2 + 1) of (3 + 2 + 2 + 2 + 1) = 80', async () => {
    const files = FULL();
    delete files['package-lock.json'];
    const c = card(await scan(files), fullInputs());
    expect(result(c, 'KR-C2').state).toBe('fail');
    expect(c.categories.find((x) => x.id === 'C')?.score).toBe(80);
  });
});

describe('[BRM-KARNE] the two weakest categories', () => {
  it('a tie is broken by the order of the categories', async () => {
    // EMPTY: C, T, B, Y, S, I are all 0; the first two in order are C and T.
    expect(card(await emptyMap()).weakest).toEqual(['C', 'T']);
  });

  it('the lowest first, then the next lowest in order', async () => {
    const inputs = fullInputs();
    delete inputs.git;
    // No git: S1 fails and S2–S4 do not apply → S 0; G3 does not apply, G stays 100; all else 100.
    const c = card(await fullMap(), inputs);
    expect(c.categories.find((x) => x.id === 'S')?.score).toBe(0);
    expect(c.weakest).toEqual(['S', 'C']);
  });

  it('a null category is never among them', async () => {
    const c = card(await emptyMap(), { git: GIT, latestSessionId: 's1', plan: { changedInLatestSession: true } });
    // S: S1 passes, S2 fails (no .gitignore), S3 and S4 pass → (3 + 1 + 1) of 7 = 71.4 → 71.
    // I: I1 and I2 pass, I3 and I4 fail → 5 of 7 = 71.4 → 71. T: T3 fails now → 0.
    // G: G3 applies now and fails (no .gitignore keeps .env out) → 8 of 9 = 88.9 → 89. D stays null.
    expect(scores(c)).toEqual({ C: 0, T: 0, G: 89, B: 0, Y: 0, S: 71, I: 71, D: null });
    expect(c.weakest).toEqual(['C', 'T']);
  });
});

describe('[BRM-KARNE] the card itself', () => {
  it('carries the inputs project and time, an empty history, every criterion once, and fits the core schema', async () => {
    const c = scorecard(await emptyMap(), { ...BASE, projectId: 'proj-1', at: 42 });
    expect(c.projectId).toBe('proj-1');
    expect(c.at).toBe(42);
    expect(c.history).toEqual([]);
    expect(c.categories.map((x) => x.id)).toEqual(['C', 'T', 'G', 'B', 'Y', 'S', 'I', 'D']);
    expect(c.categories.flatMap((x) => x.criteria).length).toBe(36);
    expect(Scorecard.safeParse(c).success).toBe(true);
    expect(Scorecard.safeParse(card(await fullMap(), fullInputs())).success).toBe(true);
  });

  it('a map without a profile (an older snapshot) or with a broken one still scores, as if the files said nothing', async () => {
    const map = await fullMap();
    const { profile: _profile, ...bare } = map;
    const broken: ProjectMap = {
      ...map,
      profile: { 'kr.readme': 'yes', 'kr.locks': 5, 'kr.types': [1], 'kr.pins': {} },
    };
    for (const m of [bare, broken]) {
      const c = card(m, fullInputs());
      expect(result(c, 'KR-C1').state).toBe('fail');
      expect(result(c, 'KR-C2').state).toBe('na');
      expect(result(c, 'KR-C5').state).toBe('fail');
      expect(result(c, 'KR-Y2').state).toBe('na');
      // What the map itself holds still counts: the dev script, the test suite.
      expect(result(c, 'KR-C3').state).toBe('pass');
      expect(result(c, 'KR-T1').state).toBe('pass');
    }
  });
});

describe('[BRM-KARNE] gaps', () => {
  it('EMPTY: one gap per failed criterion outside security, in card order, as the rule says', async () => {
    const gaps = gapsOf(card(await emptyMap(), { findings: [finding('G-01', 'risk', 'critical')] }));
    // G1 fails too but makes no gap: the critical risk is its own finding.
    expect(gaps.map((g) => [g.id, g.severity, g.confidence, g.fix?.effort])).toEqual([
      ['KR-C1:project', 'medium', 'likely', 'small'],
      ['KR-C5:project', 'low', 'certain', 'small'],
      ['KR-T1:project', 'low', 'certain', 'medium'],
      ['KR-T2:project', 'medium', 'certain', 'medium'],
      ['KR-T5:project', 'low', 'certain', 'small'],
      ['KR-B1:project', 'low', 'likely', 'small'],
      ['KR-B3:project', 'low', 'likely', 'small'],
      ['KR-B4:project', 'low', 'certain', 'small'],
      ['KR-Y1:project', 'low', 'certain', 'small'],
      ['KR-S1:project', 'medium', 'certain', 'small'],
      ['KR-I1:project', 'medium', 'certain', 'small'],
      ['KR-I3:project', 'low', 'certain', 'small'],
      ['KR-I4:project', 'low', 'certain', 'small'],
    ]);
    expect(gaps[0]).toEqual({
      id: 'KR-C1:project',
      rule: 'KR-C1',
      kind: 'gap',
      severity: 'medium',
      confidence: 'likely',
      title: 'score.KR-C1.title',
      why: 'score.KR-C1.why',
      evidence: [],
      nodes: [],
      fix: { taskTemplate: 'score.KR-C1.task', effort: 'small' },
    });
    for (const g of gaps) expect(FindingCore.safeParse(g).success).toBe(true);
  });

  it('a gap keeps the criterion evidence, its params and the files it names', async () => {
    const c = await judged({ 'package.json': '{ "name": "a" }\n', 'requirements.txt': lines('flask>=3.0') });
    const gap = gapsOf(c).find((g) => g.rule === 'KR-C2');
    expect(gap).toEqual({
      id: 'KR-C2:project',
      rule: 'KR-C2',
      kind: 'gap',
      severity: 'low',
      confidence: 'certain',
      title: 'score.KR-C2.title',
      why: 'score.KR-C2.why',
      params: { count: 2, path: 'package.json' },
      evidence: [
        { path: 'package.json', line: 1, excerpt: '' },
        { path: 'requirements.txt', line: 1, excerpt: 'flask>=3.0' },
      ],
      nodes: ['file:package.json', 'file:requirements.txt'],
      fix: { taskTemplate: 'score.KR-C2.task', effort: 'small' },
    });
  });

  it('FULL with its inputs has no gap', async () => {
    expect(gapsOf(card(await fullMap(), fullInputs()))).toEqual([]);
  });
});

describe('[BRM-KARNE] the profile of a scan kept current equals a full scan', () => {
  it('after README, AGENTS.md, CHANGELOG.md and a source file change one by one', async () => {
    const root = project(FULL());
    const index = new ProjectIndex(root);
    await index.scan();
    write(root, 'README.md', lines('# Shop', '', 'Short.'));
    write(root, 'AGENTS.md', lines('# Rules'));
    write(root, 'docs/adr/0001-first.md', lines('# First'));
    write(root, 'src/server.ts', lines("import express from 'express';", 'export const app = express();'));
    await index.update([
      { kind: 'change', rel: 'README.md' },
      { kind: 'change', rel: 'AGENTS.md' },
      { kind: 'add', rel: 'docs/adr/0001-first.md' },
      { kind: 'change', rel: 'src/server.ts' },
    ]);
    const kept = index.map;
    const fresh = await new ProjectIndex(root).scan();
    expect(kept?.profile).toEqual(fresh.profile);
    // And the change shows: no run heading, no marker, two history files.
    const c = card(fresh, fullInputs());
    expect(result(c, 'KR-C1').state).toBe('fail');
    expect(result(c, 'KR-I3').state).toBe('fail');
    expect(result(c, 'KR-I4').evidence.map((e) => e.path)).toEqual(['CHANGELOG.md', 'docs/adr/0001-first.md']);
  });
});
