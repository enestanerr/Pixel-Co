// `doctor` (docs/04 §5): what to paste when reporting a problem. Versions, the data folder, the
// port and where it came from, the engine's state, the database size, the agent connection and,
// when the engine answers, its health, each channel's last event and the format guard (docs/06 §8).
// Paths show the home folder as `~`; the token itself is never printed.
// `doctor --rebuild` writes the session summaries and usage rollups again from the stored events
// (docs/05 §5); it runs only while the engine is stopped.
import fs from 'node:fs';
import path from 'node:path';
import { AgentKind, brand, formatDuration, type Health, type Lang, type MessageKey, t } from '@seyir/core';
import {
  agentDisplayName,
  claudeCodeDisplayName,
  DB_FILE,
  EngineClient,
  isAlive,
  MemoryStore,
  readConfig,
  readLock,
  readToken,
  rebuildStore,
  renderSetupNote,
  resolvePort,
  SetupService,
  SystemClock,
  UlidSource,
} from '@seyir/engine';
import { agentLine, homeOf, tilde } from './common.ts';
import { type CliIo, version } from './main.ts';

function size(lang: Lang, bytes: number): string {
  const n = new Intl.NumberFormat(lang === 'tr' ? 'tr-TR' : 'en-US', { maximumFractionDigits: 1 });
  if (bytes < 1024 * 1024) return `${n.format(bytes / 1024)} KB`;
  return `${n.format(bytes / (1024 * 1024))} MB`;
}

function runRebuild(io: CliIo, lang: Lang): number {
  const home = homeOf(io);
  const lock = readLock(home);
  if (lock && isAlive(lock.pid)) {
    io.err(t(lang, 'cli.doctor.rebuild.running', { cli: brand.cli }));
    return 1;
  }
  if (!fs.existsSync(path.join(home, DB_FILE))) {
    io.out(t(lang, 'cli.doctor.rebuild.empty'));
    return 0;
  }
  const r = rebuildStore(home);
  io.out(t(lang, 'cli.doctor.rebuild.done', { sessions: r.sessions, events: r.events }));
  return 0;
}

export async function runDoctor(args: readonly string[], io: CliIo, lang: Lang): Promise<number> {
  if (args.length === 1 && args[0] === '--rebuild') return runRebuild(io, lang);
  if (args.length > 0) {
    io.err(t(lang, 'cli.error.unknownOption', { option: args.find((a) => a !== '--rebuild') ?? args[0] ?? '' }));
    return 2;
  }
  const home = homeOf(io);
  const platform = io.platform ?? process.platform;
  io.out(
    t(lang, 'cli.doctor.version', {
      app: brand.name,
      version,
      node: process.version,
      platform: `${platform}-${process.arch}`,
    }),
  );
  io.out(t(lang, 'cli.doctor.home', { dir: tilde(io, home) }));
  const token = readToken(home);
  io.out(t(lang, 'cli.doctor.token', { state: t(lang, token ? 'cli.doctor.present' : 'cli.doctor.missing') }));
  const port = resolvePort(io.env, readConfig(home));
  io.out(t(lang, 'cli.doctor.port', { port: port.port, source: t(lang, `cli.doctor.source.${port.source}`) }));

  const lock = readLock(home);
  let client: EngineClient | undefined;
  if (!lock) io.out(t(lang, 'cli.doctor.engine.stopped'));
  else if (!isAlive(lock.pid)) io.out(t(lang, 'cli.doctor.engine.stale', { pid: lock.pid }));
  else if (lock.maintenance) io.out(t(lang, 'cli.doctor.engine.maintenance', { pid: lock.pid }));
  else {
    const candidate = token ? new EngineClient({ port: lock.port, token }, 2000) : undefined;
    const answer = candidate ? await candidate.setupStatus(lang) : undefined;
    if (answer?.ok) {
      client = candidate;
      io.out(t(lang, 'cli.doctor.engine.running', { pid: lock.pid, port: lock.port }));
    } else {
      io.out(t(lang, 'cli.doctor.engine.noAnswer', { pid: lock.pid, port: lock.port }));
    }
  }

  const db = path.join(home, DB_FILE);
  io.out(
    t(lang, 'cli.doctor.store', {
      size: fs.existsSync(db) ? size(lang, fs.statSync(db).size) : t(lang, 'cli.doctor.missing'),
    }),
  );

  // The agent connection, from the engine when it answers, from the files otherwise.
  const remote = client ? await client.setupStatus(lang) : undefined;
  const agents =
    remote?.ok === true
      ? remote.data.agents
      : (() => {
          const clock = new SystemClock();
          const s = new SetupService({
            store: new MemoryStore(),
            clock,
            ids: new UlidSource(clock),
            token: token ?? '',
            port: () => port.port,
            home,
            env: io.env,
            userHome: io.home,
            platform,
          }).status();
          return [{ ...s, warnings: s.warnings.map((w) => renderSetupNote(lang, w)) }];
        })();
  for (const a of agents) {
    io.out(
      t(lang, 'cli.doctor.settings', {
        file: tilde(io, a.settingsFile),
        state: t(lang, `cli.doctor.settings.${a.file}`),
      }),
    );
    io.out(agentLine(lang, a));
    for (const w of a.warnings) io.out(t(lang, 'cli.setup.warning', { text: w.text }));
  }

  // The engine's own state and the format guard (docs/04 §11, docs/06 §8), when it answers.
  const health = client ? await client.health() : undefined;
  if (health?.ok) printHealth(io, lang, health.data, Date.now());
  return 0;
}

