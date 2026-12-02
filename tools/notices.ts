// The third-party notices of what ships (docs/20 §8, A13.5). The published package and the desktop
// app carry other people's code in two ways:
// - bundled into their own files;
// - vendored whole (`bundleDependencies`).
// Most of those licences ask that their text travel with the copy. Each built thing therefore gets
// a THIRD_PARTY_LICENSES.md listing every package in it: name, version, licence and the licence
// text. The licences are checked against a short list that allows redistribution without asking
// anything back, and a package that runs a script when installed is refused.
import fs from 'node:fs';
import path from 'node:path';

export interface Notice {
  name: string;
  version: string;
  license: string;
  /** The package's own licence file, or empty when it has none. */
  text: string;
  /** Install-time scripts the package declares (`preinstall`, `install`, `postinstall`). */
  installScripts: string[];
}

/**
 * Licences that allow use and redistribution with the notice kept, and nothing else asked. An SPDX
 * expression joining two of them with OR passes too.
 */
export const ALLOWED_LICENSES: ReadonlySet<string> = new Set([
  'MIT',
  'ISC',
  'Apache-2.0',
  'BSD-2-Clause',
  'BSD-3-Clause',
  '0BSD',
  'BlueOak-1.0.0',
  'CC0-1.0',
  'Unlicense',
]);

const INSTALL_SCRIPTS = ['preinstall', 'install', 'postinstall'] as const;
/** `LICENSE`, `LICENCE.md`, `LICENSE-MIT`, `COPYING.txt`...; not `license-checker.js`-like code files. */
const LICENSE_FILE = /^(licen[cs]e|copying)([-.](md|txt|mit|apache|bsd))*$/i;

/** The package folder a bundled module came from: the folder after its last `node_modules`. */
export function packageDirOf(id: string): string | undefined {
  const parts = id.replaceAll('\\', '/').split('/');
  const at = parts.lastIndexOf('node_modules');
  if (at < 0 || at + 1 >= parts.length) return undefined;
  const scoped = parts[at + 1]?.startsWith('@') === true;
  const end = at + (scoped ? 3 : 2);
  if (end > parts.length) return undefined;
  return parts.slice(0, end).join('/');
}

/** The licence a manifest names: the SPDX string, or the old `{ type }` and `licenses: [...]` forms. */
export function licenseOf(manifest: Record<string, unknown>): string {
  const one = manifest.license;
  if (typeof one === 'string') return one.trim();
  if (one !== null && typeof one === 'object' && typeof (one as { type?: unknown }).type === 'string') {
    return (one as { type: string }).type.trim();
  }
  const many = manifest.licenses;
  if (Array.isArray(many)) {
    const types = many
      .map((l) => (l !== null && typeof l === 'object' ? (l as { type?: unknown }).type : undefined))
      .filter((t): t is string => typeof t === 'string');
    if (types.length > 0) return types.length === 1 ? (types[0] ?? '') : `(${types.join(' OR ')})`;
  }
  return '';
}

/** Whether a licence string is on the list, alone or as an OR of listed ones. */
export function licenseAllowed(license: string): boolean {
  const bare = license.replace(/^\((.*)\)$/, '$1').trim();
  if (ALLOWED_LICENSES.has(bare)) return true;
  if (!/\sOR\s/.test(bare) || /\sAND\s/.test(bare) || /[()]/.test(bare)) return false;
  return bare.split(/\s+OR\s+/).some((part) => ALLOWED_LICENSES.has(part.trim()));
}

/** One package folder read: its manifest's name, version, licence and scripts, and its licence file. */
export function readNotice(dir: string): Notice | undefined {
  const file = path.join(dir, 'package.json');
  if (!fs.existsSync(file)) return undefined;
  const manifest = JSON.parse(fs.readFileSync(file, 'utf8')) as Record<string, unknown>;
  const name = typeof manifest.name === 'string' ? manifest.name : path.basename(dir);
  const version = typeof manifest.version === 'string' ? manifest.version : '';
  const scripts = (manifest.scripts ?? {}) as Record<string, unknown>;
  const licenseFile = fs.readdirSync(dir).find((f) => LICENSE_FILE.test(f));
  return {
    name,
    version,
    license: licenseOf(manifest),
    text: licenseFile === undefined ? '' : fs.readFileSync(path.join(dir, licenseFile), 'utf8').trim(),
    installScripts: INSTALL_SCRIPTS.filter((s) => typeof scripts[s] === 'string'),
  };
}

