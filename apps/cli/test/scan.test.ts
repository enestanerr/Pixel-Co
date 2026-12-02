// group: BRM-TARAYICI, GUV-SIR, GUV-YOL
// `scan <dir>`: one scan in this process of a folder in the system temp folder; nothing is stored.
// The summary lines are worked out by hand from the files written; an environment value written in
// `.env`, a key on a README line and a token in a dependency address appear in no line, and neither
// in the JSON form. A folder too broad to be a project or on the network is refused before it is
// looked at, and the characters a terminal obeys never reach it (decision 0022).
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { brand, envVar, ProjectMap } from '@seyir/core';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { type CliIo, runCli } from '../src/main.ts';

const PLAIN = 'correct-horse-battery-staple-4471';
let root: string;
let shop: string;

beforeEach(() => {
  root = mkdtempSync(path.join(tmpdir(), 'cli-scan-'));
  shop = path.join(root, 'shop');
  const files: Record<string, string> = {
    'package.json': JSON.stringify({
      name: 'shop',
      scripts: { dev: 'node src/server.js' },
      dependencies: { express: '^4.21.0' },
    }),
    'src/server.js':
      "const express = require('express');\nconst port = process.env.PORT ?? 3000;\nconst key = process.env.STRIPE_SECRET_KEY;\n",
    '.env': `STRIPE_SECRET_KEY=${PLAIN}\n`,
  };
  for (const [rel, body] of Object.entries(files)) {
    const abs = path.join(shop, ...rel.split('/'));
    mkdirSync(path.dirname(abs), { recursive: true });
    writeFileSync(abs, body);
  }
});

afterEach(() => {
  rmSync(root, { recursive: true, force: true });
});

function io(lang: 'tr' | 'en') {
  const out: string[] = [];
  const err: string[] = [];
  const value: CliIo = {
    out: (l) => out.push(l),
    err: (l) => err.push(l),
    env: { [envVar.home]: path.join(root, 'engine-home'), [envVar.lang]: lang },
    locale: 'en-US',
    // The folder above the project stands for the user's home: the path is shown from `~`.
    home: root,
  };
  return { io: value, out, err };
}

describe('[BRM-TARAYICI] scan command', () => {
  it('prints the map summary of a folder', async () => {
    const f = io('tr');
    expect(await runCli(['scan', shop], f.io)).toBe(0);
    expect(f.err).toEqual([]);
    const shown = `~${path.sep}shop`;
    expect(f.out[0]).toBe(`Harita: ${shown}`);
    expect(f.out).toContain('Kütüphaneler: 1 · belki kullanılmayan: 0');
    // Both variables are read in the code and named in no example file; neither goes to the browser.
    expect(f.out).toContain(
      'Ortam değişkenleri: 2 · örnek dosyada olmayan: PORT, STRIPE_SECRET_KEY · tarayıcıya giden gizli adlı: yok',
    );
    expect(f.out).toContain('Çalıştırma komutları:');
    expect(f.out).toContain('  geliştirme: npm run dev (package.json, kök)');
    expect(f.out.at(-1)).toMatch(/^Tarama \S+ ms sürdü; hiçbir şey saklanmadı, hiçbir yere gönderilmedi\.$/);
  });

  it('--json prints the map itself, the root shown from ~', async () => {
    const f = io('en');
    expect(await runCli(['scan', shop, '--json'], f.io)).toBe(0);
    const map = ProjectMap.parse(JSON.parse(f.out.join('\n')));
    expect(map.root).toBe(`~${path.sep}shop`);
    expect(map.nodes.filter((n) => n.kind === 'file').map((n) => n.path)).toEqual([
      '.env',
      'package.json',
      'src/server.js',
    ]);
  });

  it('the file, layer and coverage lines, counted by hand; nothing is stored', async () => {
    const f = io('en');
    expect(await runCli(['scan', shop], f.io)).toBe(0);
    // .env, package.json and src/server.js; the lines read are package.json's 1 and server.js's 3, never .env's.
    expect(f.out).toContain('Files: 3 · lines read: 4 · files not read: 0 · links not followed: 0');
    // .env and package.json are settings; server.js serves HTTP with express.
    expect(f.out).toContain('Layers (files): API 1, Config 2');
    // express is a declared library, not an unresolved import.
    expect(f.out).toContain('Coverage: javascript 1 (full) · unresolved imports: 0 · partly read files: 0');
    expect(existsSync(path.join(root, 'engine-home'))).toBe(false);
  });

  it('a missing folder exits with 1, no folder or an unknown option with 2', async () => {
    const missing = io('en');
    expect(await runCli(['scan', path.join(root, 'nope')], missing.io)).toBe(1);
    expect(missing.err).toEqual([`No such folder: ~${path.sep}nope`]);
    const bare = io('tr');
    expect(await runCli(['scan'], bare.io)).toBe(2);
    expect(bare.err).toEqual([`Kullanım: ${brand.cli} scan <klasör> [--json]`]);
    const odd = io('en');
    expect(await runCli(['scan', shop, '--deep'], odd.io)).toBe(2);
    expect(odd.err).toEqual(['Unknown option: --deep']);
  });
});

