// group: BRM-MOD
// The mod's hand-written answer checks (plugin/src/guard.ts, decision 0029 item 18 and decision 0031
// item 9) against the routes' schemas (`ModTickReply`, `ModGuardReply`): the same samples, the
// verdict written by hand for each, and the two must agree.
import { ModGuardReply, ModTickReply } from '@seyir/core';
import { describe, expect, it } from 'vitest';
import { isModGuardReply, isModTickReply } from '../../plugin/src/guard.ts';

const band = {
  version: '0.0.0',
  lang: 'en',
  known: true,
  state: 'working',
  sentence: 'Running the tests',
  tone: 'work',
  phase: 'Testing',
  progress: { done: 5, total: 14, remaining: '~1 h 50 min left' },
  limit: { percent: 62, text: 'limit 62% → 40 min' },
  alerts: 1,
  urgent: false,
  tasks: 1,
  projectId: 'p1',
};
const minimalBand = {
  version: '0.0.0',
  lang: 'tr',
  known: false,
  state: 'waiting',
  sentence: 'Henüz görmedi',
  tone: 'info',
  alerts: 0,
  urgent: false,
  tasks: 0,
};
const pane = {
  now: [{ text: 'Running the tests', tone: 'work', depth: 0 }],
  plan: [{ text: 'Add the login page', status: 'active' }],
  fuel: [
    { label: 'Context', percent: 25, text: '50k of 200k' },
    { label: 'Cost', text: '$1.25' },
  ],
  alerts: [{ text: 'The tests failed twice', tone: 'risk' }],
  tasks: [{ id: 't1', text: 'Fix the footer', prompt: 'Fix the footer links.' }],
};
const line = (i: number) => ({ text: `line ${i}`, tone: 'info', depth: 0 });

/** Each sample with the verdict worked out from mod.ts by hand. */
const SAMPLES: [string, unknown, boolean][] = [
  ['the full summary', { band }, true],
  ['the minimal summary', { band: minimalBand }, true],
  ['a summary and the pane', { band, pane }, true],
  ['an empty pane', { band, pane: { now: [], plan: [], fuel: [], alerts: [], tasks: [] } }, true],
  ['keys it does not know', { band: { ...band, extra: 1 }, pane, more: true }, true],
  ['sixteen Now lines', { band, pane: { ...pane, now: Array.from({ length: 16 }, (_, i) => line(i)) } }, true],
  ['a limit share over 100', { band: { ...band, limit: { percent: 140, text: 'over' } } }, true],
  ['no band', { pane }, false],
  ['null', null, false],
  ['an array', [{ band }], false],
  ['a string', 'band', false],
  ['an unknown state', { band: { ...band, state: 'idle' } }, false],
  ['an empty sentence', { band: { ...band, sentence: '' } }, false],
  ['a sentence of 401 characters', { band: { ...band, sentence: 'x'.repeat(401) } }, false],
  ['a sentence of 400 characters', { band: { ...band, sentence: 'x'.repeat(400) } }, true],
  ['another language', { band: { ...band, lang: 'de' } }, false],
  ['a negative alert count', { band: { ...band, alerts: -1 } }, false],
  ['a fractional alert count', { band: { ...band, alerts: 1.5 } }, false],
  ['an alert count past the safe integers', { band: { ...band, alerts: 2 ** 53 } }, false],
  ['an unknown tone', { band: { ...band, tone: 'loud' } }, false],
  ['a plan of no steps', { band: { ...band, progress: { done: 1, total: 0 } } }, false],
  ['an infinite total', { band: { ...band, progress: { done: 1, total: Number.POSITIVE_INFINITY } } }, false],
  ['a limit without words', { band: { ...band, limit: { percent: 10, text: '' } } }, false],
  ['a negative limit share', { band: { ...band, limit: { percent: -1, text: 'x' } } }, false],
  ['urgent left out', { band: { ...band, urgent: undefined } }, false],
  ['an empty version', { band: { ...band, version: '' } }, false],
  ['an empty project id', { band: { ...band, projectId: '' } }, false],
  ['a phase of 81 characters', { band: { ...band, phase: 'p'.repeat(81) } }, false],
  ['seventeen Now lines', { band, pane: { ...pane, now: Array.from({ length: 17 }, (_, i) => line(i)) } }, false],
  ['a Now line four deep', { band, pane: { ...pane, now: [{ ...line(0), depth: 4 }] } }, false],
  ['a plan step of an unknown status', { band, pane: { ...pane, plan: [{ text: 'x', status: 'later' }] } }, false],
  ['a negative fuel share', { band, pane: { ...pane, fuel: [{ label: 'x', percent: -1, text: 'y' }] } }, false],
  ['a fuel text of 121 characters', { band, pane: { ...pane, fuel: [{ label: 'x', text: 'y'.repeat(121) }] } }, false],
  [
    'twenty-one alerts',
    { band, pane: { ...pane, alerts: Array.from({ length: 21 }, () => ({ text: 'a', tone: 'risk' })) } },
    false,
  ],
  ['a task without an id', { band, pane: { ...pane, tasks: [{ id: '', text: 'x', prompt: 'y' }] } }, false],
  [
    'a task prompt of 8001 characters',
    { band, pane: { ...pane, tasks: [{ id: 't', text: 'x', prompt: 'p'.repeat(8001) }] } },
    false,
  ],
  ['a pane without its tasks', { band, pane: { now: [], plan: [], fuel: [], alerts: [] } }, false],
];

