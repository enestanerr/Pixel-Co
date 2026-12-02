// The levels over the matches (decision 0031 items 2, 4–6, 8): the strictest level wins, a tie goes
// to the lower rule number; a rule set to `off` or allowed for this session and target says nothing.
// What the guard hook, the mod and the alert get is built here. Never `allow`: allowing is not the
// guard's job, and the agent's own permission flow goes on whatever is answered.
import {
  GUARD_DEFAULT_LEVELS,
  GUARD_REASON_MAX,
  GUARD_RULES,
  type GuardLevel,
  type GuardMatch,
  type GuardRule,
  type GuardToolReply,
  type ModGuardReply,
} from '../api/guard.ts';
import { brand } from '../brand.ts';
import { type Lang, type MessageKey, t } from '../i18n/index.ts';
import { redactClip, visibleControls } from '../redact/redact.ts';

export interface GuardPolicy {
  /** Per rule; a missing rule takes its default level. */
  levels?: Readonly<Partial<Record<GuardRule, GuardLevel>>>;
  /** "Allow this command in this session": the rule is quiet for that filtered target, when it is whole. */
  allowed?: (rule: GuardRule, target: string) => boolean;
}

export type GuardActiveLevel = Exclude<GuardLevel, 'off'>;

export interface GuardVerdict<M extends GuardMatch = GuardMatch> {
  match: M;
  level: GuardActiveLevel;
}

const SEVERITY: Readonly<Record<GuardLevel, number>> = { off: 0, explain: 1, ask: 2, stop: 3 };

export function guardLevel(policy: GuardPolicy, rule: GuardRule): GuardLevel {
  return policy.levels?.[rule] ?? GUARD_DEFAULT_LEVELS[rule];
}

/** Whether any rule asks or stops: only then does the guard hook have work (decision 0031 item 2). */
export function guardActs(policy: GuardPolicy): boolean {
  return GUARD_RULES.some((r) => SEVERITY[guardLevel(policy, r)] >= SEVERITY.ask);
}

/**
 * An allowance names a whole filtered target: a target cut to `GUARD_TARGET_MAX` (`GuardHit.clipped`)
 * stands for every call that shares its start, so no allowance quiets it.
 */
const allowedBy = (policy: GuardPolicy, m: GuardMatch): boolean => {
  if ('clipped' in m && m.clipped === true) return false;
  try {
    return policy.allowed?.(m.rule, m.target) ?? false;
  } catch {
    return false;
  }
};

/** The matches that speak, strictest first; ties in rule order. */
export function guardVerdicts<M extends GuardMatch>(matches: readonly M[], policy: GuardPolicy): GuardVerdict<M>[] {
  const out: GuardVerdict<M>[] = [];
  for (const match of matches) {
    const level = guardLevel(policy, match.rule);
    if (level === 'off' || allowedBy(policy, match)) continue;
    out.push({ match, level });
  }
  return out.sort(
    (a, b) =>
      SEVERITY[b.level] - SEVERITY[a.level] || GUARD_RULES.indexOf(a.match.rule) - GUARD_RULES.indexOf(b.match.rule),
  );
}

/** The one match that decides; undefined when nothing speaks. */
export function guardVerdict<M extends GuardMatch>(
  matches: readonly M[],
  policy: GuardPolicy,
): GuardVerdict<M> | undefined {
  return guardVerdicts(matches, policy)[0];
}

const isHeavy = (m: GuardMatch): boolean => m.rule === 'E-01' && m.heavy;

/** The plain explanation of a match, in the reason's middle (`guard.what.*`). */
function what(m: GuardMatch, lang: Lang): string {
  const key: MessageKey = isHeavy(m) ? 'guard.what.E-01.heavy' : `guard.what.${m.rule}`;
  return t(lang, key);
}

function extra(m: GuardMatch, lang: Lang): string {
  const key: MessageKey = isHeavy(m) ? 'guard.extra.E-01.heavy' : `guard.extra.${m.rule}`;
  return t(lang, key);
}

/**
 * `{app}: <plain explanation> (<target>). <extra>` (decision 0031 item 6); for `stop`, why it stopped
 * and what the person can do. The target is already filtered; controls and direction marks are written
 * out, and the whole passes the secret filter again, clipped to `GUARD_REASON_MAX`.
 */
export function guardReason(v: GuardVerdict, lang: Lang, max = GUARD_REASON_MAX): string {
  const app = brand.name;
  const body = t(lang, 'guard.reason', {
    app,
    what: what(v.match, lang),
    target: visibleControls(v.match.target),
    extra: extra(v.match, lang),
  });
  const text = v.level === 'stop' ? `${body} ${t(lang, 'guard.reason.stop', { app })}` : body;
  return redactClip(text, max);
}

/** What `guard.blocked` records for a level the hook acted on. */
export const guardDecision = (level: 'ask' | 'stop'): 'ask' | 'deny' => (level === 'stop' ? 'deny' : 'ask');

/** The `PreToolUse` guard hook's `200` body; undefined means the empty `204` (off, explain, nothing). */
export function guardToolReply(v: GuardVerdict | undefined, lang: Lang): GuardToolReply | undefined {
  if (v === undefined || v.level === 'explain') return undefined;
  return {
    hookSpecificOutput: {
      hookEventName: 'PreToolUse',
      permissionDecision: guardDecision(v.level),
      permissionDecisionReason: guardReason(v, lang),
    },
  };
}

/**
 * The mod's answer (decision 0031 item 9): empty unless a rule asks or stops. An `ask` text ends with
 * the question the mod puts to the person (`$.ui.ask`), its two labels the answers.
 */
export function modGuardReply(v: GuardVerdict | undefined, lang: Lang): ModGuardReply {
  if (v === undefined || v.level === 'explain') return {};
  const question = t(lang, 'guard.mod.question');
  const text =
    v.level === 'ask'
      ? `${guardReason(v, lang, GUARD_REASON_MAX - question.length - 1)} ${question}`
      : guardReason(v, lang);
  return {
    match: {
      rule: v.match.rule,
      level: v.level,
      text,
      proceed: t(lang, 'guard.mod.proceed'),
      cancel: t(lang, 'guard.mod.cancel'),
    },
  };
}

const SUBJECT: Readonly<Record<GuardRule, MessageKey>> = {
  'E-01': 'narrator.cmd.delete-recursive',
  'E-02': 'narrator.cmd.git-force-push',
  'E-03': 'narrator.cmd.git-reset-hard',
  'E-04': 'narrator.cmd.db-drop',
  'E-05': 'narrator.cmd.pipe-to-shell',
  'E-06': 'guard.subject.sensitive',
  'E-07': 'guard.subject.outside',
  'E-08': 'narrator.cmd.publish',
  'E-09': 'narrator.cmd.secret-send',
};

/** The alert's sentence for a match (U-08): a heavy delete says what it aims at. */
export function guardSubject(m: GuardMatch): MessageKey {
  return isHeavy(m) ? 'guard.subject.heavy' : SUBJECT[m.rule];
}
