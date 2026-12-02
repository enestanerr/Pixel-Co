// group: BRM-KAYIT
// Codex session discovery and the live path check (decision 0032 items 1, 13). Discovery runs in a
// temporary CODEX_HOME; the expected file lists are written by hand.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import zlib from 'node:zlib';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { AdapterEnv } from '../adapter.ts';
import {
  codexHome,
  codexLiveAllowed,
  codexRolloutName,
  codexTranscriptPath,
  discoverCodexRollouts,
} from './discover.ts';
import { CodexRolloutParser } from './rollout.ts';

const ID = '019ab3c4-0000-7000-8000-000000000001';
const ID2 = '019ab3c4-0000-7000-8000-000000000002';
const FIXTURE = new URL(
  `../../../../fixtures/codex/0.171.0/home/sessions/2026/11/22/rollout-2026-11-22T10-15-03-${ID}.jsonl`,
  import.meta.url,
);

let tmp: string;
beforeEach(() => {
  tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'adapter-codex-'));
});
afterEach(() => {
  fs.rmSync(tmp, { recursive: true, force: true });
});

const put = (rel: string, data: string | Buffer = '{}\n') => {
  const p = path.join(tmp, rel);
  fs.mkdirSync(path.dirname(p), { recursive: true });
  fs.writeFileSync(p, data);
  return p;
};
/** A folder link: a junction on Windows (no rights needed), a symbolic link elsewhere. */
const link = (target: string, at: string) => {
  fs.mkdirSync(path.dirname(path.join(tmp, at)), { recursive: true });
  fs.symlinkSync(path.join(tmp, target), path.join(tmp, at), process.platform === 'win32' ? 'junction' : 'dir');
};
const env = (vars: Record<string, string>, home = tmp, platform = 'linux'): AdapterEnv => ({
  env: vars,
  home,
  platform,
});

describe('[BRM-KAYIT] Codex home and rollout names', () => {
  it('CODEX_HOME wins; without it, or blank, the folder is ~/.codex', () => {
    expect(codexHome(env({ CODEX_HOME: path.join(tmp, 'c') }))).toBe(path.join(tmp, 'c'));
    expect(codexHome(env({}))).toBe(path.join(tmp, '.codex'));
    expect(codexHome(env({ CODEX_HOME: '  ' }))).toBe(path.join(tmp, '.codex'));
  });

  it('a rollout name gives its thread id; a reverted thread’s name too; any other name nothing', () => {
    expect(codexRolloutName(`rollout-2026-11-22T10-15-03-${ID}.jsonl`)).toEqual({ sessionId: ID, zstd: false });
    expect(codexRolloutName(`rollout-2026-11-22T10-15-03-${ID}.jsonl.zst`)).toEqual({ sessionId: ID, zstd: true });
    expect(codexRolloutName(`rollout-2026-11-22T10-15-03-${ID}_r-2.jsonl`)).toEqual({ sessionId: ID, zstd: false });
    for (const name of [
      `rollout-2026-11-22-${ID}.jsonl`,
      `rollout-2026-11-22T10-15-03-${ID}.json`,
      `rollout-2026-11-22T10-15-03-${ID}.jsonl.gz`,
      `session-2026-11-22T10-15-03-${ID}.jsonl`,
      'rollout-2026-11-22T10-15-03-a b.jsonl',
      'history.jsonl',
    ]) {
      expect(codexRolloutName(name)).toBeUndefined();
    }
  });
});

describe('[BRM-KAYIT] Codex rollout discovery', () => {
  it('finds day folders, compressed files and the archive, and nothing else', () => {
    const day = put(`c/sessions/2026/11/22/rollout-2026-11-22T10-15-03-${ID}.jsonl`);
    const zst = put(
      `c/sessions/2026/11/15/rollout-2026-11-15T08-00-00-${ID2}.jsonl.zst`,
      zlib.zstdCompressSync('{}\n'),
    );
    const archived = put(`c/archived_sessions/rollout-2026-10-01T09-00-00-${ID2}.jsonl`);
    const deep = put(`c/archived_sessions/a/b/c/d/rollout-2026-10-02T09-00-00-${ID2}.jsonl`);
    put(`c/archived_sessions/a/b/c/d/e/rollout-2026-10-03T09-00-00-${ID2}.jsonl`);
    put('c/sessions/2026/11/22/notes.txt');
    put('c/sessions/2026/11/22/rollout-bad.jsonl');
    put('c/history.jsonl');
    put(`c/elsewhere/rollout-2026-11-22T10-15-03-${ID}.jsonl`);
    const found = discoverCodexRollouts(path.join(tmp, 'c'));
    expect(found.map((f) => f.path)).toEqual([deep, archived, zst, day].sort());
    expect(found.find((f) => f.path === zst)).toMatchObject({ sessionId: ID2, compression: 'zstd' });
    expect(found.find((f) => f.path === day)).toMatchObject({ sessionId: ID, size: 3 });
    expect(found.find((f) => f.path === day)).not.toHaveProperty('compression');
  });

  it('does not follow a folder that is a link, nor a session root that is one', () => {
    put(`outside/rollout-2026-11-23T10-00-00-${ID2}.jsonl`);
    put(`c/sessions/2026/11/22/rollout-2026-11-22T10-15-03-${ID}.jsonl`);
    link('outside', 'c/sessions/2026/11/23');
    link('outside', 'c/archived_sessions');
    const found = discoverCodexRollouts(path.join(tmp, 'c'));
    expect(found.map((f) => f.sessionId)).toEqual([ID]);
  });

  it('an empty or missing home lists nothing', () => {
    expect(discoverCodexRollouts(path.join(tmp, 'none'))).toEqual([]);
    fs.mkdirSync(path.join(tmp, 'c'));
    expect(discoverCodexRollouts(path.join(tmp, 'c'))).toEqual([]);
  });

  it('a compressed file opened with Node’s own zstd reads as the plain one', () => {
    const plain = fs.readFileSync(FIXTURE);
    const file = put(`c/sessions/2026/11/22/rollout-2026-11-22T10-15-03-${ID}.jsonl.zst`, zlib.zstdCompressSync(plain));
    const [found] = discoverCodexRollouts(path.join(tmp, 'c'));
    expect(found?.compression).toBe('zstd');
    const read = (text: string) => {
      const p = new CodexRolloutParser({ sessionId: ID });
      for (const line of text.split('\n')) p.push(line);
      return p.finish();
    };
    const unpacked = zlib.zstdDecompressSync(fs.readFileSync(file)).toString('utf8');
    expect(read(unpacked)).toEqual(read(plain.toString('utf8')));
    expect(read(unpacked).events).toHaveLength(17);
  });
});

