// group: ENT-ALICI, GUV-YEREL
// A guard hook's body past 64 KiB (decision 0031 item 4, A11 gate finding 1): only the fields the rules
// read are kept, as the bytes go past. The reader follows the JSON grammar, so a field inside a string
// or a deeper object is not the call's; a broken body gives nothing; a field longer than its bound is
// cut where a character begins and named cut; reading stops at the hard limit. Expected values are
// worked out by hand from the bodies below.
import { MAX_COMMAND } from '@seyir/core';
import { describe, expect, it } from 'vitest';
import { JsonFieldReader, type JsonFields, readBodyOrFields } from '../src/server/body.ts';
import { hookFromFields } from '../src/server/guard.ts';

const enc = new TextEncoder();
const want = (entries: Record<string, number>): Map<string, number> => new Map(Object.entries(entries));
const WANT = want({ a: 64, b: 64, 'in.p': 64, 'in.q': 64 });

function read(text: string, fields = WANT, chunk = 0): JsonFields | undefined {
  const r = new JsonFieldReader(fields);
  const bytes = enc.encode(text);
  if (chunk === 0) r.feed(bytes);
  else for (let i = 0; i < bytes.length; i += chunk) r.feed(bytes.subarray(i, i + chunk));
  return r.result();
}

const values = (f: JsonFields | undefined) => (f === undefined ? undefined : Object.fromEntries(f.values));

function streamOf(text: string, chunk = 4096): ReadableStream<Uint8Array> {
  const bytes = enc.encode(text);
  let at = 0;
  return new ReadableStream({
    pull(c) {
      if (at >= bytes.length) {
        c.close();
        return;
      }
      c.enqueue(bytes.slice(at, at + chunk));
      at += chunk;
    },
  });
}

describe('[ENT-ALICI] the field reader follows the JSON grammar', () => {
  it('takes top-level fields and those one object down, unescaped; the last one wins', () => {
    const text =
      '{"a":"one","n":1.5e3,"t":true,"z":null,"in":{"p":"x\\"y\\\\z\\u0041\\ud83d\\ude00","q":"é"},"a":"two"}';
    expect(values(read(text))).toEqual({ a: 'two', 'in.p': 'x"y\\zA😀', 'in.q': 'é' });
    expect(read(text)?.complete).toBe(true);
    // A key written with escapes is the same key.
    expect(values(read('{"\\u0061":"esc"}'))).toEqual({ a: 'esc' });
  });

  it('a field inside a string, in a deeper object, in an array or in another object is not taken', () => {
    const text = JSON.stringify({
      c: '"a":"in a string","in":{"p":"no"}',
      deep: { in: { p: 'deeper' } },
      list: [{ a: 'in an array' }, 'a'],
      other: { a: 'other object', p: 'not in' },
      in: { x: { p: 'too deep' }, r: ['q'] },
    });
    expect(values(read(text))).toEqual({});
  });

  it('chunks of any size give the same fields', () => {
    const text = JSON.stringify({ in: { p: 'é😀"\\\n', q: 'b' }, a: 'x'.repeat(40) });
    const whole = values(read(text));
    expect(whole).toEqual({ 'in.p': 'é😀"\\\n', 'in.q': 'b', a: 'x'.repeat(40) });
    for (const size of [1, 2, 3, 7]) expect(values(read(text, WANT, size))).toEqual(whole);
  });

  it.each([
    ['a missing comma', '{"a":"x" "b":"y"}'],
    ['a raw control character in a string', '{"a":"x\u0001"}'],
    ['a bracket that does not close what is open', '{"a":["x"}'],
    ['a trailing comma', '{"a":"x",}'],
    ['a key without its colon', '{"a" "x"}'],
    ['text after the end', '{"a":"x"} {"b":"y"}'],
    ['a bad escape in a field asked for', '{"a":"\\x"}'],
  ])('%s gives nothing', (_name, text) => {
    expect(read(text)).toBeUndefined();
  });

  it('empty objects and arrays, and blanks anywhere, are JSON', () => {
    expect(values(read(' { "in" : { } , "x" : [ ] , "a" : "y" } '))).toEqual({ a: 'y' });
  });

  it('a value past its bound keeps whole characters up to it and is named cut', () => {
    // A character is begun only while 6 bytes (`\uXXXX`) still fit: with 16, 11 ASCII letters.
    const ascii = read('{"a":"abcdefghijklmnopqrstuvwxyz"}', want({ a: 16 }));
    expect(values(ascii)).toEqual({ a: 'abcdefghijk' });
    expect([...(ascii?.cut ?? [])]).toEqual(['a']);
    // Escapes: two `é` (12 bytes) fit in 16, the third does not.
    expect(values(read('{"a":"\\u00e9\\u00e9\\u00e9\\u00e9"}', want({ a: 16 })))).toEqual({ a: 'éé' });
    // Four-byte characters are never split: one fits in 8.
    expect(values(read('{"a":"😀😀😀"}', want({ a: 8 })))).toEqual({ a: '😀' });
    // A later whole value takes the place of a cut one.
    const again = read('{"a":"abcdefghijklmnopqrstuvwxyz","a":"short"}', want({ a: 16 }));
    expect([values(again), [...(again?.cut ?? [])]]).toEqual([{ a: 'short' }, []]);
  });
});

