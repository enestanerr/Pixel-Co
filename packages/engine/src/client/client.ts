import {
  AlertList,
  AuthCode,
  EngineStopping,
  type EventKind,
  EventPage,
  FeedPage,
  GuardState,
  Health,
  ImportResult,
  type Lang,
  LimitsReport,
  Problem,
  ProjectList,
  type ReportRequest,
  SessionPage,
  SessionSummary,
  type SetupAgentKind,
  SetupApplied,
  SetupPlan,
  type SetupPlanRequest,
  SetupStatus,
} from '@seyir/core';
import type { z } from 'zod';
import { liveEngineLock } from '../runtime/lock.ts';
import { CODE_PATH } from '../server/auth.ts';
import { ENGINE_STOP_PATH, IMPORT_PATH } from '../server/control.ts';
import { GUARD_PATH } from '../server/guard.ts';
import { HEALTH_PATH } from '../server/health.ts';
import { projectReportsPath, REPORTS_PATH } from '../server/reports.ts';
import { contractPath, SETUP_PATH } from '../server/setup.ts';
import { readToken } from './token.ts';

export interface EngineRef {
  port: number;
  token: string;
  pid?: number;
}

export type Reply<T> =
  | { ok: true; status: number; data: T }
  | { ok: false; status: number | undefined; code?: string; detail?: string };

export { readToken } from './token.ts';

/**
 * The engine this home's lock names, when its process is alive and the token is readable. A maintenance
 * lock (records being deleted or rebuilt) names no engine: nothing is sent while it is held.
 */
export function findEngine(home: string): EngineRef | undefined {
  const lock = liveEngineLock(home);
  if (!lock) return undefined;
  const token = readToken(home);
  return token ? { port: lock.port, token, pid: lock.pid } : undefined;
}

/** How long `setupApply` waits: the level 3 commands (three, up to two minutes each) and the writes. */
export const SETUP_APPLY_TIMEOUT_MS = 7 * 60 * 1000;

/** How long `report` waits: the diff and the scorecard may take a while, the screenshots are read. */
export const REPORT_TIMEOUT_MS = 60 * 1000;

/** A report file as the engine answered it, for the caller to write where the person asked. */
export interface ReportFile {
  bytes: Uint8Array;
  /** The file name the engine suggests (`Content-Disposition`). */
  fileName?: string;
  contentType: string;
}

export function engineUrl(port: number): string {
  return `http://127.0.0.1:${port}`;
}

/** The address that signs a browser in with a one-time code (docs/18 §1). */
export function signInUrl(port: number, code: string): string {
  return `${engineUrl(port)}/#/auth?t=${encodeURIComponent(code)}`;
}

export class EngineClient {
  private readonly ref: EngineRef;
  private readonly timeoutMs: number;

  constructor(ref: EngineRef, timeoutMs = 5000) {
    this.ref = ref;
    this.timeoutMs = timeoutMs;
  }

  private async call<S extends z.ZodType>(
    method: 'GET' | 'POST',
    route: string,
    schema: S,
    body?: unknown,
    timeoutMs = this.timeoutMs,
  ): Promise<Reply<z.infer<S>>> {
    let res: Response;
    try {
      res = await fetch(`${engineUrl(this.ref.port)}${route}`, {
        method,
        headers: {
          authorization: `Bearer ${this.ref.token}`,
          ...(body === undefined ? {} : { 'content-type': 'application/json' }),
        },
        ...(body === undefined ? {} : { body: JSON.stringify(body) }),
        signal: AbortSignal.timeout(timeoutMs),
      });
    } catch {
      return { ok: false, status: undefined };
    }
    let json: unknown;
    try {
      json = await res.json();
    } catch {
      json = undefined;
    }
    if (res.ok) {
      const parsed = schema.safeParse(json);
      return parsed.success ? { ok: true, status: res.status, data: parsed.data } : { ok: false, status: res.status };
    }
    const p = Problem.safeParse(json);
    return {
      ok: false,
      status: res.status,
      ...(p.success ? { code: p.data.code, ...(p.data.detail ? { detail: p.data.detail } : {}) } : {}),
    };
  }

  authCode() {
    return this.call('POST', CODE_PATH, AuthCode);
  }

  health() {
    return this.call('GET', HEALTH_PATH, Health);
  }

  projects() {
    return this.call('GET', '/api/v1/projects', ProjectList);
  }

  /** A project's sessions, newest first (one page). */
  sessions(projectId: string, limit = 50) {
    return this.call('GET', `/api/v1/projects/${encodeURIComponent(projectId)}/sessions?limit=${limit}`, SessionPage);
  }

  session(id: string) {
    return this.call('GET', `/api/v1/sessions/${encodeURIComponent(id)}`, SessionSummary);
  }

