// A started server's output as the expert mode shows it (docs/14 §2, decision 0030 item 7): the last
// 200 lines, each without terminal escape sequences and control characters and through the secret
// filter. The address a development server prints (`Local: http://localhost:5174/`) also says which
// port it opened. Hand-written scans, linear in the line: the text is the project's.
import { PREVIEW_OUTPUT_LINES, redactClip, withoutControls } from '@seyir/core';

/** A kept line is cut to this many characters. */
export const SHOWN_MAX = 2000;
/**
 * How far past the cut the secret filter still reads (as `redactHead` does), so a key that crosses the
 * cut is still recognised and hidden; the runner keeps each line this much longer than it is shown.
 */
export const FILTER_OVERLAP = 4096;

/** `text` without ANSI escape sequences: CSI (`ESC [ … final`), OSC (`ESC ] … BEL` or `ESC \`) and two-byte ones. */
export function withoutEscapes(text: string): string {
  if (!text.includes('\u001b') && !text.includes('\u009b')) return text;
  let out = '';
  let i = 0;
  while (i < text.length) {
    const c = text.charCodeAt(i);
    if (c === 0x9b || (c === 0x1b && text[i + 1] === '[')) {
      i += c === 0x9b ? 1 : 2;
      // Parameter and intermediate bytes, then one final byte (0x40–0x7e).
      while (i < text.length) {
        const b = text.charCodeAt(i);
        i++;
        if (b >= 0x40 && b <= 0x7e) break;
      }
    } else if (c === 0x1b && text[i + 1] === ']') {
      i += 2;
      while (i < text.length) {
        const b = text.charCodeAt(i);
        if (b === 0x07) {
          i++;
          break;
        }
        if (b === 0x1b && text[i + 1] === '\\') {
          i += 2;
          break;
        }
        i++;
      }
    } else if (c === 0x1b) {
      i += 2;
    } else {
      out += text[i];
      i++;
    }
  }
  return out;
}

/** One line as it is kept and shown: cleaned, filtered whole (up to the overlap past the cut), then cut. */
export function shownLine(raw: string): string {
  return redactClip(withoutControls(withoutEscapes(raw)).replaceAll('\t', '  ').trimEnd(), SHOWN_MAX);
}

/** The last lines of a server's output, each already cleaned. */
export class OutputTail {
  private readonly lines: string[] = [];

  push(raw: string): string {
    const line = shownLine(raw);
    this.lines.push(line);
    if (this.lines.length > PREVIEW_OUTPUT_LINES) this.lines.splice(0, this.lines.length - PREVIEW_OUTPUT_LINES);
    return line;
  }

  all(): string[] {
    return [...this.lines];
  }
}

const LOCAL_HOSTS = ['localhost', '127.0.0.1', '[::1]', '0.0.0.0', '[::]'];

/**
 * The port of the first loopback address a line prints (`http://localhost:5173/`,
 * `http://127.0.0.1:8000`); undefined when it prints none. Another host's address is not ours.
 */
export function localUrlPort(line: string): number | undefined {
  let from = 0;
  for (;;) {
    const at = line.indexOf('http://', from);
    if (at < 0) return undefined;
    from = at + 7;
    const rest = line.slice(from, from + 64);
    for (const host of LOCAL_HOSTS) {
      if (!rest.startsWith(`${host}:`)) continue;
      let digits = '';
      for (const ch of rest.slice(host.length + 1)) {
        if (ch < '0' || ch > '9' || digits.length > 5) break;
        digits += ch;
      }
      const port = Number(digits);
      if (digits.length > 0 && digits.length <= 5 && port >= 1 && port <= 65_535) return port;
    }
  }
}
