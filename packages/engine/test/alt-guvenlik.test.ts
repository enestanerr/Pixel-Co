// group: ALT-GUVENLIK
// The security and scorecard acceptance test (docs/19 §5, decision 0025) over `samples/bad-app` and
// `samples/clean-app`. Each sample's `security` and `scorecard` expectations are read through a strict
// schema (an unknown key, a missing criterion or score fails with its path), the sample is copied to
// the system temp folder and, for `git-one-commit`, made a repository with one commit as its developer
// would make it (`git add -A`, its own .gitignore applies; `Add the sample application`, a local user only), then run through the real engine findings
// pipeline (map, git, G-02, G-14 with a fake registry from `security.registry`, the scorecard) with
// the advisory switch on. Every planted problem must be an open risk of its rule and severity at its
// `path:line` whose task draft names that place, every safeguard seen, no open critical or high risk
// where none is expected, every criterion and score as written. Every difference is listed; the
// expectations are never tuned to the output.
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  CRITERION_IDS,
  type Finding,
  FixedClock,
  packageKey,
  type Registry,
  SCORE_CATEGORIES,
  SEVERITIES,
} from '@seyir/core';
import { inThreadAnalyzer } from '@seyir/mapper';
import { afterAll, describe, expect, it } from 'vitest';
import { z } from 'zod';
import { FindingsService } from '../src/findings/service.ts';
import { findGit } from '../src/map/git.ts';
import { MapService } from '../src/map/service.ts';
import { SqliteStore } from '../src/store/index.ts';

const SAMPLES = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..', '..', 'samples');
// 2026-11-20T12:00:00Z
const T0 = 1_795_176_000_000;
const made: string[] = [];

afterAll(() => {
  for (const root of made.splice(0)) fs.rmSync(root, { recursive: true, force: true });
});

// --- The expectations, as `a7-ortak-kurallar.md` "Sample expectations" writes them ----------------

const securityRule = z.string().regex(/^G-\d{2}$/);
const line = z.number().int().positive();

const Planted = z.object({ rule: securityRule, path: z.string().min(1), line, severity: z.enum(SEVERITIES) }).strict();
const Safeguard = z.object({ rule: securityRule, path: z.string().min(1).optional(), line: line.optional() }).strict();
const RegistryEntry = z
  .object({
    ecosystem: z.string().min(1),
    name: z.string().min(1),
    version: z.string().min(1),
    id: z.string().min(1),
    severity: z.string().min(1),
  })
  .strict();
const SecurityExpect = z
  .object({
    registry: z.array(RegistryEntry).optional(),
    planted: z.array(Planted).optional(),
    safeguards: z.array(Safeguard).optional(),
    noCriticalOrHigh: z.boolean().optional(),
    /** Why each planted problem is where it is, written by hand next to it; not compared. */
    notes: z.array(z.string().min(1)).optional(),
  })
  .strict();

const criterionState = z.enum(['pass', 'fail', 'na']);
const Criteria = z.object(Object.fromEntries(CRITERION_IDS.map((id) => [id, criterionState]))).strict();
const Scores = z
  .object(Object.fromEntries(SCORE_CATEGORIES.map((id) => [id, z.number().int().min(0).max(100).nullable()])))
  .strict();
const ScorecardExpect = z
  .object({
    inputs: z.enum(['git-one-commit', 'no-git']),
    criteria: Criteria,
    scores: Scores,
    notes: z.record(z.string(), z.string()).optional(),
  })
  .strict();

const Expectations = z.object({ security: SecurityExpect.optional(), scorecard: ScorecardExpect.optional() });
type Expectations = z.infer<typeof Expectations>;

