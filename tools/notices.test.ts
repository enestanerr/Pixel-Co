// group: ENT-KURULUM
// The third-party notices (tools/notices.ts, docs/20 §8, A13.5): which package folder a bundled module
// came from, which licence a manifest names, which licences may ship, and what stops a package from
// shipping: an unlisted or missing licence, an install script. Expected values are written by hand;
// every rule has its refusals.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterAll, describe, expect, it } from 'vitest';
import {
  filesNoticeText,
  licenseAllowed,
  licenseOf,
  type Notice,
  noticeProblems,
  noticesOf,
  noticesText,
  packageDirOf,
  readNotice,
  VENDORED_FILES,
} from './notices.ts';

const made: string[] = [];
afterAll(() => {
  for (const d of made) fs.rmSync(d, { recursive: true, force: true });
});

function pkg(files: Record<string, string>): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'notices-'));
  made.push(dir);
  for (const [name, body] of Object.entries(files)) fs.writeFileSync(path.join(dir, name), body);
  return dir;
}

const notice = (over: Partial<Notice>): Notice => ({
  name: 'x',
  version: '1.0.0',
  license: 'MIT',
  text: 'MIT License',
  installScripts: [],
  ...over,
});

describe('[ENT-KURULUM] the package a bundled module came from', () => {
  it('is the folder after the last node_modules, with its scope', () => {
    expect(packageDirOf('C:\\r\\node_modules\\.pnpm\\hono@4.13.19\\node_modules\\hono\\dist\\index.js')).toBe(
      'C:/r/node_modules/.pnpm/hono@4.13.19/node_modules/hono',
    );
    expect(packageDirOf('/r/node_modules/.pnpm/x/node_modules/@hono/node-server/dist/index.mjs')).toBe(
      '/r/node_modules/.pnpm/x/node_modules/@hono/node-server',
    );
  });

  it('our own sources, a bare node_modules and a lone scope belong to no package', () => {
    expect(packageDirOf('C:\\r\\packages\\core\\src\\index.ts')).toBeUndefined();
    expect(packageDirOf('/r/node_modules')).toBeUndefined();
    expect(packageDirOf('/r/node_modules/@scope')).toBeUndefined();
  });
});

describe('[ENT-KURULUM] the licence a manifest names', () => {
  it('reads the SPDX string, the old object and the old list', () => {
    expect(licenseOf({ license: ' MIT ' })).toBe('MIT');
    expect(licenseOf({ license: { type: 'ISC', url: 'x' } })).toBe('ISC');
    expect(licenseOf({ licenses: [{ type: 'MIT' }] })).toBe('MIT');
    expect(licenseOf({ licenses: [{ type: 'MIT' }, { type: 'Apache-2.0' }] })).toBe('(MIT OR Apache-2.0)');
  });

  it('names none when the manifest gives none or gives it in another shape', () => {
    expect(licenseOf({})).toBe('');
    expect(licenseOf({ license: 7 })).toBe('');
    expect(licenseOf({ licenses: ['MIT'] })).toBe('');
  });
});

describe('[ENT-KURULUM] the licences that may ship', () => {
  it('takes a listed licence alone, in parentheses, or one listed side of an OR', () => {
    for (const l of ['MIT', 'ISC', 'Apache-2.0', 'BSD-3-Clause', '0BSD', 'Unlicense', '(MIT)', '(MIT OR GPL-3.0)']) {
      expect(licenseAllowed(l), l).toBe(true);
    }
  });

  it('refuses copyleft, an AND, nesting, a pointer to a file and nothing', () => {
    for (const l of [
      'GPL-3.0',
      'AGPL-3.0-only',
      'LGPL-2.1',
      'MIT AND GPL-3.0',
      '(MIT OR (GPL-3.0 AND BSD-2-Clause))',
      'SEE LICENSE IN LICENSE.txt',
      'UNLICENSED',
      'mit',
      '',
    ]) {
      expect(licenseAllowed(l), l).toBe(false);
    }
  });
});

