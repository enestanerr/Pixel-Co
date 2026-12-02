import type { Note } from '@prisma/client';
import { NoteCard } from './note-card';

export function NoteList({ notes }: { notes: Note[] }) {
  if (notes.length === 0) {
    return <p className="summary">Henüz not yok. İlk notunu yukarıdan ekle.</p>;
  }

  return (
    <section className="grid">
      {notes.map((note) => (
        <NoteCard key={note.id} note={note} />
      ))}
    </section>
  );
}
