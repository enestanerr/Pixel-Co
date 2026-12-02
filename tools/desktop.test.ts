// group: ENT-KURULUM
// The uninstaller's own step (tools/desktop.ts, A13.5): removing the app removes the start-at-login
// entry the app wrote, never on an update, and nothing else. Expected lines written by hand from the
// registry paths Windows and Electron use (Electron's setLoginItemSettings, `name`).
import { describe, expect, it } from 'vitest';
import { nsisConfig, uninstallNotice, uninstallScript } from './desktop.ts';

describe('[ENT-KURULUM] the installer settings', () => {
  it('installs per user into its own folder: no folder is offered, so uninstall never removes the person’s files', () => {
    // electron-builder's uninstaller removes the install folder whole (RMDir /r $INSTDIR); with a chosen
    // folder such as "D:\Seyir Defteri" that would be the person's own folder (security finding G1).
    const config = nsisConfig('acme-1.0.0-setup.exe', 'C:\\build\\uninstall.nsh');
    expect(config.allowToChangeInstallationDirectory).toBe(false);
    expect(config.perMachine).toBe(false);
    expect(config.oneClick).toBe(false);
    expect(config.deleteAppDataOnUninstall).toBe(true);
    expect(config.include).toBe('C:\\build\\uninstall.nsh');
    expect(config.artifactName).toBe('acme-1.0.0-setup.exe');
  });
});

describe('[ENT-KURULUM] the uninstaller says what stays before removing anything', () => {
  const texts = { tr: 'Türkçe: {home} kalır.', en: 'English: {home} stays.' };

  it('asks once, in the Windows display language, and quits on Cancel; an update or a silent run asks nothing', () => {
    expect(uninstallNotice(texts, '.acme').split('\r\n')).toEqual([
      '!macro customUnInit',
      `  \${ifNot} \${Silent}`,
      `  \${andIfNot} \${isUpdated}`,
      "    System::Call 'kernel32::GetUserDefaultUILanguage() i .r0'",
      '    IntOp $0 $0 & 0x3FF',
      `    \${if} $0 == 31`,
      '      StrCpy $1 "Türkçe: $PROFILE\\.acme kalır."',
      `    \${else}`,
      '      StrCpy $1 "English: $PROFILE\\.acme stays."',
      `    \${endIf}`,
      '    MessageBox MB_OKCANCEL|MB_ICONINFORMATION "$1" IDOK uninstallNoticeGo',
      '    Quit',
      '    uninstallNoticeGo:',
      `  \${endIf}`,
      '!macroend',
      '',
    ]);
  });

  it('a quote, a dollar sign or a line break in the words cannot end the string or name a variable', () => {
    const script = uninstallNotice({ tr: 'a "b" $INSTDIR `c`\r\nd', en: 'x' }, '.acme');
    expect(script).toContain('StrCpy $1 "a $\\"b$\\" $$INSTDIR $\\`c$\\` d"');
  });

  it('refuses a home folder name that is not a plain dot name', () => {
    expect(() => uninstallNotice(texts, 'acme')).toThrow(/not a home folder name/);
    expect(() => uninstallNotice(texts, '.acme" Quit')).toThrow(/not a home folder name/);
    expect(() => uninstallNotice(texts, '.$INSTDIR')).toThrow(/not a home folder name/);
  });
});

describe('[ENT-KURULUM] the uninstaller removes the start-at-login entry', () => {
  it('deletes the Run value and its on/off mark named with the app id, unless the uninstall is an update', () => {
    expect(uninstallScript('acme.desktop').split('\r\n')).toEqual([
      '!macro customUnInstall',
      `  \${ifNot} \${isUpdated}`,
      '    DeleteRegValue HKCU "Software\\Microsoft\\Windows\\CurrentVersion\\Run" "acme.desktop"',
      '    DeleteRegValue HKCU "Software\\Microsoft\\Windows\\CurrentVersion\\Explorer\\StartupApproved\\Run" "acme.desktop"',
      `  \${endIf}`,
      '!macroend',
      '',
    ]);
  });

  it('touches no folder and no other key', () => {
    const script = uninstallScript('acme.desktop');
    expect(script).not.toMatch(/RMDir|Delete\s|DeleteRegKey|\$PROFILE/);
  });

  it('refuses an id that would break out of the quoted value name', () => {
    expect(() => uninstallScript('acme" "x')).toThrow(/not an app id/);
    expect(() => uninstallScript('acme\r\nRMDir /r $PROFILE')).toThrow(/not an app id/);
    expect(() => uninstallScript('')).toThrow(/not an app id/);
  });
});
