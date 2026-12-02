// A report as plain blocks, and the two files made from it (docs/15 §5, decision 0031 item 16). Every text
// is cleaned and filtered for secrets once more when it is written (`clean`), then escaped for the format:
// Markdown escapes what would make a link, an image or HTML; HTML is one file with the report policy in a
// `meta` element, no script, every text escaped, its style inline and its images as `data:` addresses
// made here from the image bytes, never from text. Past the size limit the images go first, then rows.
import {
  REPORT_BYTES_MAX,
  REPORT_CONTENT_TYPES,
  REPORT_HTML_CSP,
  type ReportFormat,
  type ReportKind,
} from '../api/reports.ts';
import { type Lang, t } from '../i18n/index.ts';
import { clean } from './text.ts';

export type ReportBlock =
  | { kind: 'heading'; level: 1 | 2 | 3; text: string }
  | { kind: 'paragraph'; text: string; note?: true }
  | { kind: 'list'; items: string[] }
  | { kind: 'table'; head: string[]; rows: string[][]; right?: readonly number[] }
  | { kind: 'image'; png: Uint8Array; caption: string; width: number };

export interface ReportDoc {
  kind: ReportKind;
  lang: Lang;
  /** The page title. */
  title: string;
  /** The file name without its extension (`REPORT_FILE_NAME`). */
  fileBase: string;
  blocks: ReportBlock[];
}

export interface RenderedReport {
  fileName: string;
  contentType: string;
  text: string;
  /** UTF-8 bytes of `text`. */
  bytes: number;
  /** Images left out to stay under the limit. */
  droppedImages: number;
  /** Rows or items left out to stay under the limit. */
  cut: boolean;
}

// --- bytes --------------------------------------------------------------------------------------------

/** UTF-8 bytes of a string, without an encoder (core has none); a lone surrogate counts three. */
export function utf8Length(text: string): number {
  let n = 0;
  for (let i = 0; i < text.length; i++) {
    const c = text.charCodeAt(i);
    if (c < 0x80) n += 1;
    else if (c < 0x800) n += 2;
    else if (c >= 0xd800 && c <= 0xdbff && i + 1 < text.length) {
      const d = text.charCodeAt(i + 1);
      if (d >= 0xdc00 && d <= 0xdfff) {
        n += 4;
        i++;
      } else n += 3;
    } else n += 3;
  }
  return n;
}

const B64 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';

/** Standard base64 with padding (RFC 4648 §4), written by hand: core has no `Buffer`. */
export function base64(bytes: Uint8Array): string {
  const out: string[] = [];
  let i = 0;
  for (; i + 2 < bytes.length; i += 3) {
    const n = ((bytes[i] ?? 0) << 16) | ((bytes[i + 1] ?? 0) << 8) | (bytes[i + 2] ?? 0);
    out.push(B64.charAt(n >> 18), B64.charAt((n >> 12) & 63), B64.charAt((n >> 6) & 63), B64.charAt(n & 63));
  }
  const rest = bytes.length - i;
  if (rest === 1) {
    const n = (bytes[i] ?? 0) << 16;
    out.push(B64.charAt(n >> 18), B64.charAt((n >> 12) & 63), '==');
  } else if (rest === 2) {
    const n = ((bytes[i] ?? 0) << 16) | ((bytes[i + 1] ?? 0) << 8);
    out.push(B64.charAt(n >> 18), B64.charAt((n >> 12) & 63), B64.charAt((n >> 6) & 63), '=');
  }
  return out.join('');
}

const PNG_SIGNATURE = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];

/** Whether the bytes start as a PNG file does; anything else is never embedded. */
export function isPng(bytes: Uint8Array): boolean {
  return bytes.length > PNG_SIGNATURE.length && PNG_SIGNATURE.every((b, i) => bytes[i] === b);
}

// --- Markdown -----------------------------------------------------------------------------------------

/**
 * Text as Markdown shows it and nothing more: the characters that open a link, an image, HTML, an entity,
 * code or emphasis are escaped, and so are the starts of addresses a renderer would turn into a link on
 * its own (`https://`, `www.`, `name@host`).
 */
