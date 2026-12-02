// group: BRM-MIMARI
import { describe, expect, it } from 'vitest';
import { gateEnv, METRICS_ENV, metricLines } from './metrics.ts';

describe('[BRM-MIMARI] gate measurements', () => {
  it('drops shortened measurement settings and points tests at the metrics file', () => {
    const env = gateEnv({ PATH: '/bin', PRF_ALIM_SECONDS: '10', ALT_RUNS: '1', PRFX: 'kept' }, '/tmp/m.jsonl');
    expect(env).toEqual({ PATH: '/bin', PRFX: 'kept', [METRICS_ENV]: '/tmp/m.jsonl' });
  });

  it('prints one line per measurement and marks lines it cannot read', () => {
    const text = `${JSON.stringify({ group: 'PRF-ALIM', rate: 200, seconds: 60 })}\n\nnot json\n`;
    expect(metricLines(text)).toEqual(['- PRF-ALIM: rate 200, seconds 60', '- (okunamayan ölçüm satırı)']);
    expect(metricLines('')).toEqual([]);
  });
});
