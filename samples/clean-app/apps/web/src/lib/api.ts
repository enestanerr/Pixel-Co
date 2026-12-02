const API_URL = import.meta.env.VITE_API_URL ?? 'http://localhost:8000';

export interface Note {
  id: number;
  title: string;
  body: string;
  summary: string | null;
}

function authHeaders(): Record<string, string> {
  const session = localStorage.getItem('session');
  return session ? { Authorization: `Bearer ${session}` } : {};
}

async function call<T>(path: string, init: RequestInit = {}): Promise<T> {
  const res = await fetch(`${API_URL}${path}`, { ...init, headers: authHeaders() });
  if (!res.ok) throw new Error(`${res.status} ${res.statusText}`);
  return res.status === 204 ? (undefined as T) : ((await res.json()) as T);
}

export async function signIn(form: FormData): Promise<void> {
  const data = await call<Record<string, string>>('/auth/login', { method: 'POST', body: form });
  localStorage.setItem('session', data.access_token);
}

export const listNotes = () => call<Note[]>('/notes/');

export const deleteNote = (id: number) => call<void>(`/notes/${id}`, { method: 'DELETE' });

/** The summary is written on the server: the model key never reaches the browser. */
export const summarizeNote = (id: number) => call<Note>(`/notes/${id}/summary`, { method: 'POST' });

export const uploadFile = (noteId: number, form: FormData) =>
  call<{ id: number }>(`/files/?note_id=${noteId}`, { method: 'POST', body: form });
