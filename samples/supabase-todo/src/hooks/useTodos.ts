import { useCallback, useEffect, useState } from 'react';
import { notifyTodo } from '../lib/notify';
import { supabase } from '../lib/supabase';
import type { Todo } from '../lib/types';

export function useTodos(userId: string | undefined) {
  const [todos, setTodos] = useState<Todo[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    if (!userId) return;
    supabase
      .from('todos')
      .select('*')
      .order('created_at', { ascending: false })
      .then(({ data }) => {
        setTodos((data ?? []) as Todo[]);
        setLoading(false);
      });
  }, [userId]);

  const addTodo = useCallback(
    async (title: string) => {
      if (!userId) return;
      const { data, error } = await supabase.from('todos').insert({ title, user_id: userId }).select().single();
      if (error || !data) return;
      const todo = data as Todo;
      setTodos((list) => [todo, ...list]);
      await notifyTodo(todo.id);
    },
    [userId],
  );

  const toggleTodo = useCallback(async (todo: Todo) => {
    await supabase.from('todos').update({ done: !todo.done }).eq('id', todo.id);
    setTodos((list) => list.map((t) => (t.id === todo.id ? { ...t, done: !t.done } : t)));
  }, []);

  const removeTodo = useCallback(async (id: number) => {
    await supabase.from('todos').delete().eq('id', id);
    setTodos((list) => list.filter((t) => t.id !== id));
  }, []);

  return { todos, loading, addTodo, toggleTodo, removeTodo };
}
