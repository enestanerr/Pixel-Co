// The engine's words are drawn as plain text and a task's prompt is submitted to the agent as it is
// (docs/20 TH-07 and TH-15, defence in depth). Before either, this takes out what the person would
// not see as text but a terminal or the agent would still act on: C0 and C1 controls and DEL (an
// escape sequence that sets the clipboard or clears a row), bidi marks and isolates (text that reads
// in another order than it runs), zero-width and other invisible format characters, the Hangul
// fillers, variation selectors, tag characters and lone surrogates. One pass over the code points,
// no regular expression. A line break is a space in a line and stays in a block; a tab is a space.
import type { BandSummary, ModTickReply } from '@seyir/core';

/** A line break in any spelling: LF, CR (CRLF is one), NEL, the line and paragraph separators. */
const BREAKS: ReadonlySet<number> = new Set([0x0a, 0x0d, 0x85, 0x2028, 0x2029]);

/** Whether a code point is a control or draws nothing. */
function hidden(cp: number): boolean {
  return (
    cp <= 0x1f ||
    (cp >= 0x7f && cp <= 0x9f) ||
    cp === 0xad ||
    cp === 0x34f ||
    cp === 0x61c ||
    cp === 0x115f ||
    cp === 0x1160 ||
    cp === 0x17b4 ||
    cp === 0x17b5 ||
    cp === 0x180e ||
    (cp >= 0x200b && cp <= 0x200f) ||
    (cp >= 0x202a && cp <= 0x202e) ||
    (cp >= 0x2060 && cp <= 0x206f) ||
    cp === 0x3164 ||
    (cp >= 0xd800 && cp <= 0xdfff) ||
    (cp >= 0xfe00 && cp <= 0xfe0f) ||
    cp === 0xfeff ||
    cp === 0xffa0 ||
    (cp >= 0xfff9 && cp <= 0xfffb) ||
    (cp >= 0x1bca0 && cp <= 0x1bca3) ||
    (cp >= 0x1d173 && cp <= 0x1d17a) ||
    (cp >= 0xe0000 && cp <= 0xe0fff)
  );
}

function clean(text: string, keepBreaks: boolean): string {
  let out = '';
  let afterCr = false;
  for (const ch of text) {
    const cp = ch.codePointAt(0) ?? 0;
    const crlf = afterCr && cp === 0x0a;
    afterCr = cp === 0x0d;
    if (crlf) continue;
    if (BREAKS.has(cp)) out += keepBreaks ? '\n' : ' ';
    else if (cp === 0x09) out += ' ';
    else if (!hidden(cp)) out += ch;
  }
  return out;
}

/** One line of engine text, ready to draw: no controls or invisible marks, no line break. */
export function cleanLine(text: string): string {
  return clean(text, false);
}

/** A task's prompt, ready to show and to submit: the same, with its line breaks kept as LF. */
export function cleanBlock(text: string): string {
  return clean(text, true);
}

/**
 * The engine's answer with every text the mod draws or submits cleaned. Ids and the project id are
 * left as they are: they go into addresses only through `encodeURIComponent` and are never drawn.
 */
export function cleanReply(reply: ModTickReply): ModTickReply {
  const b = reply.band;
  const band: BandSummary = { ...b, version: cleanLine(b.version), sentence: cleanLine(b.sentence) };
  if (b.phase !== undefined) band.phase = cleanLine(b.phase);
  if (b.progress?.remaining !== undefined)
    band.progress = { ...b.progress, remaining: cleanLine(b.progress.remaining) };
  if (b.limit !== undefined) band.limit = { ...b.limit, text: cleanLine(b.limit.text) };
  const p = reply.pane;
  if (p === undefined) return { band };
  return {
    band,
    pane: {
      now: p.now.map((l) => ({ ...l, text: cleanLine(l.text) })),
      plan: p.plan.map((s) => ({ ...s, text: cleanLine(s.text) })),
      fuel: p.fuel.map((f) => ({ ...f, label: cleanLine(f.label), text: cleanLine(f.text) })),
      alerts: p.alerts.map((a) => ({ ...a, text: cleanLine(a.text) })),
      tasks: p.tasks.map((t) => ({ ...t, text: cleanLine(t.text), prompt: cleanBlock(t.prompt) })),
    },
  };
}
