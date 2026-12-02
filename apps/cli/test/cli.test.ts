// group: BRM-DIL
import { brand, envVar } from '@seyir/core';
import { describe, expect, it } from 'vitest';
import pkg from '../package.json' with { type: 'json' };
import { type CliIo, pickLang, runCli } from '../src/main.ts';

function fakeIo(env: Record<string, string> = {}, locale = 'en-US'): { io: CliIo; out: string[]; err: string[] } {
  const out: string[] = [];
  const err: string[] = [];
  return { io: { out: (l) => out.push(l), err: (l) => err.push(l), env, locale, home: '/nonexistent-home' }, out, err };
}

describe('[BRM-DIL] command line language', () => {
  it('the language variable wins over the system locale', () => {
    expect(pickLang({ env: { [envVar.lang]: 'tr' }, locale: 'en-US' })).toBe('tr');
    expect(pickLang({ env: { [envVar.lang]: 'en' }, locale: 'tr-TR' })).toBe('en');
  });

  it('an unsupported language variable falls back to the locale', () => {
    expect(pickLang({ env: { [envVar.lang]: 'de' }, locale: 'tr-TR' })).toBe('tr');
  });

  it('--version prints the product name and package version', async () => {
    const f = fakeIo();
    expect(await runCli(['--version'], f.io)).toBe(0);
    expect(f.out).toEqual([`${brand.name} ${pkg.version}`]);
  });

  it('an unknown command exits with 2 and explains in Turkish on a Turkish system', async () => {
    const f = fakeIo({}, 'tr-TR');
    expect(await runCli(['frobnicate'], f.io)).toBe(2);
    expect(f.err[0]).toBe('Bilinmeyen komut: frobnicate');
    expect(f.err[1]).toBe(`Kullanım: ${brand.cli} <komut> [seçenekler]`);
  });

  it('help is printed in English on an English system', async () => {
    const f = fakeIo();
    expect(await runCli(['help'], f.io)).toBe(0);
    expect(f.out).toEqual([
      `Usage: ${brand.cli} <command> [options]`,
      'Commands:',
      '  start [--foreground] [--no-open]   Starts the engine and opens the workshop in the browser',
      '  stop                       Stops the engine',
      '  status                     Engine state, open sessions, connection level',
      "  setup [--agent <agent>] [--level 1|2|3] [--contract <folder>] [--undo] [--status-line] [--yes]   Connects or disconnects the agent, or a project's contract section",
      '  init [folder] [--lang tr|en] [--yes]   Sets up a trackable project skeleton in an empty folder',
      '  import [--dir <folder>]   Imports history from agent session logs',
      '  scan <folder> [--json]     Maps a project folder and prints the summary; nothing is stored',
      '  mcp                        stdio MCP bridge: passes messages to the running engine',
      '  doctor [--rebuild]         Diagnostics to paste when reporting a problem; --rebuild writes summaries again from events',
      '  data export|delete         Exports the records to a file or deletes them (deleting with the engine stopped)',
      "  statusline [--wrap <command>]   Status line bridge (called from the agent's settings)",
      '  hook <agent>                    Hook bridge for agents with command hooks (called from their hooks)',
      '  replay <file> [--speed N]   Plays a recorded event flow into the running engine; --print-feed tr|en prints the narration without an engine',
      '  report session <session> | day <YYYY-MM-DD> | project [--dir <folder>] [--format md|html] [--expert] --out <file>   Writes a report file',
    ]);
  });
});
