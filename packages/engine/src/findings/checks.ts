// The engine's own security checks (decision 0025): G-02, the sensitive files git tracks, and G-14,
// the known advisories of the packages at their exact versions. A sensitive file is named, never
// opened: its evidence is its path. Every value that reaches a finding is filtered and clipped.
import { promises as fs } from 'node:fs';
import path from 'node:path';
import {
  type Advisory,
  type Evidence,
  type FindingCore,
  findingId,
  isSensitivePath,
  type MapNode,
  type PackageRef,
  type ProjectMap,
  packageKey,
  redactClip,
  type Severity,
  withoutControls,
} from '@seyir/core';
import { IgnoreRules } from '@seyir/mapper';
import { isExactVersion } from '../registry/osv.ts';

/** How a value is cut before it reaches a finding (shared rules: filtered, then clipped). */
export const shown = (text: string, max = 160): string => redactClip(withoutControls(text).trim(), max);
const param = (text: string): string => shown(text, 120);

const fileNode = (map: ProjectMap, rel: string): string[] => {
  const id = `file:${rel}`;
  return map.nodes.some((n) => n.id === id) ? [id] : [];
};

// --- G-02 ---------------------------------------------------------------------------------------

/** Bytes of `.gitignore` looked at for the line that keeps `.env` out. */
const GITIGNORE_BYTES = 64 * 1024;
/** A line is looked at up to this many characters. */
const LINE_MAX = 4096;
/** The rules, as written once a leading `/` or `**\/` is dropped, that keep a root `.env` out. */
const ENV_RULES: ReadonlySet<string> = new Set(['.env', '.env*', '*.env', '*.env*', '.env**', '.*', '*']);

/**
 * Where `.gitignore` keeps `.env` out of git: the root's `.gitignore`, a plain file, whose rules (the
 * walk's own, `IgnoreRules`) ignore `.env`; the evidence is the line that does it, or the first line
 * when the rule is not one of the plain spellings. Undefined when there is no such file or it does not.
 */
export async function gitignoreEvidence(root: string): Promise<Evidence | undefined> {
  const file = path.join(root, '.gitignore');
  let text: string;
  try {
    const st = await fs.lstat(file);
    if (!st.isFile()) return undefined;
    const fh = await fs.open(file, 'r');
    try {
      const buf = new Uint8Array(GITIGNORE_BYTES);
      const { bytesRead } = await fh.read(buf, 0, GITIGNORE_BYTES, 0);
      text = new TextDecoder().decode(buf.subarray(0, bytesRead));
    } finally {
      await fh.close();
    }
  } catch {
    return undefined;
  }
  if (!new IgnoreRules(root).ignores('.env')) return undefined;
  const lines = text.split('\n');
  for (let i = 0; i < lines.length; i++) {
    const raw = (lines[i] ?? '').slice(0, LINE_MAX);
    let rule = raw.trim();
    if (rule.startsWith('/')) rule = rule.slice(1);
    else if (rule.startsWith('**/')) rule = rule.slice(3);
    if (ENV_RULES.has(rule)) return { path: '.gitignore', line: i + 1, excerpt: shown(raw) };
  }
  return { path: '.gitignore', line: 1, excerpt: shown((lines[0] ?? '').slice(0, LINE_MAX)) };
}

/**
 * G-02: one `critical`, `certain` risk for each sensitive file git tracks, its path its evidence; when
 * none is tracked and `.gitignore` keeps `.env` out, one safeguard for the project.
 */
export function g02Findings(map: ProjectMap, tracked: readonly string[], ignored?: Evidence): FindingCore[] {
  const out: FindingCore[] = [];
  for (const rel of [...new Set(tracked)].filter((p) => isSensitivePath(p)).sort()) {
    const excerpt = shown(rel);
    out.push({
      id: findingId('G-02', { path: rel, excerpt: rel }),
      rule: 'G-02',
      kind: 'risk',
      severity: 'critical',
      confidence: 'certain',
      title: 'finding.G-02.risk.title',
      why: 'finding.G-02.risk.why',
      params: { path: param(rel) },
      evidence: [{ path: rel, line: 1, excerpt }],
      nodes: fileNode(map, rel),
      fix: { taskTemplate: 'finding.G-02.task', effort: 'small' },
    });
  }
  if (out.length === 0 && ignored) {
    out.push({
      id: findingId('G-02', 'project'),
      rule: 'G-02',
      kind: 'safeguard',
      severity: 'info',
      confidence: 'certain',
      title: 'finding.G-02.safeguard.title',
      why: 'finding.G-02.safeguard.why',
      evidence: [ignored],
      nodes: fileNode(map, '.gitignore'),
    });
  }
  return out;
}

