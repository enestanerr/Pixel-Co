// The safety belt's routes (docs/18 §2 and §6, decision 0031 items 4, 8, 9). The two guard hooks are
// guarded like the receivers (the token, Host) and more: a request with any `Origin` is refused, and
// the engine never fails closed. A body is parsed up to 64 KiB; a larger one (a `Write` of a big file)
// is still judged, from the few fields the rules read, taken as its bytes go past. Whatever goes wrong
// (a slow answer past `GUARD_ANSWER_MS`, a broken body, an unknown tool, no rule, an error) gives the
// empty `204`, and the agent's own permission flow goes on. `200` carries only `ask`, `deny` or the
// brake's `block`.
import {
  CLAUDE_CODE_GUARD_PROMPT_PATH,
  CLAUDE_CODE_GUARD_TOOL_PATH,
  type ClaudeCodeGuardCall,
  readClaudeCodeGuardCall,
  readClaudeCodeGuardPrompt,
} from '@seyir/adapters';
import {
  GUARD_ANSWER_MS,
  type GuardAllowance,
  GuardAllowBody,
  type GuardPromptReply,
  GuardPromptReply as GuardPromptReplySchema,
  type GuardState,
  GuardToolReply,
  type Lang,
  MAX_COMMAND,
  MOD_GUARD_INPUT_MAX,
  MOD_GUARD_PATH,
  ModGuardReply,
  ModGuardRequest,
} from '@seyir/core';
import type { Context, Hono } from 'hono';
import type { PromptBrake } from '../guard/ports.ts';
import { type JsonFields, readBodyOrFields } from './body.ts';
import { body, isJson, langOf, problem } from './http.ts';

export const GUARD_PATH = '/api/v1/guard';
export const GUARD_ALLOW_PATH = '/api/v1/guard/allow';
/** A guard hook's body is parsed up to this (decision 0031 item 4); past it only its fields are read. */
export const GUARD_BODY_MAX = 64 * 1024;
/** Where reading a larger body stops; the fields read before it stay. */
export const GUARD_READ_MAX = 64 * 1024 * 1024;
/** Raw bytes kept of a field: an id or a tool name; a path (Windows allows 32,767 characters, each `\uXXXX` at worst). */
const ID_BYTES = 1024;
const PATH_BYTES = 192 * 1024;
/**
 * Of a command, enough for every character the rules read (`MAX_COMMAND`, and 4 KiB more that the
 * secret filter reads past a clipped target) even when each is written `\uXXXX`: a longer command
 * is judged on the same start as when its body is parsed whole.
 */
const COMMAND_BYTES = 6 * (MAX_COMMAND + 4096);
/** The fields the guard hooks read (`readClaudeCodeGuardCall`, `readClaudeCodeGuardPrompt`). */
const HOOK_FIELDS: ReadonlyMap<string, number> = new Map([
  ['hook_event_name', ID_BYTES],
  ['session_id', ID_BYTES],
  ['tool_name', ID_BYTES],
  ['cwd', PATH_BYTES],
  ['tool_input.file_path', PATH_BYTES],
  ['tool_input.command', COMMAND_BYTES],
]);
const ALLOW_BODY_MAX = 2048;
/** The mod's body: the command and a path, with room for the JSON around them. */
const MOD_BODY_MAX = MOD_GUARD_INPUT_MAX + 8192;

type Maybe<T> = T | Promise<T>;

/**
 * The answers the routes give; the engine's `GuardService`, or a slow one in the tests. `inTime` says
 * whether the answer can still be delivered: once the time is up the route gives `204` (or `{}`), and
 * an answer worked out after that must not be recorded as asked or stopped.
 */
export interface GuardAnswers {
  toolReply(call: ClaudeCodeGuardCall, lang: Lang, inTime?: () => boolean): Maybe<GuardToolReply | undefined>;
  promptReply(
    sessionId: string,
    brake: PromptBrake | undefined,
    inTime?: () => boolean,
  ): Maybe<GuardPromptReply | undefined>;
  modReply(req: ModGuardRequest, lang: Lang, inTime?: () => boolean): Maybe<ModGuardReply>;
  /** Undefined when the session had no such match: nothing is allowed ahead of a call. */
  allow(body: GuardAllowBody): GuardAllowance | undefined;
  state(): GuardState;
}

export interface GuardRoutesDeps {
  guard: GuardAnswers;
  /** The budget brake (decision 0031 item 10); left out, the prompt hook always gets `204`. */
  brake?: PromptBrake;
  /** The engine's language for the reasons (decision 0031 item 6); the request's comes last. */
  lang?: () => Lang | undefined;
  /** `GUARD_ANSWER_MS` unless a test sets it. */
  answerMs?: number;
}

/** A request's deadline: `inTime` turns false the moment the time is up, before the empty answer goes. */
function deadline(): { inTime: () => boolean; expire: () => void } {
  let late = false;
  return { inTime: () => !late, expire: () => (late = true) };
}

/** `work`, or undefined once `ms` passed (`onLate` is told first) or it failed; a late result is dropped. */
async function within<T>(work: Promise<T>, ms: number, onLate: () => void): Promise<T | undefined> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      work.catch(() => undefined),
      new Promise<undefined>((resolve) => {
        timer = setTimeout(() => {
          onLate();
          resolve(undefined);
        }, ms);
        timer.unref?.();
      }),
    ]);
  } finally {
    if (timer !== undefined) clearTimeout(timer);
  }
}

