// group: ALT-ANLATICI
// The day report (docs/15 §5, decision 0031 item 16), from rows built by hand: the sessions of the local
// day with their tokens and estimated cost, the usage by project, the plan steps finished that day and the
// scorecard's change. The expected file is written out by hand from the rows below.
import { describe, expect, it } from 'vitest';
import type { ProjectPlanReport } from '../api/plan.ts';
import { brand } from '../brand.ts';
import type { SessionSummary } from '../session/schema.ts';
import { type DayReportInput, dayReport } from './day.ts';
import { renderReport } from './doc.ts';

/** 2026-11-22 in Istanbul (three hours east): from 21:00 UTC the day before to 21:00 UTC that day. */
const OFF = 180;
const FROM = Date.UTC(2026, 10, 21, 21, 0);
const TO = Date.UTC(2026, 10, 22, 21, 0);
const NOW = Date.UTC(2026, 10, 22, 18, 0);

type Seen = Pick<SessionSummary, 'id' | 'projectId' | 'startedAt' | 'activeMs' | 'turns'>;
/** The report reads only these fields of a summary. */
const session = (s: Seen) => ({ summary: s as SessionSummary });

const plan: ProjectPlanReport = {
  projectId: 'p1',
  plan: {
    source: 'mcp',
    others: [],
    tracked: true,
    updatedAt: NOW,
    steps: [
      { id: '1', title: 'Add the cart', status: 'done', weight: 1, doneAt: Date.UTC(2026, 10, 22, 9, 15) },
      { id: '2', title: 'Fix `src/pay.ts`', status: 'done', weight: 1, doneAt: Date.UTC(2026, 10, 22, 7, 0) },
      // Finished the day before (23:00 local on the 21st): not this day's.
      { id: '3', title: 'Old step', status: 'done', weight: 1, doneAt: Date.UTC(2026, 10, 21, 20, 0) },
      { id: '4', title: 'Later', status: 'pending', weight: 1 },
    ],
  },
  forecast: { ok: false, reason: 'no-data' },
  at: NOW,
};

const input = (over: Partial<DayReportInput> = {}): DayReportInput => ({
  lang: 'en',
  expert: false,
  now: NOW,
  tzOffsetMinutes: OFF,
  day: '2026-11-22',
  from: FROM,
  to: TO,
  sessions: [
    session({ id: 's1', projectId: 'p1', startedAt: Date.UTC(2026, 10, 22, 6, 30), activeMs: 7_500_000, turns: 12 }),
    // Begun the day before, at 22:45 local.
    session({ id: 's0', projectId: 'p2', startedAt: Date.UTC(2026, 10, 21, 19, 45), activeMs: 45_000, turns: 1 }),
    session({ id: 's2', projectId: 'p1', startedAt: Date.UTC(2026, 10, 22, 12, 0), activeMs: 600_000, turns: 3 }),
  ],
  projects: [
    {
      id: 'p1',
      name: 'shop',
      root: '/Users/demo/shop',
      plan,
      // Categories C T G B Y S I D: before the day, early in it, and its last point.
      scores: [
        { at: Date.UTC(2026, 10, 20, 10, 0), scores: [50, 40, 70, 60, 55, 30, 20, null] },
        { at: Date.UTC(2026, 10, 22, 8, 0), scores: [50, 45, 70, 60, 55, 30, 20, null] },
        { at: Date.UTC(2026, 10, 22, 15, 0), scores: [50, 60, 70, 60, 55, 30, 25, 10] },
      ],
    },
    { id: 'p2', name: 'blog' },
  ],
  usage: [
    // s1: 1000 + 500 + 200 = 1700 and 300 + 100 = 400 tokens (cache reads not counted); $1.25 + $0.50.
    {
      sessionId: 's1',
      projectId: 'p1',
      inputTokens: 1000,
      outputTokens: 500,
      cacheReadTokens: 9000,
      cacheCreationTokens: 200,
      costUsd: 1.25,
    },
    {
      sessionId: 's1',
      projectId: 'p1',
      inputTokens: 300,
      outputTokens: 100,
      cacheReadTokens: 0,
      cacheCreationTokens: 0,
      costUsd: 0.5,
    },
    // s2: 2000 + 1000 + 500 = 3500 tokens of a model without a known price.
    {
      sessionId: 's2',
      projectId: 'p1',
      inputTokens: 2000,
      outputTokens: 1000,
      cacheReadTokens: 0,
      cacheCreationTokens: 500,
    },
    {
      sessionId: 's0',
      projectId: 'p2',
      inputTokens: 100,
      outputTokens: 50,
      cacheReadTokens: 0,
      cacheCreationTokens: 0,
      costUsd: 0.1,
    },
  ],
  ...over,
});

