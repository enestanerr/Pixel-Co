// Measurements the gate collects from its test run and prints in the report's thresholds section.

/** Where measuring tests (PRF, ALT) leave one JSON line each for the report's thresholds section. */
export const METRICS_ENV = 'GATE_METRICS_FILE';

/**
 * The gate runs every measurement at its full length: a shortened run left in the shell
 * (`PRF_ALIM_SECONDS=10`) would otherwise pass for the real one (decision 0012).
 */
export function gateEnv(env: NodeJS.ProcessEnv, metrics: string): NodeJS.ProcessEnv {
  const out: NodeJS.ProcessEnv = {};
  for (const [k, v] of Object.entries(env)) if (!/^(PRF|ALT)_/.test(k)) out[k] = v;
  out[METRICS_ENV] = metrics;
  return out;
}

/** One line per measurement: `- PRF-ALIM: rate 200, seconds 60, …`. */
export function metricLines(text: string): string[] {
  const lines: string[] = [];
  for (const raw of text.split('\n')) {
    if (raw.trim() === '') continue;
    try {
      const { group, ...values } = JSON.parse(raw) as Record<string, unknown>;
      lines.push(
        `- ${String(group)}: ${Object.entries(values)
          .map(([k, v]) => `${k} ${String(v)}`)
          .join(', ')}`,
      );
    } catch {
      lines.push('- (okunamayan ölçüm satırı)');
    }
  }
  return lines;
}
