import { useState } from 'react';
import { explainNote } from '../lib/ai';
import { deleteNote, type Note } from '../lib/api';

export default function NoteView({ note }: { note: Note }) {
  const [explanation, setExplanation] = useState('');

  return (
    <article>
      <h2>{note.title}</h2>
      <div dangerouslySetInnerHTML={{ __html: note.body }} />
      {note.summary && <p>{note.summary}</p>}
      <button type="button" onClick={async () => setExplanation(await explainNote(note.body))}>
        Explain
      </button>
      <button type="button" onClick={() => deleteNote(note.id)}>
        Delete
      </button>
      {explanation && <p>{explanation}</p>}
    </article>
  );
}
