import type { Todo } from '../lib/types';

interface Props {
  todo: Todo;
  onToggle: (todo: Todo) => void;
  onRemove: (id: number) => void;
}

export function TodoItem({ todo, onToggle, onRemove }: Props) {
  return (
    <li className={todo.done ? 'todo done' : 'todo'}>
      <label>
        <input type="checkbox" checked={todo.done} onChange={() => onToggle(todo)} />
        {todo.title}
      </label>
      <button type="button" aria-label="Sil" onClick={() => onRemove(todo.id)}>
        ×
      </button>
    </li>
  );
}
