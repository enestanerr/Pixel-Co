// group: ALT-ANLATICI
// Recorded sessions narrated end to end (docs/19 §4, §6): each flow under fixtures/replays is
// played in memory through the intake routes, mappers, pipeline and tracker, and its feed and
// summary are compared with the narration written by hand in fixtures/replays/expected/ (from
// the flow, the docs and the catalogs; never copied from this output). The gate prints how many
// lines matched.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { type Lang, parseReplay } from '@seyir/core';
import { afterAll, describe, expect, it } from 'vitest';
import { playOffline } from '../src/replay/offline.ts';

const ROOT = fileURLToPath(new URL('../../../fixtures/replays/', import.meta.url));
const FLOWS = ['ozellik-ekleme', 'hata-duzeltme', 'alt-ajan-izin'] as const;
const LANGS: readonly Lang[] = ['tr', 'en'];

interface Narration {
  feed: Array<{ prompt: string | null; lines: string[] }>;
  summary: { header: string; lines: string[]; attention: string | null };
}

/** Every text of a narration in order, for counting matched lines. */
const flat = (n: Narration) => [
  ...n.feed.flatMap((t) => [`prompt: ${t.prompt}`, ...t.lines]),
  n.summary.header,
  ...n.summary.lines,
  `attention: ${n.summary.attention}`,
];

const tally = { flows: 0, lines: 0, matched: 0 };

afterAll(() => {
  const metrics = process.env.GATE_METRICS_FILE;
  if (metrics) fs.appendFileSync(metrics, `${JSON.stringify({ group: 'ALT-ANLATICI', ...tally })}\n`);
});

describe('[ALT-ANLATICI] recorded sessions read as written by hand', () => {
  for (const flow of FLOWS) {
    for (const lang of LANGS) {
      it(`${flow} (${lang})`, async () => {
        const parsed = parseReplay(fs.readFileSync(path.join(ROOT, `${flow}.jsonl`), 'utf8'));
        expect(parsed.invalid).toEqual([]);
        const run = await playOffline(parsed.lines);
        expect([run.failed, run.skipped]).toEqual([0, 0]);
        const sessions = run.sessions(lang);
        expect(sessions).toHaveLength(1);
        const s = sessions[0];
        if (!s) return;
        const actual: Narration = {
          feed: s.turns.map((t) => ({ prompt: t.prompt ?? null, lines: t.lines.map((l) => l.text) })),
          summary: { header: s.report.header, lines: s.report.lines, attention: s.report.attention ?? null },
        };
        const expected = JSON.parse(
          fs.readFileSync(path.join(ROOT, 'expected', `${flow}.${lang}.json`), 'utf8'),
        ) as Narration;
        const want = flat(expected);
        const got = flat(actual);
        tally.flows += 1;
        tally.lines += want.length;
        tally.matched += want.filter((w, i) => got[i] === w).length;
        expect(actual).toEqual(expected);
      });
    }
  }
});