describe('[BRM-MOD] the answer guard agrees with the route schema', () => {
  it.each(SAMPLES)('%s', (_name, sample, verdict) => {
    expect(isModTickReply(sample)).toBe(verdict);
    expect(ModTickReply.safeParse(sample).success).toBe(verdict);
  });
});

const match = {
  rule: 'E-05',
  level: 'ask',
  text: 'It runs a script it downloaded from the internet straight away. Go on?',
  proceed: 'Go on',
  cancel: 'Cancel',
};

/** Each sample with the verdict worked out from guard.ts by hand. */
const GUARD_SAMPLES: [string, unknown, boolean][] = [
  ['no match', {}, true],
  ['a match that asks', { match }, true],
  ['a match that stops', { match: { ...match, rule: 'E-01', level: 'stop' } }, true],
  ['the last rule', { match: { ...match, rule: 'E-09' } }, true],
  ['keys it does not know', { match: { ...match, extra: 1 }, more: true }, true],
  ['a text of 1000 characters', { match: { ...match, text: 't'.repeat(1000) } }, true],
  ['labels of 40 characters', { match: { ...match, proceed: 'p'.repeat(40), cancel: 'c'.repeat(40) } }, true],
  ['null', null, false],
  ['an array', [{ match }], false],
  ['a string', 'ask', false],
  ['a null match', { match: null }, false],
  ['a match that is a string', { match: 'E-05' }, false],
  ['an unknown rule', { match: { ...match, rule: 'E-10' } }, false],
  ['a lowercase rule', { match: { ...match, rule: 'e-05' } }, false],
  ['the level that explains', { match: { ...match, level: 'explain' } }, false],
  ['the level that allows', { match: { ...match, level: 'allow' } }, false],
  ['no level', { match: { ...match, level: undefined } }, false],
  ['an empty text', { match: { ...match, text: '' } }, false],
  ['a text of 1001 characters', { match: { ...match, text: 't'.repeat(1001) } }, false],
  ['a text that is a number', { match: { ...match, text: 5 } }, false],
  ['an empty proceed label', { match: { ...match, proceed: '' } }, false],
  ['a cancel label of 41 characters', { match: { ...match, cancel: 'c'.repeat(41) } }, false],
  ['no cancel label', { match: { ...match, cancel: undefined } }, false],
];

describe('[BRM-MOD] the safety belt answer guard agrees with the route schema', () => {
  it.each(GUARD_SAMPLES)('%s', (_name, sample, verdict) => {
    expect(isModGuardReply(sample)).toBe(verdict);
    expect(ModGuardReply.safeParse(sample).success).toBe(verdict);
  });
});