describe('[ENT-KURULUM] what stops a package from shipping', () => {
  it('a listed licence and no install script pass', () => {
    expect(noticeProblems([notice({}), notice({ name: 'y', license: 'Apache-2.0', installScripts: [] })])).toEqual([]);
  });

  it('an unlisted licence, no licence and an install script each stop it, named', () => {
    expect(
      noticeProblems([
        notice({ name: 'gpl', license: 'GPL-3.0' }),
        notice({ name: 'none', license: '' }),
        notice({ name: 'hook', installScripts: ['postinstall'] }),
      ]),
    ).toEqual([
      'gpl@1.0.0: licence GPL-3.0 is not on the list',
      'none@1.0.0: no licence named',
      'hook@1.0.0: runs postinstall when installed',
    ]);
  });
});

describe('[ENT-KURULUM] a package folder read', () => {
  it('takes the name, version, licence, licence file and install scripts', () => {
    const dir = pkg({
      'package.json': JSON.stringify({
        name: 'demo-pkg',
        version: '2.3.4',
        license: 'MIT',
        scripts: { postinstall: 'node x.js', test: 'vitest' },
      }),
      'LICENSE-MIT': 'Copyright (c) Someone\n',
      'license-checker.js': 'not a licence',
    });
    expect(readNotice(dir)).toEqual({
      name: 'demo-pkg',
      version: '2.3.4',
      license: 'MIT',
      text: 'Copyright (c) Someone',
      installScripts: ['postinstall'],
    });
  });

  it('a folder without a manifest is no package; one without a licence file has empty text', () => {
    expect(readNotice(pkg({ 'index.js': '' }))).toBeUndefined();
    const bare = pkg({ 'package.json': JSON.stringify({ name: 'bare', version: '1.0.0', license: 'ISC' }) });
    expect(readNotice(bare)?.text).toBe('');
  });

  it('names the files carried whole with their licence text; a missing text stops the build', () => {
    const dir = pkg({ 'OFL.txt': 'Copyright X\n\nOFL text\n' });
    expect(filesNoticeText(dir, [{ name: 'Font A', license: 'OFL-1.1', licenseFile: 'OFL.txt' }])).toBe(
      '# Files carried whole\n\nThese files are not packages. Each keeps its own licence, whose text follows.\n\n' +
        '- Font A (OFL-1.1)\n\n## Font A\n\nLicense: OFL-1.1\n\nCopyright X\n\nOFL text\n\n',
    );
    expect(filesNoticeText(dir, [])).toBe('');
    expect(() => filesNoticeText(dir, [{ name: 'Font B', license: 'OFL-1.1', licenseFile: 'nope.txt' }])).toThrow();
    // The workshop font's licence text is in the repository, and the font licence is not on the
    // package list: carrying the font does not let a package with that licence in.
    const repo = fileURLToPath(new URL('..', import.meta.url));
    expect(VENDORED_FILES).toEqual([
      { name: 'Pixelify Sans (font)', license: 'OFL-1.1', licenseFile: 'apps/web/src/fonts/OFL.txt' },
    ]);
    expect(filesNoticeText(repo)).toContain('SIL Open Font License, Version 1.1');
    expect(licenseAllowed('OFL-1.1')).toBe(false);
  });

  it('lists each name and version once, sorted, and writes a line per package before the texts', () => {
    const a = pkg({
      'package.json': JSON.stringify({ name: 'b-pkg', version: '1.0.0', license: 'MIT' }),
      LICENSE: 'B',
    });
    const b = pkg({
      'package.json': JSON.stringify({ name: 'a-pkg', version: '2.0.0', license: 'ISC' }),
      LICENSE: 'A',
    });
    const list = noticesOf([a, b, a]);
    expect(list.map((n) => `${n.name}@${n.version}`)).toEqual(['a-pkg@2.0.0', 'b-pkg@1.0.0']);
    expect(noticesText('T', list)).toBe(
      [
        '# T',
        '',
        'The packages below are carried in this build. Each keeps its own licence, whose text follows.',
        '',
        '- a-pkg 2.0.0 (ISC)',
        '- b-pkg 1.0.0 (MIT)',
        '',
        '## a-pkg 2.0.0',
        '',
        'License: ISC',
        '',
        'A',
        '',
        '## b-pkg 1.0.0',
        '',
        'License: MIT',
        '',
        'B',
        '',
        '',
      ].join('\n'),
    );
  });
});