/** The sample's expectations, or why they cannot be read: each schema fault with its path. */
function readExpectations(text: string): { ok: true; value: Expectations } | { ok: false; why: string[] } {
  let json: unknown;
  try {
    json = JSON.parse(text);
  } catch {
    return { ok: false, why: ['expected.json is not JSON'] };
  }
  const parsed = Expectations.safeParse(json);
  if (parsed.success) return { ok: true, value: parsed.data };
  return {
    ok: false,
    why: parsed.error.issues.map((i) => {
      const keys = 'keys' in i && Array.isArray(i.keys) ? ` (${i.keys.join(', ')})` : '';
      return `expected.json ${i.path.join('.') || '(top)'}: ${i.message}${keys}`;
    }),
  };
}

// --- The run -------------------------------------------------------------------------------------

/** The sample copied without its expectations; for `git-one-commit` one commit of every file in it. */
function copyOf(sample: string, git: boolean): string {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'altguv-'));
  made.push(root);
  fs.cpSync(sample, root, { recursive: true, filter: (src) => path.basename(src) !== 'expected.json' });
  if (!git) return root;
  const program = findGit();
  if (!program) throw new Error('git is needed');
  const quiet = fs.mkdtempSync(path.join(os.tmpdir(), 'altguv-cfg-'));
  made.push(quiet);
  fs.writeFileSync(path.join(quiet, 'gitconfig'), '');
  const env: Record<string, string | undefined> = {};
  for (const [k, v] of Object.entries(process.env)) if (!/^git_/i.test(k)) env[k] = v;
  Object.assign(env, { GIT_CONFIG_GLOBAL: path.join(quiet, 'gitconfig'), GIT_CONFIG_NOSYSTEM: '1' });
  const run = (...args: string[]) =>
    execFileSync(program, ['-c', `core.hooksPath=${quiet}`, '-c', 'commit.gpgsign=false', ...args], {
      cwd: root,
      env,
      stdio: 'pipe',
      windowsHide: true,
      timeout: 60_000,
    });
  run('init', '-q');
  run('config', 'user.name', 'Sample');
  run('config', 'user.email', 'sample@example.invalid');
  // As its developer would commit it: the sample's own .gitignore applies.
  run('add', '-A');
  run('commit', '-q', '--no-verify', '-m', 'Add the sample application');
  return root;
}

const at = (f: Finding) => f.evidence.map((e) => `${e.path}:${e.line}`);

/**
 * The sample run against its expectations; every difference listed. `absent`: rules of which there
 * must be no finding at all, of any kind or state.
 */
