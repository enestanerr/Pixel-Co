// group: BRM-ANLATICI
// The narrator asks the map first (docs/08 §2, docs/10 §3): a file's layer refines the role its
// path gives code, and a path that already names what the file is keeps that role. Without a
// layer the path pattern answers as before. Every expected sentence is copied from the catalogs
// (i18n/narrator.ts) by hand.
import { describe, expect, it } from 'vitest';
import type { SeyirEvent } from '../events/schema.ts';
import type { LayerId } from '../map-model/model.ts';
import { reduceSession } from '../session/reduce.ts';
import { narrate } from './narrate.ts';
import { type FileRole, fileRole, roleOf } from './roles.ts';
import { summarizeSession } from './summary.ts';

const T0 = 1_795_176_000_000;
let seq = 0;

function ev(kind: SeyirEvent['kind'], fields: Record<string, unknown>, ts = T0): SeyirEvent {
  seq += 1;
  return {
    id: `E${String(seq).padStart(25, '0')}`,
    ts,
    sessionId: 'session-1',
    agent: 'claude-code',
    channel: 'hook',
    kind,
    ...fields,
  } as SeyirEvent;
}

const edit = (path: string, id: string) =>
  ev('tool.started', { toolUseId: id, tool: 'Edit', category: 'edit', target: path, paths: [path] });
const read = (path: string, id: string) =>
  ev('tool.started', { toolUseId: id, tool: 'Read', category: 'read', target: path, paths: [path] });

const SHOP = '/Users/demo/shop';
/** The layers a map of the shop gives; any other path is not on it. */
const LAYERS: Record<string, LayerId> = {
  [`${SHOP}/src/server.js`]: 'api',
  [`${SHOP}/src/lib/format.ts`]: 'frontend',
  [`${SHOP}/src/routes/users.ts`]: 'service',
  [`${SHOP}/.env`]: 'api',
};
const layerOf = (p: string): LayerId | undefined => LAYERS[p];

describe('[BRM-ANLATICI] the role of a file: the map layer first, the path pattern otherwise', () => {
  // path, layer, role without the layer, role with it
  const cases: Array<[string, LayerId, FileRole, FileRole]> = [
    // A file the map puts on the server side is told so although its path names no server folder.
    ['src/server.js', 'api', 'code', 'api'],
    // The map knows what the code imports: an `api/` folder of the interface is the interface.
    ['src/api/client.ts', 'frontend', 'api', 'component'],
    ['src/lib/format.ts', 'frontend', 'code', 'component'],
    // A screen of the interface stays a screen.
    ['src/pages/Home.tsx', 'frontend', 'page', 'page'],
    ['src/helpers/fixtures.ts', 'test', 'code', 'test'],
    ['src/build-notes.ts', 'docs', 'code', 'doc'],
    ['src/settings.js', 'config', 'code', 'config'],
    // Layers no sentence speaks of leave the pattern to answer.
    ['src/routes/users.ts', 'service', 'api', 'api'],
    ['src/db/pool.ts', 'data', 'code', 'code'],
    ['src/llm/summarize.py', 'ai', 'code', 'code'],
    ['src/clients/stripe.ts', 'external', 'code', 'code'],
    ['scripts/release.ts', 'tooling', 'code', 'code'],
    // A path that already names what the file is keeps it, whatever the layer.
    ['.env', 'api', 'env', 'env'],
    ['tests/server.test.js', 'api', 'test', 'test'],
    ['docs/guide.md', 'api', 'doc', 'doc'],
    ['migrations/0004_refunds.sql', 'api', 'migration', 'migration'],
    ['package.json', 'api', 'deps', 'deps'],
    ['src/styles/main.css', 'frontend', 'style', 'style'],
    ['prompts/system.txt', 'ai', 'prompt', 'prompt'],
    ['vite.config.ts', 'frontend', 'config', 'config'],
  ];
  it.each(cases)('%s in the %s layer: %s by its path, %s by the map', (p, layer, byPath, byMap) => {
    expect(fileRole(p)).toBe(byPath);
    expect(roleOf(p)).toBe(byPath);
    expect(roleOf(p, layer)).toBe(byMap);
  });
});

describe('[BRM-ANLATICI] the sentence follows the map once there is one', () => {
  it('an edit of a server-side file is told as server side only when the map says so', () => {
    const e = edit(`${SHOP}/src/server.js`, 't1');
    expect(narrate(e, { lang: 'en' })?.text).toBe('Writing code');
    expect(narrate(e, { lang: 'en', layerOf })?.text).toBe('Changing code on the server side');
    expect(narrate(e, { lang: 'tr', layerOf })?.text).toBe('Sunucu tarafındaki bir işlevi düzenliyor');
    // A path the map does not hold keeps the pattern.
    expect(narrate(edit(`${SHOP}/src/other.js`, 't2'), { lang: 'en', layerOf })?.text).toBe('Writing code');
  });

  it('a read is told by the same role; a secrets file stays a risk on any layer', () => {
    expect(narrate(read(`${SHOP}/src/lib/format.ts`, 'r1'), { lang: 'en', layerOf })?.text).toBe('Reading the code');
    const env = narrate(edit(`${SHOP}/.env`, 'w1'), { lang: 'en', layerOf });
    expect([env?.text, env?.tone]).toEqual(['Changing the secrets file', 'risk']);
  });

  it('the summary counts the changed files by the role the map gives', () => {
    const events = [
      ev('session.started', { source: 'startup', cwd: SHOP }),
      edit(`${SHOP}/src/server.js`, 'a'),
      edit(`${SHOP}/src/lib/format.ts`, 'b'),
      edit(`${SHOP}/src/routes/users.ts`, 'c'),
    ];
    const s = reduceSession(events, T0);
    // By path: server.js and format.ts are other code, users.ts is server side.
    expect(summarizeSession(events, s, { lang: 'en' }).lines[0]).toBe(
      '3 files changed (server side: 1, other code: 2)',
    );
    // By the map: server.js is server side, format.ts a piece of the interface, users.ts keeps its pattern.
    expect(summarizeSession(events, s, { lang: 'en', layerOf }).lines[0]).toBe(
      '3 files changed (server side: 2, interface pieces: 1)',
    );
  });
});
