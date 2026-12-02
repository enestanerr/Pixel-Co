// Builds the desktop app (docs/21 §4, A13.2–A13.4, decision 0033). The steps:
// - The published package is gathered first (tools/pack.ts); the app carries it whole as
//   `resources/<cli>`, so the app and `npx <cli>` run the same engine.
// - The app's own code is two rolldown bundles: the main process `main.js` (ES module) and the
//   preload `preload.cjs` (a sandboxed preload cannot be a module).
// - electron-builder makes the unpacked app, and with `--installer` the Windows NSIS installer. Its
//   uninstaller also removes the start-at-login entry and the app's browser profile (A13.5).
// Electron's fuses are set for the shipped app:
// - no running as Node, no NODE_OPTIONS, no `--inspect`;
// - the app only from its asar file, whose integrity is checked;
// - no extra rights for `file:` pages;
// - cookies encrypted.
// No code signing: that is Enes's decision and cost (docs/21 §4); an unsigned installer meets
// SmartScreen. The release address for updates comes from `<prefix>UPDATE_FEED` at build time;
// without it the app says it has none.
//
// `node tools/desktop.ts [--installer]` writes dist/desktop/app and dist/desktop/release/.
import fs from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import { t } from '@seyir/core';
import { brand } from '@seyir/core/brand';
import { rolldown } from 'rolldown';
import { appIcon } from '../apps/desktop/src/icon.ts';
import { type RunResult, root, runNode } from './lib.ts';
import { bundledDirs, noticeProblems, noticesOf, noticesText } from './notices.ts';
import { NOTICES_FILE, STAGE, stage, VENDORED } from './pack.ts';

export const DESKTOP_ROOT = path.join(root, 'dist', 'desktop');
export const APP_DIR = path.join(DESKTOP_ROOT, 'app');
export const RELEASE_DIR = path.join(DESKTOP_ROOT, 'release');
const BUILD_DIR = path.join(DESKTOP_ROOT, 'build');
const UNINSTALL_FILE = 'uninstall.nsh';
/** The unpacked app's executable. */
export const DESKTOP_EXE = path.join(RELEASE_DIR, 'win-unpacked', `${brand.name}.exe`);
const DESKTOP_SRC = path.join(root, 'apps', 'desktop', 'src');

/** Packages of the desktop app's own (electron-builder, @electron/fuses), resolved from its folder. */
export const desktopRequire = createRequire(path.join(root, 'apps', 'desktop', 'package.json'));

/** The Electron version the repository installs for the app. */
export function electronVersion(): string {
  const pkg = JSON.parse(fs.readFileSync(desktopRequire.resolve('electron/package.json'), 'utf8')) as {
    version: string;
  };
  return pkg.version;
}

/** The fuses of the shipped app (decision 0033): every one set, so a new Electron cannot add one unset. */
export const FUSES = {
  runAsNode: false,
  enableCookieEncryption: true,
  enableNodeOptionsEnvironmentVariable: false,
  enableNodeCliInspectArguments: false,
  enableEmbeddedAsarIntegrityValidation: true,
  onlyLoadAppFromAsar: true,
  loadBrowserProcessSpecificV8Snapshot: false,
  grantFileProtocolExtraPrivileges: false,
} as const;

async function bundle(version: string): Promise<void> {
  fs.rmSync(APP_DIR, { recursive: true, force: true });
  fs.mkdirSync(APP_DIR, { recursive: true });
  const feed = process.env[`${brand.envPrefix}UPDATE_FEED`] ?? '';
  const main = await rolldown({
    input: path.join(DESKTOP_SRC, 'main.ts'),
    platform: 'node',
    // playwright-core: only the system browser loads it, which the app never uses (its own browser shoots).
    external: [/^node:/, 'electron', 'playwright-core'],
    transform: { define: { __UPDATE_FEED__: JSON.stringify(feed) } },
    logLevel: 'warn',
  });
  const mainOut = await main.write({
    dir: APP_DIR,
    format: 'esm',
    entryFileNames: 'main.js',
    chunkFileNames: '[name]-[hash].js',
  });
  await main.close();
  const preload = await rolldown({
    input: path.join(DESKTOP_SRC, 'preload.ts'),
    platform: 'node',
    external: ['electron'],
    logLevel: 'warn',
  });
  const preloadOut = await preload.write({ dir: APP_DIR, format: 'cjs', entryFileNames: 'preload.cjs' });
  await preload.close();
  // The app's own third-party code (electron-updater and what it needs); the package it carries has
  // its own notices, and Electron's come with Electron.
  const ids = [...mainOut.output, ...preloadOut.output].flatMap((o) => (o.type === 'chunk' ? o.moduleIds : []));
  const notices = noticesOf(bundledDirs(ids));
  const problems = noticeProblems(notices);
  if (problems.length > 0) throw new Error(`the app cannot carry:\n${problems.join('\n')}`);
  fs.mkdirSync(BUILD_DIR, { recursive: true });
  fs.writeFileSync(
    path.join(BUILD_DIR, NOTICES_FILE),
    noticesText(`Third-party licences in the ${brand.name} desktop app ${version}`, notices),
  );
  const manifest = {
    name: brand.cli,
    productName: brand.name,
    version,
    description: `${brand.name}: see what an AI coding agent is doing to your project, on your own computer.`,
    author: brand.name,
    license: 'Apache-2.0',
    type: 'module',
    main: 'main.js',
  };
  fs.writeFileSync(path.join(APP_DIR, 'package.json'), `${JSON.stringify(manifest, null, 2)}\n`);
  fs.writeFileSync(path.join(BUILD_DIR, 'icon.png'), appIcon(256));
  // With a byte-order mark: NSIS reads an include without one in the system's code page.
  const notice = (lang: 'tr' | 'en') => t(lang, 'desktop.uninstall.notice', { app: brand.name });
  fs.writeFileSync(
    path.join(BUILD_DIR, UNINSTALL_FILE),
    `\ufeff${uninstallScript(brand.appId)}${uninstallNotice({ tr: notice('tr'), en: notice('en') }, `.${brand.cli}`)}`,
  );
}

