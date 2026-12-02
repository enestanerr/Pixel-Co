// The scorecard (docs/11 §4, decision 0025): each of the 36 criteria passes, fails or does not apply,
// judged from the map, what the `KR` detector read into `map.profile` and what only the engine knows
// (git, sessions, the last test run, the plan, the findings it keeps). A category's score is the
// passed weight over the applicable weight; there is no overall score. A failed criterion outside
// the security category becomes a gap finding (`gapsOf`).
import {
  type CategoryScore,
  CRITERIA,
  CRITERION_IDS,
  type CriterionId,
  type CriterionResult,
  type CriterionState,
  categoryOf,
  classifyCommand,
  type Effort,
  type Evidence,
  type Finding,
  type FindingCore,
  findingId,
  type MapNode,
  type ProjectMap,
  redactClip,
  SCORE_CATEGORIES,
  type ScoreCategory,
  type Scorecard,
  type TestRun,
  withoutControls,
} from '@seyir/core';
import { isTestFile } from '../detectors/app/tests.ts';
import { cyclesOf } from '../graph/graph.ts';
import { testsLens } from '../lenses/tests.ts';
import { LANGUAGES } from '../scan/languages.ts';
import { baseOf } from '../scan/manifests.ts';
import type { GitignoreFacts, KrProfile, LockFacts, Place, ReadmeFacts, ToolPlace, TypeFacts } from './profile.ts';

/** What the engine knows and the files do not say. */
export interface ScorecardInputs {
  projectId: string;
  /** When it is scored (the engine's clock). */
  at: number;
  /** The findings the engine keeps: open ones count, dismissed and resolved ones do not. */
  findings: readonly Finding[];
  /** Absent: the root holds no repository (`.git` missing or a link). */
  git?: {
    /** The last commits, newest first, at most 20; empty when there is none yet. */
    commits: ReadonlyArray<{ at: number; subject: string }>;
    /** Changed files not committed whose change is older than 24 hours; absent when it could not be worked out. */
    staleChanges?: number;
  };
  /** The project's newest session, when it has one. */
  latestSessionId?: string;
  /** The last test command an agent ran in the project (the tests lens's `lastRun`). */
  lastRun?: TestRun;
  /** The project's plan, when it has one: a plan file or a declared plan (docs/09). */
  plan?: { changedInLatestSession: boolean };
}

// --- The profile, read defensively: a stored map may come from another version ------------------

type Json = Record<string, unknown>;
const isObj = (v: unknown): v is Json => typeof v === 'object' && v !== null && !Array.isArray(v);
const isLine = (v: unknown): v is number => typeof v === 'number' && Number.isInteger(v) && v >= 1;
const list = (v: unknown): unknown[] => (Array.isArray(v) ? v : []);

function placeOf(v: unknown): Place | undefined {
  if (!isObj(v) || typeof v.path !== 'string' || !isLine(v.line) || typeof v.excerpt !== 'string') return undefined;
  return { path: v.path, line: v.line, excerpt: v.excerpt };
}
const placesOf = (v: unknown): Place[] => list(v).flatMap((x) => placeOf(x) ?? []);
const toolsOf = (v: unknown): ToolPlace[] =>
  list(v).flatMap((x) => {
    const p = placeOf(x);
    return p && isObj(x) && typeof x.tool === 'string' ? [{ ...p, tool: x.tool }] : [];
  });
const linesOf = (v: unknown): Array<{ line: number; text: string }> =>
  list(v).flatMap((x) =>
    isObj(x) && isLine(x.line) && typeof x.text === 'string' ? [{ line: x.line, text: x.text }] : [],
  );

function readmeOf(v: unknown): ReadmeFacts | null {
  if (!isObj(v) || typeof v.path !== 'string') return null;
  const tree = isObj(v.tree) && isLine(v.tree.line) && typeof v.tree.text === 'string' ? v.tree : undefined;
  return {
    path: v.path,
    headings: linesOf(v.headings),
    blocks: linesOf(v.blocks),
    paragraphs: list(v.paragraphs).flatMap((x) =>
      isObj(x) && isLine(x.line) && typeof x.chars === 'number' && typeof x.text === 'string'
        ? [{ line: x.line, chars: x.chars, text: x.text }]
        : [],
    ),
    ...(tree ? { tree: { line: tree.line as number, text: tree.text as string } } : {}),
    names: list(v.names).filter((n): n is string => typeof n === 'string'),
  };
}

