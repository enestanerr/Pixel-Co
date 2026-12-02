// Projects and engine inputs the scorecard tests share (BRM-KARNE, decision 0025). FULL is a small
// web service that meets every criterion its files can show; WEB is a web project and nothing else;
// EMPTY holds one text file. Every line number the tests name is counted by hand from these texts.
import type {
  CriterionId,
  CriterionResult,
  Evidence,
  Finding,
  FindingCore,
  FindingState,
  ProjectMap,
  Scorecard,
} from '@seyir/core';
import { CONTRACT_MARKER } from '../src/health/profile.ts';
import { type ScorecardInputs, scorecard } from '../src/health/scorecard.ts';
import { ProjectIndex } from '../src/index/project-index.ts';
import { project } from './helpers.ts';

export type Files = Record<string, string>;

export const lines = (...l: string[]): string => `${l.join('\n')}\n`;

export const scan = (files: Files): Promise<ProjectMap> => new ProjectIndex(project(files)).scan();

/** No git, no session, no test run, no plan, no findings. */
export const BASE: ScorecardInputs = { projectId: 'p', at: 1, findings: [] };
export const GIT: NonNullable<ScorecardInputs['git']> = {
  commits: [{ at: 1, subject: 'Add the shop service' }],
  staleChanges: 0,
};

export const card = (map: ProjectMap, inputs: Partial<ScorecardInputs> = {}): Scorecard =>
  scorecard(map, { ...BASE, ...inputs });

export async function judged(files: Files, inputs: Partial<ScorecardInputs> = {}): Promise<Scorecard> {
  return card(await scan(files), inputs);
}

export function result(c: Scorecard, id: CriterionId): CriterionResult {
  const r = c.categories.flatMap((x) => x.criteria).find((x) => x.id === id);
  if (!r) throw new Error(`no ${id} on the card`);
  return r;
}

export const stateOf = (c: Scorecard, id: CriterionId): string => result(c, id).state;

/** Evidence as `path:line`. */
export const places = (e: readonly Evidence[]): string[] => e.map((x) => `${x.path}:${x.line}`);

let seq = 0;

/** A finding as the engine keeps it, with one evidence line of its own. */
export function finding(
  rule: string,
  kind: 'risk' | 'safeguard',
  severity: FindingCore['severity'],
  state: FindingState = 'open',
): Finding {
  seq++;
  return {
    id: `${rule}:${String(seq).padStart(16, '0')}`,
    rule,
    kind,
    severity,
    confidence: 'certain',
    title: `finding.${rule}.${kind}.title`,
    why: `finding.${rule}.${kind}.why`,
    evidence: [{ path: `src/f${seq}.ts`, line: seq, excerpt: `seen ${seq}` }],
    nodes: [],
    state,
    firstSeen: 1,
    lastSeen: 1,
    ...(state === 'dismissed' ? { dismissed: { at: 1, reason: 'not ours' } } : {}),
    ...(state === 'resolved' ? { resolved: { at: 1 } } : {}),
  };
}

export const FULL_README = lines(
  '# Shop',
  '',
  'A small shop service that keeps the orders of a market and mails the buyer once one is paid.',
  '',
  '## Install',
  '',
  '```sh',
  'npm install',
  '```',
  '',
  '## Project structure',
  '',
  '```',
  '├── src/   the service',
  '└── test/  its tests',
  '```',
  '',
  'It reads API_URL and NODE_ENV.',
);

export const FULL_PACKAGE = lines(
  '{',
  '  "name": "shop",',
  '  "type": "module",',
  '  "engines": { "node": ">=20" },',
  '  "scripts": {',
  '    "dev": "tsx watch src/server.ts",',
  '    "build": "tsc -p .",',
  '    "test": "vitest run --coverage"',
  '  },',
  '  "dependencies": { "express": "4.19.2" },',
  '  "devDependencies": { "@biomejs/biome": "1.9.4", "tsx": "4.19.0", "typescript": "5.6.3", "vitest": "2.1.8" }',
  '}',
);

/** A web service whose files meet every criterion they can show. */
export function FULL(): Files {
  return {
    'README.md': FULL_README,
    'package.json': FULL_PACKAGE,
    'package-lock.json': '{ "name": "shop", "lockfileVersion": 3, "requires": true, "packages": {} }\n',
    'tsconfig.json': '{ "compilerOptions": { "strict": true } }\n',
    'src/server.ts': lines(
      "import express from 'express';",
      "import { greet } from './greet.ts';",
      '',
      'export const app = express();',
      'const url = process.env.API_URL;',
      'const mode = process.env.NODE_ENV;',
      "app.get('/hello', (req, res) => res.send(greet(url, mode)));",
    ),
    'src/greet.ts': lines(
      'export function greet(url?: string, mode?: string): string {',
      "  return 'hi ' + url + ' ' + mode;",
      '}',
    ),
    'test/server.test.ts': lines(
      "import { expect, test } from 'vitest';",
      "import { app } from '../src/server.ts';",
      '',
      "test('the app is there', () => {",
      '  expect(app).toBeDefined();',
      '});',
    ),
    '.env.example': lines('API_URL=', 'NODE_ENV='),
    '.gitignore': lines('node_modules/', '.env'),
    'AGENTS.md': lines('# Rules', '', CONTRACT_MARKER, 'Report your plan.'),
    'CHANGELOG.md': lines('# Changes'),
    Dockerfile: lines('FROM node:20', 'COPY . .', 'RUN npm ci'),
    '.github/workflows/ci.yml': lines(
      'name: ci',
      'on: push',
      'jobs:',
      '  test:',
      '    runs-on: ubuntu-latest',
      '    steps:',
      '      - run: npm test',
    ),
  };
}

/** What the engine knows of FULL: one commit, a session whose test run passed, a plan it moved, G-03's safeguard. */
export function fullInputs(): Partial<ScorecardInputs> {
  return {
    git: GIT,
    latestSessionId: 's1',
    lastRun: { sessionId: 's1', at: 2, ok: true },
    plan: { changedInLatestSession: true },
    findings: [finding('G-03', 'safeguard', 'low')],
  };
}

/** A web project (a web framework among its dependencies) and nothing else. */
export const WEB = (): Files => ({ 'package.json': '{ "name": "web", "dependencies": { "express": "4.19.2" } }\n' });

/** One text file: no code, no README, no manifest. */
export const EMPTY = (): Files => ({ 'notes.txt': 'nothing here yet\n' });

/** A map scanned once and shared by the tests that only change the engine's inputs. */
export function once(files: () => Files): () => Promise<ProjectMap> {
  let map: Promise<ProjectMap> | undefined;
  return () => {
    map ??= scan(files());
    return map;
  };
}
