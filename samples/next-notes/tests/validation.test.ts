import { describe, expect, it } from 'vitest';
import { newNoteSchema } from '@/lib/validation';

describe('newNoteSchema', () => {
  it('başlığı ve gövdeyi kırpar, etiketleri boş liste yapar', () => {
    const note = newNoteSchema.parse({ title: '  Alışveriş  ', body: ' süt, ekmek ' });
    expect(note).toEqual({ title: 'Alışveriş', body: 'süt, ekmek', tags: [] });
  });

  it('boş başlığı reddeder', () => {
    expect(newNoteSchema.safeParse({ title: '   ', body: 'gövde' }).success).toBe(false);
  });

  it('en çok beş etiket kabul eder', () => {
    const tags = ['a', 'b', 'c', 'd', 'e', 'f'];
    expect(newNoteSchema.safeParse({ title: 'Başlık', body: 'gövde', tags }).success).toBe(false);
  });
});
