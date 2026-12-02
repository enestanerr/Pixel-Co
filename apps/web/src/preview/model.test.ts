// group: GUV-ONIZLEME, U2U-ONIZLEME
// The preview page's rules before anything is drawn (docs/14 §3, §6; decision 0030 items 9 and 16):
// the frame opens only the preview's own origin and never the Workshop's; the address bar refuses any
// other origin, however it is written; a try-out with a method other than GET is never sent without
// the person's confirmation, and each confirmation is good for one request; the reload rule waits
// for the server's own reload; a path is filled in whatever framework syntax it is written in.
// Every expected value is written by hand from the docs and the inputs.
import type { PreviewServer, TryRequest, TryResponse } from '@seyir/core';
import { describe, expect, it } from 'vitest';
import {
  changedFiles,
  createTryOut,
  deviceSize,
  fillPath,
  fitScale,
  formatBody,
  frameSource,
  needsReload,
  pagesToSave,
  pathParamNames,
  prepareTry,
  previewOrigin,
  quickPages,
  resolveAddress,
  touchesInterface,
} from './model.ts';

const WORKSHOP = 'http://127.0.0.1:4317';
const ORIGIN = 'http://127.0.0.1:5173';
const server = (over: Partial<PreviewServer>): PreviewServer => ({ state: 'running', health: 'green', ...over });

