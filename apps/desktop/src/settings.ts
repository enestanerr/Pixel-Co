// The desktop app's own settings file, `desktop.json` in the engine home (decision 0033): read
// tolerantly (policy.ts), written whole to a temporary file and renamed, so a crash never leaves half a
// file. Only the person's three choices are in it.
import fs from 'node:fs';
import path from 'node:path';
import { type DesktopSettings, parseSettings } from './policy.ts';

export const SETTINGS_FILE = 'desktop.json';

export function readSettings(home: string): DesktopSettings {
  try {
    return parseSettings(fs.readFileSync(path.join(home, SETTINGS_FILE), 'utf8'));
  } catch {
    return parseSettings(undefined);
  }
}

export function writeSettings(home: string, settings: DesktopSettings): void {
  const file = path.join(home, SETTINGS_FILE);
  const tmp = `${file}.${process.pid}.tmp`;
  fs.writeFileSync(tmp, `${JSON.stringify(settings, null, 2)}\n`, { mode: 0o600 });
  fs.renameSync(tmp, file);
}
