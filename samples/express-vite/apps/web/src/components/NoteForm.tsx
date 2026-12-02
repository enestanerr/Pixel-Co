import { NOTE_TITLE_MAX, type NewNote } from '@demo/shared';
import { type FormEvent, useState } from 'react';

interface Props {
  userId: number;
  onSubmit: (note: NewNote) => Promise<void>;
}

export function NoteForm({ userId, onSubmit }: Props) {
  const [title, setTitle] = useState('');
  const [body, setBody] = useState('');

  const handleSubmit = async (event: FormEvent) => {
    event.preventDefault();
    await onSubmit({ userId, title, body });
    setTitle('');
    setBody('');
  };

  return (
    <form className="note-form" onSubmit={handleSubmit}>
      <input
        value={title}
        maxLength={NOTE_TITLE_MAX}
        onChange={(e) => setTitle(e.target.value)}
        placeholder="Title"
      />
      <textarea value={body} onChange={(e) => setBody(e.target.value)} placeholder="Write something" />
      <button type="submit" disabled={title.trim() === ''}>
        Add note
      </button>
    </form>
  );
}
