import { notFound } from 'next/navigation';
import { DeleteNoteButton } from '@/components/delete-note-button';
import { ShareButton } from '@/components/share-button';
import { getNote } from '@/lib/notes';
import { currentUser } from '@/lib/session';

type Props = { params: Promise<{ id: string }> };

export default async function NotePage({ params }: Props) {
  const { id } = await params;
  const user = await currentUser();
  const note = user ? await getNote(user.id, id) : null;
  if (!note) notFound();

  return (
    <article className="card">
      <h1>{note.title}</h1>
      {note.summary ? <p className="summary">{note.summary}</p> : null}
      <div className="body">{note.body}</div>
      <footer className="header">
        <ShareButton noteId={note.id} />
        <DeleteNoteButton noteId={note.id} />
      </footer>
    </article>
  );
}
