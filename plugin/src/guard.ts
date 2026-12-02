// The engine's answers, checked by hand (decision 0029 item 18, decision 0031 item 9): the mod's
// bundle carries no zod, so these guards follow `ModTickReply` in packages/core/src/api/mod.ts and
// `ModGuardReply` in packages/core/src/api/guard.ts rule by rule, and a test runs both over the same
// samples. Like the schemas they allow keys they do not know.
import type { ModGuardReply, ModTickReply } from '@seyir/core';
import { MOD_GUARD_RULES, MOD_GUARD_TEXT_MAX } from './constants.ts';

type Obj = Record<string, unknown>;

const isObj = (v: unknown): v is Obj => typeof v === 'object' && v !== null && !Array.isArray(v);
const isText = (v: unknown, min: number, max: number): v is string =>
  typeof v === 'string' && v.length >= min && v.length <= max;
const isCount = (v: unknown): v is number => typeof v === 'number' && Number.isSafeInteger(v) && v >= 0;
const isNumber = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);
const optional = (v: unknown, check: (v: unknown) => boolean): boolean => v === undefined || check(v);
const listOf = (v: unknown, max: number, check: (item: unknown) => boolean): boolean =>
  Array.isArray(v) && v.length <= max && v.every(check);

const TONES: readonly string[] = ['info', 'work', 'wait', 'good', 'bad', 'risk'];
const STATES: readonly string[] = ['working', 'waiting', 'done', 'failed'];
const STEP_STATUSES: readonly string[] = ['pending', 'active', 'done', 'skipped', 'blocked'];
/** `MOD_PANE_LINES * 2`: the Now tab's lines and its subagents. */
const NOW_MAX = 16;

const isTone = (v: unknown) => typeof v === 'string' && TONES.includes(v);

function isProgress(v: unknown): boolean {
  return (
    isObj(v) &&
    isCount(v.done) &&
    typeof v.total === 'number' &&
    Number.isSafeInteger(v.total) &&
    v.total > 0 &&
    optional(v.remaining, (r) => isText(r, 0, 80))
  );
}

function isBand(v: unknown): boolean {
  return (
    isObj(v) &&
    isText(v.version, 1, Number.POSITIVE_INFINITY) &&
    (v.lang === 'tr' || v.lang === 'en') &&
    typeof v.known === 'boolean' &&
    typeof v.state === 'string' &&
    STATES.includes(v.state) &&
    isText(v.sentence, 1, 400) &&
    isTone(v.tone) &&
    optional(v.phase, (p) => isText(p, 0, 80)) &&
    optional(v.progress, isProgress) &&
    optional(v.limit, (l) => isObj(l) && isNumber(l.percent) && l.percent >= 0 && isText(l.text, 1, 80)) &&
    isCount(v.alerts) &&
    typeof v.urgent === 'boolean' &&
    isCount(v.tasks) &&
    optional(v.projectId, (p) => isText(p, 1, Number.POSITIVE_INFINITY))
  );
}

function isPane(v: unknown): boolean {
  return (
    isObj(v) &&
    listOf(
      v.now,
      NOW_MAX,
      (l) =>
        isObj(l) &&
        isText(l.text, 1, 400) &&
        isTone(l.tone) &&
        typeof l.depth === 'number' &&
        Number.isSafeInteger(l.depth) &&
        l.depth >= 0 &&
        l.depth <= 3,
    ) &&
    listOf(
      v.plan,
      60,
      (s) => isObj(s) && isText(s.text, 1, 400) && typeof s.status === 'string' && STEP_STATUSES.includes(s.status),
    ) &&
    listOf(
      v.fuel,
      10,
      (f) =>
        isObj(f) &&
        isText(f.label, 1, 80) &&
        optional(f.percent, (p) => isNumber(p) && p >= 0) &&
        isText(f.text, 1, 120),
    ) &&
    listOf(v.alerts, 20, (a) => isObj(a) && isText(a.text, 1, 400) && isTone(a.tone)) &&
    listOf(
      v.tasks,
      50,
      (t) =>
        isObj(t) && isText(t.id, 1, Number.POSITIVE_INFINITY) && isText(t.text, 1, 400) && isText(t.prompt, 1, 8000),
    )
  );
}

/** Whether a parsed answer is a `ModTickReply`: the band's summary and, when asked for, the pane. */
export function isModTickReply(v: unknown): v is ModTickReply {
  return isObj(v) && isBand(v.band) && optional(v.pane, isPane);
}

/** The longest label for "go on" and "cancel". */
const LABEL_MAX = 40;

function isGuardMatch(v: unknown): boolean {
  return (
    isObj(v) &&
    typeof v.rule === 'string' &&
    MOD_GUARD_RULES.includes(v.rule) &&
    (v.level === 'ask' || v.level === 'stop') &&
    isText(v.text, 1, MOD_GUARD_TEXT_MAX) &&
    isText(v.proceed, 1, LABEL_MAX) &&
    isText(v.cancel, 1, LABEL_MAX)
  );
}

/** Whether a parsed answer is a `ModGuardReply`: no match, or the rule, its level, its text and the two labels. */
export function isModGuardReply(v: unknown): v is ModGuardReply {
  return isObj(v) && optional(v.match, isGuardMatch);
}
