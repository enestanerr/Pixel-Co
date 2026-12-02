import { useState } from 'react';
import { deleteNote, type Note, summarizeNote } from '../lib/api';

export default function NoteView({ note }: { note: Note }) {
  const [summary, setSummary] = useState(note.summary);

  return (
    <article>
      <h2>{note.title}</h2>
      <p style={{ whiteSpace: 'pre-wrap' }}>{note.body}</p>
      {summary && <p>{summary}</p>}
      <button type="button" onClick={async () => setSummary((await summarizeNote(note.id)).summary)}>
        Summarize
      </button>
      <button type="button" onClick={() => deleteNote(note.id)}>
        Delete
      </button>
    </article>
  );
}
