import { redirect } from 'next/navigation';
import { NewNoteForm } from '@/components/new-note-form';
import { NoteList } from '@/components/note-list';
import { listNotes } from '@/lib/notes';
import { currentUser } from '@/lib/session';

export default async function HomePage() {
  const user = await currentUser();
  if (!user) redirect('/login');

  const notes = await listNotes(user.id);

  return (
    <>
      <h1>Notlarım</h1>
      <NewNoteForm />
      <NoteList notes={notes} />
    </>
  );
}
