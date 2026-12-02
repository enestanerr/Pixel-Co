import { ActivityFeed } from './components/ActivityFeed';
import { AuthForm } from './components/AuthForm';
import { TodoForm } from './components/TodoForm';
import { TodoList } from './components/TodoList';
import { useSession } from './hooks/useSession';
import { useTodos } from './hooks/useTodos';
import { supabase } from './lib/supabase';

export default function App() {
  const session = useSession();
  const { todos, loading, addTodo, toggleTodo, removeTodo } = useTodos(session?.user.id);

  if (!session) return <AuthForm />;

  return (
    <main className="app">
      <header className="app-header">
        <h1>Yapılacaklar</h1>
        <button type="button" onClick={() => supabase.auth.signOut()}>
          Çıkış
        </button>
      </header>
      <TodoForm onAdd={addTodo} />
      {loading ? <p>Yükleniyor…</p> : <TodoList todos={todos} onToggle={toggleTodo} onRemove={removeTodo} />}
      <ActivityFeed />
    </main>
  );
}
