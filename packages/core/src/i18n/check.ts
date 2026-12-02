// Catalog checks for BRM-DIL: both languages complete, same placeholders,
// no empty text, length limits, no literal product name.
import { brand } from '../brand.ts';
import { placeholders } from './index.ts';

export type CatalogProblem = 'missing' | 'extra' | 'placeholders' | 'empty' | 'whitespace' | 'too-long' | 'forbidden';

export interface CatalogIssue {
  key: string;
  lang: string;
  problem: CatalogProblem;
  detail?: string;
}

export interface LengthRule {
  /** Applies to keys starting with this prefix. */
  prefix: string;
  /** Maximum characters of the template with placeholders removed. */
  max: number;
}

export interface ForbiddenRule {
  /** Applies to keys starting with this prefix; empty string means every key. */
  prefix: string;
  pattern: RegExp;
  reason: string;
}

export interface CatalogRules {
  lengths: readonly LengthRule[];
  forbidden: readonly ForbiddenRule[];
}

/** Rules the product catalogs follow (docs/08 §8, docs/04 §8). */
export const defaultCatalogRules: CatalogRules = {
  lengths: [
    { prefix: 'narrator.', max: 60 },
    { prefix: 'glossary.', max: 160 },
    { prefix: 'ui.', max: 220 },
    { prefix: 'finding.', max: 260 },
    { prefix: 'score.', max: 260 },
    { prefix: 'task.', max: 400 },
    { prefix: 'band.', max: 120 },
    { prefix: 'mod.', max: 120 },
  ],
  forbidden: [{ prefix: '', pattern: new RegExp(brand.name, 'i'), reason: 'use {app}' }],
};

function visibleLength(template: string): number {
  return template.replace(/\{[a-zA-Z][a-zA-Z0-9_]*\}/g, '').length;
}

function sameList(a: readonly string[], b: readonly string[]): boolean {
  return a.length === b.length && a.every((v, i) => v === b[i]);
}

/**
 * Compares every catalog against the first one (the reference language).
 * Returns an empty list when the catalogs are consistent.
 */
export function checkCatalogs(
  catalogs: Readonly<Record<string, Readonly<Record<string, string>>>>,
  rules: CatalogRules = defaultCatalogRules,
): CatalogIssue[] {
  const issues: CatalogIssue[] = [];
  const langs = Object.keys(catalogs);
  const refLang = langs[0];
  if (refLang === undefined) return issues;
  const ref = catalogs[refLang] ?? {};
  const refKeys = Object.keys(ref).sort();

  for (const lang of langs) {
    const cat = catalogs[lang] ?? {};
    for (const key of refKeys) {
      if (!(key in cat)) issues.push({ key, lang, problem: 'missing' });
    }
    for (const key of Object.keys(cat).sort()) {
      if (!(key in ref)) {
        issues.push({ key, lang, problem: 'extra' });
        continue;
      }
      const text = cat[key] ?? '';
      if (text.length === 0) {
        issues.push({ key, lang, problem: 'empty' });
        continue;
      }
      if (text !== text.trim()) issues.push({ key, lang, problem: 'whitespace' });
      if (!sameList(placeholders(text), placeholders(ref[key] ?? ''))) {
        issues.push({
          key,
          lang,
          problem: 'placeholders',
          detail: `${placeholders(text).join(',')} vs ${placeholders(ref[key] ?? '').join(',')}`,
        });
      }
      for (const rule of rules.lengths) {
        if (key.startsWith(rule.prefix) && visibleLength(text) > rule.max) {
          issues.push({ key, lang, problem: 'too-long', detail: `${visibleLength(text)} > ${rule.max}` });
        }
      }
      for (const rule of rules.forbidden) {
        if (key.startsWith(rule.prefix) && rule.pattern.test(text)) {
          issues.push({ key, lang, problem: 'forbidden', detail: rule.reason });
        }
      }
    }
  }
  return issues;
}
