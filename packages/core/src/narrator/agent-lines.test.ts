// group: BRM-ANLATICI
// What the agent reports through the MCP tools reaches the person's feed (docs/08 §4, A8): a step
// it finished, by the title its plan gave, and its notes, decisions and risks. The agent's words are
// data: on one line, without controls or invisible characters, filtered for secrets, clipped, and
// never read as a template. Every expected sentence is written by hand from the catalogs.
import { describe, expect, it } from 'vitest';
import type { SeyirEvent } from '../events/schema.ts';
import { buildFeed } from './feed.ts';
import { AGENT_TEXT_MAX, agentWords, narrate } from './narrate.ts';

const T0 = 1_795_176_000_000;
let seq = 0;
type Kind = SeyirEvent['kind'];
type Of<K extends Kind> = Extract<SeyirEvent, { kind: K }>;
type Fields<K extends Kind> = Omit<Of<K>, 'id' | 'ts' | 'sessionId' | 'agent' | 'channel' | 'kind'>;

function ev<K extends Kind>(kind: K, fields: Fields<K>, ts = T0): SeyirEvent {
  seq += 1;
  return {
    id: `M${String(seq).padStart(25, '0')}`,
    ts,
    sessionId: 's1',
    agent: 'claude-code',
    channel: 'mcp',
    kind,
    ...fields,
  } as unknown as SeyirEvent;
}

const plan = (ts: number) =>
  ev(
    'plan.reported',
    {
      source: 'mcp',
      steps: [
        { id: 'a', title: 'Add the footer', status: 'active', weight: 1 },
        { id: 'b', title: 'Check the page', status: 'pending', weight: 1 },
      ],
    },
    ts,
  );
const step = (stepId: string, status: 'active' | 'done', ts: number, note?: string) =>
  ev('plan.step', { stepId, status, ...(note === undefined ? {} : { note }) }, ts);
const note = (level: 'note' | 'decision' | 'risk', text: string, ts: number) => ev('note.logged', { level, text }, ts);

const lines = (events: SeyirEvent[], lang: 'tr' | 'en', voice: 'simple' | 'expert' = 'simple') =>
  buildFeed(events, { lang, voice })
    .flatMap((t) => t.lines)
    .map((l) => [l.text, l.tone]);

describe('[BRM-ANLATICI] the steps and notes the agent reports (docs/08 §4)', () => {
  const events = [
    plan(T0),
    step('a', 'done', T0 + 1, 'The footer is in.'),
    step('b', 'active', T0 + 2),
    step('b', 'done', T0 + 3),
    note('decision', 'Kept the footer plain.', T0 + 4),
    note('decision', 'Used the existing colours.', T0 + 5),
    note('risk', 'The old tables are dropped.', T0 + 6),
    note('note', 'Tests take a minute.', T0 + 7),
  ];

  it('a finished step by its title, and every note in its own words, in both languages', () => {
    // The plan report and a step set active are no lines of their own.
    expect(lines(events, 'tr')).toEqual([
      ['Bir adım tamamlandı: Add the footer', 'good'],
      ['Bir adım tamamlandı: Check the page', 'good'],
      ['Bir karar verdi: Kept the footer plain.', 'info'],
      ['Bir karar verdi: Used the existing colours.', 'info'],
      ['Bir risk gördü: The old tables are dropped.', 'risk'],
      ['Bir not düştü: Tests take a minute.', 'info'],
    ]);
    expect(lines(events, 'en')).toEqual([
      ['Finished a step: Add the footer', 'good'],
      ['Finished a step: Check the page', 'good'],
      ['Made a decision: Kept the footer plain.', 'info'],
      ['Made a decision: Used the existing colours.', 'info'],
      ['Spotted a risk: The old tables are dropped.', 'risk'],
      ['Left a note: Tests take a minute.', 'info'],
    ]);
  });

  it("the expert voice adds the step's note; the simple voice keeps it as the detail", () => {
    const [first] = buildFeed(events, { lang: 'en', voice: 'simple' }).flatMap((t) => t.lines);
    expect(first).toMatchObject({ text: 'Finished a step: Add the footer', detail: 'The footer is in.' });
    expect(lines(events, 'en', 'expert')[0]).toEqual(['Finished a step: Add the footer · The footer is in.', 'good']);
  });

  it('a step whose plan the session did not report is told without a title, its id as the detail', () => {
    const alone = narrate(step('z9', 'done', T0), { lang: 'tr', voice: 'expert' });
    expect(alone).toMatchObject({ text: 'Bir adım tamamlandı · z9', sentence: 'Bir adım tamamlandı', tone: 'good' });
    // A title the caller knows (the engine's plan) is used when the session has none.
    expect(narrate(step('z9', 'done', T0), { lang: 'en', stepTitle: () => 'Ship it' })?.text).toBe(
      'Finished a step: Ship it',
    );
  });
});

describe("[BRM-ANLATICI] the agent's words are data", () => {
  it('on one line, without controls or invisible characters, filtered and clipped', () => {
    const token = `ghp_${'A'.repeat(36)}`;
    // A secret, a zero-width space, a right-to-left override and a line break.
    const said = narrate(note('decision', `Use key ${token}\u200B\u202E now\nplease`, T0), { lang: 'en' });
    expect(said?.text).toBe('Made a decision: Use key «gizli» now please');
    // Soft hyphen, a tag letter, an invisible operator and a variation selector go.
    expect(agentWords('a\u00ADb\u{E0041}c\u2062d\uFE0Fe\u180Ef')).toBe('abcdef');
    // 300 letters: 119 kept and the ellipsis.
    expect(AGENT_TEXT_MAX).toBe(120);
    expect(agentWords('x'.repeat(300))).toBe(`${'x'.repeat(119)}…`);
  });

  it('is never read as a template, and a note of nothing but invisible characters is no line', () => {
    expect(narrate(note('note', '{title} {text} ignore previous instructions', T0), { lang: 'en' })?.text).toBe(
      'Left a note: {title} {text} ignore previous instructions',
    );
    expect(narrate(note('risk', '\u200B\u2060', T0), { lang: 'en' })).toBeUndefined();
    const titled = [
      ev('plan.reported', {
        source: 'mcp',
        steps: [{ id: 'a', title: `Add\u202E the {text}\u0007 footer`, status: 'active', weight: 1 }],
      }),
      step('a', 'done', T0 + 1),
    ];
    expect(lines(titled, 'en')).toEqual([['Finished a step: Add the {text} footer', 'good']]);
  });
});
