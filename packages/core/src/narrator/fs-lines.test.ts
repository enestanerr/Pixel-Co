// group: BRM-ANLATICI
// What a connected tool's project watcher saw change reaches the feed (docs/16 §5, decision 0032 annex 6):
// files changed one after another are one line counted by file, the expert voice names them, and the
// line counts as a change. Every expected sentence is written by hand from the catalogs.
import { describe, expect, it } from 'vitest';
import type { SeyirEvent } from '../events/schema.ts';
import { buildFeed, isChangeLine } from './feed.ts';

const T0 = 1_795_176_000_000;
let seq = 0;

function ev(fields: Record<string, unknown>): SeyirEvent {
  seq += 1;
  return {
    id: `F${String(seq).padStart(25, '0')}`,
    ts: T0 + seq,
    sessionId: 'tool-1',
    agent: 'unknown',
    channel: 'fs',
    ...fields,
  } as unknown as SeyirEvent;
}
const changed = (path: string, change = 'modify') => ev({ kind: 'file.changed', path, change });

const texts = (events: SeyirEvent[], lang: 'tr' | 'en', voice: 'simple' | 'expert' = 'simple') =>
  buildFeed(events, { lang, voice })
    .flatMap((t) => t.lines)
    .map((l) => [l.text, l.tone]);

describe('[BRM-ANLATICI] watched file changes in the feed', () => {
  it('three changed files in a row are one line counted by file', () => {
    const events = [changed('src/a.ts'), changed('src/b.ts', 'add'), changed('src/c.ts', 'delete')];
    expect(texts(events, 'tr')).toEqual([['Proje dosyaları değişiyor (3 dosya)', 'work']]);
    expect(texts(events, 'en')).toEqual([['Project files are changing (3 files)', 'work']]);
    expect(texts(events, 'tr', 'expert')).toEqual([
      ['Proje dosyaları değişiyor (3 dosya) · src/a.ts, src/b.ts, src/c.ts', 'work'],
    ]);
  });

  it('a file that changes again is counted once as a file and again as a time', () => {
    const events = [changed('src/a.ts'), changed('src/a.ts'), changed('src/b.ts')];
    expect(texts(events, 'tr')).toEqual([['Proje dosyaları değişiyor (2 dosya, 3 kez)', 'work']]);
  });

  it('another line in between starts a new line; one file is told without a count', () => {
    const events = [
      changed('src/a.ts'),
      ev({ kind: 'session.ended', reason: 'idle', channel: 'mcp' }),
      changed('src/b.ts'),
    ];
    expect(texts(events, 'tr')).toEqual([
      ['Proje dosyaları değişiyor', 'work'],
      ['Oturum kapandı', 'info'],
      ['Proje dosyaları değişiyor', 'work'],
    ]);
    expect(texts(events, 'en', 'expert')[2]).toEqual(['Project files are changing · src/b.ts', 'work']);
  });

  it('counts as a change for the "changes only" filter; a session line does not', () => {
    expect(isChangeLine({ key: 'narrator.fs.changed', tone: 'work' })).toBe(true);
    expect(isChangeLine({ key: 'narrator.session.ended', tone: 'info' })).toBe(false);
  });
});
