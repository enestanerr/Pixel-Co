// group: GUV-YOL
// An agent's path brought to a root-relative one (`relativeTo`, docs/10 §11 "Yol kök dışındaysa yok
// sayılır"): Windows paths with drive letters in either case, backslashes and forward slashes, the
// drive root, another drive and case folding; and a case-blind macOS disk. Only strings are compared;
// nothing is read. Each expected path is worked out by hand: the part below the root, with forward
// slashes, in the agent's own spelling, or nothing when the path is not inside the root.
import { describe, expect, it } from 'vitest';
import { foldsCase, relativeTo } from '../src/map/paths.ts';

const SHOP = 'C:\\Users\\demo\\shop';

describe('[GUV-YOL] a Windows path inside C:\\Users\\demo\\shop', () => {
  it.each<[string, string | undefined, string | undefined]>([
    // [the agent's path, the session folder, the root-relative path]
    ['C:\\Users\\demo\\shop\\src\\app.ts', undefined, 'src/app.ts'],
    // The drive letter and the folders in another case: Windows folds case; the rest is kept as given.
    ['c:\\Users\\demo\\shop\\src\\app.ts', undefined, 'src/app.ts'],
    ['C:\\USERS\\DEMO\\SHOP\\Src\\App.ts', undefined, 'Src/App.ts'],
    // Forward slashes, and both kinds in one path.
    ['C:/Users/demo/shop/src/app.ts', undefined, 'src/app.ts'],
    ['c:/users/demo/shop\\src/lib\\db.ts', undefined, 'src/lib/db.ts'],
    // `.` and `..` that stay inside.
    ['C:\\Users\\demo\\shop\\src\\..\\lib\\.\\db.ts', undefined, 'lib/db.ts'],
    // Relative paths are taken from the session's folder; `\x` starts at that folder's drive root.
    ['src\\app.ts', 'C:\\Users\\demo\\shop', 'src/app.ts'],
    ['..\\lib\\db.ts', 'C:\\Users\\demo\\shop\\src', 'lib/db.ts'],
    ['\\Users\\demo\\shop\\README.md', 'C:\\Users\\demo\\shop\\src', 'README.md'],
  ])('%j (from %j) is %j', (raw, cwd, rel) => {
    expect(relativeTo(SHOP, raw, cwd, foldsCase(SHOP))).toBe(rel);
  });

  it.each<[string, string | undefined]>([
    // The root itself, with and without a trailing backslash: no file.
    ['C:\\Users\\demo\\shop', undefined],
    ['c:\\users\\demo\\shop\\', undefined],
    // The drive root, a parent, a sibling that shares the root's name as a prefix.
    ['C:\\', undefined],
    ['C:\\Users\\demo', undefined],
    ['C:\\Users\\demo\\shopping\\a.ts', undefined],
    ['C:\\Users\\demo\\shop\\..\\other\\a.ts', undefined],
    // The same folders on another drive.
    ['D:\\Users\\demo\\shop\\src\\app.ts', undefined],
    ['d:/users/demo/shop/src/app.ts', undefined],
    // Network and device paths, in either slash.
    ['\\\\server\\share\\shop\\src\\app.ts', undefined],
    ['//server/share/shop/src/app.ts', undefined],
    ['\\\\?\\C:\\Users\\demo\\shop\\src\\app.ts', undefined],
    // The NT and long forms, in either slash and any case, as the path or as the session folder.
    ['\\??\\UNC\\server\\share\\shop\\src\\app.ts', undefined],
    ['/??/unc/server/share/shop/src/app.ts', undefined],
    ['//?/UNC/server/share/shop/src/app.ts', undefined],
    ['\\??\\C:\\Users\\demo\\shop\\src\\app.ts', undefined],
    ['src\\app.ts', '\\??\\UNC\\server\\share\\shop'],
    ['src\\app.ts', '/??/UNC/server/share/shop'],
    // A drive-relative path (`C:src`) and an alternate stream are no name the map holds.
    ['C:src\\app.ts', 'C:\\Users\\demo\\shop'],
    ['C:\\Users\\demo\\shop\\src\\app.ts:secret', undefined],
    ['C:\\Users\\demo\\shop\\src\\app.ts.', undefined],
    // `\x` from a session folder on another drive lands on that drive.
    ['\\Users\\demo\\shop\\src\\app.ts', 'D:\\work'],
    // A relative path without a session folder, or from a network one.
    ['src\\app.ts', undefined],
    ['src\\app.ts', '\\\\server\\share\\shop'],
    // A clipped path.
    ['…\\shop\\src\\app.ts', undefined],
  ])('%j (from %j) is outside', (raw, cwd) => {
    expect(relativeTo(SHOP, raw, cwd, foldsCase(SHOP))).toBeUndefined();
  });

  it('the drive root as the root holds every path of its drive, none of another', () => {
    expect(relativeTo('C:\\', 'C:\\x\\y.ts', undefined, true)).toBe('x/y.ts');
    expect(relativeTo('C:\\', 'c:/X/Y.ts', undefined, true)).toBe('X/Y.ts');
    expect(relativeTo('C:\\', 'C:\\', undefined, true)).toBeUndefined();
    expect(relativeTo('C:\\', 'D:\\x\\y.ts', undefined, true)).toBeUndefined();
  });

  it('a root written with forward slashes and in another case compares the same', () => {
    expect(relativeTo('c:/users/demo/shop', 'C:\\Users\\demo\\shop\\src\\app.ts', undefined, true)).toBe('src/app.ts');
    expect(relativeTo('C:/Users/demo/shop/', 'C:\\Users\\demo\\shopping\\a.ts', undefined, true)).toBeUndefined();
  });

  it('Windows folds case whatever the platform says', () => {
    expect(foldsCase(SHOP, 'linux')).toBe(true);
    expect(foldsCase(SHOP, 'win32')).toBe(true);
  });
});

