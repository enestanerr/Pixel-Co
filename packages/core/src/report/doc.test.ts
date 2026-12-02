// group: GUV-XSS
// The report file (docs/15 §5, decision 0031 item 16): bytes and base64 written by hand, only PNG bytes
// embedded, every text escaped for its format, the HTML policy in the page, and the size limit that drops
// images first and then halves the longest lists. Every expected text and number is worked out by hand
// (base64 from RFC 4648 §10 and the PNG signature).
import { describe, expect, it } from 'vitest';
import { base64, htmlText, isPng, markdownText, type ReportDoc, renderReport, utf8Length } from './doc.ts';

const bytes = (...b: number[]) => new Uint8Array(b);
const ascii = (s: string) => new Uint8Array([...s].map((c) => c.charCodeAt(0)));
const SIGNATURE = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
/** The signature and one zero byte: the smallest bytes taken as a PNG. */
const PNG = bytes(...SIGNATURE, 0x00);

describe('[GUV-XSS] bytes, base64 and what counts as a PNG', () => {
  it('counts UTF-8 bytes: one, two, three and four, and three for a lone surrogate', () => {
    expect(utf8Length('')).toBe(0);
    expect(utf8Length('abc')).toBe(3);
    // İ (U+0130) and ş (U+015F) are two bytes each.
    expect(utf8Length('İş')).toBe(4);
    expect(utf8Length('€')).toBe(3);
    expect(utf8Length('😀')).toBe(4);
    expect(utf8Length('\ud800')).toBe(3);
    expect(utf8Length('\ud800a')).toBe(4);
  });

  it("writes RFC 4648's test vectors and the high bits right", () => {
    const vectors: [string, string][] = [
      ['', ''],
      ['f', 'Zg=='],
      ['fo', 'Zm8='],
      ['foo', 'Zm9v'],
      ['foob', 'Zm9vYg=='],
      ['fooba', 'Zm9vYmE='],
      ['foobar', 'Zm9vYmFy'],
    ];
    for (const [plain, encoded] of vectors) expect(base64(ascii(plain))).toBe(encoded);
    // 11111111 11111110 → 111111 111111 111000 → "//4=".
    expect(base64(bytes(0xff, 0xfe))).toBe('//4=');
    // 11111011 11111111 → 111110 111111 111100 → "+/8=".
    expect(base64(bytes(0xfb, 0xff))).toBe('+/8=');
    expect(base64(PNG)).toBe('iVBORw0KGgoA');
  });

  it('takes only bytes that start with the PNG signature and go on past it', () => {
    expect(isPng(PNG)).toBe(true);
    expect(isPng(bytes(...SIGNATURE))).toBe(false);
    expect(isPng(bytes())).toBe(false);
    expect(isPng(bytes(0xff, 0xd8, 0xff, 0xe0, 0, 0, 0, 0, 0))).toBe(false);
    expect(isPng(bytes(0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0b, 0x00))).toBe(false);
    expect(isPng(ascii('<svg onload=alert(1)>'))).toBe(false);
  });
});

describe('[GUV-XSS] text is only text in Markdown and HTML', () => {
  it('Markdown escapes what opens a link, an image, HTML, an entity, code or emphasis', () => {
    expect(markdownText('[click](https://evil.example)')).toBe(String.raw`\[click\](https\://evil.example)`);
    expect(markdownText('![x](a.png)')).toBe(String.raw`\!\[x\](a.png)`);
    expect(markdownText('<img src=x onerror=alert(1)>')).toBe(String.raw`\<img src=x onerror=alert(1)\>`);
    expect(markdownText('a & b | c')).toBe(String.raw`a \& b \| c`);
    expect(markdownText('# not a heading')).toBe(String.raw`\# not a heading`);
    expect(markdownText('**b** _i_ ~s~ `c`')).toBe('\\*\\*b\\*\\* \\_i\\_ \\~s\\~ \\`c\\`');
    expect(markdownText(String.raw`a\b`)).toBe(String.raw`a\\b`);
  });

  it('Markdown also breaks the addresses a renderer would link on its own', () => {
    expect(markdownText('see www.example.com')).toBe(String.raw`see www\.example.com`);
    expect(markdownText('mail me@host.example')).toBe(String.raw`mail me\@host.example`);
    expect(markdownText('ftp://x')).toBe(String.raw`ftp\://x`);
  });

  it('HTML escapes the five characters; a line break becomes a space', () => {
    expect(htmlText(`<script>alert("x")</script> & 'y'`)).toBe(
      '&lt;script&gt;alert(&quot;x&quot;)&lt;/script&gt; &amp; &#39;y&#39;',
    );
    expect(htmlText('one\ntwo')).toBe('one two');
    expect(markdownText('one\r\ntwo')).toBe('one two');
  });
});

const doc = (blocks: ReportDoc['blocks'], lang: ReportDoc['lang'] = 'en'): ReportDoc => ({
  kind: 'session',
  lang,
  title: 'Report <b>',
  fileBase: 'report-x',
  blocks,
});

const SAMPLE: ReportDoc['blocks'] = [
  { kind: 'heading', level: 1, text: 'Title <b>' },
  { kind: 'paragraph', text: 'Hello' },
  { kind: 'paragraph', text: 'n', note: true },
  { kind: 'list', items: ['a', 'b'] },
  {
    kind: 'table',
    head: ['File', 'Lines'],
    rows: [
      ['a.ts', '3'],
      ['b|c.ts', '10'],
    ],
    right: [1],
  },
  { kind: 'image', png: PNG, caption: 'Shot 1', width: 300 },
];

