// The engine's settings file and port (docs/04 §7). `SEYIR_PORT` wins over `config.json`, which
// wins over the default. The file also holds price rows over the agent's table (docs/07 §5) and the
// paths expected to answer anyone (`openEndpoints`, decision 0025), handed to every scan.
import fs from 'node:fs';
import path from 'node:path';
import { brand, envVar, PriceOverrides } from '@seyir/core';
import { CONFIG_FILE } from '../files.ts';

export interface EngineConfig {
  port?: number;
  /** Rows that replace or add to the agent's price table. */
  prices?: PriceOverrides;
  /** Paths that answer without a check of the caller on purpose (a health check, a webhook). */
  openEndpoints?: string[];
  /** Keys that were there but could not be read: the engine logs them and goes on without. */
  ignored?: string[];
}

export type PortSource = 'env' | 'config' | 'default';

/** Most `openEndpoints` entries, and the length of one (decision 0025). */
export const OPEN_ENDPOINTS_MAX = 100;
export const OPEN_ENDPOINT_CHARS = 200;

function parseOpenEndpoints(v: unknown): string[] | undefined {
  if (!Array.isArray(v) || v.length > OPEN_ENDPOINTS_MAX) return undefined;
  const out: string[] = [];
  for (const item of v) {
    if (typeof item !== 'string' || item.length === 0 || item.length > OPEN_ENDPOINT_CHARS) return undefined;
    out.push(item);
  }
  return out;
}

/** 0 asks the system for a free port (tests and side-by-side runs). */
function parsePort(v: unknown): number | undefined {
  const n = typeof v === 'string' && /^\d{1,5}$/.test(v.trim()) ? Number(v) : v;
  return typeof n === 'number' && Number.isInteger(n) && n >= 0 && n < 65_536 ? n : undefined;
}

/** `config.json`, or nothing when it is missing or not a JSON object. */
export function readConfig(home: string): EngineConfig {
  let value: unknown;
  try {
    value = JSON.parse(fs.readFileSync(path.join(home, CONFIG_FILE), 'utf8'));
  } catch {
    return {};
  }
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return {};
  const o = value as { port?: unknown; prices?: unknown; openEndpoints?: unknown };
  const port = parsePort(o.port);
  // A price block with one bad row is left out whole: half a table would price some models
  // with the person's numbers and the rest with ours, without saying which.
  const prices = o.prices === undefined ? undefined : PriceOverrides.safeParse(o.prices);
  // A list with one bad entry is left out whole, like the price block.
  const open = o.openEndpoints === undefined ? undefined : parseOpenEndpoints(o.openEndpoints);
  const ignored = [
    ...(prices && !prices.success ? ['prices'] : []),
    ...(o.openEndpoints !== undefined && open === undefined ? ['openEndpoints'] : []),
  ];
  return {
    ...(port === undefined ? {} : { port }),
    ...(prices?.success ? { prices: prices.data } : {}),
    ...(open === undefined ? {} : { openEndpoints: open }),
    ...(ignored.length > 0 ? { ignored } : {}),
  };
}

export function resolvePort(
  env: Readonly<Record<string, string | undefined>>,
  config: EngineConfig,
): { port: number; source: PortSource } {
  const fromEnv = parsePort(env[envVar.port]);
  if (fromEnv !== undefined) return { port: fromEnv, source: 'env' };
  if (config.port !== undefined) return { port: config.port, source: 'config' };
  return { port: brand.defaultPort, source: 'default' };
}