async function differences(
  name: string,
  need: { security: boolean; absent?: readonly string[] },
  dir = path.join(SAMPLES, name),
): Promise<string[]> {
  const file = path.join(dir, 'expected.json');
  if (!fs.existsSync(dir)) return [`${name}: the sample is not there`];
  if (!fs.existsSync(file)) return [`${name}: expected.json is not there`];
  const read = readExpectations(fs.readFileSync(file, 'utf8'));
  if (!read.ok) return read.why.map((w) => `${name}: ${w}`);
  const { security, scorecard: card } = read.value;
  const diffs: string[] = [];
  if (need.security && !security) diffs.push(`${name}: expected.json has no security key`);
  if (!card) diffs.push(`${name}: expected.json has no scorecard key`);
  if (diffs.length > 0) return diffs;

  const root = copyOf(dir, card?.inputs !== 'no-git');
  const clock = new FixedClock(T0);
  const store = SqliteStore.open(':memory:', { clock });
  store.upsertProject({ id: name, root, name, firstSeen: T0, lastSeen: T0 });
  const maps = new MapService({ store, clock, analyzer: inThreadAnalyzer() });
  // The only advisories that exist: each for its package at its version.
  const entries = security?.registry ?? [];
  const registry = (online: boolean): Registry => ({
    online,
    describe: async () => new Map(),
    advisories: async (pkgs) => {
      const found = new Map<string, Array<{ id: string; severity: string }>>();
      for (const p of pkgs)
        for (const e of entries)
          if (e.ecosystem === p.ecosystem && e.name === p.name && e.version === p.version) {
            const key = packageKey(p);
            found.set(key, [...(found.get(key) ?? []), { id: e.id, severity: e.severity }]);
          }
      return found;
    },
  });
  const findings = new FindingsService({ store, clock, maps, registry });
  try {
    findings.patchSettings({ outbound: { advisories: true } });
    maps.scan(name);
    await maps.idle(name);
    if (!maps.current(name)) return [`${name}: no map`];
    await findings.check(name, true);
    const open = store.findings(name).filter((f) => f.state === 'open');
    const others = (rule: string) => {
      const same = open.filter((f) => f.rule === rule).map((f) => `${f.kind} ${f.severity}@${at(f).join(',') || '-'}`);
      return same.length > 0 ? ` (found ${rule}: ${same.join('; ')})` : '';
    };

    for (const p of security?.planted ?? []) {
      const where = `${p.path}:${p.line}`;
      const hit = open.find((f) => f.rule === p.rule && f.kind === 'risk' && at(f).includes(where));
      if (!hit) {
        diffs.push(`${name}: planted ${p.rule} at ${where} not found${others(p.rule)}`);
        continue;
      }
      if (hit.severity !== p.severity)
        diffs.push(`${name}: planted ${p.rule} at ${where} is ${hit.severity}, expected ${p.severity}`);
      const draft = findings.draft(name, [hit.id], 'en');
      if (!draft.ok) diffs.push(`${name}: planted ${p.rule} at ${where}: no task draft`);
      else if (!draft.draft.text.includes(`- ${where}`))
        diffs.push(`${name}: planted ${p.rule}: the task draft does not name ${where}`);
    }

    for (const s of security?.safeguards ?? []) {
      const fits = (f: Finding) =>
        s.path === undefined
          ? true
          : f.evidence.some((e) => e.path === s.path && (s.line === undefined || e.line === s.line));
      const where = s.path === undefined ? 'the project' : s.line === undefined ? s.path : `${s.path}:${s.line}`;
      if (!open.some((f) => f.rule === s.rule && f.kind === 'safeguard' && fits(f)))
        diffs.push(`${name}: safeguard ${s.rule} at ${where} not found${others(s.rule)}`);
    }

    if (security?.noCriticalOrHigh === true)
      for (const f of open)
        if (f.kind === 'risk' && (f.severity === 'critical' || f.severity === 'high'))
          diffs.push(`${name}: ${f.severity} ${f.rule} at ${at(f).join(',') || 'the project'} where none is expected`);

    for (const rule of need.absent ?? [])
      for (const f of store.findings(name).filter((x) => x.rule === rule))
        diffs.push(`${name}: ${f.state} ${f.kind} ${rule} at ${at(f).join(',') || 'the project'} where there is none`);

    if (card) {
      const got = await findings.scorecard(name);
      if (!got) diffs.push(`${name}: no scorecard`);
      else {
        const states = new Map<string, string>(got.categories.flatMap((c) => c.criteria.map((r) => [r.id, r.state])));
        for (const [id, state] of Object.entries(card.criteria))
          if (states.get(id) !== state)
            diffs.push(`${name}: ${id} is ${states.get(id) ?? 'missing'}, expected ${state}`);
        for (const [id, score] of Object.entries(card.scores)) {
          const mine = got.categories.find((c) => c.id === id)?.score;
          if (mine !== score) diffs.push(`${name}: score ${id} is ${mine ?? 'null'}, expected ${score ?? 'null'}`);
        }
      }
    }
  } finally {
    findings.dispose();
    await maps.close();
    store.close();
  }
  return diffs;
}

// --- The tests -----------------------------------------------------------------------------------