// --- G-14 ---------------------------------------------------------------------------------------

/** A library of the map asked about: its node and what is sent. */
export interface AskedPackage {
  node: MapNode;
  ref: PackageRef & { version: string };
}

/**
 * The libraries the advisory query may ask about: those with an exact version from a lock file
 * (`facts.exact`) that reads as a version (`isExactVersion`). A lock file may hold a git address, a
 * `file:` or `link:` path or a tarball address in the version's place; those, like ranges, are
 * counted and never asked (decision 0025: only the exact version is sent).
 */
export function exactPackages(map: ProjectMap): { asked: AskedPackage[]; ranged: number } {
  const asked: AskedPackage[] = [];
  let ranged = 0;
  for (const node of map.nodes) {
    if (node.kind !== 'library') continue;
    const { ecosystem, name, version, exact } = node.facts;
    if (
      exact === true &&
      typeof ecosystem === 'string' &&
      typeof name === 'string' &&
      typeof version === 'string' &&
      isExactVersion(version) &&
      name !== ''
    )
      asked.push({ node, ref: { ecosystem, name, version } });
    else ranged++;
  }
  return { asked, ranged };
}

const SEVERITY_OF: Readonly<Record<string, Severity>> = {
  CRITICAL: 'critical',
  HIGH: 'high',
  MODERATE: 'medium',
  LOW: 'low',
};
const RANK: readonly Severity[] = ['critical', 'high', 'medium', 'low', 'info'];

/** OSV's `database_specific.severity` as a finding's (decision 0025); `medium` when it is not given. */
export function advisorySeverity(a: Advisory): Severity {
  return (a.severity === undefined ? undefined : SEVERITY_OF[a.severity.toUpperCase()]) ?? 'medium';
}

/** Advisory ids a finding names at most (decision 0025). */
export const ADVISORY_IDS_MAX = 5;

/**
 * G-14: one risk for each package with known advisories, as severe as its worst one, its evidence
 * the manifest or lock line; when none has one, one safeguard: no known advisory, with the day asked.
 */
export function g14Findings(
  asked: readonly AskedPackage[],
  advisories: ReadonlyMap<string, readonly Advisory[]>,
  at: number,
): FindingCore[] {
  const out: FindingCore[] = [];
  for (const p of asked) {
    const list = advisories.get(packageKey(p.ref)) ?? [];
    if (list.length === 0) continue;
    const severity = list
      .map(advisorySeverity)
      .reduce((worst, s) => (RANK.indexOf(s) < RANK.indexOf(worst) ? s : worst), 'info' as Severity);
    const ev = p.node.evidence[0];
    if (!ev) continue;
    out.push({
      id: findingId('G-14', { path: ev.path, excerpt: packageKey(p.ref) }),
      rule: 'G-14',
      kind: 'risk',
      severity,
      confidence: 'likely',
      title: 'finding.G-14.risk.title',
      why: 'finding.G-14.risk.why',
      params: {
        name: param(p.ref.name),
        version: param(p.ref.version),
        ids: param(
          list
            .slice(0, ADVISORY_IDS_MAX)
            .map((a) => a.id)
            .join(', '),
        ),
        count: list.length,
      },
      evidence: [{ path: ev.path, line: ev.line, excerpt: shown(ev.excerpt) }],
      nodes: [p.node.id],
      fix: { taskTemplate: 'finding.G-14.task', effort: 'small' },
    });
  }
  if (out.length === 0 && asked.length > 0) {
    const evidence: Evidence[] = [];
    const seen = new Set<string>();
    for (const p of asked) {
      const ev = p.node.evidence[0];
      if (!ev || seen.has(`${ev.path}:${ev.line}`) || evidence.length >= 10) continue;
      seen.add(`${ev.path}:${ev.line}`);
      evidence.push({ path: ev.path, line: ev.line, excerpt: shown(ev.excerpt) });
    }
    out.push({
      id: findingId('G-14', 'project'),
      rule: 'G-14',
      kind: 'safeguard',
      severity: 'info',
      confidence: 'certain',
      title: 'finding.G-14.safeguard.title',
      why: 'finding.G-14.safeguard.why',
      params: { date: new Date(at).toISOString().slice(0, 10), count: asked.length },
      evidence,
      nodes: asked.slice(0, 50).map((p) => p.node.id),
    });
  }
  return out;
}
