// The format guard (docs/06 §8). Per channel it counts the records that came, the ones the
// adapter recognised, the event names it did not know and the required fields it found missing.
// The rate is taken over the last 200 records; under 80% over at least 20 records the channel is
// marked low, and the workshop and `doctor` say the agent may have been updated. It also keeps
// the newest event time per channel and the agent version its own data reports. Claude Code's channels
// keep their plain names; another agent's are kept apart under `<agent>:<channel>` (decision 0032 annex 4),
// so a Codex hook never counts as Claude Code's.
import {
  type AgentKind,
  AgentVersion,
  type Channel,
  type Clock,
  type FormatChannel,
  type FormatCheck,
  isRecognized,
  type NameCount,
  type SeyirEvent,
} from '@seyir/core';

export interface GuardOptions {
  clock: Clock;
  /** Records the rate is taken over (200). */
  window?: number;
  /** Under this share the channel is low (0.8). */
  threshold?: number;
  /** Fewer records than this never make a channel low (20). */
  minSample?: number;
  /** Called when an agent reports a version it did not report before. */
  onVersion?: (v: AgentVersion) => void;
}

interface State {
  agent: AgentKind;
  channel: Channel;
  received: number;
  recognized: number;
  /** Verdicts of the last records, oldest first. */
  ring: boolean[];
  /** Transcript imports are judged per import, not per record. */
  batch?: { lines: number; recognized: number };
  unknown: Map<string, number>;
  missing: Map<string, number>;
  invalid: Map<string, number>;
  lastRecordAt?: number;
}

/** Distinct names kept per list; the rest are counted under `<other>`. */
const MAX_NAMES = 50;
/** Names shown per list in a report. */
const SHOWN = 10;

/** Claude Code's channels by their plain name, as before A12; any other agent's apart. */
function keyOf(agent: AgentKind, channel: Channel): string {
  return agent === 'claude-code' || agent === 'unknown' ? channel : `${agent}:${channel}`;
}

function bump(map: Map<string, number>, name: string): void {
  const key = map.has(name) || map.size < MAX_NAMES ? name : '<other>';
  map.set(key, (map.get(key) ?? 0) + 1);
}

function top(map: Map<string, number>): NameCount[] {
  return [...map.entries()]
    .map(([name, count]) => ({ name, count }))
    .sort((a, b) => b.count - a.count || a.name.localeCompare(b.name))
    .slice(0, SHOWN);
}

export class FormatGuard {
  private readonly clock: Clock;
  private readonly window: number;
  private readonly threshold: number;
  private readonly minSample: number;
  private readonly onVersion: (v: AgentVersion) => void;
  private readonly channels = new Map<string, State>();
  private readonly lastEvent = new Map<string, number>();
  private readonly versions = new Map<AgentKind, AgentVersion>();

  constructor(opts: GuardOptions) {
    this.clock = opts.clock;
    this.window = opts.window ?? 200;
    this.threshold = opts.threshold ?? 0.8;
    this.minSample = opts.minSample ?? 20;
    this.onVersion = opts.onVersion ?? (() => {});
  }

  private state(channel: Channel, agent: AgentKind): State {
    const key = keyOf(agent, channel);
    let s = this.channels.get(key);
    if (!s) {
      s = {
        agent,
        channel,
        received: 0,
        recognized: 0,
        ring: [],
        unknown: new Map(),
        missing: new Map(),
        invalid: new Map(),
      };
      this.channels.set(key, s);
    }
    return s;
  }

  /** One record as its adapter saw it. */
  note(channel: Channel, check: FormatCheck, agent: AgentKind = 'claude-code'): void {
    const s = this.state(channel, agent);
    const ok = isRecognized(check);
    s.received++;
    if (ok) s.recognized++;
    s.ring.push(ok);
    if (s.ring.length > this.window) s.ring.shift();
    s.lastRecordAt = this.clock.now();
    if (check.invalid) bump(s.invalid, check.invalid);
    else if (check.unknown) bump(s.unknown, check.name ?? '<?>');
    else if (check.missing) bump(s.missing, check.name ? `${check.name}.${check.missing}` : check.missing);
  }

