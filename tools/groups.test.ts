// group: BRM-MIMARI
// The gate's group table and test labelling (docs/19 §2, §4).
import { describe, expect, it } from 'vitest';
import { cruisedModules } from './checks.ts';
import { gateGroups, isLiveGroup, openedGroups, PHASES, requiredGroups } from './groups.ts';
import { GROUP_ID, groupsOf, runnerOf } from './lib.ts';

describe('[BRM-MIMARI] gate group table', () => {
  it('A0 opens exactly the architecture and language groups', () => {
    expect(openedGroups('A0')).toEqual(['BRM-MIMARI', 'BRM-DIL']);
  });

  it('A1 keeps A0 groups and adds the event backbone groups', () => {
    expect(openedGroups('A1')).toEqual([
      'BRM-MIMARI',
      'BRM-DIL',
      'BRM-OLAY',
      'BRM-SIR',
      'BRM-KANCA',
      'BRM-OTEL',
      'BRM-KAYIT',
      'ENT-DEPO',
      'ENT-ALICI',
    ]);
  });

  it('a group named again in a later gate is opened once', () => {
    const all = openedGroups('A13');
    expect(new Set(all).size).toBe(all.length);
  });

  it('A13 requires every group ever opened', () => {
    expect(requiredGroups('A13')).toEqual(openedGroups('A13'));
    expect(requiredGroups('A13')).toContain('CNL-GEMINI');
  });

  it('every phase has an entry and only CNL groups are live', () => {
    expect(Object.keys(gateGroups)).toEqual([...PHASES]);
    expect(isLiveGroup('CNL-CC')).toBe(true);
    expect(isLiveGroup('ENT-API')).toBe(false);
  });

  it('the group label is read from the first lines only', () => {
    expect(groupsOf('// group: BRM-TAHMIN\nimport x')).toEqual(['BRM-TAHMIN']);
    expect(groupsOf('// group: GUV-SIR, ENT-API\n')).toEqual(['GUV-SIR', 'ENT-API']);
    expect(groupsOf(`${'\n'.repeat(10)}// group: BRM-X`)).toEqual([]);
    expect(groupsOf('// group: lowercase\n')).toEqual([]);
    expect(groupsOf('// group: U2U-IZLE, ERS-ERISIM\n')).toEqual(['U2U-IZLE', 'ERS-ERISIM']);
  });

  it('every group id in the gate table is a valid label', () => {
    expect(openedGroups('A13').filter((g) => !GROUP_ID.test(g))).toEqual([]);
    expect(openedGroups('A13').some((g) => g.startsWith('U2U-'))).toBe(true);
  });

  it('the runner follows the folder', () => {
    expect(runnerOf('apps/web/e2e/watch.spec.ts')).toBe('playwright');
    expect(runnerOf('tools/live/cc.test.ts')).toBe('live');
    expect(runnerOf('plugin/test/band.test.tsx')).toBe('live');
    expect(runnerOf('tools/mod/band.test.ts')).toBe('vitest');
    expect(runnerOf('packages/core/src/x.test.ts')).toBe('vitest');
  });
});

describe('[BRM-MIMARI] boundary step', () => {
  it('a dependency-cruiser run counts only when it reports cruised modules', () => {
    expect(cruisedModules('✔ no dependency violations found (35 modules, 46 dependencies cruised)')).toBe(35);
    expect(
      cruisedModules('x 4 dependency violations (4 errors, 0 warnings). 41 modules, 50 dependencies cruised.'),
    ).toBe(41);
    expect(cruisedModules('✔ no dependency violations found (0 modules, 0 dependencies cruised)')).toBe(0);
    expect(cruisedModules('')).toBe(0);
  });
});
