// group: U2U-KARNE
// What the health page and the security lens work out before they draw (docs/11 §4–§5, decision
// 0025): a missing catalog key shows the rule id, the prompt-box link is the prefix and the encoded
// text and is offered only while it fits, a category's sentence is its heaviest failed criterion's,
// the simple voice puts the two weakest bars first, which items carry a risk mark, and the health
// page's address. Every expected value is worked out by hand from the decision and the inputs here.
import type { CategoryScore, Finding, Scorecard, SecurityArea } from '@seyir/core';
import { describe, expect, it } from 'vitest';
import {
  areaCounts,
  catalogText,
  categoryOrder,
  categorySentence,
  findingLists,
  promptLink,
  risksByItem,
  sparkPath,
} from './findings-model.ts';
import { href, parseRoute } from './router.ts';

const finding = (over: Partial<Finding> & Pick<Finding, 'id' | 'rule' | 'kind' | 'severity'>): Finding => ({
  confidence: 'likely',
  title: `finding.${over.rule}.${over.kind}.title`,
  why: `finding.${over.rule}.${over.kind}.why`,
  evidence: [],
  nodes: [],
  state: 'open',
  firstSeen: 1,
  lastSeen: 1,
  ...over,
});

const PREFIX = 'vscode://anthropic.claude-code/open?prompt=';

describe('[U2U-KARNE] catalog sentences of other catalogs', () => {
  it('a key the catalog does not hold shows the fallback, never the key', () => {
    expect(catalogText('tr', 'finding.G-99.risk.title', undefined, 'G-99')).toBe('G-99');
    expect(catalogText('en', 'score.KR-Z9.fail', { count: 2 }, 'KR-Z9')).toBe('KR-Z9');
    // A key that is there is filled: the interface's own label, with its placeholder.
    expect(catalogText('tr', 'ui.map.files', { count: 3 }, 'x')).toBe('3 dosya');
    expect(catalogText('en', 'ui.map.files', { count: 3 }, 'x')).toBe('3 files');
  });
});

describe('[U2U-KARNE] the prompt-box link', () => {
  it('is the prefix and the URI-encoded text, while it fits the target', () => {
    const text = 'Görev: `tool.py` & "x"\n- tool.py:2';
    expect(promptLink({ prefix: PREFIX, maxLength: 8000 }, text)).toBe(
      `${PREFIX}G%C3%B6rev%3A%20%60tool.py%60%20%26%20%22x%22%0A-%20tool.py%3A2`,
    );
    // The prefix is 43 characters; "a" encodes to itself: 43 + 10 fits 53, not 52.
    expect(PREFIX.length).toBe(43);
    expect(promptLink({ prefix: PREFIX, maxLength: 53 }, 'a'.repeat(10))).toBe(`${PREFIX}${'a'.repeat(10)}`);
    expect(promptLink({ prefix: PREFIX, maxLength: 52 }, 'a'.repeat(10))).toBeUndefined();
    // "ş" is two bytes in UTF-8, six characters encoded: 43 + 6 = 49.
    expect(promptLink({ prefix: PREFIX, maxLength: 49 }, 'ş')).toBe(`${PREFIX}%C5%9F`);
    expect(promptLink({ prefix: PREFIX, maxLength: 48 }, 'ş')).toBeUndefined();
  });

  it('is never a web page or a script, whatever prefix comes', () => {
    for (const prefix of [
      'javascript:alert(1)//?prompt=',
      'https://example.invalid/open?prompt=',
      'vscode://x/open?prompt=&next=',
      'VSCODE://anthropic.claude-code/open?prompt=',
      ' vscode://anthropic.claude-code/open?prompt=',
    ]) {
      expect(promptLink({ prefix, maxLength: 8000 }, 'x')).toBeUndefined();
    }
  });
});

const criterion = (id: CategoryScore['criteria'][number]['id'], weight: number, state: 'pass' | 'fail' | 'na') => ({
  id,
  weight,
  state,
  evidence: [],
});

