import { anthropic } from '@ai-sdk/anthropic';
import { generateText } from 'ai';

/** Notun tek cümlelik özeti. Anahtar tanımlı değilse özet çıkarılmaz, not yine kaydedilir. */
export async function summarize(body: string): Promise<string | null> {
  if (!process.env.ANTHROPIC_API_KEY) return null;

  const { text } = await generateText({
    model: anthropic('claude-opus-5-5'),
    system: 'Verilen notu, notun kendi dilinde, tek cümleyle özetle. Yalnızca özeti yaz.',
    prompt: body,
  });

  return text.trim();
}