  /** A session's events, newest first (one page), optionally of some kinds only. */
  events(sessionId: string, kinds: readonly EventKind[] = [], limit = 500) {
    const kind = kinds.length > 0 ? `&kind=${kinds.join(',')}` : '';
    return this.call(
      'GET',
      `/api/v1/sessions/${encodeURIComponent(sessionId)}/events?limit=${limit}${kind}`,
      EventPage,
    );
  }

  /** The narrator's newest page of a session (docs/08 §5). */
  feed(sessionId: string, lang: Lang) {
    return this.call('GET', `/api/v1/sessions/${encodeURIComponent(sessionId)}/feed?lang=${lang}`, FeedPage);
  }

  /** A project's open alerts, the account's among them. */
  alerts(projectId: string) {
    return this.call('GET', `/api/v1/projects/${encodeURIComponent(projectId)}/alerts`, AlertList);
  }

  /** The limit windows: latest reading and forecast (docs/09 §5). */
  limits() {
    return this.call('GET', '/api/v1/limits', LimitsReport);
  }

  /** The safety belt: the levels, whether its hooks are installed, this run's allowances (decision 0031). */
  guard() {
    return this.call('GET', GUARD_PATH, GuardState);
  }

  setupStatus(lang: Lang) {
    return this.call('GET', `${SETUP_PATH}?lang=${lang}`, SetupStatus);
  }

  setupPlan(req: SetupPlanRequest, lang: Lang) {
    return this.call('POST', `${SETUP_PATH}/plan?lang=${lang}`, SetupPlan, req);
  }

  setupUndo(lang: Lang, agent: SetupAgentKind = 'claude-code') {
    return this.call('POST', `${SETUP_PATH}/undo?lang=${lang}`, SetupPlan, { agent });
  }

  /** A level 3 plan runs the agent's `plugin` commands first, each up to two minutes: hence the long wait. */
  setupApply(planId: string) {
    return this.call('POST', `${SETUP_PATH}/apply`, SetupApplied, { planId }, SETUP_APPLY_TIMEOUT_MS);
  }

  /** The contract section of the project at `root` (docs/12 §6); applied with `setupApply`. */
  contractPlan(projectId: string, root: string, lang: Lang) {
    return this.call('POST', `${contractPath(projectId)}/plan?lang=${lang}`, SetupPlan, { root });
  }

  contractUndo(projectId: string, root: string, lang: Lang) {
    return this.call('POST', `${contractPath(projectId)}/undo?lang=${lang}`, SetupPlan, { root });
  }

  importNow(dir?: string) {
    return this.call('POST', IMPORT_PATH, ImportResult, dir ? { dir } : {}, 10 * 60 * 1000);
  }

  stop() {
    return this.call('POST', ENGINE_STOP_PATH, EngineStopping);
  }

  /** A report as a file (decision 0031 item 16): a day's needs no project, the others do. */
  async report(req: ReportRequest, projectId?: string): Promise<Reply<ReportFile>> {
    const route = projectId === undefined ? REPORTS_PATH : projectReportsPath(projectId);
    let res: Response;
    let bytes: Uint8Array;
    try {
      res = await fetch(`${engineUrl(this.ref.port)}${route}`, {
        method: 'POST',
        headers: { authorization: `Bearer ${this.ref.token}`, 'content-type': 'application/json' },
        body: JSON.stringify(req),
        signal: AbortSignal.timeout(REPORT_TIMEOUT_MS),
      });
      bytes = new Uint8Array(await res.arrayBuffer());
    } catch {
      return { ok: false, status: undefined };
    }
    if (!res.ok) {
      let json: unknown;
      try {
        json = JSON.parse(new TextDecoder().decode(bytes));
      } catch {
        json = undefined;
      }
      const p = Problem.safeParse(json);
      return {
        ok: false,
        status: res.status,
        ...(p.success ? { code: p.data.code, ...(p.data.detail ? { detail: p.data.detail } : {}) } : {}),
      };
    }
    const fileName = /filename="([^"]{1,200})"/.exec(res.headers.get('content-disposition') ?? '')?.[1];
    return {
      ok: true,
      status: res.status,
      data: { bytes, contentType: res.headers.get('content-type') ?? '', ...(fileName ? { fileName } : {}) },
    };
  }

  /** Hands the status line input on; gives up after `timeoutMs` (docs/06 §4: 150 ms). */
  async statusLine(input: string, timeoutMs = 150): Promise<boolean> {
    try {
      const res = await fetch(`${engineUrl(this.ref.port)}/ingest/claude-code/statusline`, {
        method: 'POST',
        headers: { authorization: `Bearer ${this.ref.token}`, 'content-type': 'application/json' },
        body: input,
        signal: AbortSignal.timeout(timeoutMs),
      });
      await res.body?.cancel();
      return res.status === 204;
    } catch {
      return false;
    }
  }
}
