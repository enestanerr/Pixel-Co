// File names inside the engine home (docs/04 §7).
// The brand module alone: the hook forwarder loads this file and must start fast (decision 0032 annex 3).
import { brand } from '@seyir/core/brand';

export const DB_FILE = `${brand.cli}.db`;
export const TOKEN_FILE = 'token';
export const CONFIG_FILE = 'config.json';
export const LOCK_FILE = 'engine.lock';
export const BACKUPS_DIR = 'backups';
export const LOG_DIR = 'logs';
export const LOG_FILE = 'engine.log';