/**
 * A larger body as the hook readers take it: its fields, put back where they stood. A field cut by
 * its bound is left out, so it is not read as if whole; a command is kept, since what it holds is
 * longer than what the rules read of it (`MAX_COMMAND`).
 */
export function hookFromFields(found: JsonFields): Record<string, unknown> {
  const whole = (name: string): string | undefined => (found.cut.has(name) ? undefined : found.values.get(name));
  const command = found.values.get('tool_input.command');
  const longEnough = command !== undefined && (!found.cut.has('tool_input.command') || command.length > MAX_COMMAND);
  const input: Record<string, string> = {};
  const filePath = whole('tool_input.file_path');
  if (filePath !== undefined) input.file_path = filePath;
  if (command !== undefined && longEnough) input.command = command;
  const out: Record<string, unknown> = { tool_input: input };
  for (const name of ['hook_event_name', 'session_id', 'tool_name', 'cwd']) {
    const v = whole(name);
    if (v !== undefined) out[name] = v;
  }
  return out;
}

/**
 * The body of a guard hook: parsed JSON up to 64 KiB, the fields the rules read past that; undefined
 * for a wrong type or broken JSON (a broken body past 64 KiB too).
 */
async function hookJson(c: Context): Promise<unknown> {
  if (!isJson(c)) return undefined;
  const read = await readBodyOrFields(c.req.raw.body, {
    limit: GUARD_BODY_MAX,
    hardLimit: GUARD_READ_MAX,
    want: HOOK_FIELDS,
  });
  if ('text' in read) return JSON.parse(read.text) as unknown;
  return 'fields' in read ? hookFromFields(read.fields) : undefined;
}

const empty = (c: Context): Response => {
  c.header('cache-control', 'no-store');
  return c.body(null, 204);
};

/** A guard hook: refused with any `Origin`, else its answer within the time, else `204`. */
function hook(
  deps: GuardRoutesDeps,
  answer: (json: unknown, lang: Lang, inTime: () => boolean) => Promise<object | undefined>,
) {
  return async (c: Context) => {
    if (c.req.header('origin') !== undefined) return problem(c, 'forbidden-origin');
    let lang: Lang;
    try {
      lang = deps.lang?.() ?? langOf(c);
    } catch {
      return empty(c);
    }
    const time = deadline();
    const work = (async () => answer(await hookJson(c), lang, time.inTime))();
    const reply = await within(work, deps.answerMs ?? GUARD_ANSWER_MS, time.expire);
    if (reply === undefined || !time.inTime()) return empty(c);
    c.header('cache-control', 'no-store');
    return c.json(reply, 200);
  };
}

export function mountGuard(app: Hono, deps: GuardRoutesDeps): void {
  app.post(
    CLAUDE_CODE_GUARD_TOOL_PATH,
    hook(deps, async (json, lang, inTime) => {
      const call = readClaudeCodeGuardCall(json);
      if (call === undefined) return undefined;
      const reply = await deps.guard.toolReply(call, lang, inTime);
      // Checked as it leaves: only `ask` or `deny`, never `allow`, never anything else.
      return reply !== undefined && GuardToolReply.safeParse(reply).success ? reply : undefined;
    }),
  );

  app.post(
    CLAUDE_CODE_GUARD_PROMPT_PATH,
    hook(deps, async (json, _lang, inTime) => {
      if (!deps.brake) return undefined;
      const prompt = readClaudeCodeGuardPrompt(json);
      if (prompt === undefined) return undefined;
      const reply = await deps.guard.promptReply(prompt.sessionId, deps.brake, inTime);
      return reply !== undefined && GuardPromptReplySchema.safeParse(reply).success ? reply : undefined;
    }),
  );

  app.get(GUARD_PATH, (c) => {
    c.header('cache-control', 'no-store');
    return c.json(deps.guard.state());
  });

  app.post(GUARD_ALLOW_PATH, async (c) => {
    const req = await body(c, GuardAllowBody, ALLOW_BODY_MAX);
    if (!req.ok) return req.response;
    const allowance = deps.guard.allow(req.data);
    // No such match in that session: nothing to allow (security finding G5 at the A13 gate).
    if (allowance === undefined) return problem(c, 'conflict', 'not-seen');
    c.header('cache-control', 'no-store');
    return c.json(allowance);
  });

  // The mod's question (level 3): an empty answer when nothing asks or stops, or when it is late.
  app.post(MOD_GUARD_PATH, async (c) => {
    const req = await body(c, ModGuardRequest, MOD_BODY_MAX);
    if (!req.ok) return req.response;
    const lang = req.data.lang ?? deps.lang?.() ?? langOf(c);
    const time = deadline();
    const work = (async () => deps.guard.modReply(req.data, lang, time.inTime))();
    const reply = await within(work, deps.answerMs ?? GUARD_ANSWER_MS, time.expire);
    c.header('cache-control', 'no-store');
    const sent = reply !== undefined && time.inTime() && ModGuardReply.safeParse(reply).success;
    return c.json(sent ? reply : {});
  });
}