describe('[GUV-YOL] a POSIX path: case-blind on macOS, exact elsewhere', () => {
  const ROOT = '/Users/demo/shop';

  it('macOS folds case for the root and keeps the agent spelling below it', () => {
    const fold = foldsCase(ROOT, 'darwin');
    expect(fold).toBe(true);
    expect(relativeTo(ROOT, '/Users/demo/shop/Src/App.ts', undefined, fold)).toBe('Src/App.ts');
    expect(relativeTo(ROOT, '/users/DEMO/Shop/Src/App.ts', undefined, fold)).toBe('Src/App.ts');
    expect(relativeTo(ROOT, 'Src/App.ts', '/USERS/demo/shop', fold)).toBe('Src/App.ts');
    expect(relativeTo(ROOT, '/users/demo/shop/src/../lib/db.ts', undefined, fold)).toBe('lib/db.ts');
    // Outside, in any case: the root itself, a sibling sharing its name as a prefix, a climb out.
    expect(relativeTo(ROOT, '/USERS/DEMO/SHOP', undefined, fold)).toBeUndefined();
    expect(relativeTo(ROOT, '/users/demo/shop/', undefined, fold)).toBeUndefined();
    expect(relativeTo(ROOT, '/Users/demo/SHOPPING/a.ts', undefined, fold)).toBeUndefined();
    expect(relativeTo(ROOT, '/Users/demo/shop/../other/a.ts', undefined, fold)).toBeUndefined();
    expect(relativeTo(ROOT, '//server/share/a.ts', undefined, fold)).toBeUndefined();
    // The disk's root as the root.
    expect(relativeTo('/', '/Etc/Hosts', undefined, fold)).toBe('Etc/Hosts');
  });

  it('hostile paths cost milliseconds on both kinds of root', () => {
    // 300 climbs out of the Windows root land on C:\x; 200 steps down and back up land on Y.
    const win = `${SHOP}\\${'..\\'.repeat(300)}x`;
    const mac = `${ROOT}/${'x/../'.repeat(200)}Y`;
    expect([win.length, mac.length].every((n) => n <= 1024)).toBe(true);
    const started = performance.now();
    for (let i = 0; i < 5000; i++) {
      expect(relativeTo(SHOP, win, undefined, true)).toBeUndefined();
      expect(relativeTo(ROOT, mac, undefined, true)).toBe('Y');
    }
    expect(performance.now() - started).toBeLessThan(2000);
  });

  it('Linux compares with case', () => {
    const fold = foldsCase(ROOT, 'linux');
    expect(fold).toBe(false);
    expect(relativeTo(ROOT, '/Users/demo/shop/Src/App.ts', undefined, fold)).toBe('Src/App.ts');
    expect(relativeTo(ROOT, '/users/demo/shop/src/app.ts', undefined, fold)).toBeUndefined();
    expect(relativeTo(ROOT, '/Users/demo/Shop/src/app.ts', undefined, fold)).toBeUndefined();
  });
});
