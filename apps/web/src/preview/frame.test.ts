// group: GUV-ONIZLEME
// The frame as the page draws it (docs/14 §3, İ-08, decision 0030 item 9), rendered to markup with the
// status the engine would send already in the cache: the iframe's sandbox is exactly the four
// permissions of PREVIEW_SANDBOX, its address is the preview server's own origin and never the
// Workshop's, an answer pointing at the Workshop opens no frame at all, and an app that refuses
// frames gets a new-tab link to its origin instead. The expected markup values are written by hand.
import { PREVIEW_SANDBOX, PREVIEW_SANDBOX_DESKTOP, type PreviewStatus } from '@seyir/core';
import { QueryClientProvider } from '@tanstack/react-query';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { queryClient } from '../data.ts';
import { PreviewPage } from '../pages/preview.tsx';
import { useUi } from '../store.ts';
import { previewKeys } from './data.ts';
import { PreviewFrameView } from './frame.tsx';

const WORKSHOP = 'http://127.0.0.1:4317';
const APP = 'http://127.0.0.1:5173';

function status(server: Partial<PreviewStatus['server']>, project: string): PreviewStatus {
  return {
    projectId: project,
    kind: 'app',
    server: { state: 'running', health: 'green', ...server },
    candidates: [],
    listening: [],
    pages: [],
    mapPages: [],
    endpoints: [],
    browser: 'found',
  };
}

/**
 * The page's markup with this status in the cache. A server render reads the store's first state,
 * whose language follows the machine's (`navigator.language`), so the status goes under both
 * languages: what the frame shows does not depend on the language.
 */
function page(s: PreviewStatus): string {
  for (const lang of ['tr', 'en'] as const) queryClient.setQueryData(previewKeys.status(s.projectId, lang), s);
  return renderToStaticMarkup(
    createElement(QueryClientProvider, { client: queryClient }, createElement(PreviewPage, { projectId: s.projectId })),
  );
}

const fromMarkup = (s: string) => s.replaceAll('&amp;', '&').replaceAll('&quot;', '"');

/** Each iframe's sandbox and src, as written in the markup. */
function frames(html: string): Array<{ sandbox: string | undefined; src: string | undefined }> {
  return [...html.matchAll(/<iframe\b[^>]*>/g)].map((m) => {
    const tag = m[0];
    const attr = (name: string) => {
      const v = new RegExp(`\\s${name}="([^"]*)"`).exec(tag)?.[1];
      return v === undefined ? undefined : fromMarkup(v);
    };
    return { sandbox: attr('sandbox'), src: attr('src') };
  });
}

beforeAll(() => {
  vi.stubGlobal('location', { origin: WORKSHOP, host: '127.0.0.1:4317', hash: '' });
  useUi.setState({ lang: 'tr', voice: 'simple' });
});
afterAll(() => {
  vi.unstubAllGlobals();
  queryClient.clear();
});

describe('[GUV-ONIZLEME] the preview frame', () => {
  it('carries exactly the four sandbox permissions', () => {
    const html = renderToStaticMarkup(
      createElement(PreviewFrameView, { url: `${APP}/`, title: 'x', width: undefined, height: 720, scale: 1 }),
    );
    expect(frames(html)).toEqual([
      { sandbox: 'allow-scripts allow-forms allow-same-origin allow-popups', src: `${APP}/` },
    ]);
    expect(PREVIEW_SANDBOX).toBe('allow-scripts allow-forms allow-same-origin allow-popups');
    expect(html).toContain('referrerPolicy="no-referrer"');
  });

  it('inside the desktop app the frame opens no popups: three permissions', () => {
    vi.stubGlobal('window', { desktopBridge: {} });
    try {
      const html = renderToStaticMarkup(
        createElement(PreviewFrameView, { url: `${APP}/`, title: 'x', width: undefined, height: 720, scale: 1 }),
      );
      expect(frames(html)).toEqual([{ sandbox: 'allow-scripts allow-forms allow-same-origin', src: `${APP}/` }]);
      expect(PREVIEW_SANDBOX_DESKTOP).toBe('allow-scripts allow-forms allow-same-origin');
    } finally {
      vi.stubGlobal('window', undefined);
    }
  });

  it("opens the running server's own address, another origin than the Workshop's", () => {
    const [frame, ...more] = frames(page(status({ origin: APP, src: `${APP}/start?x=1&y=2`, port: 5173 }, 'p-run')));
    expect(more).toEqual([]);
    expect(frame?.sandbox).toBe('allow-scripts allow-forms allow-same-origin allow-popups');
    expect(frame?.src).toBe(`${APP}/start?x=1&y=2`);
    expect(new URL(frame?.src ?? '').origin).toBe(APP);
    expect(new URL(frame?.src ?? '').origin).not.toBe(WORKSHOP);
  });

  it("opens no frame when the answer points at the Workshop's origin or elsewhere", () => {
    for (const server of [
      { origin: WORKSHOP, src: `${WORKSHOP}/` },
      { origin: APP, src: `${WORKSHOP}/api/v1/projects` },
      { origin: APP, src: 'http://example.com/' },
      { origin: 'http://localhost.evil.com:5173', src: 'http://localhost.evil.com:5173/' },
      { origin: 'http://localhost:4317', src: 'http://localhost:4317/' },
      { origin: 'http://localhost:5173', src: `${APP}/` },
    ]) {
      const html = page(status(server, `p-bad-${server.src.length}`));
      expect(frames(html), server.src).toEqual([]);
      expect(html).toContain('data-testid="preview-frame-empty"');
    }
  });

  it('opens a server the engine reports on localhost (one that answers on ::1 alone)', () => {
    const local = 'http://localhost:5173';
    const [frame, ...more] = frames(page(status({ origin: local, src: `${local}/`, port: 5173 }, 'p-local')));
    expect(more).toEqual([]);
    expect(frame).toEqual({ sandbox: 'allow-scripts allow-forms allow-same-origin allow-popups', src: `${local}/` });
  });

  it('opens no frame while no server runs', () => {
    expect(frames(page(status({ state: 'off', health: 'unknown' }, 'p-off')))).toEqual([]);
    expect(frames(page(status({ state: 'starting', origin: APP, src: `${APP}/` }, 'p-start')))).toEqual([]);
  });

  it('offers a new tab to the origin when the app refuses frames', () => {
    const html = page(status({ origin: APP, src: `${APP}/`, framable: false }, 'p-refuse'));
    expect(frames(html)).toEqual([]);
    const link = /<a\b[^>]*data-testid="preview-new-tab"[^>]*>/.exec(html)?.[0] ?? '';
    expect(link).toContain(`href="${APP}"`);
    expect(link).toContain('rel="noopener noreferrer"');
    expect(link).toContain('target="_blank"');
  });
});
