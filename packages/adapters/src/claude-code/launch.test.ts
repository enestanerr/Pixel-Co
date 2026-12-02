// group: ENT-ONIZLEME
// The desktop app's launch file (docs/14 §2, decision 0030 item 4): each configuration's program,
// arguments, port, folder and first address are read as written; comments and trailing commas are
// tolerated; a bad file, a bad entry, a second entry of one name or a file too large gives nothing for
// it, and nothing throws. The files are written by hand in a temp folder.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import { CLAUDE_CODE_LAUNCH_FILE, LAUNCH_FILE_MAX, parseLaunchFile, readLaunchFile, relaxedJson } from './launch.ts';

const made: string[] = [];
function project(launch: string | undefined): string {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'launch-'));
  made.push(root);
  if (launch !== undefined) {
    fs.mkdirSync(path.join(root, '.claude'));
    fs.writeFileSync(path.join(root, CLAUDE_CODE_LAUNCH_FILE), launch);
  }
  return root;
}
afterAll(() => {
  for (const d of made) fs.rmSync(d, { recursive: true, force: true });
});

describe('[ENT-ONIZLEME] the launch file', () => {
  it('marks an entry whose text holds control, format or bidirectional characters, and keeps it', () => {
    const configs = parseLaunchFile(
      JSON.stringify({
        configurations: [
          { name: 'ok', runtimeExecutable: 'node', runtimeArgs: ['server.js'] },
          { name: 'rtl\u202e', runtimeExecutable: 'node' },
          { name: 'arg', runtimeExecutable: 'node', runtimeArgs: ['a\u2066b'] },
          { name: 'zw', runtimeExecutable: 'no\u200bde' },
          { name: 'cwd', runtimeExecutable: 'node', cwd: 'a\u001bb' },
          { name: 'url', runtimeExecutable: 'node', url: 'http://localhost:3000/\u2028x' },
          { name: 'tab', runtimeExecutable: 'node', runtimeArgs: ['a\tb'] },
        ],
      }),
    );
    expect(configs.map((c) => [c.name, c.unreadable ?? false])).toEqual([
      ['ok', false],
      ['rtl\u202e', true],
      ['arg', true],
      ['zw', true],
      ['cwd', true],
      ['url', true],
      ['tab', true],
    ]);
  });

  it('reads each configuration as written', () => {
    const root = project(
      JSON.stringify({
        version: '0.0.1',
        configurations: [
          {
            name: 'web',
            runtimeExecutable: 'npm',
            runtimeArgs: ['run', 'dev'],
            port: 5173,
            cwd: 'apps/web',
            url: 'http://localhost:5173/app',
          },
          { name: 'api', runtimeExecutable: 'uvicorn', runtimeArgs: ['main:app'] },
          { runtimeExecutable: 'node' },
        ],
      }),
    );
    expect(readLaunchFile(root)).toEqual([
      {
        name: 'web',
        runtimeExecutable: 'npm',
        runtimeArgs: ['run', 'dev'],
        port: 5173,
        cwd: 'apps/web',
        url: 'http://localhost:5173/app',
      },
      { name: 'api', runtimeExecutable: 'uvicorn', runtimeArgs: ['main:app'] },
      { name: '#3', runtimeExecutable: 'node', runtimeArgs: [] },
    ]);
  });

  it('tolerates comments, trailing commas and a byte order mark', () => {
    const text =
      '\ufeff{\n  // the dev server\n  "configurations": [\n    { "name": "a // b", "runtimeExecutable": "pnpm", /* args */ "runtimeArgs": ["dev",], },\n  ],\n}\n';
    expect(parseLaunchFile(text)).toEqual([{ name: 'a // b', runtimeExecutable: 'pnpm', runtimeArgs: ['dev'] }]);
    expect(relaxedJson('{"a": "x,]", "b": [1, 2,],}')).toBe('{"a": "x,]", "b": [1, 2]}');
  });

  it('leaves out a bad entry and keeps the rest', () => {
    const text = JSON.stringify({
      configurations: [
        { name: 'no-program' },
        { name: 'bad-args', runtimeExecutable: 'npm', runtimeArgs: ['run', 3] },
        { name: 'empty-arg', runtimeExecutable: 'npm', runtimeArgs: [''] },
        { name: 'bad-port', runtimeExecutable: 'npm', runtimeArgs: ['start'], port: 70000 },
        { name: 'bad-port', runtimeExecutable: 'yarn', runtimeArgs: ['dev'] },
        'nonsense',
      ],
    });
    expect(parseLaunchFile(text)).toEqual([{ name: 'bad-port', runtimeExecutable: 'npm', runtimeArgs: ['start'] }]);
  });

  it('gives nothing for a missing, broken, foreign or too large file, and never throws', () => {
    expect(readLaunchFile(project(undefined))).toEqual([]);
    expect(readLaunchFile(project('{ "configurations": [ { "name": '))).toEqual([]);
    expect(readLaunchFile(project('{ "launch": [] }'))).toEqual([]);
    expect(readLaunchFile(project('[1, 2]'))).toEqual([]);
    const big = JSON.stringify({
      configurations: [{ name: 'x', runtimeExecutable: 'npm' }],
      pad: 'x'.repeat(LAUNCH_FILE_MAX),
    });
    expect(readLaunchFile(project(big))).toEqual([]);
    expect(readLaunchFile(path.join(os.tmpdir(), 'no-such-folder-here', 'x'))).toEqual([]);
  });
});