describe('[GUV-ONIZLEME] the frame opens the preview origin only', () => {
  it('takes the server src inside its own origin', () => {
    expect(frameSource(server({ origin: ORIGIN, src: `${ORIGIN}/` }), WORKSHOP)).toBe(`${ORIGIN}/`);
    expect(frameSource(server({ origin: ORIGIN, src: `${ORIGIN}/?k=abc` }), WORKSHOP)).toBe(`${ORIGIN}/?k=abc`);
  });

  it("never opens the Workshop's own origin, another host or another scheme", () => {
    expect(frameSource(server({ origin: WORKSHOP, src: `${WORKSHOP}/` }), WORKSHOP)).toBeUndefined();
    expect(frameSource(server({ origin: ORIGIN, src: `${WORKSHOP}/api/v1/projects` }), WORKSHOP)).toBeUndefined();
    expect(frameSource(server({ origin: ORIGIN, src: 'http://example.com/' }), WORKSHOP)).toBeUndefined();
    expect(frameSource(server({ origin: 'http://localhost:5173', src: `${ORIGIN}/` }), WORKSHOP)).toBeUndefined();
    expect(
      frameSource(
        server({ origin: 'http://localhost.evil.com:5173', src: 'http://localhost.evil.com:5173/' }),
        WORKSHOP,
      ),
    ).toBeUndefined();
    expect(frameSource(server({ origin: 'https://127.0.0.1:5173', src: 'https://127.0.0.1:5173/' }), WORKSHOP)).toBe(
      undefined,
    );
    expect(frameSource(server({ origin: ORIGIN, src: 'javascript:alert(1)' }), WORKSHOP)).toBeUndefined();
    expect(frameSource(server({ origin: ORIGIN, src: 'http://u:p@127.0.0.1:5173/' }), WORKSHOP)).toBeUndefined();
    expect(frameSource(server({ origin: ORIGIN }), WORKSHOP)).toBeUndefined();
    expect(frameSource(server({ src: `${ORIGIN}/` }), WORKSHOP)).toBeUndefined();
  });

  it('takes an origin only as http://127.0.0.1:<port>, http://localhost:<port> or http://[::1]:<port> exactly', () => {
    expect(previewOrigin(ORIGIN, WORKSHOP)).toBe(ORIGIN);
    expect(previewOrigin('http://localhost:5173', WORKSHOP)).toBe('http://localhost:5173');
    expect(previewOrigin('http://[::1]:5173', WORKSHOP)).toBe('http://[::1]:5173');
    expect(previewOrigin(`${ORIGIN}/`, WORKSHOP)).toBeUndefined();
    expect(previewOrigin(`${ORIGIN}/app`, WORKSHOP)).toBeUndefined();
    expect(previewOrigin('http://127.0.0.1', WORKSHOP)).toBeUndefined();
    expect(previewOrigin('http://[::1]', WORKSHOP)).toBeUndefined();
    expect(previewOrigin('http://[0:0:0:0:0:0:0:1]:5173', WORKSHOP)).toBeUndefined();
    expect(previewOrigin('http://[::ffff:127.0.0.1]:5173', WORKSHOP)).toBeUndefined();
    expect(previewOrigin('http://[::2]:5173', WORKSHOP)).toBeUndefined();
    // localhost: with its port only, the name itself only, nothing that merely starts or ends with it.
    expect(previewOrigin('http://localhost', WORKSHOP)).toBeUndefined();
    expect(previewOrigin('http://localhost/', WORKSHOP)).toBeUndefined();
    expect(previewOrigin('http://localhost:5173/', WORKSHOP)).toBeUndefined();
    expect(previewOrigin('http://localhost.evil.com:5173', WORKSHOP)).toBeUndefined();
    expect(previewOrigin('http://localhost.:5173', WORKSHOP)).toBeUndefined();
    expect(previewOrigin('http://evil-localhost:5173', WORKSHOP)).toBeUndefined();
    expect(previewOrigin('http://LOCALHOST:5173', WORKSHOP)).toBeUndefined();
    expect(previewOrigin('https://localhost:5173', WORKSHOP)).toBeUndefined();
    expect(previewOrigin('ws://localhost:5173', WORKSHOP)).toBeUndefined();
    expect(previewOrigin('http://u:p@localhost:5173', WORKSHOP)).toBeUndefined();
    expect(previewOrigin('http://localhost:4317', 'http://localhost:4317')).toBeUndefined();
    // The Workshop's own port under another loopback name is still the Workshop.
    expect(previewOrigin('http://localhost:4317', WORKSHOP)).toBeUndefined();
    expect(previewOrigin('http://[::1]:4317', WORKSHOP)).toBeUndefined();
    expect(previewOrigin(WORKSHOP, WORKSHOP)).toBeUndefined();
    expect(previewOrigin('http://127.0.0.2:5173', WORKSHOP)).toBeUndefined();
    expect(previewOrigin('http://example.com:5173', WORKSHOP)).toBeUndefined();
    expect(previewOrigin(undefined, WORKSHOP)).toBeUndefined();
  });

  it('opens a server reported on localhost at its own address and keeps the address bar on it', () => {
    const local = 'http://localhost:5173';
    expect(frameSource(server({ origin: local, src: `${local}/` }), WORKSHOP)).toBe(`${local}/`);
    expect(resolveAddress('/a', local)).toEqual({ ok: true, url: `${local}/a`, path: '/a' });
    for (const input of [
      `${ORIGIN}/a`,
      'http://localhost:5174/a',
      'http://localhost.evil.com:5173/a',
      `${WORKSHOP}/`,
    ]) {
      expect(resolveAddress(input, local), input).toEqual({ ok: false });
    }
  });

  it('opens a server on ::1 at its own address and keeps the address bar on it', () => {
    const v6 = 'http://[::1]:5173';
    expect(frameSource(server({ origin: v6, src: `${v6}/start` }), WORKSHOP)).toBe(`${v6}/start`);
    expect(frameSource(server({ origin: v6, src: `${ORIGIN}/start` }), WORKSHOP)).toBeUndefined();
    expect(resolveAddress('/a?b=1', v6)).toEqual({ ok: true, url: `${v6}/a?b=1`, path: '/a?b=1' });
    expect(resolveAddress(`${ORIGIN}/a`, v6)).toEqual({ ok: false });
    expect(resolveAddress('http://[::1]:5174/a', v6)).toEqual({ ok: false });
  });
});

describe('[GUV-ONIZLEME] the address bar stays inside the origin', () => {
  it('opens a path or a full address of the same origin', () => {
    expect(resolveAddress('/about?x=1#top', ORIGIN)).toEqual({
      ok: true,
      url: `${ORIGIN}/about?x=1#top`,
      path: '/about?x=1#top',
    });
    expect(resolveAddress('about', ORIGIN)).toEqual({ ok: true, url: `${ORIGIN}/about`, path: '/about' });
    expect(resolveAddress(`  ${ORIGIN}/shop `, ORIGIN)).toEqual({ ok: true, url: `${ORIGIN}/shop`, path: '/shop' });
    expect(resolveAddress('/a/../b', ORIGIN)).toEqual({ ok: true, url: `${ORIGIN}/b`, path: '/b' });
  });

  it('refuses every other origin, whatever way it is written', () => {
    for (const input of [
      'http://example.com/',
      'https://127.0.0.1:5173/',
      'http://127.0.0.1:5174/',
      `${WORKSHOP}/`,
      `${WORKSHOP}/api/v1/projects`,
      '//example.com/x',
      '/\\example.com/x',
      '\\\\example.com',
      'javascript:alert(1)',
      'data:text/html,hi',
      'http://user:pw@127.0.0.1:5173/',
      'http://localhost:5173/',
      '/a\u0000b',
      '/a\nb',
      '',
      '   ',
      `/${'a'.repeat(2048)}`,
    ]) {
      expect(resolveAddress(input, ORIGIN), input).toEqual({ ok: false });
    }
  });
});