describe('[U2U-KARNE] a category and its sentence', () => {
  it('names the heaviest failed criterion, the first of equals; all passed is "every criterion checked passed"', () => {
    // Test: T1 (2) passes, T2 (3) and T3 (3) fail, T4 is not applicable: T2 and T3 weigh the same,
    // T2 comes first.
    const test: CategoryScore = {
      id: 'T',
      score: 22,
      criteria: [
        criterion('KR-T1', 2, 'pass'),
        criterion('KR-T2', 3, 'fail'),
        criterion('KR-T3', 3, 'fail'),
        criterion('KR-T4', 2, 'na'),
        criterion('KR-T5', 1, 'fail'),
      ],
    };
    expect(categorySentence(test)).toEqual({ kind: 'fail', id: 'KR-T2' });
    // The lighter one first in the list loses to a heavier one later.
    expect(
      categorySentence({
        id: 'C',
        score: 50,
        criteria: [criterion('KR-C5', 1, 'fail'), criterion('KR-C1', 3, 'pass'), criterion('KR-C2', 2, 'fail')],
      }),
    ).toEqual({ kind: 'fail', id: 'KR-C2' });
    expect(
      categorySentence({ id: 'S', score: 100, criteria: [criterion('KR-S1', 3, 'pass'), criterion('KR-S2', 2, 'na')] }),
    ).toEqual({ kind: 'all' });
    expect(categorySentence({ id: 'D', score: null, criteria: [criterion('KR-D1', 2, 'na')] })).toEqual({
      kind: 'na',
    });
  });

  it('the simple voice puts the two weakest first; the expert voice keeps the order', () => {
    const categories = (['C', 'T', 'G', 'B', 'Y', 'S', 'I', 'D'] as const).map((id) => ({
      id,
      score: id === 'D' ? null : 50,
      criteria: [],
    }));
    const card: Scorecard = { projectId: 'p', at: 1, categories, weakest: ['S', 'T'], history: [] };
    expect(categoryOrder(card, 'simple').map((c) => c.id)).toEqual(['S', 'T', 'C', 'G', 'B', 'Y', 'I', 'D']);
    expect(categoryOrder(card, 'expert').map((c) => c.id)).toEqual(['C', 'T', 'G', 'B', 'Y', 'S', 'I', 'D']);
  });
});

