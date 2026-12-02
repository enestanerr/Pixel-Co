// group: BRM-KORUMA
// What the guard, budget, checkpoint and report screens work out before they draw (docs/15, decision
// 0031 item 18): which rules need the guard hook, the allowance a risky-command alert offers, the
// budget pass of a stopped session, the publishing branches and budget thresholds as the person edits
// them, the report's route, body, file name and refusal, and a checkpoint's git record in words.
// Every expected value is worked out by hand from the contract and the inputs here.
import type { Alert, BudgetThreshold } from '@seyir/core';
import { describe, expect, it } from 'vitest';
import {
  addBranch,
  allowanceOf,
  continueOf,
  draftOf,
  gitSentence,
  localDay,
  needsHook,
  nextThresholdId,
  reportFileName,
  reportPath,
  reportProblem,
  reportRequest,
  rulesNeedingHook,
  saveDraft,
  shortSha,
  stopsOnBudget,
} from './guard-model.ts';

const alert = (over: Partial<Alert> & Pick<Alert, 'rule'>): Alert => ({
  id: `a-${over.rule}`,
  level: 'attention',
  projectId: 'p1',
  sessionId: 's1',
  since: 1,
  raisedAt: 1,
  count: 1,
  ...over,
});

const threshold = (over: Partial<BudgetThreshold> & Pick<BudgetThreshold, 'id' | 'kind'>): BudgetThreshold => ({
  limit: 100,
  action: 'warn',
  ...over,
});

describe('[BRM-KORUMA] the guard hook warning', () => {
  it('names the rules that ask or stop, in rule order', () => {
    expect(rulesNeedingHook({ 'E-03': 'stop', 'E-02': 'explain', 'E-01': 'ask', 'E-09': 'off' })).toEqual([
      'E-01',
      'E-03',
    ]);
    expect(rulesNeedingHook({ 'E-01': 'explain', 'E-05': 'off' })).toEqual([]);
  });

  it('warns only while a rule needs the hook and the hook is not wholly there', () => {
    expect(needsHook({ 'E-05': 'ask' }, 'off')).toBe(true);
    expect(needsHook({ 'E-05': 'ask' }, 'partial')).toBe(true);
    expect(needsHook({ 'E-05': 'ask' }, 'on')).toBe(false);
    expect(needsHook({ 'E-05': 'explain' }, 'off')).toBe(false);
  });

  it('warns too while a budget threshold stops, since only the hook can stop a request', () => {
    const stop = [threshold({ id: 'session-1', kind: 'sessionTokens', action: 'stop' })];
    const warn = [threshold({ id: 'day-1', kind: 'dayCost', action: 'warn' })];
    expect(needsHook({}, 'off', stop)).toBe(true);
    expect(needsHook({ 'E-01': 'explain' }, 'partial', [...warn, ...stop])).toBe(true);
    expect(needsHook({}, 'on', stop)).toBe(false);
    expect(needsHook({}, 'off', warn)).toBe(false);
    expect(needsHook({}, 'off', [])).toBe(false);
    expect(stopsOnBudget(stop)).toBe(true);
    expect(stopsOnBudget(warn)).toBe(false);
  });
});