const count = (v: unknown): number => (typeof v === 'number' && Number.isInteger(v) && v >= 0 ? v : 0);

function locksOf(v: unknown): LockFacts {
  const o = isObj(v) ? v : {};
  return { judged: count(o.judged), unlocked: placesOf(o.unlocked), unlockedTotal: count(o.unlockedTotal) };
}

function typesOf(v: unknown): TypeFacts {
  const o = isObj(v) ? v : {};
  return {
    js: o.js === true,
    checked: placesOf(o.checked),
    unchecked: placesOf(o.unchecked),
    uncheckedTotal: count(o.uncheckedTotal),
    py: o.py === true,
    pyConfig: placesOf(o.pyConfig),
  };
}

function gitignoreOf(v: unknown): GitignoreFacts | null {
  if (!isObj(v) || typeof v.path !== 'string') return null;
  return {
    path: v.path,
    nodeModules: v.nodeModules === true,
    venv: v.venv === true,
    pycache: v.pycache === true,
    env: v.env === true,
  };
}

function profileOf(map: ProjectMap): KrProfile {
  const p: Json = map.profile ?? {};
  return {
    'kr.readme': readmeOf(p['kr.readme']),
    'kr.locks': locksOf(p['kr.locks']),
    'kr.examples': placesOf(p['kr.examples']),
    'kr.pins': placesOf(p['kr.pins']),
    'kr.format': toolsOf(p['kr.format']),
    'kr.lint': toolsOf(p['kr.lint']),
    'kr.coverage': placesOf(p['kr.coverage']),
    'kr.types': typesOf(p['kr.types']),
    'kr.gitignore': gitignoreOf(p['kr.gitignore']),
    'kr.agents': placesOf(p['kr.agents']),
    'kr.contract': placeOf(p['kr.contract']) ?? null,
    'kr.history': placesOf(p['kr.history']),
    'kr.envFiles': placesOf(p['kr.envFiles']),
    'kr.architecture': placesOf(p['kr.architecture']),
    'kr.build': placesOf(p['kr.build']),
  };
}

// --- Words in headings ---------------------------------------------------------------------------

const FOLD: Readonly<Record<string, string>> = {
  ç: 'c',
  ğ: 'g',
  ı: 'i',
  ö: 'o',
  ş: 's',
  ü: 'u',
  â: 'a',
  î: 'i',
  û: 'u',
};

/** Lower-cased words of `s`, Turkish letters folded to plain ones (`Çalıştırma` → `calistirma`). */
function wordsOf(s: string): string[] {
  const out: string[] = [];
  let word = '';
  for (const raw of s.toLowerCase()) {
    if (raw === '̇') continue; // the dot `İ` leaves when lower-cased
    const ch = FOLD[raw] ?? raw;
    if ((ch >= 'a' && ch <= 'z') || (ch >= '0' && ch <= '9')) word += ch;
    else if (word !== '') {
      out.push(word);
      word = '';
    }
  }
  if (word !== '') out.push(word);
  return out;
}

/**
 * A test of heading text against keywords. A keyword ending in `*` matches a word it starts
 * (`install*`: Installation); one without matches the word alone, so a short word does not catch
 * a longer one (`yapı` is not `yapılacaklar`). Words of a keyword may also be written together
 * (`quick start*`: Quickstart).
 */
function keywords(specs: readonly string[]): (text: string) => boolean {
  const parsed = specs.map((s) => {
    const prefix = s.endsWith('*');
    const words = wordsOf(prefix ? s.slice(0, -1) : s);
    return { words, prefix, joined: words.join('') };
  });
  const is = (word: string, kw: string, prefix: boolean) => (prefix ? word.startsWith(kw) : word === kw);
  return (text) => {
    const w = wordsOf(text);
    return parsed.some((k) =>
      w.some(
        (_, i) =>
          (i + k.words.length <= w.length &&
            k.words.every((kw, j) => is(w[i + j] ?? '', kw, k.prefix && j === k.words.length - 1))) ||
          (k.words.length > 1 && is(w[i] ?? '', k.joined, k.prefix)),
      ),
    );
  };
}