describe('[GUV-SIR] scan output carries no environment value', () => {
  it('neither the summary nor the JSON holds what .env says', async () => {
    for (const args of [
      ['scan', shop],
      ['scan', shop, '--json'],
    ]) {
      const f = io('en');
      expect(await runCli(args, f.io)).toBe(0);
      expect([...f.out, ...f.err].join('\n')).not.toContain(PLAIN);
    }
  });

  it('a key on a README line or a token in a dependency address reaches no line and no JSON', async () => {
    const key = 'sk_live_abcdefghijklmnopqrst';
    const token = 'ghp_abcdefghijklmnopqrstuvwxyz0123456789';
    writeFileSync(
      path.join(shop, 'README.md'),
      ['```bash', `STRIPE_SECRET_KEY=${key} npm start`, '```', ''].join('\n'),
    );
    writeFileSync(
      path.join(shop, 'package.json'),
      JSON.stringify({
        name: 'shop',
        scripts: { dev: 'node src/server.js' },
        dependencies: { express: '^4.21.0', lib: `git+https://${token}@github.com/org/lib.git` },
      }),
    );
    for (const args of [
      ['scan', shop],
      ['scan', shop, '--json'],
    ]) {
      const f = io('en');
      expect(await runCli(args, f.io)).toBe(0);
      const all = [...f.out, ...f.err].join('\n');
      expect(all).toContain(
        args.length === 2 ? '  start: STRIPE_SECRET_KEY=«gizli» npm start (README, root)' : '"lib"',
      );
      expect(all).not.toContain(key);
      expect(all).not.toContain(token);
    }
  });
});

// What a terminal obeys: C0 controls but the tab and line ends, DEL, C1 controls, direction overrides.
const RAW = /(?![\t\n\r])\p{Cc}|[\u061c\u200e\u200f\u202a-\u202e\u2066-\u2069]/u;

describe('[GUV-SIR] scan output carries no character a terminal obeys', () => {
  it('a folder or a package named with them prints without them; the JSON escapes them and loses nothing', async () => {
    const odd = path.join(root, 'shop\u202etxt.exe');
    mkdirSync(path.join(odd, 'apps', 'web'), { recursive: true });
    writeFileSync(
      path.join(odd, 'package.json'),
      JSON.stringify({ name: 'odd', private: true, workspaces: ['apps/*'] }),
    );
    const name = 'web\u001b]0;pwned\u0007\u009b2J\u202e';
    writeFileSync(path.join(odd, 'apps', 'web', 'package.json'), JSON.stringify({ name }));
    const plain = io('en');
    expect(await runCli(['scan', odd], plain.io)).toBe(0);
    expect([...plain.out, ...plain.err].filter((l) => RAW.test(l))).toEqual([]);
    expect(plain.out[0]).toBe(`Map of ~${path.sep}shoptxt.exe`);
    expect(plain.out).toContain('Subprojects: web]0;pwned2J (apps/web)');
    const json = io('en');
    expect(await runCli(['scan', odd, '--json'], json.io)).toBe(0);
    const text = json.out.join('\n');
    expect(RAW.test(text)).toBe(false);
    expect(ProjectMap.parse(JSON.parse(text)).subprojects.map((p) => p.name)).toEqual([name]);
  });
});

describe('[GUV-YOL] scan refuses a folder that is no project, before it is looked at', () => {
  const broad =
    "is too broad to be a project: a drive root, a home folder, a system folder or the agent's own data is never scanned.";

  it('the home folder, the engine folder and the agent folder, made or not', async () => {
    for (const [dir, shown] of [
      [root, '~'],
      [path.join(root, 'engine-home'), `~${path.sep}engine-home`],
      [path.join(root, '.claude'), `~${path.sep}.claude`],
    ] as const) {
      const f = io('en');
      expect(await runCli(['scan', dir], f.io)).toBe(1);
      expect(f.err).toEqual([`${shown} ${broad}`]);
      expect(f.out).toEqual([]);
    }
    expect(existsSync(path.join(root, 'engine-home'))).toBe(false);
  });

  it('a network path is refused without asking the network; on POSIX a leading `//` is a local path', async () => {
    const f = io('en');
    if (process.platform === 'win32') {
      expect(await runCli(['scan', '\\\\no-such-host-0\\share\\shop'], f.io)).toBe(1);
      expect(f.err).toEqual([
        '\\\\no-such-host-0\\share\\shop is not on this computer: network and device paths are never read.',
      ]);
    } else {
      expect(await runCli(['scan', '//no-such-host-0/share/shop'], f.io)).toBe(1);
      expect(f.err).toEqual(['No such folder: /no-such-host-0/share/shop']);
    }
  });
});