describe('[GUV-XSS] the report file', () => {
  it('Markdown: blocks a blank line apart, the table right-aligned where asked, the image as its caption', () => {
    const md = renderReport(doc(SAMPLE), 'md');
    const expected = [
      String.raw`# Title \<b\>`,
      'Hello',
      'n',
      '- a\n- b',
      ['| File | Lines |', '| --- | ---: |', '| a.ts | 3 |', String.raw`| b\|c.ts | 10 |`].join('\n'),
      'Shot 1',
    ].join('\n\n');
    expect(md).toEqual({
      fileName: 'report-x.md',
      contentType: 'text/markdown; charset=utf-8',
      text: `${expected}\n`,
      bytes: expected.length + 1,
      droppedImages: 0,
      cut: false,
    });
  });

  it('HTML: one page with its policy, no script, every text escaped and the image from its bytes', () => {
    const html = renderReport(doc(SAMPLE), 'html');
    expect(html.fileName).toBe('report-x.html');
    expect(html.contentType).toBe('text/html; charset=utf-8');
    expect(html.text.startsWith('<!doctype html>\n<html lang="en">\n<head>\n<meta charset="utf-8">\n')).toBe(true);
    expect(html.text).toContain(
      `<meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src data:; style-src 'unsafe-inline'">`,
    );
    expect(html.text).toContain('<meta name="referrer" content="no-referrer">');
    expect(html.text).toContain('<title>Report &lt;b&gt;</title>');
    expect(html.text).toContain(
      '<h1>Title &lt;b&gt;</h1>\n<p>Hello</p>\n<p class="note">n</p>\n<ul><li>a</li><li>b</li></ul>',
    );
    expect(html.text).toContain(
      '<table><thead><tr><th scope="col">File</th><th scope="col" class="num">Lines</th></tr></thead>' +
        '<tbody><tr><td>a.ts</td><td class="num">3</td></tr><tr><td>b|c.ts</td><td class="num">10</td></tr></tbody></table>',
    );
    expect(html.text).toContain(
      '<figure><img src="data:image/png;base64,iVBORw0KGgoA" alt="Shot 1" width="300"><figcaption>Shot 1</figcaption></figure>',
    );
    expect(html.text.endsWith('</main>\n</body>\n</html>\n')).toBe(true);
    expect(html.text.toLowerCase()).not.toContain('<script');
    // Every character here is ASCII: its bytes are its length.
    expect(html.bytes).toBe(html.text.length);
  });

  it('HTML never embeds bytes that are not a PNG, nor a width that is not a whole positive number', () => {
    const svg = ascii('<svg xmlns="http://www.w3.org/2000/svg" onload="alert(1)"/>');
    const html = renderReport(
      doc([
        { kind: 'image', png: svg, caption: 'bad', width: 300 },
        { kind: 'image', png: PNG, caption: 'odd width', width: 1.5 },
      ]),
      'html',
    );
    expect(html.text).not.toContain('bad');
    expect(html.text).not.toContain('svg');
    expect(html.text).toContain('<img src="data:image/png;base64,iVBORw0KGgoA" alt="odd width"><figcaption>');
  });

  it('past the limit the last images go first, a note in place of the first one left out', () => {
    // Each image: 30 000 bytes, so 40 000 base64 characters; the page around them is under 3 500.
    const big = new Uint8Array(30_000);
    big.set(SIGNATURE);
    const shots = doc([
      { kind: 'heading', level: 1, text: 'R' },
      { kind: 'image', png: big, caption: 'Shot 1', width: 10 },
      { kind: 'image', png: big, caption: 'Shot 2', width: 10 },
      { kind: 'image', png: big, caption: 'Shot 3', width: 10 },
    ]);
    // Room for 100 000 bytes: three images (over 120 000) do not fit, two (under 84 000) do.
    const one = renderReport(shots, 'html', 101_024);
    expect([one.droppedImages, one.cut]).toEqual([1, false]);
    expect(one.text).toContain('Shot 2</figcaption></figure>\n<p class="note">One screenshot was left out');
    expect(one.text).not.toContain('Shot 3');
    // Room for 50 000 bytes: only one image (under 44 000) fits.
    const two = renderReport(shots, 'html', 51_024);
    expect(two.droppedImages).toBe(2);
    expect(two.text).toContain('Shot 1</figcaption></figure>\n<p class="note">2 screenshots were left out');
    expect(two.text).not.toContain('Shot 2');
    expect(two.bytes).toBeLessThanOrEqual(51_024);
  });

  it('then the longest list keeps its first half until the file fits, with a note at the end', () => {
    const items = Array.from({ length: 2000 }, (_, i) => `item-${String(i).padStart(4, '0')}`);
    // 2000 lines of 11 characters are 23 999 bytes; 1000 are 11 999, still over 10 000; 500 are 5 999.
    const r = renderReport(
      doc([
        { kind: 'heading', level: 2, text: 'Files' },
        { kind: 'list', items },
      ]),
      'md',
      11_024,
    );
    expect(r.cut).toBe(true);
    expect(r.text).toContain('- item-0499\n\nSome lines were left out to keep the report under its size limit.\n');
    expect(r.text).not.toContain('item-0500');
    expect(r.text.split('\n').filter((l) => l.startsWith('- '))).toHaveLength(500);
  });

  it('with no room at all it still answers: every list down to one item, in Turkish too', () => {
    const r = renderReport(doc([{ kind: 'list', items: ['a', 'b', 'c'] }], 'tr'), 'md', 0);
    expect(r).toMatchObject({ cut: true, droppedImages: 0 });
    expect(r.text).toBe('- a\n\nRapor boyut sınırını aşmasın diye bazı satırlar çıkarıldı.\n');
  });
});
