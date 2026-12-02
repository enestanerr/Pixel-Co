'use client';

import { useRouter } from 'next/navigation';
import { Button } from '@/components/ui';

export function DeleteNoteButton({ noteId }: { noteId: string }) {
  const router = useRouter();

  async function remove() {
    if (!window.confirm('Not silinsin mi?')) return;
    const res = await fetch(`/api/notes/${noteId}`, { method: 'DELETE' });
    if (res.ok) {
      router.push('/');
      router.refresh();
    }
  }

  return (
    <Button variant="danger" onClick={remove}>
      Sil
    </Button>
  );
}
