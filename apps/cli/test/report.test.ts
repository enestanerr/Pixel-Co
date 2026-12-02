// group: ENT-API, GUV-YEREL
// `report session|day|project … --out <file>` against a real engine (docs/15 §5, decision 0031 item 16).
// The engine runs in this process on a free port; its home, the agent folder, the user's home and the
// project are temporary folders, never the real ones. The command writes only the file `--out` names,
// never over an existing one, and explains every refusal.
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { brand, envVar } from '@seyir/core';
import { findEngine } from '@seyir/engine';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { type CliIo, runCli } from '../src/main.ts';

let root: string;
let user: string;
let home: string;
let agent: string;
let project: string;
let reports: string;
let foreground: Promise<number> | undefined;

beforeEach(() => {
  root = mkdtempSync(path.join(tmpdir(), 'cli-rapor-'));
  user = path.join(root, 'user');
  home = path.join(user, '.home');
  agent = path.join(user, '.agent');
  project = path.join(user, 'shop');
  reports = path.join(user, 'reports');
  mkdirSync(path.join(project, '.git'), { recursive: true });
  mkdirSync(reports, { recursive: true });
  foreground = undefined;
});

afterEach(async () => {
  if (findEngine(home)) await runCli(['stop'], make().io);
  if (foreground) await foreground;
  rmSync(root, { recursive: true, force: true });
});

interface Made {
  io: CliIo;
  out: string[];
  err: string[];
}

function make(): Made {
  const out: string[] = [];
  const err: string[] = [];
  const io: CliIo = {
    out: (l) => out.push(l),
    err: (l) => err.push(l),
    write: () => {},
    env: { CLAUDE_CONFIG_DIR: agent, [envVar.home]: home, [envVar.port]: '0', [envVar.lang]: 'en' },
    locale: 'en-US',
    home: user,
    openUrl: () => {},
  };
  return { io, out, err };
}

async function waitFor<T>(probe: () => T | undefined | Promise<T | undefined>, ms = 10_000): Promise<T> {
  const until = Date.now() + ms;
  for (;;) {
    const v = await probe();
    if (v !== undefined) return v;
    if (Date.now() > until) throw new Error('timed out');
    await new Promise((r) => setTimeout(r, 20));
  }
}

const SESSION = 'c0ffee00-0001-4a5b-8c6d-0000000000aa';

/** The engine in the foreground here, and one short session in the temporary project. */
async function engineWithSession(): Promise<{ startedAt: number }> {
  foreground = runCli(['start', '--foreground', '--no-open'], make().io);
  const { port, token } = await waitFor(() => findEngine(home));
  const send = (body: Record<string, unknown>) =>
    fetch(`http://127.0.0.1:${port}/ingest/claude-code/hooks`, {
      method: 'POST',
      headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' },
      body: JSON.stringify({ session_id: SESSION, cwd: project, ...body }),
    });
  const before = Date.now();
  await send({ hook_event_name: 'SessionStart', source: 'startup' });
  await send({ hook_event_name: 'UserPromptSubmit', prompt: 'Add a date filter' });
  await send({
    hook_event_name: 'PreToolUse',
    tool_name: 'Bash',
    tool_input: { command: 'pytest tests' },
    tool_use_id: 'tu1',
  });
  await send({
    hook_event_name: 'PostToolUse',
    tool_name: 'Bash',
    tool_input: { command: 'pytest tests' },
    tool_response: { stdout: '3 passed in 0.41s', stderr: '', interrupted: false },
    tool_use_id: 'tu1',
  });
  await send({ hook_event_name: 'SessionEnd', reason: 'other' });
  // The tracker writes a moment after the last body: ask until the session is there.
  await waitFor(async () => {
    const res = await fetch(`http://127.0.0.1:${port}/api/v1/sessions/${SESSION}`, {
      headers: { authorization: `Bearer ${token}` },
    });
    await res.body?.cancel();
    return res.ok ? true : undefined;
  });
  return { startedAt: before };
}

const localDay = (ts: number): string => {
  const d = new Date(ts);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};

