// What the page works out from findings and the scorecard before it draws them (docs/11, decision
// 0025): sentences from catalogs other agents fill (a key not there yet shows the rule id, never the
// key itself), the link that writes a task into an agent's prompt box, a category's sentence, the
// order of the bars, the counts behind a security area's sentence, which map items carry a risk, and
// the line of the history chart. No business rule beyond what the decision states; nothing here
// reads the page.
import {
  brand,
  type CategoryScore,
  type CriterionId,
  catalogs,
  type Finding,
  format,
  type Lang,
  type MessageParams,
  SCORE_CATEGORIES,
  type ScoreCategory,
  type Scorecard,
  type SecurityArea,
  type Voice,
} from '@seyir/core';

/**
 * A sentence of the findings or scorecard catalogs. Those catalogs are written by other parts of the
 * product and may not hold the key yet: then `fallback` (the rule or criterion id) is shown, never
 * the key itself.
 */
export function catalogText(lang: Lang, key: string, params: MessageParams | undefined, fallback: string): string {
  const catalog: Readonly<Record<string, string>> = catalogs[lang];
  if (!Object.hasOwn(catalog, key)) return fallback;
  const template = catalog[key];
  return template === undefined || template === '' ? fallback : format(template, { app: brand.name, ...params });
}

/** The only links a task may open: an editor's own address, never a web page or a script. */
const PROMPT_LINK = /^vscode:\/\/[A-Za-z0-9.-]{1,100}\/[A-Za-z0-9/_-]{0,100}\?[A-Za-z0-9_-]{1,40}=$/;

/**
 * The link that writes `text` into an agent's prompt box (decision 0025): the target's prefix and the
 * text, URI-encoded. Past the target's `maxLength`, or with a prefix that is not an editor link, there
 * is none and only copying is offered.
 */
export function promptLink(target: { prefix: string; maxLength: number }, text: string): string | undefined {
  if (!PROMPT_LINK.test(target.prefix)) return undefined;
  const link = `${target.prefix}${encodeURIComponent(text)}`;
  return link.length <= target.maxLength ? link : undefined;
}

export type CategorySentence = { kind: 'na' } | { kind: 'all' } | { kind: 'fail'; id: CriterionId };

/**
 * A category's sentence (decision 0025): the heaviest failed criterion's, the first of equals in the
 * order the category lists them; "every criterion checked passed" when none failed; not applicable
 * without a score.
 */
export function categorySentence(category: CategoryScore): CategorySentence {
  if (category.score === null) return { kind: 'na' };
  let worst: CategoryScore['criteria'][number] | undefined;
  for (const c of category.criteria) {
    if (c.state === 'fail' && (worst === undefined || c.weight > worst.weight)) worst = c;
  }
  return worst ? { kind: 'fail', id: worst.id } : { kind: 'all' };
}

/**
 * The bars in the order the page shows them: the catalog's order; the simple voice puts the two
 * weakest first (docs/11 §4), as the scorecard names them.
 */
export function categoryOrder(card: Scorecard, voice: Voice): CategoryScore[] {
  const byId = new Map(card.categories.map((c) => [c.id, c]));
  const ids: ScoreCategory[] =
    voice === 'simple'
      ? [...card.weakest, ...SCORE_CATEGORIES.filter((id) => !card.weakest.includes(id))]
      : [...SCORE_CATEGORIES];
  return ids.flatMap((id) => {
    const c = byId.get(id);
    return c ? [c] : [];
  });
}

/** What a security area's sentence counts: serious risks (critical and high), the other risks, safeguards. */
export function areaCounts(area: SecurityArea): { serious: number; other: number; safeguards: number } {
  let serious = 0;
  let other = 0;
  for (const r of area.risks) {
    if (r.severity === 'critical' || r.severity === 'high') serious += 1;
    else other += 1;
  }
  return { serious, other, safeguards: area.safeguards.length };
}

const FILE_ID = 'file:';

/**
 * The open risks of each map item, in the engine's order (most severe first): the items a finding
 * names, and the file of each of its evidence lines, so a file in a layer box carries the mark too.
 */
export function risksByItem(findings: readonly Finding[]): Map<string, Finding[]> {
  const out = new Map<string, Finding[]>();
  const add = (id: string, f: Finding) => {
    const list = out.get(id);
    if (!list) out.set(id, [f]);
    else if (list[list.length - 1] !== f) list.push(f);
  };
  for (const f of findings) {
    if (f.kind !== 'risk' || f.state !== 'open') continue;
    for (const id of f.nodes) add(id, f);
    for (const e of f.evidence) add(`${FILE_ID}${e.path}`, f);
  }
  return out;
}

export interface FindingLists {
  /** Open risks and gaps: the gap list (docs/11 §5). Safeguards are not gaps. */
  open: Finding[];
  /** Closed because their evidence went away. */
  resolved: Finding[];
  /** Closed by the person, with a reason. */
  dismissed: Finding[];
}

/** The health page's three lists, each in the engine's order. */
export function findingLists(findings: readonly Finding[]): FindingLists {
  const lists: FindingLists = { open: [], resolved: [], dismissed: [] };
  for (const f of findings) {
    if (f.kind === 'safeguard') continue;
    lists[f.state].push(f);
  }
  return lists;
}

/**
 * The history line of one category in a `width` × `height` box: one point per reading, oldest on
 * the left, 100 at the top. A reading without a score breaks the line; a point alone is a dot (a
 * zero-length segment drawn with a round cap).
 */
export function sparkPath(values: ReadonlyArray<number | null>, width: number, height: number): string {
  if (values.length === 0) return '';
  const step = values.length > 1 ? width / (values.length - 1) : 0;
  const y = (v: number) => Math.round((height - (Math.max(0, Math.min(100, v)) / 100) * height) * 10) / 10;
  const x = (i: number) => Math.round((values.length > 1 ? i * step : width / 2) * 10) / 10;
  const parts: string[] = [];
  let open = false;
  values.forEach((v, i) => {
    if (v === null) {
      open = false;
      return;
    }
    const next = values[i + 1];
    if (!open) {
      parts.push(`M${x(i)} ${y(v)}`);
      // A point with no neighbour on the right is drawn as a dot.
      if (next === null || next === undefined) parts.push(`L${x(i)} ${y(v)}`);
      open = true;
    } else {
      parts.push(`L${x(i)} ${y(v)}`);
    }
  });
  return parts.join(' ');
}