const CHANNEL_KEY: Readonly<Record<string, MessageKey>> = {
  hook: 'cli.doctor.channel.hook',
  otel: 'cli.doctor.channel.otel',
  statusline: 'cli.doctor.channel.statusline',
  transcript: 'cli.doctor.channel.transcript',
};

function duration(ms: number): string {
  const s = Math.floor(ms / 1000);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${Math.floor(s / 3600)}:${pad(Math.floor(s / 60) % 60)}:${pad(s % 60)}`;
}

function printHealth(io: CliIo, lang: Lang, h: Health, now: number): void {
  const n = new Intl.NumberFormat(lang === 'tr' ? 'tr-TR' : 'en-US', { maximumFractionDigits: 1 });
  const channel = (c: string) => {
    const key = CHANNEL_KEY[c];
    return key ? t(lang, key) : c;
  };
  // Claude Code's channels by their name; another agent's after that agent's name (decision 0032 annex 4).
  const where = (c: string, agent?: AgentKind) =>
    agent === undefined || agent === 'claude-code' ? channel(c) : `${agentDisplayName(agent)} · ${channel(c)}`;
  // `lastEventAt` keys: `hook` for Claude Code, `<agent>:hook` for any other.
  const fromKey = (key: string) => {
    const i = key.indexOf(':');
    if (i < 0) return where(key);
    const agent = AgentKind.safeParse(key.slice(0, i));
    return agent.success ? where(key.slice(i + 1), agent.data) : key;
  };
  const names = (list: readonly { name: string; count: number }[]) =>
    list.map((x) => `${x.name} ×${n.format(x.count)}`).join(', ');
  io.out(
    t(lang, 'cli.doctor.uptime', {
      uptime: duration(h.uptimeMs),
      queue: n.format(h.queue),
      dropped: n.format(h.dropped),
    }),
  );
  const version = h.agents.find((a) => a.agent === 'claude-code');
  io.out(
    version
      ? t(lang, 'cli.doctor.agentVersion', {
          agent: claudeCodeDisplayName,
          version: version.version,
          channel: channel(version.channel),
        })
      : t(lang, 'cli.doctor.agentVersion.unknown', { agent: claudeCodeDisplayName }),
  );
  for (const v of h.agents) {
    if (v.agent === 'claude-code') continue;
    const params = { agent: agentDisplayName(v.agent), version: v.version, channel: channel(v.channel) };
    io.out(t(lang, 'cli.doctor.agentVersion', params));
  }
  for (const [c, at] of Object.entries(h.lastEventAt)) {
    io.out(t(lang, 'cli.doctor.lastEvent', { channel: fromKey(c), ago: formatDuration(Math.max(0, now - at), lang) }));
  }
  for (const f of h.format) {
    io.out(
      t(lang, 'cli.doctor.format', {
        channel: where(f.channel, f.agent),
        rate: n.format((f.rate ?? 0) * 100),
        window: n.format(f.window),
        received: n.format(f.received),
      }),
    );
    if (f.low) {
      const agent = agentDisplayName(f.agent ?? 'claude-code');
      io.out(t(lang, 'cli.doctor.format.low', { channel: channel(f.channel), agent }));
    }
    if (f.unknownNames.length > 0)
      io.out(`  ${t(lang, 'cli.doctor.format.unknown', { names: names(f.unknownNames) })}`);
    if (f.missingFields.length > 0)
      io.out(`  ${t(lang, 'cli.doctor.format.missing', { names: names(f.missingFields) })}`);
    if (f.invalid.length > 0) io.out(`  ${t(lang, 'cli.doctor.format.invalid', { names: names(f.invalid) })}`);
  }
}