describe('[ENT-ALICI] reading a body whole or by its fields', () => {
  const limits = { limit: 64, hardLimit: 1024, want: WANT };

  it('up to the limit the text comes whole; past it only the fields', async () => {
    const small = '{"a":"x","c":"kept whole"}';
    expect(await readBodyOrFields(streamOf(small, 5), limits)).toEqual({ text: small });
    const big = JSON.stringify({ c: 'y'.repeat(500), a: 'found', in: { p: 'also' } });
    const got = await readBodyOrFields(streamOf(big, 7), limits);
    expect('fields' in got && values(got.fields)).toEqual({ a: 'found', 'in.p': 'also' });
    expect('fields' in got && got.fields.complete).toBe(true);
    expect(await readBodyOrFields(null, limits)).toEqual({ none: 'empty' });
    expect(await readBodyOrFields(streamOf(`{"a":"x" ${' '.repeat(100)}"b":1}`), limits)).toEqual({ none: 'broken' });
  });

  it('reading stops at the hard limit: the fields read before it stay, the rest is not read', async () => {
    let pulled = 0;
    const text = `{"a":"early","c":"${'z'.repeat(5000)}","b":"late"}`;
    const bytes = enc.encode(text);
    const stream = new ReadableStream<Uint8Array>({
      pull(c) {
        if (pulled >= bytes.length) {
          c.close();
          return;
        }
        c.enqueue(bytes.slice(pulled, pulled + 100));
        pulled += 100;
      },
    });
    const got = await readBodyOrFields(stream, limits);
    expect('fields' in got && values(got.fields)).toEqual({ a: 'early' });
    expect('fields' in got && got.fields.complete).toBe(false);
    // 1024 bytes and the chunk that crossed it: 11 chunks of 100, far from the 5 KB.
    expect(pulled).toBeLessThanOrEqual(1100 + 100);
  });
});

describe('[ENT-ALICI] the hook as the readers take it', () => {
  const fields = (v: Record<string, string>, cut: string[] = []): JsonFields => ({
    values: new Map(Object.entries(v)),
    cut: new Set(cut),
    complete: true,
  });

  it('puts the fields back where they stood', () => {
    expect(
      hookFromFields(
        fields({
          hook_event_name: 'PreToolUse',
          session_id: 's1',
          tool_name: 'Write',
          cwd: '/w/p',
          'tool_input.file_path': '/w/p/.env',
        }),
      ),
    ).toEqual({
      hook_event_name: 'PreToolUse',
      session_id: 's1',
      tool_name: 'Write',
      cwd: '/w/p',
      tool_input: { file_path: '/w/p/.env' },
    });
  });

  it('a cut path or id is left out; a cut command is kept only past what the rules read', () => {
    const longCommand = 'x'.repeat(MAX_COMMAND + 1);
    expect(
      hookFromFields(
        fields({ session_id: 's1', 'tool_input.file_path': '/w/p/very-long', 'tool_input.command': longCommand }, [
          'session_id',
          'tool_input.file_path',
          'tool_input.command',
        ]),
      ),
    ).toEqual({ tool_input: { command: longCommand } });
    // A cut command no longer than MAX_COMMAND would be judged as if whole: it is left out.
    expect(hookFromFields(fields({ 'tool_input.command': 'rm -rf /' }, ['tool_input.command'])).tool_input).toEqual({});
  });
});