describe('[ALT-GUVENLIK] the expectations are read strictly', () => {
  const full = () => ({
    security: {
      registry: [{ ecosystem: 'pypi', name: 'pyyaml', version: '5.3', id: 'OSV-SAHTE-0001', severity: 'CRITICAL' }],
      planted: [{ rule: 'G-01', path: 'app/config.py', line: 7, severity: 'critical' }],
      safeguards: [{ rule: 'G-12', path: 'app/auth.py', line: 9 }, { rule: 'G-02' }],
      noCriticalOrHigh: false,
    },
    scorecard: {
      inputs: 'git-one-commit',
      criteria: Object.fromEntries(CRITERION_IDS.map((id) => [id, 'na'])),
      scores: Object.fromEntries(SCORE_CATEGORIES.map((id) => [id, null])),
      notes: { 'KR-C1': 'why' },
    },
    files: ['other keys of the file are not this test’s'],
  });

  it('the documented shape is taken', () => {
    expect(readExpectations(JSON.stringify(full())).ok).toBe(true);
  });

  it('an unknown key, a missing criterion or score, a wrong value: refused, each named', () => {
    const why = (mutate: (o: ReturnType<typeof full>) => void): string[] => {
      const o = full();
      mutate(o);
      const r = readExpectations(JSON.stringify(o));
      return r.ok ? [] : r.why;
    };
    expect(why((o) => Object.assign(o.security, { plantd: [] }))).toEqual([
      'expected.json security: Unrecognized key: "plantd" (plantd)',
    ]);
    expect(
      why((o) => {
        delete o.scorecard.criteria['KR-D4'];
      }),
    ).toEqual(['expected.json scorecard.criteria.KR-D4: Invalid option: expected one of "pass"|"fail"|"na"']);
    expect(
      why((o) => {
        delete o.scorecard.scores.D;
      }),
    ).toEqual(['expected.json scorecard.scores.D: Invalid input: expected number, received undefined']);
    expect(why((o) => Object.assign(o.scorecard.criteria, { 'KR-Z9': 'pass' }))[0]).toContain('KR-Z9');
    expect(why((o) => Object.assign(o.security.planted[0] as object, { line: '7' }))[0]).toContain(
      'security.planted.0.line',
    );
    expect(why((o) => Object.assign(o.security.planted[0] as object, { severity: 'severe' }))[0]).toContain(
      'security.planted.0.severity',
    );
    expect(why((o) => Object.assign(o.scorecard, { inputs: 'one-commit' }))[0]).toContain('scorecard.inputs');
    expect(readExpectations('{').ok).toBe(false);
  });
});

describe('[ALT-GUVENLIK] the threshold of docs/19 §5 is the test’s, not only the data’s', () => {
  const security = (name: string) => {
    const read = readExpectations(fs.readFileSync(path.join(SAMPLES, name, 'expected.json'), 'utf8'));
    expect(read.ok).toBe(true);
    return read.ok ? read.value.security : undefined;
  };

  it('bad-app plants 20 problems: one for each rule, G-01 to G-20', () => {
    const planted = security('bad-app')?.planted ?? [];
    const rules = Array.from({ length: 20 }, (_, i) => `G-${String(i + 1).padStart(2, '0')}`);
    expect(planted.length).toBe(20);
    expect(planted.map((p) => p.rule).sort()).toEqual(rules);
  });

  it('clean-app expects no open critical or high risk', () => {
    expect(security('clean-app')?.noCriticalOrHigh).toBe(true);
  });
});

/**
 * The rules clean-app has neither a risk nor a safeguard for, as the notes of its expected.json say:
 * docs/11 §3.1 gives them no safeguard, and the fixed application has none of their problems.
 */
const CLEAN_ABSENT = ['G-01', 'G-07', 'G-10', 'G-11', 'G-18'] as const;

describe('[ALT-GUVENLIK] the planted problems and the safeguards of the samples', () => {
  it('bad-app: every planted problem at its path:line, its task naming it; the scorecard as written', async () => {
    expect(await differences('bad-app', { security: true })).toEqual([]);
  }, 180_000);

  it('clean-app: no open critical or high risk, the safeguards seen, nothing of G-01, G-07, G-10, G-11, G-18; the scorecard as written', async () => {
    expect(await differences('clean-app', { security: true, absent: CLEAN_ABSENT })).toEqual([]);
  }, 180_000);
});