describe('[ENT-API] report through the running engine', () => {
  it('writes a session report to the file named, and never over it', async () => {
    await engineWithSession();
    const file = path.join(reports, 's.md');
    const first = make();
    expect(await runCli(['report', 'session', SESSION, '--out', file], first.io)).toBe(0);
    expect(first.err).toEqual([]);
    expect(first.out).toEqual([`Report written: ~${path.sep}reports${path.sep}s.md`]);
    const text = readFileSync(file, 'utf8');
    expect(text.startsWith('# Session report\n')).toBe(true);
    expect(text).toContain('Project: shop · Agent: Claude Code');
    expect(text).toContain('Commands and file paths are left out.');
    expect(text).not.toContain('pytest');
    expect(text).not.toContain(user);
    // A second time: the file stays as it was.
    const again = make();
    expect(await runCli(['report', 'session', SESSION, '--format', 'html', '--out', file], again.io)).toBe(1);
    expect(again.err).toEqual([
      `~${path.sep}reports${path.sep}s.md already exists. It was not overwritten. Give another file name.`,
    ]);
    expect(readFileSync(file, 'utf8')).toBe(text);
  });

  it('the expert HTML session report, the day report and the project report', async () => {
    const { startedAt } = await engineWithSession();
    const html = path.join(reports, 's.html');
    const expert = make();
    expect(await runCli(['report', 'session', SESSION, '--format', 'html', '--expert', '--out', html], expert.io)).toBe(
      0,
    );
    const page = readFileSync(html, 'utf8');
    expect(page.startsWith('<!doctype html>\n<html lang="en">')).toBe(true);
    expect(page).toContain('pytest tests');
    expect(page).toContain('Request: Add a date filter');

    const day = localDay(startedAt);
    const dayFile = path.join(reports, 'd.md');
    const d = make();
    expect(await runCli(['report', 'day', day, '--out', dayFile], d.io)).toBe(0);
    const dayText = readFileSync(dayFile, 'utf8');
    expect(dayText.startsWith(`# Day report · ${day}\n`)).toBe(true);
    expect(dayText).toContain('| shop |');

    const projectFile = path.join(reports, 'p.html');
    const p = make();
    expect(await runCli(['report', 'project', '--dir', project, '--out', projectFile], p.io)).toBe(0);
    expect(p.err).toEqual([]);
    const projectPage = readFileSync(projectFile, 'utf8');
    expect(projectPage).toContain('<h1>Project status · shop</h1>');
    expect(projectPage).not.toContain(user);
  });

  it('an unknown session or project is named, and no file is made', async () => {
    await engineWithSession();
    const file = path.join(reports, 'x.md');
    const s = make();
    expect(await runCli(['report', 'session', 'no-such-session', '--out', file], s.io)).toBe(1);
    expect(s.err).toEqual([
      'There is no session with this id. Check the id; when you open the session in the Workshop, it shows in the address after ?oturum=: no-such-session',
    ]);
    const elsewhere = path.join(user, 'blog');
    mkdirSync(elsewhere);
    const p = make();
    expect(await runCli(['report', 'project', '--dir', elsewhere, '--out', path.join(reports, 'x.html')], p.io)).toBe(
      1,
    );
    expect(p.err).toEqual([
      `The project of this folder has not been seen yet. Run the agent in this folder once, or give another folder with --dir: ~${path.sep}blog`,
    ]);
    expect(existsSync(file)).toBe(false);
    expect(existsSync(path.join(reports, 'x.html'))).toBe(false);
  });
});

describe('[GUV-YEREL] report refuses before it asks', () => {
  it('a bad request is explained without an engine; a stopped engine is said so', async () => {
    const out = path.join(reports, 'r.md');
    const cases: [string[], number, string][] = [
      [
        ['report'],
        2,
        `Usage: ${brand.cli} report session <session> | day <YYYY-MM-DD> | project [--dir <folder>] [--format md|html] [--expert] --out <file>`,
      ],
      [
        ['report', 'week', '--out', out],
        2,
        `Usage: ${brand.cli} report session <session> | day <YYYY-MM-DD> | project [--dir <folder>] [--format md|html] [--expert] --out <file>`,
      ],
      [
        ['report', 'session', '--out', out],
        2,
        `Usage: ${brand.cli} report session <session> | day <YYYY-MM-DD> | project [--dir <folder>] [--format md|html] [--expert] --out <file>`,
      ],
      [['report', 'session', 'abc'], 2, 'Give the file to write the report to with --out.'],
      [['report', 'session', 'abc', '--format', 'pdf', '--out', out], 2, 'Give md or html for --format.'],
      [
        ['report', 'project', '--format', 'md', '--out', out],
        2,
        'The project report is HTML only. Give --format html or leave --format out.',
      ],
      [['report', 'day', '2026-02-30', '--out', out], 2, 'Give the day as YYYY-MM-DD.'],
      [['report', 'day', '20-11-2026', '--out', out], 2, 'Give the day as YYYY-MM-DD.'],
      [['report', 'session', 'abc', '--bogus', '--out', out], 2, 'Unknown option: --bogus'],
      [['report', 'day', '2026-11-20', '--dir', project, '--out', out], 2, 'Unknown option: --dir'],
      [
        ['report', 'day', '2026-11-20', '--out', out],
        1,
        `${brand.name} is not running. To start it: ${brand.cli} start`,
      ],
    ];
    for (const [args, code, line] of cases) {
      const f = make();
      expect(await runCli(args, f.io), args.join(' ')).toBe(code);
      expect(f.err, args.join(' ')).toEqual([line]);
      expect(f.out).toEqual([]);
    }
    expect(existsSync(out)).toBe(false);
  });

  it('an existing file is refused before the engine is asked', async () => {
    const out = path.join(reports, 'kept.md');
    writeFileSync(out, 'mine');
    const f = make();
    expect(await runCli(['report', 'day', '2026-11-20', '--out', out], f.io)).toBe(1);
    expect(f.err).toEqual([
      `~${path.sep}reports${path.sep}kept.md already exists. It was not overwritten. Give another file name.`,
    ]);
    expect(readFileSync(out, 'utf8')).toBe('mine');
  });
});