const answer: TryResponse = { status: 200, ms: 3, headers: [], body: '{}', truncated: false };

function fakeSender() {
  const sent: TryRequest[] = [];
  const send = (r: TryRequest) => {
    sent.push(r);
    return Promise.resolve(answer);
  };
  return { sent, send };
}

describe('[GUV-ONIZLEME] a try-out other than GET waits for the confirmation', () => {
  it('sends a GET at once, without confirm', async () => {
    const { sent, send } = fakeSender();
    const t = createTryOut(send);
    const step = t.submit({ method: 'GET', template: '/items', params: {}, body: '{"ignored":1}' });
    expect(step.state).toBe('sent');
    expect(sent).toEqual([{ method: 'GET', path: '/items' }]);
  });

  it('holds every other method until confirmed, then sends it once with confirm: true', () => {
    for (const method of ['POST', 'PUT', 'PATCH', 'DELETE', 'HEAD', 'OPTIONS'] as const) {
      const { sent, send } = fakeSender();
      const t = createTryOut(send);
      expect(t.submit({ method, template: '/items/{id}', params: { id: '7' }, body: '{"a":1}' }).state).toBe('ask');
      expect(sent).toEqual([]);
      expect(t.waiting).toBe(true);
      expect(t.confirm()).toBeDefined();
      const withBody = method !== 'HEAD';
      expect(sent).toEqual([
        {
          method,
          path: '/items/7',
          ...(withBody ? { body: '{"a":1}', headers: { 'content-type': 'application/json' } } : {}),
          confirm: true,
        },
      ]);
      // The confirmation was spent on that request: confirming again sends nothing.
      expect(t.confirm()).toBeUndefined();
      expect(sent).toHaveLength(1);
    }
  });

  it('asks again on every new submit and sends nothing after a cancel', () => {
    const { sent, send } = fakeSender();
    const t = createTryOut(send);
    t.submit({ method: 'DELETE', template: '/items/1', params: {}, body: '' });
    t.cancel();
    expect(t.confirm()).toBeUndefined();
    t.submit({ method: 'DELETE', template: '/items/1', params: {}, body: '' });
    // A new submit drops the request held before it.
    t.submit({ method: 'POST', template: '/items', params: {}, body: '' });
    expect(sent).toEqual([]);
    t.confirm();
    expect(sent).toEqual([{ method: 'POST', path: '/items', confirm: true }]);
  });

  it('never prepares a request carrying confirm', () => {
    const p = prepareTry({ method: 'PUT', template: '/x', params: {}, body: '' });
    expect(p).toEqual({ kind: 'ask', request: { method: 'PUT', path: '/x' } });
  });

  it('sends nothing while a parameter is empty or the path leaves the server', () => {
    const { sent, send } = fakeSender();
    const t = createTryOut(send);
    expect(t.submit({ method: 'GET', template: '/items/{id}', params: {}, body: '' })).toEqual({
      state: 'invalid',
      reason: 'params',
    });
    expect(t.submit({ method: 'GET', template: '//example.com/x', params: {}, body: '' })).toEqual({
      state: 'invalid',
      reason: 'path',
    });
    expect(t.submit({ method: 'POST', template: '/x', params: {}, body: 'a'.repeat(64 * 1024 + 1) })).toEqual({
      state: 'invalid',
      reason: 'body',
    });
    expect(sent).toEqual([]);
  });
});