describe('[BRM-KORUMA] the alert buttons', () => {
  it('offers the allowance for a risky command with its rule, session and command', () => {
    const a = alert({ rule: 'U-08', subject: 'narrator.cmd.git-force-push', detail: 'git push --force origin main' });
    expect(allowanceOf(a)).toEqual({ sessionId: 's1', rule: 'E-02', target: 'git push --force origin main' });
    expect(
      allowanceOf(alert({ rule: 'U-08', subject: 'narrator.cmd.db-reset', detail: 'prisma migrate reset' })),
    ).toEqual({ sessionId: 's1', rule: 'E-04', target: 'prisma migrate reset' });
  });

  it('takes the rule the engine names, so a write to a secret file (E-06) can be allowed too', () => {
    const a = alert({ rule: 'U-08', guardRule: 'E-06', detail: 'config/.env.local' });
    expect(allowanceOf(a)).toEqual({ sessionId: 's1', rule: 'E-06', target: 'config/.env.local' });
    // The engine's rule wins over the one the class suggests.
    const both = alert({ rule: 'U-08', guardRule: 'E-08', subject: 'narrator.cmd.git-force-push', detail: 'git push' });
    expect(allowanceOf(both)?.rule).toBe('E-08');
  });

  it('offers none for a target the engine cut to fit, whatever its length', () => {
    const cut = alert({ rule: 'U-08', guardRule: 'E-01', detail: `rm -rf ${'a'.repeat(292)}…`, guardClipped: true });
    expect(allowanceOf(cut)).toBe(undefined);
    expect(allowanceOf(alert({ rule: 'U-08', guardRule: 'E-01', detail: 'rm -rf x…', guardClipped: true }))).toBe(
      undefined,
    );
  });

  it('offers none without a rule, a command or a session, for the account, or for another alert', () => {
    expect(allowanceOf(alert({ rule: 'U-08', subject: 'narrator.cmd.run-script', detail: 'npm run wipe' }))).toBe(
      undefined,
    );
    expect(allowanceOf(alert({ rule: 'U-08', subject: 'narrator.cmd.delete-recursive' }))).toBe(undefined);
    expect(
      allowanceOf(alert({ rule: 'U-08', subject: 'narrator.cmd.delete-recursive', detail: 'rm -rf x', sessionId: '' })),
    ).toBe(undefined);
    expect(
      allowanceOf(alert({ rule: 'U-08', subject: 'narrator.cmd.delete-recursive', detail: 'rm -rf x', account: true })),
    ).toBe(undefined);
    expect(allowanceOf(alert({ rule: 'U-09', subject: 'narrator.cmd.delete-recursive', detail: '.env' }))).toBe(
      undefined,
    );
  });

  it('offers the budget pass only on the 100% alert of a stop threshold, with its session', () => {
    const full = { kind: 'sessionTokens', action: 'stop', share: 100 } as const;
    expect(continueOf(alert({ rule: 'U-12', budget: full }))).toEqual({ sessionId: 's1' });
    // 80% of a stop threshold: nothing is stopped yet.
    expect(continueOf(alert({ rule: 'U-12', budget: { ...full, share: 80 } }))).toBe(undefined);
    // A threshold that only alerts never stops a request.
    expect(continueOf(alert({ rule: 'U-12', budget: { ...full, action: 'warn' } }))).toBe(undefined);
    // An alert that does not say which threshold, one without a session, another rule.
    expect(continueOf(alert({ rule: 'U-12' }))).toBe(undefined);
    expect(continueOf(alert({ rule: 'U-12', budget: full, sessionId: '' }))).toBe(undefined);
    expect(continueOf(alert({ rule: 'U-08', budget: full }))).toBe(undefined);
  });
});

describe('[BRM-KORUMA] the publishing branches', () => {
  it('adds a trimmed name, and says why not for a bad name, a second one and a full list', () => {
    expect(addBranch([], '  main ')).toEqual({ ok: true, list: ['main'] });
    expect(addBranch(['main'], 'release/2.0')).toEqual({ ok: true, list: ['main', 'release/2.0'] });
    expect(addBranch(['main'], 'main')).toEqual({ ok: false, problem: 'twice' });
    expect(addBranch([], 'main;rm')).toEqual({ ok: false, problem: 'bad' });
    expect(addBranch([], '   ')).toEqual({ ok: false, problem: 'bad' });
    expect(addBranch([], 'a'.repeat(101))).toEqual({ ok: false, problem: 'bad' });
    const twenty = Array.from({ length: 20 }, (_, i) => `b${i}`);
    expect(addBranch(twenty, 'one-more')).toEqual({ ok: false, problem: 'full' });
  });
});

