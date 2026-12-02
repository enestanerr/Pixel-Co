import type { Note } from '@demo/shared';

interface Props {
  notes: Note[];
}

export function NoteList({ notes }: Props) {
  if (notes.length === 0) {
    return <p className="notes__empty">No notes yet.</p>;
  }
  return (
    <ul className="notes">
      {notes.map((note) => (
        <li key={note.id} className="notes__item">
          <h2>{note.title}</h2>
          <p>{note.body}</p>
          {note.tags.length > 0 && <small>{note.tags.join(', ')}</small>}
        </li>
      ))}
    </ul>
  );
}
