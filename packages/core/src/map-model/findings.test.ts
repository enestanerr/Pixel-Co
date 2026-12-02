// group: BRM-GUVENLIK
// A finding's id (decision 0025): the rule and a 64-bit FNV-1a digest of where it was seen, without
// the line, so a line added above keeps the id. The digest's values are the published FNV-1a test
// vectors; the rest follows from the rule as written.
import { describe, expect, it } from 'vitest';
import { Finding } from '../api/findings.ts';
import { digest64, FindingCore, findingId } from './model.ts';

describe('[BRM-GUVENLIK] digest64', () => {
  it('gives the FNV-1a 64-bit test vectors', () => {
    expect(digest64('')).toBe('cbf29ce484222325');
    expect(digest64('a')).toBe('af63dc4c8601ec8c');
    expect(digest64('foobar')).toBe('85944171f73967e8');
  });

  it('reads the text as UTF-8 bytes', () => {
    // "ı" is two bytes (C4 B1); spelled out as two one-byte characters it must not collide.
    expect(digest64('ı')).not.toBe(digest64('Ä±'));
    expect(digest64('ı')).toMatch(/^[0-9a-f]{16}$/);
  });
});

describe('[BRM-GUVENLIK] findingId', () => {
  const at = { path: 'app/config.py', excerpt: 'API_KEY = "«gizli»"' };

  it('is the rule and a digest of path, squeezed excerpt and occurrence', () => {
    expect(findingId('G-01', at)).toBe(`G-01:${digest64('app/config.py\nAPI_KEY = "«gizli»"\n0')}`);
    // Spaces around and inside the excerpt do not change it; the line is not part of it at all.
    expect(findingId('G-01', { path: at.path, excerpt: '  API_KEY   =  "«gizli»"  ' })).toBe(findingId('G-01', at));
  });

  it('tells apart the rule, the file and the second of two same lines', () => {
    const first = findingId('G-01', at);
    expect(findingId('G-13', at)).not.toBe(first);
    expect(findingId('G-01', { ...at, path: 'app/settings.py' })).not.toBe(first);
    expect(findingId('G-01', at, 1)).not.toBe(first);
  });

  it('keeps a key about the whole project as it is', () => {
    expect(findingId('KR-T3', 'project')).toBe('KR-T3:project');
  });
});

describe('[BRM-GUVENLIK] FindingCore', () => {
  const base = {
    id: 'G-04:0123456789abcdef',
    rule: 'G-04',
    kind: 'risk',
    severity: 'high',
    confidence: 'likely',
    title: 'finding.G-04.risk.title',
    why: 'finding.G-04.risk.why',
    evidence: [{ path: 'app/routes.py', line: 12, excerpt: '@router.post("/orders")' }],
    nodes: ['endpoint:app/routes.py#POST /orders'],
  };

  it('takes a finding with evidence, a gap without', () => {
    expect(FindingCore.safeParse(base).success).toBe(true);
    const gap = { ...base, id: 'KR-B4:project', rule: 'KR-B4', kind: 'gap', severity: 'low', evidence: [], nodes: [] };
    expect(FindingCore.safeParse(gap).success).toBe(true);
  });

  it('refuses a risk or a safeguard without evidence; only a gap may have none (İ-12)', () => {
    expect(FindingCore.safeParse({ ...base, evidence: [] }).success).toBe(false);
    expect(FindingCore.safeParse({ ...base, kind: 'safeguard', severity: 'info', evidence: [] }).success).toBe(false);
    const missing: Record<string, unknown> = { ...base };
    delete missing.evidence;
    expect(FindingCore.safeParse(missing).success).toBe(false);
    // The kept finding extends the core and keeps the rule.
    const kept = { ...base, evidence: [], state: 'open', firstSeen: 1, lastSeen: 1 };
    expect(Finding.safeParse(kept).success).toBe(false);
    expect(Finding.safeParse({ ...kept, evidence: base.evidence }).success).toBe(true);
  });

  it('refuses a rule that is neither a check nor a criterion, and too many params', () => {
    expect(FindingCore.safeParse({ ...base, rule: 'D-19' }).success).toBe(false);
    const params = Object.fromEntries(Array.from({ length: 9 }, (_, i) => [`p${i}`, i]));
    expect(FindingCore.safeParse({ ...base, params }).success).toBe(false);
  });
});
