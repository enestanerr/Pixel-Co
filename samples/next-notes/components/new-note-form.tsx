'use client';

import { useRouter } from 'next/navigation';
import { type FormEvent, useState } from 'react';
import { Button } from '@/components/ui';

export function NewNoteForm() {
  const router = useRouter();
  const [error, setError] = useState<string | null>(null);

  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const data = new FormData(form);
    const res = await fetch('/api/notes', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ title: data.get('title'), body: data.get('body') }),
    });
    if (!res.ok) {
      setError('Not kaydedilemedi.');
      return;
    }
    form.reset();
    setError(null);
    router.refresh();
  }

  return (
    <form className="card" onSubmit={onSubmit}>
      <input name="title" placeholder="Başlık" required maxLength={120} />
      <textarea name="body" placeholder="Not" required rows={4} />
      {error ? <p role="alert">{error}</p> : null}
      <Button type="submit">Kaydet</Button>
    </form>
  );
}
