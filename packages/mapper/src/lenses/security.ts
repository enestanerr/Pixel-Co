// The security lens (docs/11 §3.3): for each of the seven areas, the open risks (most severe first,
// then the least work) and the safeguards side by side, and what its checks could not look at.
// Findings closed by the person stand apart and do not count. The lens never says "safe": an area
// with no risk still lists what was not checked. What could not be checked comes from the scan's
// profile (`security.notChecked`: languages the checks do not read), from the map (endpoints whose
// caller check is unsure, tables whose row level security is unknown), and from the engine's
// options (outside requests off, no git repository).
import {
  EFFORTS,
  type Finding,
  NotChecked,
  type ProjectMap,
  SECURITY_AREA_IDS,
  SECURITY_AREAS,
  SECURITY_RULES,
  SEVERITIES,
  type SecurityArea,
  type SecurityLens,
  type SecurityRule,
} from '@seyir/core';

export interface SecurityLensOptions {
  /** Whether the registry may be asked (G-14); off by default. */
  outbound: boolean;
  /** The project has no git repository G-02 could read. */
  noGit?: boolean;
}

const RULES: ReadonlySet<string> = new Set(SECURITY_RULES);
const isSecurity = (f: Finding): boolean => RULES.has(f.rule);

const rank = (list: readonly string[], v: string | undefined): number => {
  const i = v === undefined ? -1 : list.indexOf(v);
  return i < 0 ? list.length : i;
};

/** Most severe first, then the least work, then by id. */
function byRisk(a: Finding, b: Finding): number {
  return (
    rank(SEVERITIES, a.severity) - rank(SEVERITIES, b.severity) ||
    rank(EFFORTS, a.fix?.effort) - rank(EFFORTS, b.fix?.effort) ||
    (a.id < b.id ? -1 : a.id > b.id ? 1 : 0)
  );
}

/** By rule, then by id. */
function byRule(a: Finding, b: Finding): number {
  if (a.rule !== b.rule) return a.rule < b.rule ? -1 : 1;
  return a.id < b.id ? -1 : a.id > b.id ? 1 : 0;
}

/** The profile's list, each entry checked against the schema; a broken entry is left out. */
function profiled(map: ProjectMap): NotChecked[] {
  const raw = map.profile?.['security.notChecked'];
  if (!Array.isArray(raw)) return [];
  const out: NotChecked[] = [];
  for (const x of raw.slice(0, 2000)) {
    const r = NotChecked.safeParse(x);
    if (r.success) out.push(r.data);
  }
  return out;
}

/** What the map itself says could not be checked: endpoints with an unsure caller check, tables with unknown row security. */
function fromMap(map: ProjectMap): NotChecked[] {
  let unsure = 0;
  let unknown = 0;
  for (const n of map.nodes) {
    if (n.kind === 'endpoint') {
      const f = n.facts as { auth?: unknown; expectedOpen?: unknown };
      if (f.auth !== 'yes' && f.auth !== 'no' && f.expectedOpen !== true) unsure++;
    } else if (n.kind === 'table' && (n.facts as { rls?: unknown }).rls === 'unknown') unknown++;
  }
  const out: NotChecked[] = [];
  if (unsure > 0) out.push({ rule: 'G-04', why: 'auth-unsure', count: unsure });
  if (unknown > 0) out.push({ rule: 'G-06', why: 'rls-unknown', count: unknown });
  return out;
}

export function securityLens(map: ProjectMap, findings: readonly Finding[], opts: SecurityLensOptions): SecurityLens {
  const mine = findings.filter(isSecurity);
  const open = mine.filter((f) => f.state === 'open');
  const notChecked = [...profiled(map), ...fromMap(map)];
  if (!opts.outbound) notChecked.push({ rule: 'G-14', why: 'outbound-off' });
  if (opts.noGit && !mine.some((f) => f.rule === 'G-02')) notChecked.push({ rule: 'G-02', why: 'no-git' });

  const areas: SecurityArea[] = SECURITY_AREA_IDS.map((id) => {
    const rules: ReadonlySet<SecurityRule> = new Set(SECURITY_AREAS[id]);
    const here = open.filter((f) => rules.has(f.rule as SecurityRule));
    return {
      id,
      risks: here.filter((f) => f.kind === 'risk').sort(byRisk),
      safeguards: here.filter((f) => f.kind === 'safeguard').sort(byRule),
      notChecked: notChecked.filter((n) => rules.has(n.rule)),
    };
  });

  const counts = { critical: 0, high: 0, medium: 0, low: 0 };
  for (const f of open) {
    if (f.kind !== 'risk') continue;
    if (f.severity === 'critical' || f.severity === 'high' || f.severity === 'medium' || f.severity === 'low')
      counts[f.severity]++;
  }
  return {
    lens: 'security',
    areas,
    dismissed: mine.filter((f) => f.state === 'dismissed').sort(byRule),
    open: counts,
  };
}

/** The map's own findings as open findings first and last seen at the map's time: the lens without the engine. */
export function mapFindings(map: ProjectMap): Finding[] {
  return (map.findings ?? []).map((f) => ({
    ...f,
    state: 'open',
    firstSeen: map.generatedAt,
    lastSeen: map.generatedAt,
  }));
}