/** KR-C1: a heading about installing or running. */
const RUN_HEADING = keywords([
  'install*',
  'setup*',
  'set up*',
  'getting started*',
  'quick start*',
  'usage*',
  'run',
  'runs',
  'running',
  'development*',
  'kurulum*',
  'çalıştır*',
  'başlarken*',
  'kullanım*',
]);
/** KR-B1: a heading about what the project is. */
const PURPOSE_HEADING = keywords([
  'about*',
  'overview*',
  'what',
  'purpose*',
  'introduction*',
  'amaç*',
  'hakkında*',
  'nedir*',
  'genel bakış*',
]);
/** KR-B3: a heading about how the project is laid out. */
const STRUCTURE_HEADING = keywords([
  'architecture*',
  'structure*',
  'folder*',
  'layout*',
  'mimari*',
  'yapı',
  'yapısı',
  'yapılar',
  'yapıları',
  'klasör*',
  'dizin*',
]);

/** Programs a README's first command may start with (KR-C1). */
const KNOWN_PROGRAMS = new Set(
  (
    'npm npx pnpm pnpx yarn bun bunx node deno tsx ts-node corepack nvm volta python python3 py pip pip3 pipx uv uvx ' +
    'poetry pdm hatch pipenv conda mamba micromamba make just task docker docker-compose podman cargo rustup go ' +
    'java mvn ./mvnw gradle ./gradlew dotnet ruby gem bundle bundler rails rake php composer git gh brew apt ' +
    'apt-get dnf yum winget choco scoop mise asdf flask uvicorn gunicorn streamlit django-admin pytest vite next ' +
    'nx turbo wrangler vercel netlify supabase firebase terraform kubectl helm swift flutter dart mix cmake'
  ).split(' '),
);
const RUN_CATEGORIES = new Set(['install', 'test', 'build', 'serve', 'run', 'database', 'vcs']);
const ASSIGNMENT = /^[A-Za-z_][A-Za-z0-9_]*=/;

/** Whether a code block's first line starts with a command a reader knows. */
function knownCommand(text: string): boolean {
  let s = text.trim();
  if (s.startsWith('$ ') || s.startsWith('% ') || s.startsWith('> ')) s = s.slice(2).trim();
  else if (s.startsWith('PS ')) {
    const gt = s.indexOf('> ');
    if (gt > 0) s = s.slice(gt + 2).trim();
  }
  if (s.startsWith('sudo ')) s = s.slice(5).trim();
  const words = s.split(' ').filter((w) => w !== '');
  let k = 0;
  while (k < words.length && ASSIGNMENT.test(words[k] ?? '')) k++;
  let program = (words[k] ?? '').toLowerCase();
  if (program.endsWith('.exe')) program = program.slice(0, -4);
  if (program === '') return false;
  if (KNOWN_PROGRAMS.has(program)) return true;
  const c = classifyCommand(words.slice(k).join(' '));
  return c.key !== 'cmd.other' && RUN_CATEGORIES.has(c.category);
}

// --- What the criteria look at -------------------------------------------------------------------

/** Framework stacks that are no web framework: a project with only these is a script. */
const NON_WEB_FRAMEWORKS = new Set(['pytest']);
/** Variables that name the environment (KR-D4). */
const ENV_NAMING = new Set([
  'NODE_ENV',
  'APP_ENV',
  'ENV',
  'ENVIRONMENT',
  'PYTHON_ENV',
  'FLASK_ENV',
  'DJANGO_SETTINGS_MODULE',
  'RAILS_ENV',
  'VERCEL_ENV',
  'MODE',
]);
/** Test files of the languages D-17 does not read, by their name (KR-T2). */
const OTHER_TESTS = /(_test\.go|_spec\.rb|_test\.rb|Tests?\.(java|kt|cs))$/;
const PY_MANIFEST = /^(pyproject\.toml|Pipfile|setup\.py|setup\.cfg|requirements[^/]*\.txt)$/;

interface EnvRead {
  name: string;
  /** Where the code reads it first. */
  at: Evidence;
  /** An example env file names it. */
  example: boolean;
}

interface Ctx {
  map: ProjectMap;
  inputs: ScorecardInputs;
  profile: KrProfile;
  script: boolean;
  files: Array<MapNode & { path: string }>;
  reads: EnvRead[];
  open: Finding[];
}

const fieldList = (v: unknown): Array<{ path: string; line: number; source?: unknown }> =>
  list(v).flatMap((x) =>
    isObj(x) && typeof x.path === 'string' && isLine(x.line) ? [{ path: x.path, line: x.line, source: x.source }] : [],
  );

