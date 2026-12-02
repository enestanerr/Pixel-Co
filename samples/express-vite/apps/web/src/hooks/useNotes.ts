import type { NewNote, Note } from '@demo/shared';
import { useCallback, useEffect, useState } from 'react';
import { api } from '@/api/client';

export function useNotes() {
  const [notes, setNotes] = useState<Note[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    api
      .listNotes()
      .then(setNotes)
      .catch((err: unknown) => setError(String(err)))
      .finally(() => setLoading(false));
  }, []);

  const addNote = useCallback(async (input: NewNote) => {
    const created = await api.createNote(input);
    setNotes((prev) => [created, ...prev]);
  }, []);

  return { notes, loading, error, addNote };
}
