// Bounded body reading (docs/04 §10): up to `limit` bytes are kept as the head; past that the
// rest is read and dropped, keeping only the last `tailBytes`, so an oversized hook can still
// be summarised from its head and tail. Reading stops for good at `hardLimit`.

export interface BoundedBody {
  head: string;
  tail: string;
  size: number;
  truncated: boolean;
  /** True when the stream went past `hardLimit` and the rest was not read. */
  abandoned: boolean;
}

export interface BodyLimits {
  limit: number;
  tailBytes: number;
  hardLimit: number;
}

export const DEFAULT_LIMITS: BodyLimits = { limit: 2 * 1024 * 1024, tailBytes: 64 * 1024, hardLimit: 64 * 1024 * 1024 };

export async function readBounded(
  stream: ReadableStream<Uint8Array> | null,
  limits: BodyLimits = DEFAULT_LIMITS,
): Promise<BoundedBody> {
  const headParts: Uint8Array[] = [];
  let headSize = 0;
  let tail = new Uint8Array(0);
  let size = 0;
  let abandoned = false;
  if (stream) {
    const reader = stream.getReader();
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.byteLength;
      const room = limits.limit - headSize;
      if (room > 0) {
        const part = value.byteLength <= room ? value : value.subarray(0, room);
        headParts.push(part);
        headSize += part.byteLength;
      }
      if (size > limits.limit) {
        const rest = room > 0 ? value.subarray(Math.max(0, room)) : value;
        const joined = new Uint8Array(tail.byteLength + rest.byteLength);
        joined.set(tail);
        joined.set(rest, tail.byteLength);
        tail = joined.subarray(Math.max(0, joined.byteLength - limits.tailBytes));
      }
      if (size > limits.hardLimit) {
        abandoned = true;
        await reader.cancel().catch(() => {});
        break;
      }
    }
  }
  const decoder = new TextDecoder('utf-8', { fatal: false });
  const head = decoder.decode(concat(headParts, headSize));
  return {
    head,
    tail: size > limits.limit ? new TextDecoder('utf-8', { fatal: false }).decode(tail) : '',
    size,
    truncated: size > limits.limit,
    abandoned,
  };
}

function concat(parts: readonly Uint8Array[], total: number): Uint8Array {
  const out = new Uint8Array(total);
  let at = 0;
  for (const p of parts) {
    out.set(p, at);
    at += p.byteLength;
  }
  return out;
}

// --- the fields of a JSON body too large to parse ------------------------------------------------

/** What `JsonFieldReader` found: each field asked for, as `JSON.parse` would give it (the last one wins). */
export interface JsonFields {
  /** The string values, unescaped. */
  values: Map<string, string>;
  /** The fields longer than their bound: `values` holds their start, cut where a character begins. */
  cut: Set<string>;
  /** The whole top-level value was read (false when reading stopped at the hard limit). */
  complete: boolean;
}

/** Bytes of a key compared at most: the longest name asked for with every character written `\uXXXX`. */
const KEY_BYTES = 128;
/** The longest piece of a string's text that is one character: `\uXXXX`. */
const UNIT_MAX = 6;

const QUOTE = 0x22;
const BACKSLASH = 0x5c;
const COLON = 0x3a;
const COMMA = 0x2c;
const OPEN_OBJ = 0x7b;
const CLOSE_OBJ = 0x7d;
const OPEN_ARR = 0x5b;
const CLOSE_ARR = 0x5d;
const LETTER_U = 0x75;

interface Frame {
  obj: boolean;
  /** The key whose value comes next or came last; undefined in an array or past `KEY_BYTES`. */
  key: string | undefined;
  expect: 'key' | 'colon' | 'value' | 'comma';
  first: boolean;
}

const isBlank = (b: number): boolean => b === 0x20 || b === 0x09 || b === 0x0a || b === 0x0d;
const isStructural = (b: number): boolean =>
  b === QUOTE || b === COLON || b === COMMA || b === OPEN_OBJ || b === CLOSE_OBJ || b === OPEN_ARR || b === CLOSE_ARR;

/**
 * Reads the string fields asked for out of a JSON object as its bytes go past, keeping nothing else:
 * for a hook body too large to parse (decision 0031 item 4). `want` maps a top-level name, or
 * `parent.name` one object down, to the most bytes of its raw text kept. The grammar is followed
 * byte by byte (strings and their escapes, nesting, keys and values), so a key or a quote inside a
 * string, or a field of a deeper object, is never taken for a field asked for. UTF-8 is safe to scan
 * as bytes: `"` and `\` never occur inside a multi-byte character. Broken JSON gives undefined.
 */
