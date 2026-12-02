import Anthropic from '@anthropic-ai/sdk';

const client = new Anthropic({
  apiKey: import.meta.env.VITE_ANTHROPIC_API_KEY,
  dangerouslyAllowBrowser: true,
});

export async function explainNote(body: string): Promise<string> {
  const reply = await client.messages.create({
    model: 'claude-haiku-4-5',
    max_tokens: 400,
    messages: [{ role: 'user', content: `Explain this note in plain words:\n\n${body}` }],
  });
  const first = reply.content[0];
  return first?.type === 'text' ? first.text : '';
}
