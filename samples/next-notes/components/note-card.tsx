import type { Note } from '@prisma/client';
import Link from 'next/link';

export function NoteCard({ note }: { note: Note }) {
  return (
    <article className="card">
      <h2>
        <Link href={`/notes/${note.id}`}>{note.title}</Link>
      </h2>
      {note.summary ? <p className="summary">{note.summary}</p> : null}
      <time dateTime={note.updatedAt.toISOString()}>{note.updatedAt.toLocaleDateString('tr-TR')}</time>
    </article>
  );
}