export class JsonFieldReader {
  private readonly want: ReadonlyMap<string, number>;
  private readonly stack: Frame[] = [];
  private top: 'value' | 'done' = 'value';
  private bare = false;
  private broken = false;
  // The string being read.
  private inString = false;
  private isKey = false;
  private escape = false;
  private hexLeft = 0;
  private path: string | undefined;
  private buf: Uint8Array | undefined;
  private kept = 0;
  private full = false;
  private readonly values = new Map<string, string>();
  private readonly cut = new Set<string>();

  constructor(want: ReadonlyMap<string, number>) {
    this.want = want;
  }

  feed(chunk: Uint8Array): void {
    for (let i = 0; i < chunk.length && !this.broken; i++) this.step(chunk[i] ?? 0);
  }

  result(): JsonFields | undefined {
    if (this.broken) return undefined;
    return {
      values: new Map(this.values),
      cut: new Set(this.cut),
      complete: this.top === 'done' && this.stack.length === 0 && !this.inString,
    };
  }

  /** Where a value may start: the top, after a key's colon, or in an array. */
  private valueHere(): boolean {
    const f = this.stack.at(-1);
    return f === undefined ? this.top === 'value' : f.expect === 'value';
  }

  /** A value starts here: what follows it is a comma, a closing bracket or the end. */
  private took(): void {
    const f = this.stack.at(-1);
    if (f === undefined) {
      this.top = 'done';
      return;
    }
    f.expect = 'comma';
    f.first = false;
  }

  /** The name of a string value starting now: a top-level field, or a field of an object one level down. */
  private pathHere(): string | undefined {
    const f = this.stack.at(-1);
    if (f === undefined || !f.obj || f.key === undefined) return undefined;
    if (this.stack.length === 1) return f.key;
    const parent = this.stack[0];
    return this.stack.length === 2 && parent?.obj && parent.key !== undefined ? `${parent.key}.${f.key}` : undefined;
  }

  private startString(isKey: boolean): void {
    this.inString = true;
    this.isKey = isKey;
    this.escape = false;
    this.hexLeft = 0;
    this.kept = 0;
    this.full = false;
    this.path = isKey ? undefined : this.pathHere();
    const max = isKey ? KEY_BYTES : this.path === undefined ? undefined : this.want.get(this.path);
    this.buf = max === undefined ? undefined : new Uint8Array(max);
  }

  /** The closing quote: a key names what follows, a field asked for is kept. False when the text is not JSON. */
  private endString(): boolean {
    this.inString = false;
    const buf = this.buf;
    this.buf = undefined;
    let text: string | undefined;
    if (buf !== undefined && !(this.isKey && this.full)) {
      try {
        const raw = new TextDecoder('utf-8', { fatal: false }).decode(buf.subarray(0, this.kept));
        text = JSON.parse(`"${raw}"`) as string;
      } catch {
        return false;
      }
    }
    if (this.isKey) {
      const f = this.stack.at(-1);
      if (f !== undefined) {
        f.key = text;
        f.expect = 'colon';
      }
      return true;
    }
    if (this.path !== undefined && text !== undefined) {
      this.values.set(this.path, text);
      if (this.full) this.cut.add(this.path);
      else this.cut.delete(this.path);
    }
    return true;
  }

  /** One byte inside a string; false when the text is not JSON. */
  private stringByte(b: number): boolean {
    // A byte that begins a character: not inside an escape, not a UTF-8 continuation byte.
    const begins = !this.escape && this.hexLeft === 0 && (b & 0xc0) !== 0x80;
    if (this.escape) {
      this.escape = false;
      if (b === LETTER_U) this.hexLeft = 4;
    } else if (this.hexLeft > 0) {
      this.hexLeft--;
    } else if (b === QUOTE) {
      return this.endString();
    } else if (b === BACKSLASH) {
      this.escape = true;
    } else if (b < 0x20) {
      return false;
    }
    const buf = this.buf;
    if (buf === undefined || this.full) return true;
    // A character is begun only when the whole of it fits, so a cut never splits one.
    if (begins && this.kept + UNIT_MAX > buf.length) this.full = true;
    else if (this.kept < buf.length) buf[this.kept++] = b;
    return true;
  }

