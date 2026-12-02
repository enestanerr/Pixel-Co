// Small pieces the commands share: the engine home, paths shown with `~`, waiting, and the
// one-line description of an agent's connection.
import path from 'node:path';
import { type Lang, type SetupAgent, t } from '@seyir/core';
import { agentDisplayName, resolveHome } from '@seyir/engine';
import type { CliIo } from './main.ts';

export function homeOf(io: CliIo): string {
  return resolveHome(io.env, io.home);
}

/** The path with the user's home shown as `~`, so pasted output carries no user name. */
export function tilde(io: CliIo, p: string): string {
  const home = path.resolve(io.home);
  const full = path.resolve(p);
  const win = (io.platform ?? process.platform) === 'win32';
  const same = win ? full.toLowerCase().startsWith(home.toLowerCase()) : full.startsWith(home);
  if (!same || (full.length > home.length && !/[\\/]/.test(full.charAt(home.length)))) return full;
  return `~${full.slice(home.length)}`;
}

export const sleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

/** Flags with no values; anything else is reported by the caller. */
export function flags(args: readonly string[], known: readonly string[]): { set: Set<string>; unknown?: string } {
  const set = new Set<string>();
  for (const a of args) {
    if (!known.includes(a)) return { set, unknown: a };
    set.add(a);
  }
  return { set };
}

const CHANNEL = {
  on: 'cli.channel.on',
  partial: 'cli.channel.partial',
  off: 'cli.channel.off',
  foreign: 'cli.channel.foreign',
  wrapped: 'cli.channel.wrapped',
} as const;

/**
 * The agents a status shows: Claude Code always, any other once its folder is there or it is connected,
 * so a person who uses one agent does not read lines about the others.
 */
export function shownAgents<A extends Pick<SetupAgent, 'agent' | 'installed' | 'level'>>(agents: readonly A[]): A[] {
  return agents.filter((a) => a.agent === 'claude-code' || a.installed || a.level > 0);
}

/**
 * One agent's connection. A channel that agent does not have is left out rather than shown as off
 * (Codex has no usage data channel, no agent but the first a status line; decision 0032 annex 11).
 */
export function agentLine(
  lang: Lang,
  a: Pick<SetupAgent, 'level' | 'channels'> & { agent?: SetupAgent['agent'] },
): string {
  const parts = [
    t(lang, 'cli.status.agent', {
      agent: agentDisplayName(a.agent ?? 'claude-code'),
      level: a.level,
      hooks: t(lang, CHANNEL[a.channels.hooks]),
    }),
  ];
  const { telemetry, statusLine } = a.channels;
  if (telemetry !== undefined) parts.push(t(lang, 'cli.status.telemetry', { state: t(lang, CHANNEL[telemetry]) }));
  if (statusLine !== undefined) parts.push(t(lang, 'cli.status.statusLine', { state: t(lang, CHANNEL[statusLine]) }));
  return parts.join(' · ');
}
