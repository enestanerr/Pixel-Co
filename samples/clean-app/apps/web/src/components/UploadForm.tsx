import type { FormEvent } from 'react';
import { uploadFile } from '../lib/api';

export default function UploadForm({ noteId }: { noteId: number }) {
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    await uploadFile(noteId, new FormData(form));
    form.reset();
  }

  return (
    <form onSubmit={submit}>
      <input name="file" type="file" accept="image/png,image/jpeg,application/pdf,text/plain" required />
      <button type="submit">Attach</button>
    </form>
  );
}