describe('[U2U-ONIZLEME] filling in a path', () => {
  it('fills each framework syntax and encodes the values', () => {
    expect(fillPath('/orders/{id}/refund', { id: '42' })).toBe('/orders/42/refund');
    expect(fillPath('/files/{p:path}', { p: 'a b/c' })).toBe('/files/a%20b/c');
    expect(fillPath('/users/<int:uid>', { uid: '5' })).toBe('/users/5');
    expect(fillPath('/files/<path:rest>', { rest: 'x/y' })).toBe('/files/x/y');
    expect(fillPath('/a/(?P<slug>[^/]+)/', { slug: 'q?' })).toBe('/a/q%3F/');
    expect(fillPath('/items/:id/tags/:tag', { id: '1', tag: 'a/b' })).toBe('/items/1/tags/a%2Fb');
    expect(fillPath('/static/*file', { file: 'css/site.css' })).toBe('/static/css/site.css');
    expect(fillPath('/blog/[slug]', { slug: 'hi' })).toBe('/blog/hi');
    expect(fillPath('/docs/[...all]', { all: 'a/b' })).toBe('/docs/a/b');
    expect(fillPath('/docs/[[...all]]', { all: 'c' })).toBe('/docs/c');
    expect(fillPath('items', {})).toBe('/items');
    expect(fillPath('/time?at=10:30', {})).toBe('/time?at=10:30');
  });

  it('gives nothing while a parameter has no value', () => {
    expect(fillPath('/orders/{id}', {})).toBeUndefined();
    expect(fillPath('/orders/{id}', { id: '' })).toBeUndefined();
  });

  it('names the parameters in order, each once', () => {
    expect(pathParamNames('/a/{x}/b/:y/{x}/[z]')).toEqual(['x', 'y', 'z']);
    expect(pathParamNames('/plain/path')).toEqual([]);
  });
});

describe('[U2U-ONIZLEME] the reload rule, the devices and the page lists', () => {
  it('reloads only when the frame did not load since shortly before the change', () => {
    // The change came at 10 000 ms; the window is 2 000 ms.
    expect(needsReload(10_000, undefined)).toBe(true);
    expect(needsReload(10_000, 7_999)).toBe(true);
    expect(needsReload(10_000, 8_000)).toBe(false);
    expect(needsReload(10_000, 11_500)).toBe(false);
  });

  it('takes only file items of a diff, changed ones first, at most the limit', () => {
    expect(changedFiles({ added: ['file:new.css', 'endpoint:x'], changed: ['file:index.html', 'page:/'] })).toEqual([
      'file:index.html',
      'file:new.css',
    ]);
    expect(changedFiles({ added: [], changed: ['file:a', 'file:b', 'file:c'] }, 2)).toEqual(['file:a', 'file:b']);
  });

  it('counts a change as the interface only when the map puts a file in the interface layer', async () => {
    const layers: Record<string, string> = { 'file:a.py': 'api', 'file:index.html': 'frontend' };
    const ask = (id: string) => Promise.resolve(layers[id]);
    expect(await touchesInterface(['file:a.py'], ask)).toBe(false);
    expect(await touchesInterface(['file:a.py', 'file:index.html'], ask)).toBe(true);
    expect(await touchesInterface(['file:gone.css'], () => Promise.reject(new Error('404')))).toBe(false);
  });

  it('sizes the device frames, turned and fitted to the pane', () => {
    expect(deviceSize('phone', false, 900)).toEqual({ width: 390, height: 844 });
    expect(deviceSize('phone', true, 900)).toEqual({ width: 844, height: 390 });
    expect(deviceSize('tablet', false, 900)).toEqual({ width: 820, height: 1180 });
    expect(deviceSize('desktop', false, 900)).toEqual({ width: 1280, height: 800 });
    expect(deviceSize('full', false, 900.6)).toEqual({ width: 900, height: 720 });
    expect(fitScale(640, 1280)).toBe(0.5);
    expect(fitScale(1400, 1280)).toBe(1);
  });

  it('lists the root first, then the pages to shoot and the map pages, once each', () => {
    expect(
      quickPages(
        [
          { path: '/about', from: 'map' },
          { path: '/shop', from: 'person' },
        ],
        ['/', '/about', '/blog', '//evil.example'],
      ),
    ).toEqual(['/', '/about', '/shop', '/blog']);
  });

  it('saves at most five pages besides the root, each a path', () => {
    expect(pagesToSave(['/', '/a', ' /b ', '/a', 'c', '//x', '/c', '/d', '/e', '/f'])).toEqual([
      '/a',
      '/b',
      '/c',
      '/d',
      '/e',
    ]);
  });

  it('indents a JSON body and leaves anything else as it came', () => {
    expect(formatBody('{"a":[1,2]}', 'application/json')).toBe('{\n  "a": [\n    1,\n    2\n  ]\n}');
    expect(formatBody(' [1]', undefined)).toBe('[\n  1\n]');
    expect(formatBody('{not json', 'application/json')).toBe('{not json');
    expect(formatBody('<p>hi</p>', 'text/html')).toBe('<p>hi</p>');
  });
});
