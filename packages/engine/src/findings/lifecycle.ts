// How a finding stands from one check to the next (decision 0025, docs/11 §2): new evidence opens
// it; evidence gone resolves it, with when and the session that last wrote one of its files; a
// finding the person dismissed stays dismissed while its evidence stands; a closed finding whose
// evidence comes back opens again and keeps when it was first seen. A rule whose check did not run
// this time (the advisory query asks once a day; git could not be read) keeps its findings as they
// are, and so does a finding in files a map cut short never reached. Past `FINDINGS_MAX` the resolved
// ones go first, then the least severe.
import { EFFORTS, FINDINGS_MAX, type Finding, type FindingCore, SEVERITIES } from '@seyir/core';

export interface ReconcileInput {
  /** The project's findings as stored. */
  stored: readonly Finding[];
  /** What the checks that ran found now. */
  fresh: readonly FindingCore[];
  /** Whether a rule's check ran this time: only its stored findings are compared with `fresh`. */
  covered: (rule: string) => boolean;
  now: number;
  /** The session that last wrote one of a finding's files, when its evidence went away. */
  closer?: (f: Finding) => string | undefined;
  /**
   * Whether a stored finding not found now may resolve: false when the check could not see where it
   * was (a map cut short that did not reach its files). Such a finding stays as it is.
   */
  canResolve?: (f: Finding) => boolean;
}

export interface Reconciled {
  findings: Finding[];
  /** Some were dropped past `FINDINGS_MAX`. */
  truncated: boolean;
}

const severityRank = (f: Pick<Finding, 'severity'>): number => SEVERITIES.indexOf(f.severity);
const effortRank = (f: Pick<Finding, 'fix'>): number => (f.fix ? EFFORTS.indexOf(f.fix.effort) : EFFORTS.length);
const byText = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0);

/** Most severe first, then the least effort, then by rule and id (docs/11 §5). */
export function compareFindings(a: Finding, b: Finding): number {
  return (
    severityRank(a) - severityRank(b) || effortRank(a) - effortRank(b) || byText(a.rule, b.rule) || byText(a.id, b.id)
  );
}

/** The core fields of a check's finding, without what a stored one adds. */
function coreOf(f: FindingCore): FindingCore {
  return {
    id: f.id,
    rule: f.rule,
    kind: f.kind,
    severity: f.severity,
    confidence: f.confidence,
    title: f.title,
    why: f.why,
    ...(f.params ? { params: f.params } : {}),
    evidence: f.evidence,
    nodes: f.nodes,
    ...(f.fix ? { fix: f.fix } : {}),
  };
}

export function reconcile(input: ReconcileInput): Reconciled {
  const { now } = input;
  const fresh = new Map<string, FindingCore>();
  for (const f of input.fresh) if (!fresh.has(f.id)) fresh.set(f.id, f);
  const out: Finding[] = [];
  const done = new Set<string>();
  for (const s of input.stored) {
    if (done.has(s.id)) continue;
    done.add(s.id);
    const f = fresh.get(s.id);
    if (f) {
      if (s.state === 'resolved') {
        // Back again: open, first seen kept; what was closed or sent belongs to its earlier life.
        out.push({ ...coreOf(f), state: 'open', firstSeen: s.firstSeen, lastSeen: now });
      } else {
        out.push({
          ...coreOf(f),
          state: s.state,
          firstSeen: s.firstSeen,
          lastSeen: now,
          ...(s.dismissed ? { dismissed: s.dismissed } : {}),
          ...(s.sent ? { sent: s.sent } : {}),
        });
      }
      continue;
    }
    if (!input.covered(s.rule) || s.state === 'resolved' || input.canResolve?.(s) === false) {
      out.push(s);
      continue;
    }
    const sessionId = input.closer?.(s);
    out.push({ ...s, state: 'resolved', resolved: { at: now, ...(sessionId ? { sessionId } : {}) } });
  }
  for (const f of fresh.values()) {
    if (done.has(f.id)) continue;
    done.add(f.id);
    out.push({ ...coreOf(f), state: 'open', firstSeen: now, lastSeen: now });
  }
  return capFindings(out);
}

/** At most `FINDINGS_MAX`: the resolved ones go first, then the least severe, then the least recently seen. */
export function capFindings(list: readonly Finding[], max = FINDINGS_MAX): Reconciled {
  if (list.length <= max) return { findings: [...list], truncated: false };
  const kept = [...list]
    .sort(
      (a, b) =>
        Number(a.state === 'resolved') - Number(b.state === 'resolved') ||
        severityRank(a) - severityRank(b) ||
        b.lastSeen - a.lastSeen ||
        byText(a.id, b.id),
    )
    .slice(0, max);
  return { findings: kept, truncated: true };
}