function envReads(map: ProjectMap): EnvRead[] {
  const out: EnvRead[] = [];
  for (const n of map.nodes) {
    if (n.kind !== 'env-var') continue;
    const used = fieldList(n.facts.usedIn);
    const first = used[0];
    if (!first) continue;
    const name = typeof n.facts.name === 'string' ? n.facts.name : n.title;
    const at =
      n.evidence.find((e) => used.some((u) => u.path === e.path && u.line === e.line)) ??
      ({ path: first.path, line: first.line, excerpt: name } satisfies Evidence);
    out.push({ name, at, example: fieldList(n.facts.declaredIn).some((d) => d.source === 'example') });
  }
  return out;
}

function contextOf(map: ProjectMap, inputs: ScorecardInputs): Ctx {
  const web = map.stacks.some((s) => s.kind === 'framework' && !NON_WEB_FRAMEWORKS.has(s.name));
  return {
    map,
    inputs,
    profile: profileOf(map),
    script: !web && !map.nodes.some((n) => n.kind === 'endpoint' || n.kind === 'page'),
    files: map.nodes.filter((n): n is MapNode & { path: string } => n.kind === 'file' && typeof n.path === 'string'),
    reads: envReads(map),
    open: inputs.findings.filter((f) => f.state === 'open'),
  };
}

/** The declared libraries `test` picks, by ecosystem and name, with their manifest line. */
function libraries(ctx: Ctx, test: (ecosystem: string, name: string) => boolean): Evidence[] {
  return ctx.map.nodes.flatMap((n) =>
    n.kind === 'library' &&
    typeof n.facts.ecosystem === 'string' &&
    typeof n.facts.name === 'string' &&
    test(n.facts.ecosystem, n.facts.name) &&
    n.evidence[0]
      ? [n.evidence[0]]
      : [],
  );
}

const firstEvidence = (fs: readonly Finding[]): Evidence[] => fs.flatMap((f) => f.evidence.slice(0, 1));

const NAMES_SHOWN = 5;
const param = (s: string): string => redactClip(withoutControls(s), 120);
const namesOf = (reads: readonly EnvRead[]): string =>
  param(
    reads
      .slice(0, NAMES_SHOWN)
      .map((r) => r.name)
      .join(', ') + (reads.length > NAMES_SHOWN ? ', …' : ''),
  );

// --- The criteria --------------------------------------------------------------------------------

interface Verdict {
  state: CriterionState;
  evidence?: Evidence[];
  params?: Record<string, string | number>;
}
type Params = Verdict['params'];
const pass = (evidence: Evidence[] = [], params?: Params): Verdict => ({
  state: 'pass',
  evidence,
  ...(params ? { params } : {}),
});
const fail = (evidence: Evidence[] = [], params?: Params): Verdict => ({
  state: 'fail',
  evidence,
  ...(params ? { params } : {}),
});
const na: Verdict = { state: 'na' };
const judge = (ok: boolean, evidence: Evidence[] = [], params?: Params): Verdict =>
  ok ? pass(evidence, params) : fail(evidence, params);

const ev = (path: string, line = 1, excerpt = ''): Evidence => ({ path, line, excerpt });

/** Words of a commit subject, counted in one pass. */
function wordCount(subject: string): number {
  let words = 0;
  let inWord = false;
  for (const ch of subject) {
    const space = ch === ' ' || ch === '\t' || ch === '\n' || ch === '\r';
    if (!space && !inWord) words++;
    inWord = !space;
  }
  return words;
}