export function markdownText(text: string): string {
  return clean(text)
    .replace(/[\\`*_[\]<>&|~#@!]/g, '\\$&')
    .replace(/:\/\//g, '\\://')
    .replace(/\b(www)\./gi, '$1\\.');
}

function markdownBlock(b: ReportBlock): string {
  switch (b.kind) {
    case 'heading':
      return `${'#'.repeat(b.level)} ${markdownText(b.text)}`;
    case 'paragraph':
      return markdownText(b.text);
    case 'list':
      return b.items.map((i) => `- ${markdownText(i)}`).join('\n');
    case 'table': {
      const row = (cells: readonly string[]) => `| ${cells.map(markdownText).join(' | ')} |`;
      const rule = `| ${b.head.map((_, i) => (b.right?.includes(i) ? '---:' : '---')).join(' | ')} |`;
      return [row(b.head), rule, ...b.rows.map(row)].join('\n');
    }
    case 'image':
      // Markdown files carry no image: the caption says what was there.
      return markdownText(b.caption);
  }
}

// --- HTML ---------------------------------------------------------------------------------------------

const ENTITY: Readonly<Record<string, string>> = {
  '&': '&amp;',
  '<': '&lt;',
  '>': '&gt;',
  '"': '&quot;',
  "'": '&#39;',
};

/** Text inside an element or a quoted attribute. */
export function htmlText(text: string): string {
  return clean(text).replace(/[&<>"']/g, (c) => ENTITY[c] ?? c);
}

const STYLE = [
  ':root{color-scheme:light dark;--fg:#1f2328;--muted:#59636e;--line:#d1d9e0;--bg:#ffffff;--head:#f6f8fa}',
  '@media (prefers-color-scheme:dark){:root{--fg:#e6edf3;--muted:#9198a1;--line:#3d444d;--bg:#0d1117;--head:#151b23}}',
  'body{margin:0;background:var(--bg);color:var(--fg);font:16px/1.55 system-ui,-apple-system,"Segoe UI",Roboto,sans-serif}',
  'main{max-width:56rem;margin:0 auto;padding:2rem 1rem 4rem}',
  'h1{font-size:1.75rem;margin:0 0 .75rem}',
  'h2{font-size:1.25rem;margin:2rem 0 .5rem;padding-top:.75rem;border-top:1px solid var(--line)}',
  'h3{font-size:1.05rem;margin:1.25rem 0 .25rem}',
  'p{margin:.5rem 0}.note{color:var(--muted);font-size:.9rem}',
  'ul{margin:.25rem 0 .75rem;padding-left:1.25rem}li{margin:.15rem 0}',
  'table{border-collapse:collapse;margin:.5rem 0 1rem;width:100%}',
  'th,td{border:1px solid var(--line);padding:.35rem .6rem;text-align:left;vertical-align:top;overflow-wrap:anywhere}',
  'th{background:var(--head)}td.num,th.num{text-align:right;font-variant-numeric:tabular-nums}',
  'figure{margin:1rem 0}img{max-width:100%;height:auto;border:1px solid var(--line)}',
  'figcaption{color:var(--muted);font-size:.9rem}',
].join('');

function htmlBlock(b: ReportBlock): string {
  switch (b.kind) {
    case 'heading':
      return `<h${b.level}>${htmlText(b.text)}</h${b.level}>`;
    case 'paragraph':
      return b.note ? `<p class="note">${htmlText(b.text)}</p>` : `<p>${htmlText(b.text)}</p>`;
    case 'list':
      return `<ul>${b.items.map((i) => `<li>${htmlText(i)}</li>`).join('')}</ul>`;
    case 'table': {
      const cls = (i: number) => (b.right?.includes(i) ? ' class="num"' : '');
      const head = b.head.map((h, i) => `<th scope="col"${cls(i)}>${htmlText(h)}</th>`).join('');
      const rows = b.rows.map((r) => `<tr>${r.map((c, i) => `<td${cls(i)}>${htmlText(c)}</td>`).join('')}</tr>`);
      return `<table><thead><tr>${head}</tr></thead><tbody>${rows.join('')}</tbody></table>`;
    }
    case 'image': {
      if (!isPng(b.png)) return '';
      const caption = htmlText(b.caption);
      const width = Number.isInteger(b.width) && b.width > 0 ? ` width="${b.width}"` : '';
      return `<figure><img src="data:image/png;base64,${base64(b.png)}" alt="${caption}"${width}><figcaption>${caption}</figcaption></figure>`;
    }
  }
}

function htmlHead(doc: ReportDoc): string {
  return [
    '<!doctype html>',
    `<html lang="${doc.lang}">`,
    '<head>',
    '<meta charset="utf-8">',
    `<meta http-equiv="Content-Security-Policy" content="${REPORT_HTML_CSP}">`,
    '<meta name="referrer" content="no-referrer">',
    '<meta name="viewport" content="width=device-width, initial-scale=1">',
    `<title>${htmlText(doc.title)}</title>`,
    `<style>${STYLE}</style>`,
    '</head>',
    '<body>',
    '<main>',
  ].join('\n');
}

const HTML_TAIL = '</main>\n</body>\n</html>\n';

// --- the file -----------------------------------------------------------------------------------------

function blockText(b: ReportBlock, format: ReportFormat): string {
  return format === 'md' ? markdownBlock(b) : htmlBlock(b);
}

function assemble(doc: ReportDoc, parts: readonly string[], format: ReportFormat): string {
  const body = parts.filter((p) => p !== '');
  return format === 'md' ? `${body.join('\n\n')}\n` : `${htmlHead(doc)}\n${body.join('\n')}\n${HTML_TAIL}`;
}

/** A list or table, as it is cut: the first half of its items stays. */
function halved(b: ReportBlock): ReportBlock | undefined {
  if (b.kind === 'list' && b.items.length > 1) return { ...b, items: b.items.slice(0, Math.ceil(b.items.length / 2)) };
  if (b.kind === 'table' && b.rows.length > 1) return { ...b, rows: b.rows.slice(0, Math.ceil(b.rows.length / 2)) };
  return undefined;
}

/**
 * The report file in a format, at most `maxBytes`: past it, images are left out from the last one, a note
 * in place of the first left out; then the longest lists and tables keep half their items until it fits,
 * with a note at the end. Never throws.
 */
export function renderReport(doc: ReportDoc, format: ReportFormat, maxBytes = REPORT_BYTES_MAX): RenderedReport {
  let blocks = [...doc.blocks];
  let parts = blocks.map((b) => blockText(b, format));
  const size = (list: readonly string[]) =>
    utf8Length(assemble(doc, [], format)) + list.reduce((n, p) => n + (p === '' ? 0 : utf8Length(p) + 2), 0);
  // Room for the notes this may add.
  const limit = Math.max(0, maxBytes - 1024);
  let dropped = 0;
  let total = size(parts);
  if (total > limit) {
    // Only images the file shows: one that is not a PNG is never embedded, so it is not dropped either.
    const images = blocks.flatMap((b, i) => (b.kind === 'image' && parts[i] !== '' ? [i] : []));
    const gone = new Set<number>();
    for (let k = images.length - 1; k >= 0 && total > limit; k--) {
      const at = images[k] ?? 0;
      gone.add(at);
      total -= parts[at] === '' ? 0 : utf8Length(parts[at] ?? '') + 2;
      dropped++;
    }
    if (dropped > 0) {
      const first = Math.min(...gone);
      const note: ReportBlock = {
        kind: 'paragraph',
        note: true,
        text:
          dropped === 1 ? t(doc.lang, 'report.shots.dropped.one') : t(doc.lang, 'report.shots.dropped', { n: dropped }),
      };
      blocks = blocks.flatMap((b, i) => (i === first ? [note] : gone.has(i) ? [] : [b]));
      parts = blocks.map((b) => blockText(b, format));
      total = size(parts);
    }
  }
  let cut = false;
  while (total > limit) {
    let at = -1;
    let longest = 0;
    parts.forEach((p, i) => {
      const b = blocks[i];
      if (b && (b.kind === 'list' || b.kind === 'table') && halved(b) && p.length > longest) {
        at = i;
        longest = p.length;
      }
    });
    const b = blocks[at];
    const half = b ? halved(b) : undefined;
    if (!half) break;
    blocks[at] = half;
    parts[at] = blockText(half, format);
    cut = true;
    total = size(parts);
  }
  if (cut) {
    blocks.push({ kind: 'paragraph', note: true, text: t(doc.lang, 'report.cut') });
    parts.push(blockText(blocks[blocks.length - 1] as ReportBlock, format));
  }
  const text = assemble(doc, parts, format);
  return {
    fileName: `${doc.fileBase}.${format}`,
    contentType: REPORT_CONTENT_TYPES[format],
    text,
    bytes: utf8Length(text),
    droppedImages: dropped,
    cut,
  };
}
