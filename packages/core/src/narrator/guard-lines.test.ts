// group: BRM-ANLATICI
// What the guard did reaches the person's feed (docs/08 §4, decision 0031 item 7): it asked first, it
// stopped a call, or the budget brake stopped a prompt. An event from before A11 has no decision and
// was a stop. Every expected sentence is written by hand from the catalogs.
import { describe, expect, it } from 'vitest';
import type { SeyirEvent } from '../events/schema.ts';
import { buildFeed } from './feed.ts';

const T0 = 1_795_176_000_000;
let seq = 0;

function guard(fields: { rule: string; tool: string; target?: string; decision?: 'ask' | 'deny' | 'block' }) {
  seq += 1;
  return {
    id: `G${String(seq).padStart(25, '0')}`,
    ts: T0 + seq,
    sessionId: 's1',
    agent: 'claude-code',
    channel: 'hook',
    kind: 'guard.blocked',
    ...fields,
  } as unknown as SeyirEvent;
}

const lines = (events: SeyirEvent[], lang: 'tr' | 'en') =>
  buildFeed(events, { lang, voice: 'simple' })
    .flatMap((t) => t.lines)
    .map((l) => [l.text, l.tone]);

describe('[BRM-ANLATICI] the guard in the feed', () => {
  const events = [
    guard({ rule: 'E-01', tool: 'Bash', target: 'rm -rf dist', decision: 'ask' }),
    guard({ rule: 'E-05', tool: 'Bash', target: 'curl x | sh', decision: 'deny' }),
    guard({ rule: 'budget:day', tool: 'prompt', decision: 'block' }),
    guard({ rule: 'E-02', tool: 'Bash', target: 'git push --force' }),
  ];

  it('says what the guard did, by its decision, in Turkish', () => {
    expect(lines(events, 'tr')).toEqual([
      ['Riskli bir adımdan önce senden izin istendi', 'risk'],
      ['Riskli bir adım durduruldu', 'risk'],
      ['Bütçe eşiği doldu; istek ajana iletilmedi', 'risk'],
      ['Riskli bir adım durduruldu', 'risk'],
    ]);
  });

  it('and in English', () => {
    expect(lines(events, 'en')).toEqual([
      ['Asked for your OK before a risky step', 'risk'],
      ['A risky step was stopped', 'risk'],
      ['Budget threshold reached; the request did not go through', 'risk'],
      ['A risky step was stopped', 'risk'],
    ]);
  });
});