  /** One byte outside the strings; false when the text is not JSON. */
  private structureByte(b: number): boolean {
    if (isBlank(b)) {
      this.bare = false;
      return true;
    }
    // A number, `true`, `false` or `null` goes on to the next blank or structural byte.
    if (this.bare && !isStructural(b)) return true;
    this.bare = false;
    const f = this.stack.at(-1);
    if (b === QUOTE) {
      if (f?.obj && f.expect === 'key') {
        this.startString(true);
        return true;
      }
      if (!this.valueHere()) return false;
      this.startString(false);
      this.took();
      return true;
    }
    if (b === OPEN_OBJ || b === OPEN_ARR) {
      if (!this.valueHere()) return false;
      this.took();
      const obj = b === OPEN_OBJ;
      this.stack.push({ obj, key: undefined, expect: obj ? 'key' : 'value', first: true });
      return true;
    }
    if (b === CLOSE_OBJ || b === CLOSE_ARR) {
      const obj = b === CLOSE_OBJ;
      if (f === undefined || f.obj !== obj) return false;
      const empty = f.first && f.expect === (obj ? 'key' : 'value');
      if (f.expect !== 'comma' && !empty) return false;
      this.stack.pop();
      return true;
    }
    if (b === COLON) {
      if (!f?.obj || f.expect !== 'colon') return false;
      f.expect = 'value';
      return true;
    }
    if (b === COMMA) {
      if (f === undefined || f.expect !== 'comma') return false;
      f.expect = f.obj ? 'key' : 'value';
      f.key = undefined;
      return true;
    }
    if (!this.valueHere()) return false;
    this.took();
    this.bare = true;
    return true;
  }

  private step(b: number): void {
    const ok = this.inString ? this.stringByte(b) : this.structureByte(b);
    if (!ok) this.broken = true;
  }
}

/** A body read whole as text when it fits; past that only its fields (`JsonFieldReader`). */
export type BodyOrFields = { text: string } | { fields: JsonFields } | { none: 'broken' | 'empty' };

/**
 * Reads a JSON body: up to `limit` bytes it comes back as text to parse; past that the bytes go
 * through a `JsonFieldReader` and only the fields asked for are kept, up to `hardLimit` bytes, where
 * reading stops (the fields read before it stay). The memory used is `limit` and the fields' bounds.
 */
export async function readBodyOrFields(
  stream: ReadableStream<Uint8Array> | null,
  limits: { limit: number; hardLimit: number; want: ReadonlyMap<string, number> },
): Promise<BodyOrFields> {
  if (!stream) return { none: 'empty' };
  const head: Uint8Array[] = [];
  let size = 0;
  let fields: JsonFieldReader | undefined;
  const reader = stream.getReader();
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (fields === undefined && size <= limits.limit) {
      head.push(value);
      continue;
    }
    if (fields === undefined) {
      fields = new JsonFieldReader(limits.want);
      for (const part of head) fields.feed(part);
      head.length = 0;
    }
    const over = size - limits.hardLimit;
    fields.feed(over > 0 ? value.subarray(0, Math.max(0, value.byteLength - over)) : value);
    if (over >= 0) {
      await reader.cancel().catch(() => {});
      break;
    }
  }
  if (fields === undefined) return { text: new TextDecoder('utf-8', { fatal: false }).decode(concat(head, size)) };
  const found = fields.result();
  return found === undefined ? { none: 'broken' } : { fields: found };
}

const STRING_FIELD = /"([A-Za-z_]+)"\s*:\s*"((?:\\.|[^"\\]){0,4096})"/g;
const NUMBER_FIELD = /"([A-Za-z_]+)"\s*:\s*(-?\d+(?:\.\d+)?)/g;

/**
 * Pulls the named scalar fields out of a JSON text that may be cut off. The first
 * occurrence wins; complete strings only. Used for the oversized-hook summary.
 */
export function scalarFields(texts: readonly string[], names: ReadonlySet<string>): Record<string, string | number> {
  const out: Record<string, string | number> = {};
  for (const text of texts) {
    for (const m of text.matchAll(STRING_FIELD)) {
      const key = m[1] ?? '';
      if (!names.has(key) || key in out) continue;
      try {
        out[key] = JSON.parse(`"${m[2] ?? ''}"`) as string;
      } catch {
        // a cut escape sequence: leave the field out
      }
    }
    for (const m of text.matchAll(NUMBER_FIELD)) {
      const key = m[1] ?? '';
      if (names.has(key) && !(key in out)) out[key] = Number(m[2]);
    }
  }
  return out;
}
