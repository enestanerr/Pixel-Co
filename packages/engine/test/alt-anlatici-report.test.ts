// group: ALT-ANLATICI
// The session report of a recorded session (docs/15 §5, decision 0031 item 16): the feature flow under
// fixtures/replays is played in memory through the intake routes, the pipeline and the tracker, and its
// report is asked of the report route. The Markdown expected below is written by hand from the flow, the
// docs and the catalogs (the narration in fixtures/replays/expected and the report words), never copied
// from this output. The simple voice names no command, no path and leaves the request out.
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import { claudeCodeDisplayName } from '@seyir/adapters';
import { brand, type Lang, parseReplay } from '@seyir/core';
import { describe, expect, it } from 'vitest';
import { projectReportsPath } from '../src/server/reports.ts';
import { reportRig } from './report-rig.ts';

const FLOW = fileURLToPath(new URL('../../../fixtures/replays/ozellik-ekleme.jsonl', import.meta.url));
const SESSION = '7d1e2f30-0001-4a5b-8c6d-000000000001';
/** The flow was recorded at 12:00 UTC on 2026-11-20; the reader is three hours east of UTC. */
const TZ = 180;
/** When the report is made: 09:30 UTC on 2026-11-22, 12:30 for the reader. */
const NOW = Date.UTC(2026, 10, 22, 9, 30);

const EXPECTED: Record<Lang, string> = {
  tr: `# Oturum raporu

Proje: shop · Ajan: ${claudeCodeDisplayName}

Başladı: 2026-11-20 15:00 · Bitti: 2026-11-20 15:00

${brand.name} hazırladı: 2026-11-22 12:30. Model kullanılmadı. Saatler yerel saattir (UTC+03:00). Komutlar ve dosya yolları gösterilmedi.

## Özet

Bu oturumda (26 sn etkin çalışma, 1 tur):

- 2 dosya değişti (test: 1, sunucu tarafı: 1)
- Testler bir kez çalıştırıldı; sonuç: başarılı
- 8.510 belirteç; liste fiyatıyla yaklaşık 0,07 $

## Turlar

### Başlangıç · 15:00

- Oturum başladı

### 1. tur · 15:00

- Kodu okuyor
- Sunucu tarafındaki bir işlevi düzenliyor
- Test yazıyor
- Testleri çalıştırıyor
- Bu turu bitirdi, sıra sende
- Oturum kapandı

## Değişen dosyalar

| Katman | Dosya |
| --- | ---: |
| Test | 1 |
| Sunucu tarafı | 1 |

## Test sonuçları

| Saat | Geçen | Başarısız | Toplam | Sonuç |
| --- | ---: | ---: | ---: | --- |
| 15:00 | 3 | 0 | 3 | başarılı |

## Kullanım

| Kalem | Değer |
| --- | --- |
| Toplam belirteç | 8.510 |
| Tahmini maliyet (liste fiyatıyla) | 0,07 $ |
| Kaynak | Ölçüm |

## Dikkat edilecekler

Dikkat edilecek bir şey görülmedi.

## Bulgular

Bu oturumda bulgu açılmadı ya da kapanmadı.
`,
  en: `# Session report

Project: shop · Agent: ${claudeCodeDisplayName}

Started: 2026-11-20 15:00 · Ended: 2026-11-20 15:00

Made by ${brand.name}: 2026-11-22 12:30. No model was used. Times are local (UTC+03:00). Commands and file paths are left out.

## Summary

In this session (26 s of active work, 1 turn):

- 2 files changed (tests: 1, server side: 1)
- Tests ran once; result: passed
- 8,510 tokens; about $0.07 at list price

## Turns

### Start · 15:00

- The session started

### Turn 1 · 15:00

- Reading the code
- Changing code on the server side
- Writing tests
- Running the tests
- Finished this turn; it is your move
- The session ended

## Files changed

| Layer | Files |
| --- | ---: |
| Tests | 1 |
| Server side | 1 |

## Test results

| Time | Passed | Failed | Total | Result |
| --- | ---: | ---: | ---: | --- |
| 15:00 | 3 | 0 | 3 | passed |

## Usage

| Item | Value |
| --- | --- |
| Total tokens | 8,510 |
| Estimated cost (list price) | $0.07 |
| Source | Measured |

## Things to watch

Nothing needed a closer look.

## Findings

No finding opened or closed in this session.
`,
};

async function played() {
  const parsed = parseReplay(fs.readFileSync(FLOW, 'utf8'));
  expect(parsed.invalid).toEqual([]);
  const first = parsed.lines[0]?.ts ?? 0;
  const rig = reportRig({ start: first, tz: TZ });
  expect(await rig.play(parsed.lines)).toBe(0);
  rig.clock.set(NOW);
  const projectId = rig.tracker.summary(SESSION)?.projectId ?? '';
  expect(projectId).not.toBe('');
  return { rig, projectId };
}

describe('[ALT-ANLATICI] a recorded session reads as its report written by hand', () => {
  for (const lang of ['tr', 'en'] as const) {
    it(`ozellik-ekleme as Markdown (${lang})`, async () => {
      const { rig, projectId } = await played();
      const res = await rig.post(projectReportsPath(projectId), {
        kind: 'session',
        format: 'md',
        sessionId: SESSION,
        lang,
      });
      expect(res.status).toBe(200);
      expect(res.headers.get('content-disposition')).toBe(
        `attachment; filename="${brand.cli}-session-2026-11-20-7d1e2f30-000.md"`,
      );
      const text = await res.text();
      expect(text).toBe(EXPECTED[lang]);
      // No command, no path, no request, no file name of the session in the simple voice.
      for (const word of ['pytest', 'orders', '.py', '/', '\\', 'Add a date filter', 'demo', 'Bash', 'Edit']) {
        expect(text, word).not.toContain(word);
      }
    });
  }

  it('the expert voice names the request, the command and the paths, still in one file', async () => {
    const { rig, projectId } = await played();
    const res = await rig.post(projectReportsPath(projectId), {
      kind: 'session',
      format: 'md',
      sessionId: SESSION,
      lang: 'en',
      expert: true,
    });
    expect(res.status).toBe(200);
    const text = await res.text();
    expect(text).toContain('Request: Add a date filter to the orders list');
    // Markdown escapes the underscores of the test file's name.
    expect(text).toContain('| 15:00 | 3 | 0 | 3 | passed | pytest tests/test\\_orders\\_filter.py |');
    expect(text).toContain('| Tests | 1 | tests/test\\_orders\\_filter.py |');
    expect(text).toContain('| Server side | 1 | src/api/routes/orders.py |');
    expect(text).toContain(`Folder: /Users/demo/shop · Session id: ${SESSION}`);
    expect(text).toContain('Expert detail is on: commands and file paths are shown.');
  });

  it('the same session as one HTML file carries the same words', async () => {
    const { rig, projectId } = await played();
    const res = await rig.post(projectReportsPath(projectId), {
      kind: 'session',
      format: 'html',
      sessionId: SESSION,
      lang: 'tr',
    });
    expect(res.status).toBe(200);
    const html = await res.text();
    expect(html.startsWith('<!doctype html>\n<html lang="tr">')).toBe(true);
    expect(html).toContain('<h1>Oturum raporu</h1>');
    expect(html).toContain('<li>Sunucu tarafındaki bir işlevi düzenliyor</li>');
    expect(html).toContain(
      '<td>15:00</td><td class="num">3</td><td class="num">0</td><td class="num">3</td><td>başarılı</td>',
    );
    expect(html).not.toContain('pytest');
    expect(html).not.toContain('orders');
  });
});
