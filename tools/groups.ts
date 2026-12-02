// Phase → test group table (PLAN.md §4, docs/19 §4). A gate runs every group opened
// up to and including its phase; a group named in the gate must have at least one test.

export const PHASES = ['A0', 'A1', 'A2', 'A3', 'A4', 'A5', 'A6', 'A7', 'A8', 'A9', 'A10', 'A11', 'A12', 'A13'] as const;
export type Phase = (typeof PHASES)[number];

export function isPhase(value: string): value is Phase {
  return (PHASES as readonly string[]).includes(value);
}

/** Groups named in each phase's gate paragraph. A13 runs every group. */
export const gateGroups: Readonly<Record<Phase, readonly string[]>> = {
  A0: ['BRM-MIMARI', 'BRM-DIL'],
  A1: ['BRM-OLAY', 'BRM-SIR', 'BRM-KANCA', 'BRM-OTEL', 'BRM-KAYIT', 'ENT-DEPO', 'ENT-ALICI'],
  A2: [
    'BRM-OTURUM',
    'BRM-KULLANIM',
    'ENT-API',
    'ENT-AKIS',
    'ENT-KURULUM',
    'GUV-YEREL',
    'GUV-SIR',
    'TKR-OYNAT',
    'PRF-ALIM',
    'CNL-CC',
  ],
  A3: [
    'BRM-KOMUT',
    'BRM-ANLATICI',
    'BRM-DIL',
    'ALT-ANLATICI',
    'ENT-AKIS',
    'U2U-IZLE',
    'U2U-KURULUM',
    'U2U-DIL',
    'ERS-ARAYUZ',
    'GUV-XSS',
    'PRF-ARAYUZ',
  ],
  A4: ['BRM-PLAN', 'BRM-TAHMIN', 'BRM-TAKILMA', 'ALT-TAHMIN', 'ENT-AKIS', 'CNL-CC'],
  A5: ['BRM-TARAYICI', 'BRM-CIZGE', 'BRM-DEDEKTOR', 'ENT-DIZIN', 'GUV-YOL', 'GUV-SIR', 'PRF-TARAMA', 'ALT-HARITA'],
  A6: ['BRM-DEDEKTOR', 'BRM-KANCA', 'ENT-AKIS', 'ALT-HARITA', 'U2U-HARITA'],
  A7: ['BRM-GUVENLIK', 'BRM-KARNE', 'ALT-GUVENLIK', 'U2U-KARNE'],
  A8: ['BRM-MCP', 'ENT-MCP', 'GUV-ENJ', 'ENT-KURULUM', 'ENT-AKIS', 'BRM-PLAN', 'CNL-MCP'],
  A9: ['BRM-MOD', 'ENT-API', 'GUV-YEREL', 'CNL-MOD'],
  A10: ['ENT-ONIZLEME', 'GUV-ONIZLEME', 'U2U-ONIZLEME'],
  A11: ['BRM-KORUMA', 'ENT-ALICI', 'ENT-DEPO', 'BRM-KULLANIM', 'ALT-ANLATICI', 'GUV-SIR', 'CNL-CC'],
  A12: ['ENT-BAGDASTIRICI', 'BRM-KAYIT', 'BRM-MIMARI', 'CNL-CODEX', 'CNL-GEMINI'],
  A13: [],
};

/** Every group opened at or before the phase, in first-opened order. */
export function openedGroups(phase: Phase): string[] {
  const out: string[] = [];
  for (const p of PHASES) {
    for (const g of gateGroups[p]) if (!out.includes(g)) out.push(g);
    if (p === phase) break;
  }
  return out;
}

/** Groups the phase's own gate requires (A13 requires all of them). */
export function requiredGroups(phase: Phase): string[] {
  return phase === 'A13' ? openedGroups('A13') : [...gateGroups[phase]];
}

export function isLiveGroup(group: string): boolean {
  return group.startsWith('CNL-');
}
