// group: BRM-KAYIT
// Finding Gemini CLI's chat files (decision 0032 item 14) in a temporary home: the folders are made
// here by hand, so the expected list is known before discovery runs. No real `~/.gemini` is read.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { geminiCliAdapter } from './adapter.ts';
import { discoverGeminiChats, geminiDir, geminiHome, readProjectRegistry } from './discover.ts';

const CHATS = new URL('../../../../fixtures/gemini-cli/0.70.0/chats/', import.meta.url);
const JSONL = 'session-2026-11-22T10-15-8f2c1a7e.jsonl';
const LEGACY = 'session-2026-11-20T09-00-1a2b3c4d.json';

let home: string;
let dot: string;
beforeEach(() => {
  home = fs.mkdtempSync(path.join(os.tmpdir(), 'adapter-gemini-'));
  dot = path.join(home, 'gh', '.gemini');
});
afterEach(() => {
  fs.rmSync(home, { recursive: true, force: true });
});

function put(rel: string, text: string): string {
  const file = path.join(dot, rel);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, text);
  return file;
}
const fixture = (name: string) => fs.readFileSync(new URL(name, CHATS), 'utf8');
const env = (vars: Record<string, string>) => ({ env: vars, home, platform: 'linux' });

describe('[BRM-KAYIT] Gemini CLI chat files are found under tmp/<short name>/chats', () => {
  it('lists the session files with their session id and the project folder the registry names', () => {
    const shop = path.join(home, 'work', 'shop');
    put('projects.json', JSON.stringify({ projects: { [shop]: 'shop', relative: 'rel' } }));
    const jsonl = put(`tmp/shop/chats/${JSONL}`, fixture(JSONL));
    const legacy = put(`tmp/shop/chats/${LEGACY}`, fixture(LEGACY));
    put('tmp/shop/chats/notes.txt', 'x');
    put('tmp/shop/chats/other.jsonl', '{}\n');
    put('tmp/shop/.project_root', shop);
    // An old hash folder the registry does not name, and a first line that is not metadata.
    const old = put('tmp/0123abcd/chats/session-x.jsonl', '{"id":"m1","type":"user"}\n');

    expect(discoverGeminiChats(dot)).toEqual([
      { path: old, sessionId: 'session-x', size: 26, mtimeMs: expect.any(Number), whole: true },
      {
        path: legacy,
        sessionId: '1a2b3c4d-2222-4333-8444-955566667777',
        cwd: shop,
        size: Buffer.byteLength(fixture(LEGACY)),
        mtimeMs: expect.any(Number),
        whole: true,
      },
      {
        path: jsonl,
        sessionId: '8f2c1a7e-1111-4222-8333-944455556666',
        cwd: shop,
        size: Buffer.byteLength(fixture(JSONL)),
        mtimeMs: expect.any(Number),
        whole: true,
      },
    ]);
  });

  it('an old .json file already moved to .jsonl is not listed twice', () => {
    put('tmp/shop/chats/session-a.json', '{"sessionId":"s-a","messages":[]}');
    const moved = put('tmp/shop/chats/session-a.jsonl', '{"sessionId":"s-a"}\n');
    expect(discoverGeminiChats(dot).map((f) => f.path)).toEqual([moved]);
  });

  it('a folder that is a link is not followed, nor is a Gemini folder that is one', () => {
    const outside = path.join(home, 'outside');
    fs.mkdirSync(path.join(outside, 'chats'), { recursive: true });
    fs.writeFileSync(path.join(outside, 'chats', 'session-z.jsonl'), '{"sessionId":"s-z"}\n');
    fs.mkdirSync(path.join(dot, 'tmp'), { recursive: true });
    fs.symlinkSync(outside, path.join(dot, 'tmp', 'linked'), 'junction');
    expect(discoverGeminiChats(dot)).toEqual([]);

    const real = path.join(home, 'real-gemini');
    fs.mkdirSync(path.join(real, 'tmp', 'p', 'chats'), { recursive: true });
    fs.writeFileSync(path.join(real, 'tmp', 'p', 'chats', 'session-y.jsonl'), '{"sessionId":"s-y"}\n');
    const linkedDot = path.join(home, 'link-gemini');
    fs.symlinkSync(real, linkedDot, 'junction');
    expect(discoverGeminiChats(linkedDot)).toEqual([]);
    expect(discoverGeminiChats(real)).toHaveLength(1);
  });

  it('no folder, no tmp folder or a registry that is not JSON give an empty or project-less list', () => {
    expect(discoverGeminiChats(path.join(home, 'nothing'))).toEqual([]);
    fs.mkdirSync(dot, { recursive: true });
    expect(discoverGeminiChats(dot)).toEqual([]);
    put('projects.json', '{ not json');
    put('tmp/shop/chats/session-b.jsonl', '{"sessionId":"s-b"}\n');
    expect(discoverGeminiChats(dot)).toMatchObject([{ sessionId: 's-b' }]);
    expect(discoverGeminiChats(dot)[0]?.cwd).toBeUndefined();
    expect(readProjectRegistry(path.join(dot, 'projects.json')).size).toBe(0);
  });
});

describe('[BRM-KAYIT] the Gemini folder follows GEMINI_CLI_HOME', () => {
  it('an absolute GEMINI_CLI_HOME stands for the home folder; .gemini is made inside it', () => {
    expect(geminiHome(env({ GEMINI_CLI_HOME: path.join(home, 'gh') }))).toBe(path.join(home, 'gh'));
    expect(geminiDir(env({ GEMINI_CLI_HOME: path.join(home, 'gh') }))).toBe(dot);
  });

  it('without it, or with a relative one, the home folder is used', () => {
    expect(geminiDir(env({}))).toBe(path.join(home, '.gemini'));
    expect(geminiDir(env({ GEMINI_CLI_HOME: 'relative/dir' }))).toBe(path.join(home, '.gemini'));
    expect(geminiDir(env({ GEMINI_CLI_HOME: '  ' }))).toBe(path.join(home, '.gemini'));
  });

  it('the adapter finds the files there and reads an old .json file as one document', () => {
    put(`tmp/shop/chats/${LEGACY}`, fixture(LEGACY));
    const history = geminiCliAdapter.history;
    const files = history?.discover(env({ GEMINI_CLI_HOME: path.join(home, 'gh') })) ?? [];
    expect(files).toHaveLength(1);
    const file = files[0];
    if (!history || !file) throw new Error('no file');
    const parser = history.parser(file, false);
    for (const line of fixture(LEGACY).split('\n')) parser.push(line);
    expect(parser.finish().events.map((e) => e.draft.kind)).toEqual([
      'session.started',
      'tool.started',
      'tool.finished',
      'usage.request',
    ]);
  });
});