describe('[BRM-KORUMA] the budget thresholds', () => {
  it('numbers a new threshold with the first free number of its kind', () => {
    expect(nextThresholdId([], 'sessionTokens')).toBe('session-1');
    const list = [
      threshold({ id: 'session-1', kind: 'sessionTokens' }),
      threshold({ id: 'session-3', kind: 'sessionTokens' }),
    ];
    expect(nextThresholdId(list, 'sessionTokens')).toBe('session-2');
    expect(nextThresholdId(list, 'dayCost')).toBe('day-1');
    expect(nextThresholdId(list, 'windowPct')).toBe('window-1');
    expect(nextThresholdId(list, 'projectTokens')).toBe('project-1');
  });

  it('opens the form empty for a new one and as saved for one being edited', () => {
    expect(draftOf(undefined, 'p1')).toEqual({
      kind: 'sessionTokens',
      limit: '',
      action: 'warn',
      window: 'five_hour',
      projectId: 'p1',
    });
    expect(
      draftOf(threshold({ id: 'window-1', kind: 'windowPct', limit: 80, window: 'seven_day', action: 'stop' }), 'p1'),
    ).toEqual({ kind: 'windowPct', limit: '80', action: 'stop', window: 'seven_day', projectId: 'p1' });
  });

  it('saves a new threshold with only the fields its kind carries', () => {
    const base = { action: 'stop', window: 'five_hour', projectId: 'p1' } as const;
    expect(saveDraft([], { ...base, kind: 'sessionTokens', limit: '200000' }, undefined)).toEqual({
      ok: true,
      list: [{ id: 'session-1', kind: 'sessionTokens', limit: 200000, action: 'stop' }],
    });
    expect(saveDraft([], { ...base, kind: 'dayCost', limit: ' 2,5 ' }, undefined)).toEqual({
      ok: true,
      list: [{ id: 'day-1', kind: 'dayCost', limit: 2.5, action: 'stop' }],
    });
    expect(saveDraft([], { ...base, kind: 'windowPct', limit: '80', window: 'seven_day' }, undefined)).toEqual({
      ok: true,
      list: [{ id: 'window-1', kind: 'windowPct', limit: 80, action: 'stop', window: 'seven_day' }],
    });
    expect(saveDraft([], { ...base, kind: 'projectTokens', limit: '5000' }, undefined)).toEqual({
      ok: true,
      list: [{ id: 'project-1', kind: 'projectTokens', limit: 5000, action: 'stop', projectId: 'p1' }],
    });
  });

  it('refuses a limit that is not one, a share out of range, part of a token and a project threshold without its project', () => {
    const base = { action: 'warn', window: 'five_hour', projectId: 'p1' } as const;
    expect(saveDraft([], { ...base, kind: 'dayCost', limit: '' }, undefined)).toEqual({
      ok: false,
      problem: 'badLimit',
    });
    expect(saveDraft([], { ...base, kind: 'dayCost', limit: '0' }, undefined)).toEqual({
      ok: false,
      problem: 'badLimit',
    });
    expect(saveDraft([], { ...base, kind: 'dayCost', limit: 'on' }, undefined)).toEqual({
      ok: false,
      problem: 'badLimit',
    });
    expect(saveDraft([], { ...base, kind: 'sessionTokens', limit: '1.5' }, undefined)).toEqual({
      ok: false,
      problem: 'badTokens',
    });
    expect(saveDraft([], { ...base, kind: 'windowPct', limit: '120' }, undefined)).toEqual({
      ok: false,
      problem: 'badPct',
    });
    expect(saveDraft([], { ...base, kind: 'windowPct', limit: '0.5' }, undefined)).toEqual({
      ok: false,
      problem: 'badPct',
    });
    expect(saveDraft([], { ...base, kind: 'projectTokens', limit: '10', projectId: undefined }, undefined)).toEqual({
      ok: false,
      problem: 'noProject',
    });
  });

  it('keeps an edited threshold in its place, with a new id only when its kind changed', () => {
    const list = [
      threshold({ id: 'session-1', kind: 'sessionTokens' }),
      threshold({ id: 'day-1', kind: 'dayCost', limit: 2 }),
    ];
    const base = { action: 'warn', window: 'five_hour', projectId: 'p1' } as const;
    expect(saveDraft(list, { ...base, kind: 'sessionTokens', limit: '900' }, 'session-1')).toEqual({
      ok: true,
      list: [{ id: 'session-1', kind: 'sessionTokens', limit: 900, action: 'warn' }, list[1]],
    });
    expect(saveDraft(list, { ...base, kind: 'dayCost', limit: '3' }, 'session-1')).toEqual({
      ok: true,
      list: [{ id: 'day-2', kind: 'dayCost', limit: 3, action: 'warn' }, list[1]],
    });
  });

  it('adds no ninth threshold but still edits one of eight', () => {
    const eight = Array.from({ length: 8 }, (_, i) => threshold({ id: `session-${i + 1}`, kind: 'sessionTokens' }));
    const base = { action: 'warn', window: 'five_hour', projectId: 'p1' } as const;
    expect(saveDraft(eight, { ...base, kind: 'sessionTokens', limit: '10' }, undefined)).toEqual({
      ok: false,
      problem: 'full',
    });
    const edited = saveDraft(eight, { ...base, kind: 'sessionTokens', limit: '10' }, 'session-8');
    expect(edited.ok && edited.list.length).toBe(8);
    expect(edited.ok && edited.list[7]).toEqual({ id: 'session-8', kind: 'sessionTokens', limit: 10, action: 'warn' });
  });
});

