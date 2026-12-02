// The engine token as the command line reads it: from the engine home, never created here.
import fs from 'node:fs';
import path from 'node:path';
import { TOKEN_FILE } from '../files.ts';

/** The token file's value, without creating one. */
export function readToken(home: string): string | undefined {
  try {
    const value = fs.readFileSync(path.join(home, TOKEN_FILE), 'utf8').trim();
    return /^[0-9a-f]{64}$/.test(value) ? value : undefined;
  } catch {
    return undefined;
  }
}
