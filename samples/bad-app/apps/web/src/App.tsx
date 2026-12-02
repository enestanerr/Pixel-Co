import { useEffect, useState } from 'react';
import LoginForm from './components/LoginForm';
import NoteList from './components/NoteList';
import NoteView from './components/NoteView';
import UploadForm from './components/UploadForm';
import { listNotes, type Note } from './lib/api';

export default function App() {
  const [notes, setNotes] = useState<Note[]>([]);
  const [selected, setSelected] = useState<Note | null>(null);
  const [signedIn, setSignedIn] = useState(() => localStorage.getItem('session') !== null);

  useEffect(() => {
    if (signedIn) listNotes().then(setNotes).catch(() => setSignedIn(false));
  }, [signedIn]);

  if (!signedIn) return <LoginForm onSignedIn={() => setSignedIn(true)} />;
  return (
    <main>
      <h1>NoteBox</h1>
      <NoteList notes={notes} onSelect={setSelected} />
      {selected && <NoteView note={selected} />}
      {selected && <UploadForm noteId={selected.id} />}
    </main>
  );
}
