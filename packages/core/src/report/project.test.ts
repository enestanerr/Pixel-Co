// group: ALT-ANLATICI
// The project status report (docs/15 §5, decision 0031 item 16), from rows built by hand: the plan and its
// progress, the gaps section before and after a check, and the screenshots of the last checkpoint, whose
// captions name the page only in the expert voice. The expected texts are written by hand.
import { describe, expect, it } from 'vitest';
import type { ProjectPlanReport } from '../api/plan.ts';
import { brand } from '../brand.ts';
import { renderReport } from './doc.ts';
import { type ProjectReportInput, projectReport } from './project.ts';

const OFF = 180;
/** 2026-11-22 21:00 in Istanbul. */
const NOW = Date.UTC(2026, 10, 22, 18, 0);
const SIGNATURE = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
const PNG = new Uint8Array([...SIGNATURE, 0x00]);
const NOT_PNG = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0, 0, 0, 0, 0]);

const plan: ProjectPlanReport = {
  projectId: 'p1',
  plan: {
    source: 'mcp',
    others: [],
    tracked: true,
    updatedAt: NOW,
    steps: [
      { id: '1', title: 'Add the cart', status: 'done', weight: 1, activeMs: 1_800_000 },
      { id: '2', title: 'Fix `src/pay.ts`', status: 'pending', weight: 1 },
    ],
  },
  progress: 0.5,
  forecast: { ok: false, reason: 'no-data' },
  at: NOW,
};

const input = (over: Partial<ProjectReportInput> = {}): ProjectReportInput => ({
  lang: 'en',
  expert: false,
  now: NOW,
  tzOffsetMinutes: OFF,
  project: { id: 'p1', name: 'Çiçek Shop', root: '/Users/demo/cicek' },
  plan,
  findings: [],
  checked: false,
  checkpoint: {
    // 09:00 UTC is 12:00 in Istanbul.
    checkpoint: { label: 'Before `deploy`', ts: Date.UTC(2026, 10, 22, 9, 0) },
    shots: [
      { page: '/cart', width: 1280, png: PNG },
      { page: '/x', width: 10, png: NOT_PNG },
    ],
  },
  ...over,
});

describe('[ALT-ANLATICI] the project report reads as written by hand', () => {
  it('named after the project and the local day; the plan with its progress, code left out', () => {
    const doc = projectReport(input());
    expect(doc.fileBase).toBe(`${brand.cli}-project-cicek-shop-2026-11-22`);
    const md = renderReport(doc, 'md').text;
    expect(md.startsWith('# Project status · Çiçek Shop\n\n')).toBe(true);
    expect(md).not.toContain('/Users/demo/cicek');
    expect(md).toContain(
      [
        '## Plan and progress',
        'From: the plan the agent reported',
        '1 / 2 steps · 50%',
        [
          '| Step | Status | Time |',
          '| --- | --- | ---: |',
          '| Add the cart | done | 30 min |',
          '| Fix … | to do | — |',
        ].join('\n'),
      ].join('\n\n'),
    );
    expect(md).toContain('## Scorecard\n\nThere is no scorecard yet.');
  });

  it('before a check the gaps are not known; after one with nothing open, it says where it looked', () => {
    expect(renderReport(projectReport(input()), 'md').text).toContain(
      '## Open gaps\n\nThe project has not been checked yet.',
    );
    expect(renderReport(projectReport(input({ checked: true })), 'md').text).toContain(
      '## Open gaps\n\nNo open gap was seen where the scan looked. This is not an audit.',
    );
  });

  it('the simple voice numbers the screenshots; only a PNG is shown', () => {
    const html = renderReport(projectReport(input()), 'html').text;
    expect(html).toContain('<p>Before … · 2026-11-22 12:00</p>');
    expect(html).toContain(
      '<img src="data:image/png;base64,iVBORw0KGgoA" alt="Shot 1 · 1280 px wide" width="1280"><figcaption>Shot 1 · 1280 px wide</figcaption>',
    );
    expect(html).not.toContain('/cart');
    expect(html.match(/<img /g)).toHaveLength(1);
  });

  it('the expert voice names the page and the folder', () => {
    const html = renderReport(projectReport(input({ expert: true })), 'html').text;
    expect(html).toContain('<p>Before `deploy` · 2026-11-22 12:00</p>');
    expect(html).toContain('<figcaption>/cart · 1280 px wide</figcaption>');
    expect(html).toContain('<p>Folder: /Users/demo/cicek</p>');
  });

  it('a checkpoint whose shots are none of them PNG has nothing to show', () => {
    const md = renderReport(
      projectReport(
        input({
          checkpoint: { checkpoint: { label: 'x', ts: NOW }, shots: [{ page: '/x', width: 10, png: NOT_PNG }] },
        }),
      ),
      'md',
    ).text;
    expect(md).toContain('## Screenshots of the last checkpoint\n\nNo checkpoint has screenshots.');
  });
});
