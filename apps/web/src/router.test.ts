// group: U2U-HARITA
// The map's address (docs/17 §8): the lens, the item, "ajanı izle", the session's trail, each lens
// table's filter and sort and the finding shown are kept in the hash, so a reload and the back
// button return to the same view. Every expected address is written by hand from the parameter
// names in router.ts; a value the page cannot use is left out, never an error.
import { describe, expect, it } from 'vitest';
import { href, type MapRoute, parseRoute, withTable } from './router.ts';

const map = (query: string): MapRoute => {
  const route = parseRoute(`#/p/proj-1/harita${query}`);
  if (route.page !== 'map') throw new Error(`not a map address: ${query}`);
  return route;
};

/** Parameters of other tables, repeated many times in a hostile address. */
const OTHER_TABLES = 'suz-lib=a&sira-lib=-b&suz-env=c&sira-env=d&';

describe('[U2U-HARITA] the map address', () => {
  it('keeps the lens, the item, following, the trail and the filter and sort of each table', () => {
    const route: MapRoute = {
      page: 'map',
      projectId: 'proj-1',
      lens: 'api',
      item: 'endpoint:src/a.ts#GET /x',
      follow: true,
      trail: true,
      tables: { api: { q: 'users post', sort: { column: 'endpoint', dir: 'desc' } }, lib: { q: 'ç ş' } },
    };
    // URLSearchParams writes a space as "+", and "ç" and "ş" in UTF-8 percent form; the tables
    // follow in a fixed order (lib before api), so the same view always has the same address.
    const written = href(route);
    expect(written).toBe(
      '#/p/proj-1/harita?mercek=api&oge=endpoint%3Asrc%2Fa.ts%23GET+%2Fx&izle=1&iz=1' +
        '&suz-lib=%C3%A7+%C5%9F&suz-api=users+post&sira-api=-endpoint',
    );
    expect(parseRoute(written)).toEqual(route);
    // A sort from the start, nothing else.
    expect(
      href({ page: 'map', projectId: 'proj-1', tables: { data: { sort: { column: 'table', dir: 'asc' } } } }),
    ).toBe('#/p/proj-1/harita?sira-data=table');
    expect(map('?sira-data=table')).toEqual({
      page: 'map',
      projectId: 'proj-1',
      tables: { data: { sort: { column: 'table', dir: 'asc' } } },
    });
  });

  it('a plain map shows no parameters; the default lens and empty values are left out', () => {
    expect(href({ page: 'map', projectId: 'proj-1' })).toBe('#/p/proj-1/harita');
    expect(href({ page: 'map', projectId: 'proj-1', lens: 'architecture', tables: { api: { q: '' } } })).toBe(
      '#/p/proj-1/harita',
    );
    expect(map('')).toEqual({ page: 'map', projectId: 'proj-1' });
  });

  it('a value the page cannot use is ignored, and the rest of the address still counts', () => {
    // "izle" and "iz" are on only with 1; a sort must be a column id (lower-case letters, at most
    // 32, "-" first for the reverse); a table the page does not have is not read; an unknown lens
    // is the architecture.
    expect(
      map(
        '?mercek=nope&izle=yes&iz=true&sira-api=Endpoint&sira-lib=--name&sira-env=na me&sira-data=' +
          `${'a'.repeat(33)}&suz-nope=x&sira-nope=name&suz-suite=vitest&sira-suite=dir`,
      ),
    ).toEqual({
      page: 'map',
      projectId: 'proj-1',
      tables: { suite: { q: 'vitest', sort: { column: 'dir', dir: 'asc' } } },
    });
    // Broken percent forms do not throw.
    expect(map('?suz-api=%E0%A4%A&oge=%')).toMatchObject({ page: 'map', projectId: 'proj-1', item: '%' });
  });

  it('a filter is cut at the 200 characters the box takes and loses the characters that reorder text', () => {
    const long = map(`?suz-api=${'x'.repeat(5000)}`);
    expect(long.tables?.api?.q).toBe('x'.repeat(200));
    // U+202E (right-to-left override) and U+0007 (bell) are dropped: "ab" is left.
    expect(map('?suz-api=a%E2%80%AEb%07').tables?.api?.q).toBe('ab');
  });

  it('a table view that ends empty leaves the address', () => {
    const route = map('?suz-api=users&sira-api=endpoint');
    const cleared = withTable(route, 'api', () => ({}));
    expect(cleared.tables).toBeUndefined();
    expect(href(cleared)).toBe('#/p/proj-1/harita');
    const sorted = withTable(cleared, 'model', (v) => ({ ...v, sort: { column: 'call', dir: 'desc' } }));
    expect(href(sorted)).toBe('#/p/proj-1/harita?sira-model=-call');
    // The other tables keep their views.
    const both = withTable(route, 'lib', () => ({ q: 'react' }));
    expect(href(both)).toBe('#/p/proj-1/harita?suz-lib=react&suz-api=users&sira-api=endpoint');
  });

  it('keeps the finding shown over the map; an id the engine would not write is left out', () => {
    const route: MapRoute = { page: 'map', projectId: 'proj-1', lens: 'security', finding: 'G-01:0123456789abcdef' };
    // URLSearchParams writes ":" as %3A; the finding goes last, after the tables.
    expect(href(route)).toBe('#/p/proj-1/harita?mercek=security&bulgu=G-01%3A0123456789abcdef');
    expect(parseRoute(href(route))).toEqual(route);
    expect(
      href({ page: 'map', projectId: 'proj-1', item: 'file:a.ts', tables: { api: { q: 'x' } }, finding: 'G-10:abc' }),
    ).toBe('#/p/proj-1/harita?oge=file%3Aa.ts&suz-api=x&bulgu=G-10%3Aabc');
    expect(map('?bulgu=KR-T3%3Aproject')).toEqual({ page: 'map', projectId: 'proj-1', finding: 'KR-T3:project' });
    // A rule with one digit, lower-case letters, no key, a space, a key of 121 characters, an
    // unknown rule family, markup.
    for (const bad of [
      'G-1:x',
      'g-01:x',
      'G-01:',
      'G-01:a b',
      `G-01:${'a'.repeat(121)}`,
      'X-01:x',
      'KR-t3:x',
      '<b>:x',
    ]) {
      expect(map(`?bulgu=${encodeURIComponent(bad)}`).finding).toBeUndefined();
    }
  });

  it('keeps the layer box a floor of the building opens; a word that is not a layer is left out', () => {
    const route: MapRoute = { page: 'map', projectId: 'proj-1', layer: 'test' };
    expect(href(route)).toBe('#/p/proj-1/harita?katman=test');
    expect(parseRoute(href(route))).toEqual(route);
    for (const bad of ['Test', 'tests', '', 'test ', '<b>']) {
      expect(map(`?katman=${encodeURIComponent(bad)}`).layer).toBeUndefined();
    }
  });

  it('a long hostile address is parsed in linear time', () => {
    const started = performance.now();
    // A megabyte sort value fails the bounded column pattern at its 33rd letter; the first value of
    // a repeated parameter counts.
    const route = map(`?${OTHER_TABLES.repeat(2000)}sira-api=${'a'.repeat(1_000_000)}`);
    expect(route.tables?.api).toBeUndefined();
    expect(route.tables?.lib).toEqual({ q: 'a', sort: { column: 'b', dir: 'desc' } });
    expect(route.tables?.env).toEqual({ q: 'c', sort: { column: 'd', dir: 'asc' } });
    expect(performance.now() - started).toBeLessThan(1500);
  });
});
