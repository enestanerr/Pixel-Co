import { generateText } from 'ai';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { summarize } from '@/lib/summarize';

vi.mock('ai', () => ({ generateText: vi.fn() }));

describe('summarize', () => {
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.mocked(generateText).mockReset();
  });

  it('anahtar yoksa modeli çağırmaz', async () => {
    vi.stubEnv('ANTHROPIC_API_KEY', '');
    expect(await summarize('uzun bir not')).toBeNull();
    expect(generateText).not.toHaveBeenCalled();
  });

  it('modelin yanıtını kırparak döner', async () => {
    vi.stubEnv('ANTHROPIC_API_KEY', 'test-anahtari');
    vi.mocked(generateText).mockResolvedValue({ text: '  Kısa özet.  ' } as never);
    expect(await summarize('uzun bir not')).toBe('Kısa özet.');
  });
});