describe('[BRM-KORUMA] the reports', () => {
  it('asks the day of the engine and the others of the project', () => {
    expect(reportPath('p 1', 'session')).toBe('/api/v1/projects/p%201/reports');
    expect(reportPath('p1', 'project')).toBe('/api/v1/projects/p1/reports');
    expect(reportPath('p1', 'day')).toBe('/api/v1/reports');
  });

  it('sends only what the kind needs, the expert detail as the box says', () => {
    const opts = { expert: false, lang: 'tr', sessionId: 's1', day: '2026-11-22' } as const;
    expect(reportRequest('session', 'md', opts)).toEqual({
      kind: 'session',
      format: 'md',
      expert: false,
      lang: 'tr',
      sessionId: 's1',
    });
    expect(reportRequest('day', 'html', { ...opts, expert: true, lang: 'en' })).toEqual({
      kind: 'day',
      format: 'html',
      expert: true,
      lang: 'en',
      day: '2026-11-22',
    });
    expect(reportRequest('project', 'html', opts)).toEqual({
      kind: 'project',
      format: 'html',
      expert: false,
      lang: 'tr',
    });
  });

  it('asks nothing it cannot ask: the project as markdown, a session without one, a day not a day', () => {
    const opts = { expert: false, lang: 'tr', sessionId: 's1', day: '2026-11-22' } as const;
    expect(reportRequest('project', 'md', opts)).toBe(undefined);
    expect(reportRequest('session', 'md', { ...opts, sessionId: undefined })).toBe(undefined);
    expect(reportRequest('day', 'md', { ...opts, day: '22.11.2026' })).toBe(undefined);
    expect(reportRequest('day', 'md', { ...opts, day: undefined })).toBe(undefined);
  });

  it('saves under the name the engine gives only when it is a plain name of the asked format', () => {
    expect(reportFileName('attachment; filename="session-ab12.md"', 'session', 'md')).toBe('session-ab12.md');
    expect(reportFileName('attachment; filename=day-2026-11-22.html', 'day', 'html')).toBe('day-2026-11-22.html');
    expect(reportFileName('attachment; filename="session-ab12.html"', 'session', 'md')).toBe('session-report.md');
    expect(reportFileName('attachment; filename="../x.md"', 'session', 'md')).toBe('session-report.md');
    expect(reportFileName('attachment; filename="Report.md"', 'day', 'md')).toBe('day-report.md');
    expect(reportFileName(null, 'project', 'html')).toBe('project-report.html');
  });

  it('says why a report did not come', () => {
    expect(reportProblem(200, 'wrong-type', undefined)).toBe('ui.report.failed.type');
    expect(reportProblem(404, undefined, undefined)).toBe('ui.report.failed.notFound');
    expect(reportProblem(422, undefined, 'format')).toBe('ui.report.failed.format');
    expect(reportProblem(422, undefined, 'day')).toBe('ui.report.failed.invalid');
    expect(reportProblem(400, undefined, undefined)).toBe('ui.report.failed.invalid');
    expect(reportProblem(413, undefined, undefined)).toBe('ui.report.failed.tooLarge');
    expect(reportProblem(503, undefined, undefined)).toBe('ui.report.failed.unavailable');
    expect(reportProblem(500, undefined, undefined)).toBe('ui.report.failed');
  });

  it('writes the local day as the day report takes it', () => {
    expect(localDay(new Date(2026, 0, 5, 23, 59))).toBe('2026-01-05');
    expect(localDay(new Date(2026, 10, 22, 0, 1))).toBe('2026-11-22');
  });
});

describe('[BRM-KORUMA] a checkpoint in words', () => {
  it('says what its git record is, and why there is none', () => {
    expect(gitSentence({ kind: 'clean', untracked: 0 })).toBe('ui.checkpoint.git.clean');
    expect(gitSentence({ kind: 'stash', untracked: 2 })).toBe('ui.checkpoint.git.stash');
    expect(gitSentence({ kind: 'none', untracked: 0 })).toBe('ui.checkpoint.git.none');
    expect(gitSentence({ kind: 'none', untracked: 0, reason: 'no-repo' })).toBe('ui.checkpoint.git.none.no-repo');
    expect(gitSentence({ kind: 'none', untracked: 0, reason: 'timeout' })).toBe('ui.checkpoint.git.none.timeout');
  });

  it('shortens an object id as git does', () => {
    expect(shortSha('0123456789abcdef0123456789abcdef01234567')).toBe('0123456');
  });
});
