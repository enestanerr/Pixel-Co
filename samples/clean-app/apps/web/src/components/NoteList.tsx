import type { Note } from '../lib/api';

export default function NoteList({ notes, onSelect }: { notes: Note[]; onSelect: (note: Note) => void }) {
  return (
    <ul>
      {notes.map((note) => (
        <li key={note.id}>
          <button type="button" onClick={() => onSelect(note)}>
            {note.title}
          </button>
        </li>
      ))}
    </ul>
  );
}
