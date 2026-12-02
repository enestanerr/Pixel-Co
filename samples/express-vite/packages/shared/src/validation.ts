import type { NewNote } from './types.js';

/** Same limit as the `notes.title` column. */
export const NOTE_TITLE_MAX = 120;

/** What is wrong with a note sent by the client; an empty list means it can be stored. */
export function validateNewNote(input: Partial<NewNote>): string[] {
  const problems: string[] = [];
  if (typeof input.userId !== 'number') problems.push('userId must be a number');
  if (!input.title || input.title.trim() === '') problems.push('title is required');
  else if (input.title.length > NOTE_TITLE_MAX) problems.push(`title is longer than ${NOTE_TITLE_MAX} characters`);
  if (typeof input.body !== 'string') problems.push('body must be a string');
  if (input.tags !== undefined && !input.tags.every((t) => typeof t === 'string')) {
    problems.push('tags must be strings');
  }
  return problems;
}