const CHECKS: Readonly<Record<CriterionId, (c: Ctx) => Verdict>> = {
  'KR-C1': ({ profile }) => {
    const r = profile['kr.readme'];
    if (!r) return fail();
    const h = r.headings.find((x) => RUN_HEADING(x.text));
    if (h) return pass([ev(r.path, h.line, h.text)]);
    const b = r.blocks.find((x) => knownCommand(x.text));
    if (b) return pass([ev(r.path, b.line, b.text)]);
    return fail([ev(r.path)]);
  },
  'KR-C2': ({ profile }) => {
    const l = profile['kr.locks'];
    if (l.judged === 0) return na;
    if (l.unlockedTotal === 0) return pass();
    return fail(l.unlocked, { count: l.unlockedTotal, path: param(l.unlocked[0]?.path ?? '') });
  },
  'KR-C3': ({ script, map }) => {
    if (script) return na;
    const runs = map.runCommands.filter((r) => r.kind === 'dev' || r.kind === 'start');
    return judge(
      runs.length > 0,
      runs.map((r) => r.evidence),
    );
  },
  'KR-C4': ({ reads, profile }) => {
    if (reads.length === 0) return na;
    // A read an example file declares proves the file is there.
    const missing = reads.filter((r) => !r.example);
    if (missing.length === 0) return pass(profile['kr.examples']);
    return fail(
      missing.map((r) => r.at),
      { count: missing.length, names: namesOf(missing) },
    );
  },
  'KR-C5': ({ profile }) => judge(profile['kr.pins'].length > 0, profile['kr.pins']),
  'KR-T1': ({ map }) => {
    const suites = map.nodes.filter((n) => n.kind === 'test-suite');
    return judge(
      suites.length > 0,
      suites.flatMap((n) => n.evidence.slice(0, 1)),
    );
  },
  'KR-T2': ({ files }) => {
    const tests = files.filter((f) => isTestFile(f.path) || OTHER_TESTS.test(baseOf(f.path)));
    return tests.length > 0
      ? pass(
          tests.map((f) => ev(f.path)),
          { count: tests.length },
        )
      : fail();
  },
  'KR-T3': ({ inputs }) => {
    if (inputs.latestSessionId === undefined) return na;
    const run = inputs.lastRun;
    return judge(run !== undefined && run.sessionId === inputs.latestSessionId && run.ok);
  },
  'KR-T4': ({ map }) => {
    const endpoints = map.nodes.filter((n) => n.kind === 'endpoint');
    if (endpoints.length === 0) return na;
    const untested = new Set(testsLens(map).untestedEndpoints.map((e) => e.id));
    const tested = endpoints.length - endpoints.filter((e) => untested.has(e.id)).length;
    const params = { tested, total: endpoints.length };
    return tested * 2 >= endpoints.length
      ? pass([], params)
      : fail(
          endpoints.filter((e) => untested.has(e.id)).flatMap((e) => e.evidence.slice(0, 1)),
          params,
        );
  },
  'KR-T5': (c) => {
    const deps = libraries(
      c,
      (eco, name) =>
        (eco === 'pypi' && (name === 'pytest-cov' || name === 'coverage')) ||
        (eco === 'npm' && (name === 'c8' || name === 'nyc' || name.startsWith('@vitest/coverage-'))),
    );
    const found = [...c.profile['kr.coverage'], ...deps];
    return judge(found.length > 0, found);
  },
  'KR-G1': ({ open }) => {
    const risks = open.filter((f) => f.kind === 'risk' && f.severity === 'critical');
    return risks.length === 0 ? pass() : fail(firstEvidence(risks), { count: risks.length });
  },
  'KR-G2': ({ open }) => {
    const risks = open.filter((f) => f.kind === 'risk' && f.severity === 'high');
    return risks.length === 0 ? pass() : fail(firstEvidence(risks), { count: risks.length });
  },
  'KR-G3': ({ inputs, open, profile }) => {
    if (!inputs.git) return na;
    const tracked = open.filter((f) => f.rule === 'G-02' && f.kind === 'risk');
    const gi = profile['kr.gitignore'];
    if (tracked.length === 0 && gi?.env === true) return pass([ev(gi.path)]);
    return fail(firstEvidence(tracked));
  },
  'KR-G4': ({ reads, open }) => {
    if (reads.length === 0) return na;
    const safeguard = open.filter((f) => f.rule === 'G-03' && f.kind === 'safeguard');
    if (safeguard.length > 0) return pass(firstEvidence(safeguard));
    return fail(firstEvidence(open.filter((f) => f.rule === 'G-03' && f.kind === 'risk')));
  },
  'KR-G5': ({ inputs }) => {
    // A dismissed risk still shows the table is in scope; it no longer counts against it.
    const scope = inputs.findings.filter((f) => f.rule === 'G-06' && f.state !== 'resolved');
    if (scope.length === 0) return na;
    const risks = scope.filter((f) => f.kind === 'risk' && f.state === 'open');
    return risks.length === 0
      ? pass(firstEvidence(scope.filter((f) => f.kind === 'safeguard')))
      : fail(firstEvidence(risks), { count: risks.length });
  },
  'KR-B1': ({ profile }) => {
    const r = profile['kr.readme'];
    if (!r) return fail();
    const h = r.headings.find((x) => PURPOSE_HEADING(x.text));
    if (h) return pass([ev(r.path, h.line, h.text)]);
    const p = r.paragraphs.find((x) => x.chars >= 40);
    if (p) return pass([ev(r.path, p.line, p.text)]);
    return fail([ev(r.path)]);
  },
  'KR-B2': ({ reads, profile }) => {
    if (reads.length === 0) return na;
    const written = new Set(profile['kr.readme']?.names ?? []);
    const silent = reads.filter((r) => !r.example && !written.has(r.name));
    return silent.length === 0
      ? pass()
      : fail(
          silent.map((r) => r.at),
          { count: silent.length, names: namesOf(silent) },
        );
  },
  'KR-B3': ({ profile }) => {
    const r = profile['kr.readme'];
    const h = r?.headings.find((x) => STRUCTURE_HEADING(x.text));
    if (r && h) return pass([ev(r.path, h.line, h.text)]);
    if (r?.tree) return pass([ev(r.path, r.tree.line, r.tree.text)]);
    const docs = profile['kr.architecture'];
    return judge(docs.length > 0, docs);
  },
  'KR-B4': ({ profile }) => {
    const files = profile['kr.agents'];
    const first = files[0];
    return first ? pass(files, { path: param(first.path) }) : fail();
  },
  'KR-Y1': (c) => {
    const both = (eco: string, name: string) =>
      (eco === 'npm' && name === '@biomejs/biome') || (eco === 'pypi' && name === 'ruff');
    const formatters = [
      ...c.profile['kr.format'],
      ...libraries(
        c,
        (eco, name) =>
          both(eco, name) ||
          (eco === 'npm' && (name === 'prettier' || name === 'dprint')) ||
          (eco === 'pypi' && name === 'black'),
      ),
    ];
    const linters = [
      ...c.profile['kr.lint'],
      ...libraries(
        c,
        (eco, name) =>
          both(eco, name) ||
          (eco === 'npm' && (name === 'eslint' || name === 'oxlint')) ||
          (eco === 'pypi' && (name === 'flake8' || name === 'pylint')),
      ),
    ];
    return judge(formatters.length > 0 && linters.length > 0, [...formatters, ...linters]);
  },
  'KR-Y2': (c) => {
    const t = c.profile['kr.types'];
    if (!t.js && !t.py) return na;
    const pyTools = t.py
      ? libraries(
          c,
          (eco, name) => eco === 'pypi' && (name === 'mypy' || name === 'pyright' || name === 'basedpyright'),
        )
      : [];
    const jsOk = !t.js || (t.uncheckedTotal === 0 && t.checked.length > 0);
    const pyOk = !t.py || t.pyConfig.length > 0 || pyTools.length > 0;
    const shown = [...(t.js ? t.checked : []), ...t.pyConfig, ...pyTools];
    return jsOk && pyOk ? pass(shown) : fail([...(jsOk ? [] : t.unchecked), ...shown]);
  },
  'KR-Y3': ({ map }) => {
    // Decision 0025: not applicable only when the map has no import edge at all; a file that imports
    // only libraries still answers "no cycle".
    if (!map.edges.some((e) => e.kind === 'imports')) return na;
    const edges = map.edges.filter(
      (e) => e.kind === 'imports' && e.from.startsWith('file:') && e.to.startsWith('file:'),
    );
    const rings = cyclesOf(map);
    if (rings.length === 0) return pass();
    const evidence = rings.flatMap((ring) => {
      const members = new Set(ring.map((p) => `file:${p}`));
      const e = edges.find((x) => x.from === `file:${ring[0]}` && members.has(x.to));
      return e?.evidence ? [e.evidence] : [ev(ring[0] ?? '')];
    });
    return fail(evidence, { count: rings.length });
  },
  'KR-Y4': ({ files }) => {
    const sources = files.filter(
      (f) =>
        LANGUAGES[String(f.facts.lang)]?.code === true &&
        f.facts.lang !== 'notebook' &&
        typeof f.facts.lines === 'number',
    );
    if (sources.length === 0) return na;
    const lines = (f: MapNode) => (typeof f.facts.lines === 'number' ? f.facts.lines : 0);
    const long = sources
      .filter((f) => lines(f) > 500)
      .sort((a, b) => lines(b) - lines(a) || (a.path < b.path ? -1 : 1));
    const limit = Math.floor(sources.length / 20);
    return judge(
      long.length <= limit,
      long.map((f) => ev(f.path)),
      { count: long.length, limit, total: sources.length },
    );
  },
  'KR-Y5': ({ map }) => {
    const unresolved = map.coverage.unresolvedImports;
    if (unresolved === 0 && !map.edges.some((e) => e.kind === 'imports')) return na;
    return unresolved === 0 ? pass() : fail([], { count: unresolved });
  },
  'KR-S1': ({ inputs }) => judge(inputs.git !== undefined),
  'KR-S2': ({ inputs, files, profile }) => {
    if (!inputs.git) return na;
    const gi = profile['kr.gitignore'];
    if (!gi) return fail();
    const js = files.some((f) => baseOf(f.path) === 'package.json');
    const py = files.some((f) => f.facts.lang === 'python' || PY_MANIFEST.test(baseOf(f.path)));
    return judge((!js || gi.nodeModules) && (!py || (gi.pycache && gi.venv)), [ev(gi.path)]);
  },
  'KR-S3': ({ inputs }) => {
    const git = inputs.git;
    if (!git || git.commits.length === 0 || git.staleChanges === undefined) return na;
    return git.staleChanges === 0 ? pass() : fail([], { count: git.staleChanges });
  },
  'KR-S4': ({ inputs }) => {
    const git = inputs.git;
    if (!git || git.commits.length === 0) return na;
    const poor = git.commits.slice(0, 20).filter((c) => wordCount(c.subject) <= 1);
    return poor.length === 0 ? pass() : fail([], { count: poor.length });
  },
  'KR-I1': ({ inputs }) => judge(inputs.plan !== undefined),
  'KR-I2': ({ inputs }) => {
    if (!inputs.plan || inputs.latestSessionId === undefined) return na;
    return judge(inputs.plan.changedInLatestSession);
  },
  'KR-I3': ({ profile }) => {
    const marker = profile['kr.contract'];
    return marker ? pass([marker]) : fail();
  },
  'KR-I4': ({ profile }) => judge(profile['kr.history'].length > 0, profile['kr.history']),
  'KR-D1': ({ script, map, profile }) => {
    if (script) return na;
    const found = [
      ...map.runCommands.filter((r) => r.kind === 'build').map((r) => r.evidence),
      ...profile['kr.build'],
      ...map.stacks.filter((s) => s.kind === 'container' && s.name === 'docker').flatMap((s) => s.evidence.slice(0, 1)),
    ];
    return judge(found.length > 0, found);
  },
  'KR-D2': ({ script, map }) => {
    if (script) return na;
    const found = map.stacks.filter((s) => s.kind === 'container' || s.kind === 'hosting');
    return judge(
      found.length > 0,
      found.flatMap((s) => s.evidence.slice(0, 1)),
    );
  },
  'KR-D3': ({ script, map }) => {
    if (script) return na;
    const found = map.stacks.filter((s) => s.kind === 'ci');
    return judge(
      found.length > 0,
      found.flatMap((s) => s.evidence.slice(0, 1)),
    );
  },
  'KR-D4': ({ script, reads, profile }) => {
    if (script) return na;
    const found = [...reads.filter((r) => ENV_NAMING.has(r.name)).map((r) => r.at), ...profile['kr.envFiles']];
    return judge(found.length > 0, found);
  },
};