/** The notices of the given package folders, once each by name and version, sorted by name. */
export function noticesOf(dirs: Iterable<string>): Notice[] {
  const byKey = new Map<string, Notice>();
  for (const dir of dirs) {
    const n = readNotice(dir);
    if (n) byKey.set(`${n.name}@${n.version}`, n);
  }
  return [...byKey.values()].sort((a, b) => a.name.localeCompare(b.name) || a.version.localeCompare(b.version));
}

/** The package folders the bundle's modules came from (rolldown's `moduleIds` of every chunk). */
export function bundledDirs(moduleIds: Iterable<string>): Set<string> {
  const dirs = new Set<string>();
  for (const id of moduleIds) {
    // Virtual modules start with a NUL byte; they belong to no package.
    if (id.startsWith('\0')) continue;
    const dir = packageDirOf(id);
    if (dir !== undefined) dirs.add(dir);
  }
  return dirs;
}

/** What keeps a list of notices from shipping: an unlisted or missing licence, an install script. */
export function noticeProblems(notices: readonly Notice[]): string[] {
  const problems: string[] = [];
  for (const n of notices) {
    const id = `${n.name}@${n.version}`;
    if (n.license === '') problems.push(`${id}: no licence named`);
    else if (!licenseAllowed(n.license)) problems.push(`${id}: licence ${n.license} is not on the list`);
    if (n.installScripts.length > 0) problems.push(`${id}: runs ${n.installScripts.join(', ')} when installed`);
  }
  return problems;
}

/** A file carried whole that is not a package, with the file of its licence text. */
export interface VendoredFile {
  name: string;
  license: string;
  /** The licence text's file, from the repository's root. */
  licenseFile: string;
}

/**
 * Files carried whole that are not npm packages (decision 0036): the workshop's pixel font, under
 * the SIL Open Font License 1.1, whose text must travel with it. They are named one by one here; the
 * package licence list above is for packages and is not widened for them.
 */
export const VENDORED_FILES: readonly VendoredFile[] = [
  { name: 'Pixelify Sans (font)', license: 'OFL-1.1', licenseFile: 'apps/web/src/fonts/OFL.txt' },
];

/** The notices of the files carried whole: a line each, then each licence text. A missing text throws. */
export function filesNoticeText(root: string, files: readonly VendoredFile[] = VENDORED_FILES): string {
  if (files.length === 0) return '';
  const lines = [
    '# Files carried whole',
    '',
    'These files are not packages. Each keeps its own licence, whose text follows.',
    '',
    ...files.map((f) => `- ${f.name} (${f.license})`),
    '',
  ];
  for (const f of files) {
    const text = fs.readFileSync(path.join(root, f.licenseFile), 'utf8').trimEnd();
    lines.push(`## ${f.name}`, '', `License: ${f.license}`, '', text, '');
  }
  return `${lines.join('\n')}\n`;
}

/** The notices file: a line per package, then each licence text. */
export function noticesText(title: string, notices: readonly Notice[]): string {
  const lines = [
    `# ${title}`,
    '',
    'The packages below are carried in this build. Each keeps its own licence, whose text follows.',
    '',
    ...notices.map((n) => `- ${n.name} ${n.version} (${n.license})`),
    '',
  ];
  for (const n of notices) {
    lines.push(`## ${n.name} ${n.version}`, '', `License: ${n.license}`, '');
    lines.push(n.text === '' ? '(The package carries no licence file; its manifest names the licence above.)' : n.text);
    lines.push('');
  }
  return `${lines.join('\n')}\n`;
}
