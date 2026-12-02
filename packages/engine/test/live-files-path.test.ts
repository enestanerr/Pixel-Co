// group: GUV-YOL
// The live file's path comes from a hook body (decision 0032 item 1). The engine reads it only when the
// adapter allows the path and the real path is that same path: a link or a junction on the way, a
// relative path, `..`, or a folder in place of a file is refused and nothing is read.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { AgentAdapter } from '@seyir/adapters';
import { claudeCodeAdapter } from '@seyir/adapters';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { LiveFiles } from '../src/live/files.ts';
import type { Incoming } from '../src/pipeline/pipeline.ts';

let root: string;
let sessions: string;
let outside: string;
let submitted: Incoming[];
let read: string[];

beforeEach(() => {
  root = fs.mkdtempSync(path.join(os.tmpdir(), 'live-path-'));
  sessions = path.join(root, 'sessions');
  outside = path.join(root, 'outside');
  fs.mkdirSync(sessions);
  fs.mkdirSync(outside);
  fs.writeFileSync(path.join(outside, 'secret.jsonl'), '{"n":1}\n');
  submitted = [];
  read = [];
});
afterEach(() => fs.rmSync(root, { recursive: true, force: true }));

const adapter: AgentAdapter = {
  ...claudeCodeAdapter,
  kind: 'codex',
  live: {
    pathOf: (p) => (p as { transcript_path?: string }).transcript_path,
    // The adapter's own check: under `sessions`, `.jsonl`. It sees the path as given.
    allowed: (p) => path.resolve(p).startsWith(sessions + path.sep) && p.endsWith('.jsonl'),
    reader: () => ({
      push: (line) => {
        read.push(line);
        return [];
      },
      stats: () => ({ lines: 0, recognized: 0, invalid: 0, incomplete: 0, unknownTypes: {} }),
    }),
  },
};

let current: LiveFiles | undefined;
const live = () => {
  current = new LiveFiles({
    submit: (items) => submitted.push(...items),
    env: { env: {}, home: root, platform: process.platform },
    schedule: () => () => {},
  });
  return current;
};

/** Lets the reads that `seen` started finish (A12 gate, test finding 11: no wall-clock wait). */
const settle = async () => {
  await current?.idle();
};

describe('[GUV-YOL] the live file path from a hook body', () => {
  it('a junction or link inside the session folder that leads outside is refused', async () => {
    const link = path.join(sessions, 'via');
    fs.symlinkSync(outside, link, 'junction');
    const l = live();
    l.seen(adapter, { session_id: 's-1', transcript_path: path.join(link, 'secret.jsonl') });
    await settle();
    expect(read).toEqual([]);
    expect(l.stats.refused).toBe(1);
  });

  it('`..`, a relative path, another extension, a folder and a missing file are refused', async () => {
    fs.mkdirSync(path.join(sessions, 'dir.jsonl'));
    const l = live();
    for (const p of [
      `${sessions}${path.sep}..${path.sep}outside${path.sep}secret.jsonl`,
      path.join('sessions', 'a.jsonl'),
      path.join(outside, 'secret.jsonl'),
      path.join(sessions, 'a.json'),
      path.join(sessions, 'dir.jsonl'),
      path.join(sessions, 'missing.jsonl'),
    ]) {
      l.seen(adapter, { session_id: 's-1', transcript_path: p });
    }
    await settle();
    expect(read).toEqual([]);
    expect(l.stats.refused).toBe(6);
  });
});