// --- The card ------------------------------------------------------------------------------------

const EVIDENCE_MAX = 10;

function resultOf(id: CriterionId, v: Verdict): CriterionResult {
  const seen = new Set<string>();
  const evidence: Evidence[] = [];
  for (const e of v.evidence ?? []) {
    const key = `${e.path}\n${e.line}\n${e.excerpt}`;
    if (seen.has(key)) continue;
    seen.add(key);
    // Only the three fields: a tool's place carries its name too.
    evidence.push({ path: e.path, line: e.line, excerpt: e.excerpt });
  }
  return {
    id,
    weight: CRITERIA[id],
    state: v.state,
    evidence: evidence.slice(0, EVIDENCE_MAX),
    ...(v.params && Object.keys(v.params).length > 0 ? { params: v.params } : {}),
  };
}

/** Passed weight over applicable weight, 0–100, rounded; null when no criterion applies. */
function scoreOf(criteria: readonly CriterionResult[]): number | null {
  let applicable = 0;
  let passed = 0;
  for (const c of criteria) {
    if (c.state === 'na') continue;
    applicable += c.weight;
    if (c.state === 'pass') passed += c.weight;
  }
  return applicable === 0 ? null : Math.round((100 * passed) / applicable);
}

/**
 * The scorecard of a map (docs/11 §4, decision 0025): each category's criteria and score, and the
 * two weakest scored categories (on a tie, the one first in `SCORE_CATEGORIES`). The engine adds
 * the history.
 */
