// Local bearer token (docs/20 §3): 32 random bytes made on first run, kept in
// `<home>/token`, readable by the user only, compared in constant time.
import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';
import { chmodSync, existsSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { TOKEN_FILE } from '../files.ts';

const TOKEN = /^[0-9a-f]{64}$/;

export function generateToken(): string {
  return randomBytes(32).toString('hex');
}

/**
 * Reads the token file, or writes a new one when it is missing or not a token. Either way
 * the file ends up readable by the user only: `mode` applies only when a file is created.
 */
export function loadOrCreateToken(home: string): string {
  const file = path.join(home, TOKEN_FILE);
  if (existsSync(file)) {
    const current = readFileSync(file, 'utf8').trim();
    if (TOKEN.test(current)) {
      chmodSync(file, 0o600);
      return current;
    }
  }
  const token = generateToken();
  writeFileSync(file, token, { mode: 0o600 });
  chmodSync(file, 0o600);
  return token;
}

const digest = (s: string) => createHash('sha256').update(s, 'utf8').digest();

/** Constant-time check of a token the client sent (the stream's first message). */
export function tokenMatches(given: string, token: string): boolean {
  // Hashing first makes both sides the same length, so the comparison leaks nothing.
  return given.length > 0 && timingSafeEqual(digest(given), digest(token));
}

/** Constant-time check of an `Authorization: Bearer <token>` header. */
export function bearerMatches(header: string | undefined | null, token: string): boolean {
  return tokenMatches(/^Bearer\s+(\S+)\s*$/i.exec(header ?? '')?.[1] ?? '', token);
}