/**
 * The uninstaller's own step (an NSIS include; electron-builder inserts `customUnInstall` into its
 * uninstall section). Removing the app removes its start-at-login entry: the value the main process
 * writes under the person's Run key, named with the app id, and Windows' on/off mark for it. An update
 * runs the old uninstaller too; then the entry stays, as the new app does not write it again.
 * The engine home (`~/.<cli>`) is left alone: the backups that undo the agents' setup are there.
 */
export function uninstallScript(appId: string): string {
  if (!/^[A-Za-z0-9.-]+$/.test(appId)) throw new Error(`not an app id for the uninstaller: ${appId}`);
  return [
    '!macro customUnInstall',
    `  \${ifNot} \${isUpdated}`,
    `    DeleteRegValue HKCU "Software\\Microsoft\\Windows\\CurrentVersion\\Run" "${appId}"`,
    `    DeleteRegValue HKCU "Software\\Microsoft\\Windows\\CurrentVersion\\Explorer\\StartupApproved\\Run" "${appId}"`,
    `  \${endIf}`,
    '!macroend',
    '',
  ].join('\r\n');
}

/** NSIS text in quotes: `$` and quote marks escaped, one line. */
function nsisText(text: string): string {
  return text
    .replace(/[\r\n]+/g, ' ')
    .replace(/\$/g, '$$$$')
    .replace(/"/g, '$\\"')
    .replace(/`/g, '$\\`');
}

/**
 * The uninstaller's first question (an NSIS include; electron-builder inserts `customUnInit` into
 * `un.onInit`): what removing the app leaves behind, before anything is removed (security finding G12
 * and sade-dil finding D13 at the A13 gate). The agents' settings keep the entries setup wrote until
 * the person removes the connection, and the engine home keeps the records and backups. Cancel ends
 * the uninstaller. An update or a silent uninstall asks nothing. The words follow the Windows display
 * language (Turkish, else English); the home folder is NSIS's `$PROFILE`, filled in on the person's
 * machine.
 */
export function uninstallNotice(texts: { tr: string; en: string }, homeName: string): string {
  if (!/^\.[a-z0-9-]+$/.test(homeName)) throw new Error(`not a home folder name: ${homeName}`);
  const home = `$PROFILE\\${homeName}`;
  const line = (text: string) => nsisText(text).replace('{home}', () => home);
  return [
    '!macro customUnInit',
    `  \${ifNot} \${Silent}`,
    `  \${andIfNot} \${isUpdated}`,
    `    System::Call 'kernel32::GetUserDefaultUILanguage() i .r0'`,
    '    IntOp $0 $0 & 0x3FF',
    `    \${if} $0 == 31`,
    `      StrCpy $1 "${line(texts.tr)}"`,
    `    \${else}`,
    `      StrCpy $1 "${line(texts.en)}"`,
    `    \${endIf}`,
    '    MessageBox MB_OKCANCEL|MB_ICONINFORMATION "$1" IDOK uninstallNoticeGo',
    '    Quit',
    '    uninstallNoticeGo:',
    `  \${endIf}`,
    '!macroend',
    '',
  ].join('\r\n');
}

/**
 * The Windows installer's settings: per user, the installer's own folder, shortcuts, the app's browser
 * profile removed on uninstall, and the include with the uninstaller's own steps.
 */
export function nsisConfig(artifactName: string, include: string): Record<string, unknown> {
  return {
    oneClick: false,
    perMachine: false,
    // The folder is the installer's own (`%LOCALAPPDATA%\Programs\<name>`): the uninstaller removes
    // it whole, so a folder the person chose, with their own files in it, is never offered (security
    // finding G1 at the A13 gate; electron-builder adds the app's subfolder only when the chosen path
    // lacks the name, compared without case).
    allowToChangeInstallationDirectory: false,
    createDesktopShortcut: true,
    createStartMenuShortcut: true,
    shortcutName: brand.name,
    // The app's browser profile (`%APPDATA%\<name>`) goes on uninstall, not on update. The engine
    // home (`~/.<cli>`) is elsewhere and stays: it holds the person's data and the setup backups.
    deleteAppDataOnUninstall: true,
    include,
    artifactName,
  };
}

/** What this file uses of electron-builder 26 (its `out/index.d.ts`): the build call and the target maker. */
interface ElectronBuilder {
  build(options: {
    projectDir: string;
    targets: unknown;
    publish: 'never';
    config: Record<string, unknown>;
  }): Promise<string[]>;
  Platform: { WINDOWS: { createTarget(types: readonly string[], ...archs: number[]): unknown } };
  Arch: { x64: number };
}

export interface DesktopBuild {
  version: string;
  commit: string;
  /** The unpacked app's executable. */
  exe: string;
  /** The installer, with `installer: true`. */
  installer?: string;
}

/** Builds the app; `installer` adds the Windows NSIS installer to the unpacked app. */
export async function buildDesktop(opts: { installer?: boolean } = {}): Promise<DesktopBuild> {
  const built = await stage();
  await bundle(built.version);
  fs.rmSync(RELEASE_DIR, { recursive: true, force: true });
  const builder = desktopRequire('electron-builder') as ElectronBuilder;
  const artifact = `${brand.cli}-${built.version}-setup.\${ext}`;
  const files = await builder.build({
    projectDir: APP_DIR,
    targets: builder.Platform.WINDOWS.createTarget(
      opts.installer === true ? ['nsis', 'dir'] : ['dir'],
      builder.Arch.x64,
    ),
    publish: 'never',
    config: {
      appId: brand.appId,
      productName: brand.name,
      executableName: brand.name,
      electronVersion: electronVersion(),
      directories: { output: RELEASE_DIR, buildResources: BUILD_DIR },
      files: ['**/*'],
      // The package's own node_modules (its vendored packages) named apart: electron-builder leaves a
      // node_modules folder out of an extra resource otherwise.
      extraResources: [
        { from: STAGE, to: brand.cli, filter: ['**/*'] },
        { from: path.join(STAGE, 'node_modules'), to: path.join(brand.cli, 'node_modules'), filter: ['**/*'] },
        { from: path.join(BUILD_DIR, NOTICES_FILE), to: NOTICES_FILE },
      ],
      asar: true,
      npmRebuild: false,
      nodeGypRebuild: false,
      buildDependenciesFromSource: false,
      electronFuses: FUSES,
      win: {
        icon: path.join(BUILD_DIR, 'icon.png'),
        signAndEditExecutable: true,
      },
      nsis: nsisConfig(artifact, path.join(BUILD_DIR, UNINSTALL_FILE)),
    },
  });
  const exe = DESKTOP_EXE;
  if (!fs.existsSync(exe)) throw new Error(`the app was not built: ${exe} is missing`);
  // The engine loads these at start; an app without one would not start.
  const carried = path.join(RELEASE_DIR, 'win-unpacked', 'resources', brand.cli, 'node_modules');
  const missing = VENDORED.filter((v) => !fs.existsSync(path.join(carried, v.name, 'package.json'))).map((v) => v.name);
  if (missing.length > 0) throw new Error(`the app lacks the package's own modules: ${missing.join(', ')}`);
  const installer = files.find((f) => f.endsWith('.exe') && path.basename(f).startsWith(`${brand.cli}-`));
  return { version: built.version, commit: built.commit, exe, ...(installer ? { installer } : {}) };
}

/**
 * Builds the app in a child process. electron-builder sets the process's exit code on its way out
 * (measured: a code of 3 set after the build ended as 0), so a caller that reports its own code, the
 * gate and the e2e runner, builds apart. The app is then at `DESKTOP_EXE`.
 */
export function buildDesktopApart(opts: { installer?: boolean } = {}): RunResult {
  return runNode(path.join(root, 'tools', 'desktop.ts'), opts.installer === true ? ['--installer'] : [], {
    quiet: true,
  });
}

async function main(): Promise<number> {
  const built = await buildDesktop({ installer: process.argv.includes('--installer') });
  process.stdout.write(`${path.relative(root, built.exe)} · ${built.version} (${built.commit})\n`);
  if (built.installer) {
    const size = fs.statSync(built.installer).size;
    process.stdout.write(`${path.relative(root, built.installer)} · ${(size / 1024 / 1024).toFixed(1)} MB\n`);
  }
  return 0;
}

if (import.meta.main) process.exitCode = await main();
