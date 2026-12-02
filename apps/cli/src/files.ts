// The files the CLI serves, found from its own place. In the repository these are the built workshop
// and the recorded demo flow; tools/pack.ts rewrites both paths for the package's layout, where they
// sit beside `dist/` (decision 0033).
import { fileURLToPath } from 'node:url';

export const webRoot = fileURLToPath(new URL('../../web/dist/', import.meta.url));
export const demoFile = fileURLToPath(new URL('../../../fixtures/replays/alt-ajan-izin.jsonl', import.meta.url));
