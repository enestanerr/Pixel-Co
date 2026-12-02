import type { NewNote, Note, User } from '@demo/shared';

const baseUrl = import.meta.env.VITE_API_URL ?? 'http://localhost:3000';

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await fetch(`${baseUrl}${path}`, {
    headers: { 'Content-Type': 'application/json' },
    ...init,
  });
  if (!res.ok) {
    throw new Error(`Request to ${path} failed with ${res.status}`);
  }
  return (await res.json()) as T;
}

export const api = {
  listNotes: () => request<Note[]>('/api/notes'),
  createNote: (note: NewNote) => request<Note>('/api/notes', { method: 'POST', body: JSON.stringify(note) }),
  getUser: (id: number) => request<User>(`/api/users/${id}`),
};
