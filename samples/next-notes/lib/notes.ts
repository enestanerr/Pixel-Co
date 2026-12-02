import type { Note } from '@prisma/client';
import { db } from './db';
import type { NewNote } from './validation';

export function listNotes(authorId: string): Promise<Note[]> {
  return db.note.findMany({ where: { authorId }, orderBy: { updatedAt: 'desc' } });
}

export function getNote(authorId: string, id: string): Promise<Note | null> {
  return db.note.findFirst({ where: { id, authorId } });
}

export function createNote(authorId: string, input: NewNote, summary: string | null): Promise<Note> {
  return db.note.create({
    data: {
      title: input.title,
      body: input.body,
      summary,
      authorId,
      tags: {
        connectOrCreate: input.tags.map((name) => ({ where: { name }, create: { name } })),
      },
    },
  });
}

export async function deleteNote(authorId: string, id: string): Promise<boolean> {
  const { count } = await db.note.deleteMany({ where: { id, authorId } });
  return count > 0;
}
