// group: BRM-PLAN
// The package's own PLAN.md and ILERLEME.md as parser input (docs/09 §10). The frozen copies
// under fixtures/plans/own/ carry exact expectations, counted from the files by hand and with
// grep (works per phase, statuses in the ILERLEME tables); the live files only carry the rules
// that hold however far the plan has come.
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { mergePlan, parsePlanFile } from '@seyir/core';
import { describe, expect, it } from 'vitest';

const read = (rel: string) => readFileSync(fileURLToPath(new URL(rel, import.meta.url)), 'utf8');
const PHASES = Array.from({ length: 14 }, (_, i) => `A${i}`);

describe('[BRM-PLAN] the package plan (frozen copy)', () => {
  const plan = parsePlanFile(read('../../../fixtures/plans/own/PLAN.md'));
  const progress = parsePlanFile(read('../../../fixtures/plans/own/ILERLEME.md'));

  it('fourteen phases, each with its works under it; 126 works in all', () => {
    expect(plan.filter((s) => !s.parentId).map((s) => s.id)).toEqual(PHASES);
    // grep -c '^- \*\*A<n>\.' per phase
    const works = [8, 10, 11, 9, 8, 12, 11, 8, 11, 11, 6, 7, 7, 7];
    expect(PHASES.map((p) => plan.filter((s) => s.parentId === p).length)).toEqual(works);
    expect(plan).toHaveLength(14 + 126);
    // the plan carries no statuses; those are in ILERLEME.md
    expect(plan.every((s) => s.status === undefined)).toBe(true);
  });

  it('phase and work titles, as a person would name them', () => {
    const title = (id: string) => plan.find((s) => s.id === id)?.title;
    expect(title('A3')).toBe('Atölye');
    expect(title('A5')).toBe('Harita I: envanter ve çizge');
    expect(plan.filter((s) => s.parentId === 'A3').map((s) => [s.id, s.title])).toEqual([
      ['A3.1', 'Komut sınıflandırıcı'],
      ['A3.2', 'Anlatıcı'],
      ['A3.3', 'Oturum özeti (docs/07 §6)'],
      ['A3.4', 'Arayüz kabuğu'],
      ['A3.5', 'Atölye'],
      ['A3.6', 'Projeler, Geçmiş (oturum listesi ve özet) ve Bağlantı sayfaları; sihirbazın arayüzü'],
      ['A3.7', 'Uyarılar U-01, U-02, U-03, U-08, U-09, U-10, U-11 ve tarayıcı bildirimleri (docs/09 §8)'],
      ['A3.8', 'İlk açılış akışı ve gösteri kipi (docs/17 §6)'],
      ['A3.9', 'Uçtan uca testler, erişilebilirlik taraması, arayüz performansı'],
    ]);
    // the mermaid drawing in §1 is inside a code fence and gives no steps
    expect(plan.some((s) => s.title.includes('-->'))).toBe(false);
  });

  it('statuses come from ILERLEME.md: §1 for phases, §2 for the active phase works', () => {
    const merged = mergePlan(plan, progress);
    const status = (id: string) => merged.steps.find((s) => s.id === id)?.status;
    // §1: Geçti, Koşullu geçti, Koşullu geçti, Kapıda, then Başlamadı
    expect(PHASES.map(status)).toEqual(['done', 'done', 'done', 'active', ...Array(10).fill('pending')]);
    // works of a finished phase have no row of their own and take its status
    expect([status('A0.1'), status('A1.10'), status('A2.11')]).toEqual(['done', 'done', 'done']);
    // §2: A3.1 … A3.9 Bitti
    expect(merged.steps.filter((s) => s.parentId === 'A3').every((s) => s.status === 'done')).toBe(true);
    expect([status('A4.1'), status('A13.7')]).toEqual(['pending', 'pending']);
    // DK rows of ILERLEME §1 are not in the plan and are left out
    expect(merged.steps.some((s) => s.id.startsWith('DK'))).toBe(false);
    expect(merged.unreadable).toEqual([]);
  });

  it('ILERLEME.md alone: its status tables are steps, its other tables are not', () => {
    const status = (id: string) => progress.find((s) => s.id === id)?.status;
    expect([status('A3'), status('A3.9'), status('DK2'), status('A13')]).toEqual([
      'active',
      'done',
      'pending',
      'pending',
    ]);
    const titles = progress.map((s) => s.title);
    // §5 has a "Sonuç" column, §4 none: neither is a plan
    expect(titles).not.toContain('Paket sürümleri (npm)');
    expect(titles.some((t) => t.includes('pnpm 12.21.0'))).toBe(false);
  });
});

describe('[BRM-PLAN] the package plan (live files)', () => {
  const plan = parsePlanFile(read('../../../PLAN.md'));
  const progress = parsePlanFile(read('../../../ILERLEME.md'));

  it('every phase is found and every status in ILERLEME.md is understood', () => {
    expect(plan.filter((s) => !s.parentId).map((s) => s.id)).toEqual(PHASES);
    const merged = mergePlan(plan, progress);
    expect(merged.unreadable).toEqual([]);
    for (const p of PHASES) expect(progress.some((s) => s.id === p && s.status !== undefined)).toBe(true);
  });
});
