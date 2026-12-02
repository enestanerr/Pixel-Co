// What a library is for, in both languages, from the embedded dictionary (docs/10 §8.1). A library
// the dictionary does not know has no sentence; the registry may fill it later, when allowed.
import { createRequire } from 'node:module';

export interface Purpose {
  tr: string;
  en: string;
}

type Table = Record<string, Record<string, Purpose>>;
let table: Table | undefined;

function load(): Table {
  try {
    return createRequire(import.meta.url)('../data/libraries.json') as Table;
  } catch {
    return {};
  }
}

/** `name` as the dictionary keys it: npm names as they are, Python names normalized (PEP 503). */
export function purposeOf(ecosystem: string, name: string): Purpose | undefined {
  table ??= load();
  const p = table[ecosystem]?.[name];
  return p && typeof p.tr === 'string' && typeof p.en === 'string' ? { tr: p.tr, en: p.en } : undefined;
}

/** How many entries the dictionary holds, per ecosystem. */
export function dictionarySize(): Record<string, number> {
  table ??= load();
  return Object.fromEntries(Object.entries(table).map(([k, v]) => [k, Object.keys(v).length]));
}
