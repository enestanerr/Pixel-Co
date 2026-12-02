import type { Todo } from '../lib/types';
import { TodoItem } from './TodoItem';

interface Props {
  todos: Todo[];
  onToggle: (todo: Todo) => void;
  onRemove: (id: number) => void;
}

export function TodoList({ todos, onToggle, onRemove }: Props) {
  if (todos.length === 0) return <p className="empty">Liste boş.</p>;

  return (
    <ul className="todo-list">
      {todos.map((todo) => (
        <TodoItem key={todo.id} todo={todo} onToggle={onToggle} onRemove={onRemove} />
      ))}
    </ul>
  );
}