export function scorecard(map: ProjectMap, inputs: ScorecardInputs): Scorecard {
  const ctx = contextOf(map, inputs);
  const categories: CategoryScore[] = SCORE_CATEGORIES.map((id) => {
    const criteria = CRITERION_IDS.filter((c) => categoryOf(c) === id).map((c) => {
      let v: Verdict;
      try {
        v = CHECKS[c](ctx);
      } catch {
        v = na;
      }
      return resultOf(c, v);
    });
    return { id, score: scoreOf(criteria), criteria };
  });
  const scored: Array<{ id: ScoreCategory; score: number; order: number }> = [];
  categories.forEach((c, order) => {
    if (c.score !== null) scored.push({ id: c.id, score: c.score, order });
  });
  const weakest = scored
    .sort((a, b) => a.score - b.score || a.order - b.order)
    .slice(0, 2)
    .map((c) => c.id);
  return { projectId: inputs.projectId, at: inputs.at, categories, weakest, history: [] };
}

/** Criteria whose input is read by a rule of thumb: their gap is `likely`, not `certain`. */
const GUESSED = new Set<CriterionId>(['KR-C1', 'KR-C3', 'KR-B1', 'KR-B3', 'KR-T4', 'KR-Y5']);

/** The work a gap takes, as judged for each criterion. */
const EFFORT: Readonly<Record<CriterionId, Effort>> = {
  'KR-C1': 'small',
  'KR-C2': 'small',
  'KR-C3': 'small',
  'KR-C4': 'small',
  'KR-C5': 'small',
  'KR-T1': 'medium',
  'KR-T2': 'medium',
  'KR-T3': 'medium',
  'KR-T4': 'large',
  'KR-T5': 'small',
  'KR-G1': 'medium',
  'KR-G2': 'medium',
  'KR-G3': 'small',
  'KR-G4': 'small',
  'KR-G5': 'medium',
  'KR-B1': 'small',
  'KR-B2': 'small',
  'KR-B3': 'small',
  'KR-B4': 'small',
  'KR-Y1': 'small',
  'KR-Y2': 'medium',
  'KR-Y3': 'medium',
  'KR-Y4': 'large',
  'KR-Y5': 'medium',
  'KR-S1': 'small',
  'KR-S2': 'small',
  'KR-S3': 'small',
  'KR-S4': 'small',
  'KR-I1': 'small',
  'KR-I2': 'small',
  'KR-I3': 'small',
  'KR-I4': 'small',
  'KR-D1': 'small',
  'KR-D2': 'medium',
  'KR-D3': 'medium',
  'KR-D4': 'small',
};

const NODES_MAX = 50;

/**
 * One gap finding per failed criterion (decision 0025), the security category's aside: its gaps are
 * the security findings themselves. Id `KR-xx:project`; `medium` at weight 3 or more, else `low`.
 */
export function gapsOf(card: Scorecard): FindingCore[] {
  const out: FindingCore[] = [];
  for (const category of card.categories) {
    for (const c of category.criteria) {
      if (c.state !== 'fail' || categoryOf(c.id) === 'G') continue;
      const evidence = c.evidence.slice(0, EVIDENCE_MAX);
      out.push({
        id: findingId(c.id, 'project'),
        rule: c.id,
        kind: 'gap',
        severity: c.weight >= 3 ? 'medium' : 'low',
        confidence: GUESSED.has(c.id) ? 'likely' : 'certain',
        title: `score.${c.id}.title`,
        why: `score.${c.id}.why`,
        ...(c.params && Object.keys(c.params).length > 0 ? { params: c.params } : {}),
        evidence,
        nodes: [...new Set(evidence.map((e) => `file:${e.path}`))].slice(0, NODES_MAX),
        fix: { taskTemplate: `score.${c.id}.task`, effort: EFFORT[c.id] },
      });
    }
  }
  return out;
}
