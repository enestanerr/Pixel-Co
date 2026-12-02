// group: BRM-KAYIT
// `import` command: temporary home and config folders only (never the real ~/.claude or
// engine home). Expected numbers are counted by hand from the transcript fixtures.
import { cpSync, existsSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { envVar } from '@seyir/core';
import { DB_FILE } from '@seyir/engine';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { type CliIo, runCli } from '../src/main.ts';

const SOURCE = fileURLToPath(new URL('../../../fixtures/claude-code/2.1.329/transcripts/', import.meta.url));
let root: string;

beforeEach(() => {
  root = mkdtempSync(path.join(tmpdir(), 'cli-import-'));
  cpSync(SOURCE, path.join(root, 'config'), { recursive: true });
});

afterEach(() => {
  rmSync(root, { recursive: true, force: true });
});

function io(lang: 'tr' | 'en', extraEnv: Record<string, string> = {}) {
  const out: string[] = [];
  const err: string[] = [];
  const value: CliIo = {
    out: (l) => out.push(l),
    err: (l) => err.push(l),
    env: {
      CLAUDE_CONFIG_DIR: path.join(root, 'config'),
      [envVar.home]: path.join(root, 'home'),
      [envVar.lang]: lang,
      ...extraEnv,
    },
    locale: 'en-US',
    home: path.join(root, 'no-such-home'),
  };
  return { io: value, out, err };
}

describe('[BRM-KAYIT] import command', () => {
  it('imports into the engine home and prints what to compare with /usage', async () => {
    const f = io('tr');
    expect(await runCli(['import'], f.io)).toBe(0);
    expect(f.out).toEqual([
      '2 dosya bakıldı; 0 dosyada yeni satır yok.',
      'Tanınan satır oranı: %85 (17/20).',
      '1 oturum, 17 olay eklendi.',
      'claude-haiku-5-5: 1 istek · girdi 5 · çıktı 40 · önbellek okuma 3.000 · önbellek yazma 1.200',
      'claude-opus-5-5: 4 istek · girdi 18 · çıktı 308 · önbellek okuma 67.100 · önbellek yazma 2.350',
      'Kayıt dosyasından okunan belirteç sayıları tahmindir.',
    ]);
    expect(f.err).toEqual([]);
    expect(existsSync(path.join(root, 'home', DB_FILE))).toBe(true);
  });

  it('a second run finds nothing new', async () => {
    await runCli(['import'], io('en').io);
    const f = io('en');
    expect(await runCli(['import'], f.io)).toBe(0);
    expect(f.out).toEqual(['2 files checked; 2 had no new lines.', 'No new lines to read.']);
  });

  it('--dir points at another config folder; an empty one is reported', async () => {
    const f = io('en');
    expect(await runCli(['import', '--dir', path.join(root, 'empty')], f.io)).toBe(0);
    expect(f.out).toEqual([`No session logs found: ${path.join(root, 'empty')}`]);
  });

  it('warns when most lines are not recognised', async () => {
    const f = io('en', { CLAUDE_CONFIG_DIR: path.join(root, 'odd') });
    cpSync(path.join(root, 'config'), path.join(root, 'odd'), { recursive: true });
    writeFileSync(path.join(root, 'odd', 'projects', '-Users-demo-shop', 'x.jsonl'), 'a\nb\nc\nd\ne\nf\ng\nh\ni\nj\n');
    expect(await runCli(['import'], f.io)).toBe(0);
    expect(f.err).toEqual(['The Claude Code log format may have changed; some details may be missing.']);
  });

  it('an unknown option exits with 2', async () => {
    const f = io('en');
    expect(await runCli(['import', '--force'], f.io)).toBe(2);
    expect(f.err).toEqual(['Unknown option: --force']);
  });
});
