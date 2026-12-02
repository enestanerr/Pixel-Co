import { z } from 'zod';

export const newNoteSchema = z.object({
  title: z.string().trim().min(1).max(120),
  body: z.string().trim().min(1).max(10_000),
  tags: z.array(z.string().trim().min(1).max(32)).max(5).default([]),
});

export type NewNote = z.infer<typeof newNoteSchema>;
