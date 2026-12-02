import { NoteForm, NoteList, UserBadge } from '@/components';
import { useNotes } from '@/hooks/useNotes';
import './App.css';

const CURRENT_USER_ID = 1;

export default function App() {
  const { notes, loading, error, addNote } = useNotes();

  return (
    <main className="app">
      <header className="app__header">
        <h1>Notes</h1>
        <UserBadge userId={CURRENT_USER_ID} />
      </header>
      <NoteForm userId={CURRENT_USER_ID} onSubmit={addNote} />
      {error && <p className="app__error">{error}</p>}
      {loading ? <p>Loading...</p> : <NoteList notes={notes} />}
    </main>
  );
}