describe('[U2U-KARNE] security areas and risk marks', () => {
  it('an area counts critical and high as serious, the rest of its risks apart, and its safeguards', () => {
    const area: SecurityArea = {
      id: 'secrets',
      risks: [
        finding({ id: 'G-01:a', rule: 'G-01', kind: 'risk', severity: 'critical' }),
        finding({ id: 'G-13:b', rule: 'G-13', kind: 'risk', severity: 'high' }),
        finding({ id: 'G-03:c', rule: 'G-03', kind: 'risk', severity: 'low' }),
      ],
      safeguards: [finding({ id: 'G-02:d', rule: 'G-02', kind: 'safeguard', severity: 'info' })],
      notChecked: [],
    };
    expect(areaCounts(area)).toEqual({ serious: 2, other: 1, safeguards: 1 });
  });

  it('marks the items an open risk names and the files of its evidence, most severe first, once each', () => {
    const critical = finding({
      id: 'G-01:a',
      rule: 'G-01',
      kind: 'risk',
      severity: 'critical',
      nodes: ['file:app/config.py'],
      evidence: [
        { path: 'app/config.py', line: 2, excerpt: 'KEY = «gizli»' },
        { path: 'app/other.py', line: 9, excerpt: 'x' },
      ],
    });
    const high = finding({
      id: 'G-04:b',
      rule: 'G-04',
      kind: 'risk',
      severity: 'high',
      nodes: ['endpoint:app/api.py#POST /x'],
      evidence: [{ path: 'app/config.py', line: 7, excerpt: 'y' }],
    });
    const safeguard = finding({
      id: 'G-12:c',
      rule: 'G-12',
      kind: 'safeguard',
      severity: 'info',
      nodes: ['file:app/config.py'],
    });
    const dismissed = finding({ id: 'G-10:d', rule: 'G-10', kind: 'risk', severity: 'high', state: 'dismissed' });
    const marks = risksByItem([critical, high, safeguard, { ...dismissed, nodes: ['file:app/config.py'] }]);
    expect(marks.get('file:app/config.py')?.map((f) => f.id)).toEqual(['G-01:a', 'G-04:b']);
    expect(marks.get('file:app/other.py')?.map((f) => f.id)).toEqual(['G-01:a']);
    expect(marks.get('endpoint:app/api.py#POST /x')?.map((f) => f.id)).toEqual(['G-04:b']);
    expect(marks.size).toBe(3);
  });

  it('the gap list holds open risks and gaps; closed and dismissed ones stand apart; safeguards are not gaps', () => {
    const lists = findingLists([
      finding({ id: 'G-01:a', rule: 'G-01', kind: 'risk', severity: 'critical' }),
      finding({ id: 'G-12:b', rule: 'G-12', kind: 'safeguard', severity: 'info' }),
      finding({ id: 'KR-T2:project', rule: 'KR-T2', kind: 'gap', severity: 'medium' }),
      finding({ id: 'G-10:c', rule: 'G-10', kind: 'risk', severity: 'high', state: 'dismissed' }),
      finding({ id: 'KR-B4:project', rule: 'KR-B4', kind: 'gap', severity: 'low', state: 'resolved' }),
      finding({ id: 'G-02:d', rule: 'G-02', kind: 'safeguard', severity: 'info', state: 'resolved' }),
    ]);
    expect(lists.open.map((f) => f.id)).toEqual(['G-01:a', 'KR-T2:project']);
    expect(lists.resolved.map((f) => f.id)).toEqual(['KR-B4:project']);
    expect(lists.dismissed.map((f) => f.id)).toEqual(['G-10:c']);
  });
});

describe('[U2U-KARNE] the health page address', () => {
  it('keeps its tab; the open gaps are the page without one', () => {
    expect(href({ page: 'health', projectId: 'proj 1' })).toBe('#/p/proj%201/saglik');
    expect(href({ page: 'health', projectId: 'p', tab: 'resolved' })).toBe('#/p/p/saglik?sekme=kapanan');
    expect(href({ page: 'health', projectId: 'p', tab: 'dismissed' })).toBe('#/p/p/saglik?sekme=kapatilan');
    expect(parseRoute('#/p/p/saglik?sekme=kapatilan')).toEqual({ page: 'health', projectId: 'p', tab: 'dismissed' });
    expect(parseRoute('#/p/proj%201/saglik')).toEqual({ page: 'health', projectId: 'proj 1' });
    // A word the page does not know is the open gaps, and so are the tabs' own ids.
    for (const word of ['open', 'dismissed', 'KAPANAN', '']) {
      expect(parseRoute(`#/p/p/saglik?sekme=${word}`)).toEqual({ page: 'health', projectId: 'p' });
    }
  });
});

describe('[U2U-KARNE] the history line', () => {
  it('one point per reading, 100 at the top; a missing score breaks the line; a lone point is a dot', () => {
    // Four readings 120 wide: x at 0, 40, 80, 120; 32 high: 0 → 32, 50 → 16, 100 → 0.
    expect(sparkPath([0, 50, null, 100], 120, 32)).toBe('M0 32 L40 16 M120 0 L120 0');
    expect(sparkPath([25], 120, 32)).toBe('M60 24 L60 24');
    expect(sparkPath([null, null], 120, 32)).toBe('');
    expect(sparkPath([], 120, 32)).toBe('');
  });
});
