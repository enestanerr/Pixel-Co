// group: U2U-ONIZLEME
// The preview page's address (docs/17 §1): `#/p/<project>/onizleme`, kept across a reload, the
// project id encoded; written by hand from the section word in router.ts.
import { describe, expect, it } from 'vitest';
import { href, parseRoute } from '../router.ts';

describe('[U2U-ONIZLEME] the preview address', () => {
  it('reads and writes the preview tab of a project', () => {
    expect(parseRoute('#/p/proj-1/onizleme')).toEqual({ page: 'preview', projectId: 'proj-1' });
    expect(href({ page: 'preview', projectId: 'a b/c' })).toBe('#/p/a%20b%2Fc/onizleme');
    expect(parseRoute(href({ page: 'preview', projectId: 'a b/c' }))).toEqual({ page: 'preview', projectId: 'a b/c' });
  });

  it('ignores anything after it it does not know', () => {
    expect(parseRoute('#/p/proj-1/onizleme?oturum=x&mercek=api')).toEqual({ page: 'preview', projectId: 'proj-1' });
    expect(parseRoute('#/p/proj-1/onizleme/fazla')).toEqual({ page: 'projects' });
  });
});