  noteMany(channel: Channel, checks: readonly FormatCheck[], agent: AgentKind = 'claude-code'): void {
    for (const c of checks) this.note(channel, c, agent);
  }

  /** An import of session logs: the rate of its lines is the transcript channel's rate. */
  noteImport(lines: number, recognized: number, agent: AgentKind = 'claude-code'): void {
    if (lines <= 0) return;
    const s = this.state('transcript', agent);
    s.received += lines;
    s.recognized += recognized;
    s.batch = { lines, recognized };
    s.lastRecordAt = this.clock.now();
  }

  /**
   * Lines of a file read live (Codex's session file, decision 0032 item 1): each line is one record of
   * the channel, judged over the window like a hook body. Only the share matters, so a pass longer than
   * the window keeps it at the window's length. The live rate is the channel's rate from then on.
   */
  noteLines(channel: Channel, lines: number, recognized: number, agent: AgentKind): void {
    if (!(lines > 0)) return;
    const s = this.state(channel, agent);
    const good = Math.max(0, Math.min(recognized, lines));
    s.received += lines;
    s.recognized += good;
    delete s.batch;
    const n = Math.min(lines, this.window);
    const kept = Math.round((good * n) / lines);
    for (let i = 0; i < n; i++) s.ring.push(i < kept);
    while (s.ring.length > this.window) s.ring.shift();
    s.lastRecordAt = this.clock.now();
  }

  /** Whether a channel's rate is under the threshold now (`report`'s `low`). */
  isLow(channel: Channel, agent: AgentKind): boolean {
    const s = this.channels.get(keyOf(agent, channel));
    return s !== undefined && this.judge(s).low;
  }

  private judge(s: State): { window: number; rate?: number; low: boolean } {
    const window = s.batch ? s.batch.lines : s.ring.length;
    const good = s.batch ? s.batch.recognized : s.ring.filter(Boolean).length;
    const rate = window > 0 ? good / window : undefined;
    return {
      window,
      ...(rate !== undefined ? { rate } : {}),
      low: rate !== undefined && window >= this.minSample && rate < this.threshold,
    };
  }

  /** The newest event time per channel, from the events the pipeline stored. */
  observe(event: SeyirEvent): void {
    const key = keyOf(event.agent, event.channel);
    const prev = this.lastEvent.get(key);
    if (prev === undefined || event.ts > prev) this.lastEvent.set(key, event.ts);
  }

  /** A version the agent's own data reports (status line `version`, telemetry resource). */
  seeVersion(agent: AgentKind, version: string, channel: Channel): void {
    const prev = this.versions.get(agent);
    const v: AgentVersion = { agent, version, channel, seenAt: this.clock.now() };
    this.versions.set(agent, v);
    if (prev?.version !== version) this.onVersion(v);
  }

  /** A version stored by an earlier run; it does not count as a change. */
  restoreVersion(value: unknown): void {
    const v = AgentVersion.safeParse(value);
    if (v.success && !this.versions.has(v.data.agent)) this.versions.set(v.data.agent, v.data);
  }

  agents(): AgentVersion[] {
    return [...this.versions.values()].sort((a, b) => a.agent.localeCompare(b.agent));
  }

  lastEventAt(): Record<string, number> {
    return Object.fromEntries([...this.lastEvent.entries()].sort(([a], [b]) => a.localeCompare(b)));
  }

  report(): FormatChannel[] {
    return [...this.channels.entries()]
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([, s]) => {
        const { window, rate, low } = this.judge(s);
        return {
          channel: s.channel,
          ...(s.agent !== 'claude-code' ? { agent: s.agent } : {}),
          received: s.received,
          recognized: s.recognized,
          window,
          ...(rate !== undefined ? { rate } : {}),
          low,
          unknownNames: top(s.unknown),
          missingFields: top(s.missing),
          invalid: top(s.invalid),
          ...(s.lastRecordAt !== undefined ? { lastRecordAt: s.lastRecordAt } : {}),
        };
      });
  }
}
