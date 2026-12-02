// group: GUV-ONIZLEME
// What the person approves before Start (docs/14 §2, İ-03, decision 0030 item 18), rendered to markup:
// the "will run" box shows the command, its folder and every line the engine says it runs (a package
// script's body with its pre/post scripts), each whole and wrapping, in monospace, never cut; a
// blocked candidate shows its note plainly and gets no Start button. Expected values are written by hand.
import type { PreviewCandidate, PreviewStatus } from '@seyir/core';
import { QueryClientProvider } from '@tanstack/react-query';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { queryClient } from '../data.ts';
import { useUi } from '../store.ts';
import { ServerCard } from './server.tsx';

const ROOT = 'C:\\work\\shop';
const LONG = `dev: node ${'a'.repeat(300)}.js --flag=${'b'.repeat(200)}`;

const dev: PreviewCandidate = {
  id: 'script:dev',
  source: 'script',
  text: 'npm run dev',
  runs: [
    'predev: node scripts/check.js && rm -rf dist',
    'dev: vite --port 5173 --strictPort',
    'postdev: echo "<done>" \'ok\'',
    LONG,
  ],
  cwd: ROOT,
  port: 5173,
  chosen: true,
};

const blocked: PreviewCandidate = {
  id: 'launch:web',
  source: 'launch',
  text: 'serve.cmd',
  cwd: ROOT,
  chosen: false,
  blocked: { key: 'preview.blocked.shell', params: { program: 'serve.cmd' }, text: 'serve.cmd bir kabuk betiği.' },
};

function status(candidates: PreviewCandidate[]): PreviewStatus {
  return {
    projectId: 'p-1',
    kind: 'app',
    planId: 'plan-1',
    server: { state: 'off', health: 'unknown' },
    candidates,
    listening: [],
    pages: [],
    mapPages: [],
    endpoints: [],
    browser: 'found',
  };
}

function card(s: PreviewStatus): string {
  return renderToStaticMarkup(
    createElement(
      QueryClientProvider,
      { client: queryClient },
      createElement(ServerCard, { projectId: 'p-1', status: s }),
    ),
  );
}

const decode = (s: string) =>
  s
    .replaceAll('&lt;', '<')
    .replaceAll('&gt;', '>')
    .replaceAll('&quot;', '"')
    .replaceAll('&#x27;', "'")
    .replaceAll('&amp;', '&');

/** Each element with this test id: its opening tag and its text (it holds no other element). */
function byTestId(html: string, id: string): Array<{ tag: string; text: string }> {
  const out: Array<{ tag: string; text: string }> = [];
  const marker = `data-testid="${id}"`;
  for (let at = html.indexOf(marker); at !== -1; at = html.indexOf(marker, at + marker.length)) {
    const open = html.lastIndexOf('<', at);
    const close = html.indexOf('>', at);
    const end = html.indexOf('<', close);
    out.push({ tag: html.slice(open, close + 1), text: decode(html.slice(close + 1, end)) });
  }
  return out;
}

const count = (html: string, id: string) => byTestId(html, id).length;

beforeAll(() => {
  useUi.setState({ lang: 'tr', voice: 'simple' });
});
afterAll(() => queryClient.clear());

describe('[GUV-ONIZLEME] the approval shows what runs', () => {
  it('lists every line the command runs, whole, wrapping and in monospace', () => {
    const html = card(status([dev, blocked]));
    expect(count(html, 'preview-will-run')).toBe(1);
    expect(byTestId(html, 'preview-will-run-command').map((e) => e.text)).toEqual(['npm run dev']);
    expect(byTestId(html, 'preview-will-run-cwd').map((e) => e.text)).toEqual([ROOT]);
    expect(count(html, 'preview-will-run-runs')).toBe(1);
    const lines = byTestId(html, 'preview-will-run-line');
    expect(lines.map((e) => e.text)).toEqual([
      'predev: node scripts/check.js && rm -rf dist',
      'dev: vite --port 5173 --strictPort',
      'postdev: echo "<done>" \'ok\'',
      LONG,
    ]);
    for (const { tag } of lines) {
      expect(tag).toContain('font-mono');
      expect(tag).toContain('whitespace-pre-wrap');
      expect(tag).toContain('[overflow-wrap:anywhere]');
      for (const cut of ['truncate', 'text-ellipsis', 'line-clamp', 'overflow-hidden', 'whitespace-nowrap', 'max-h-']) {
        expect(tag).not.toContain(cut);
      }
    }
    expect(count(html, 'preview-start')).toBe(1);
  });

  it('shows no list when the engine names nothing more than the command', () => {
    const html = card(status([{ ...dev, runs: undefined }]));
    expect(count(html, 'preview-will-run')).toBe(1);
    expect(count(html, 'preview-will-run-runs')).toBe(0);
    expect(count(html, 'preview-start')).toBe(1);
  });

  it('shows a blocked candidate with its note plainly and no Start button', () => {
    const html = card(status([blocked]));
    expect(byTestId(html, 'preview-candidate-blocked-why').map((e) => e.text)).toEqual(['serve.cmd bir kabuk betiği.']);
    const radio = byTestId(html, 'preview-candidate-pick')[0]?.tag ?? '';
    expect(radio).toContain('disabled=""');
    expect(count(html, 'preview-will-run')).toBe(0);
    expect(count(html, 'preview-start')).toBe(0);
  });
});