describe('[ALT-ANLATICI] the day report reads as written by hand', () => {
  it('sessions, usage by project, steps finished and the scorecard change, in the simple voice', () => {
    const md = renderReport(dayReport(input()), 'md');
    expect(md.fileName).toBe(`${brand.cli}-day-2026-11-22.md`);
    expect(md.text).toBe(
      `${[
        '# Day report · 2026-11-22',
        `Made by ${brand.name}: 2026-11-22 21:00. No model was used. Times are local (UTC+03:00). Commands and file paths are left out.`,
        '## Sessions',
        [
          '| Started | Project | Active work | Turns | Tokens | Estimated cost |',
          '| --- | --- | ---: | ---: | ---: | ---: |',
          '| 2026-11-21 22:45 | blog | 45 s | 1 | 150 | $0.10 |',
          '| 09:30 | shop | 2 h 5 min | 12 | 2,100 | $1.75 |',
          '| 15:00 | shop | 10 min | 3 | 3,500 | Price unknown |',
        ].join('\n'),
        'Tokens and cost cover this day only. Costs are estimates at list price.',
        '## Usage by project',
        [
          '| Project | Sessions | Tokens | Estimated cost |',
          '| --- | ---: | ---: | ---: |',
          '| shop | 2 | 5,600 | Price unknown |',
          '| blog | 1 | 150 | $0.10 |',
          '| Total | 3 | 5,750 | Price unknown |',
        ].join('\n'),
        '## Plan steps finished',
        '- shop: Fix … (10:00)\n- shop: Add the cart (12:15)',
        '## Scorecard change',
        '- shop · Tests: 40 → 60\n- shop · Traceability: 20 → 25\n- shop · Deployment: does not apply → 10',
      ].join('\n\n')}\n`,
    );
  });

  it('the expert voice adds the session ids and keeps the code in a step title', () => {
    const md = renderReport(dayReport(input({ expert: true })), 'md').text;
    expect(md).toContain('| Started | Project | Active work | Turns | Tokens | Estimated cost | Session id |');
    expect(md).toContain('| 09:30 | shop | 2 h 5 min | 12 | 2,100 | $1.75 | s1 |');
    expect(md).toContain('- shop: Fix \\`src/pay.ts\\` (10:00)');
    expect(md).toContain('Expert detail is on: commands and file paths are shown.');
  });

  it('two agents that day: the usage by agent, each its own row and the total over them (docs/16 §6)', () => {
    // The engine gives the names (the core writes none); two made-up ones stand in for them here.
    const NAME: Record<string, string> = { 'claude-code': 'Agent One', codex: 'Agent Two' };
    const base = input();
    // s1 and s0 are Claude Code's, s2 is Codex's.
    const usage = base.usage.map((r) => ({
      ...r,
      agent: r.sessionId === 's2' ? ('codex' as const) : ('claude-code' as const),
    }));
    const md = renderReport(dayReport({ ...base, usage, agentName: (a) => NAME[a] ?? a }), 'md').text;
    // Claude Code: 2100 + 150 = 2250 tokens, $1.75 + $0.10 = $1.85; Codex: 3500 tokens at an unknown price.
    expect(md).toContain(
      [
        '## Usage by agent',
        [
          '| Agent | Sessions | Tokens | Estimated cost |',
          '| --- | ---: | ---: | ---: |',
          '| Agent One | 2 | 2,250 | $1.85 |',
          '| Agent Two | 1 | 3,500 | Price unknown |',
          '| Total | 3 | 5,750 | Price unknown |',
        ].join('\n'),
        '## Plan steps finished',
      ].join('\n\n'),
    );
    const tr = renderReport(dayReport({ ...base, lang: 'tr', usage, agentName: (a) => NAME[a] ?? a }), 'md').text;
    expect(tr).toContain('## Ajanlara göre kullanım');
    expect(tr).toContain('| Ajan | Oturum | Belirteç | Tahmini maliyet |');
  });

  it('one agent that day, or rows that name none: no usage by agent', () => {
    const base = input();
    const one = base.usage.map((r) => ({ ...r, agent: 'codex' as const }));
    expect(renderReport(dayReport({ ...base, usage: one }), 'md').text).not.toContain('Usage by agent');
    expect(renderReport(dayReport(base), 'md').text).not.toContain('Usage by agent');
  });

  it('a day with nothing in it says so in every section', () => {
    const md = renderReport(dayReport(input({ sessions: [], projects: [], usage: [] })), 'md').text;
    expect(md).toBe(
      `${[
        '# Day report · 2026-11-22',
        `Made by ${brand.name}: 2026-11-22 21:00. No model was used. Times are local (UTC+03:00). Commands and file paths are left out.`,
        '## Sessions',
        'No session was recorded on this day.',
        '## Usage by project',
        'No usage was recorded on this day.',
        '## Plan steps finished',
        'No plan step was finished on this day.',
        '## Scorecard change',
        'The scorecard did not change on this day.',
      ].join('\n\n')}\n`,
    );
  });
});
