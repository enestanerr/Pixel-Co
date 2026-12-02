import { type FormEvent, useState } from 'react';

export function TodoForm({ onAdd }: { onAdd: (title: string) => Promise<void> }) {
  const [title, setTitle] = useState('');

  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const trimmed = title.trim();
    if (!trimmed) return;
    await onAdd(trimmed);
    setTitle('');
  }

  return (
    <form className="todo-form" onSubmit={onSubmit}>
      <input
        value={title}
        onChange={(event) => setTitle(event.target.value)}
        placeholder="Yeni iş"
        maxLength={200}
      />
      <button type="submit">Ekle</button>
    </form>
  );
}