describe('[BRM-KAYIT] Codex live file path check', () => {
  const posix = env({ CODEX_HOME: '/home/demo/.codex' }, '/home/demo', 'linux');
  const win = env({}, 'C:\\Users\\demo', 'win32');
  const day = '2026/11/22/rollout-2026-11-22T10-15-03-019ab3c4-0000-7000-8000-000000000001.jsonl';

  it('reads the body’s transcript path, nothing else', () => {
    expect(codexTranscriptPath({ transcript_path: `/home/demo/.codex/sessions/${day}` })).toBe(
      `/home/demo/.codex/sessions/${day}`,
    );
    for (const body of [
      null,
      'x',
      [],
      {},
      { transcript_path: null },
      { transcript_path: 42 },
      { transcript_path: '' },
    ]) {
      expect(codexTranscriptPath(body)).toBeUndefined();
    }
  });

  it('allows a session file under sessions or archived_sessions', () => {
    expect(codexLiveAllowed(`/home/demo/.codex/sessions/${day}`, posix)).toBe(true);
    expect(codexLiveAllowed('/home/demo/.codex/archived_sessions/rollout-x.jsonl', posix)).toBe(true);
    expect(codexLiveAllowed('/home/demo/.codex/sessions/./2026/x.jsonl', posix)).toBe(true);
    expect(codexLiveAllowed(`C:\\Users\\demo\\.codex\\sessions\\${day.replaceAll('/', '\\')}`, win)).toBe(true);
    expect(codexLiveAllowed(`c:/users/DEMO/.Codex/Sessions/${day}`, win)).toBe(true);
    expect(
      codexLiveAllowed('D:\\codex\\archived_sessions\\a.jsonl', env({ CODEX_HOME: 'D:\\codex' }, 'C:\\x', 'win32')),
    ).toBe(true);
  });

  it('refuses a path outside those folders, with a `..` part, or of another extension', () => {
    for (const p of [
      '/home/demo/.codex/history.jsonl',
      '/home/demo/.codex/sessions',
      '/home/demo/.codex/sessions.jsonl',
      '/home/demo/.codex/sessions-old/a.jsonl',
      '/home/demo/.codex/sessions/../config.jsonl',
      '/home/demo/.codex/sessions/2026/../../auth.jsonl',
      '/home/demo/.codex/sessions/a.jsonl.zst',
      '/home/demo/.codex/sessions/a.json',
      '/home/demo/.codex/sessions/a.JSONL',
      '/home/demo/.codex/SESSIONS/a.jsonl',
      '/home/demo/shop/.codex/sessions/a.jsonl',
      'home/demo/.codex/sessions/a.jsonl',
      '/home/demo/.codex/sessions/a\0.jsonl',
      '',
    ]) {
      expect(codexLiveAllowed(p, posix), p).toBe(false);
    }
    expect(codexLiveAllowed(null as never, posix)).toBe(false);
  });

  it('refuses UNC, device, drive-relative, root-relative and stream paths on Windows', () => {
    for (const p of [
      '\\\\server\\share\\.codex\\sessions\\a.jsonl',
      '//server/share/.codex/sessions/a.jsonl',
      '\\\\?\\C:\\Users\\demo\\.codex\\sessions\\a.jsonl',
      'C:Users\\demo\\.codex\\sessions\\a.jsonl',
      '\\Users\\demo\\.codex\\sessions\\a.jsonl',
      'C:\\Users\\demo\\.codex\\sessions\\a.jsonl:hidden.jsonl',
      'C:\\Users\\demo\\.codex\\sessions\\..\\..\\a.jsonl',
      'D:\\Users\\demo\\.codex\\sessions\\a.jsonl',
    ]) {
      expect(codexLiveAllowed(p, win), p).toBe(false);
    }
  });

  it('refuses everything when CODEX_HOME is not an absolute path', () => {
    const relative = env({ CODEX_HOME: 'codex' }, '/home/demo', 'linux');
    expect(codexLiveAllowed('/home/demo/codex/sessions/a.jsonl', relative)).toBe(false);
    const driveless = env({ CODEX_HOME: '\\codex' }, 'C:\\x', 'win32');
    expect(codexLiveAllowed('C:\\codex\\sessions\\a.jsonl', driveless)).toBe(false);
  });
});
