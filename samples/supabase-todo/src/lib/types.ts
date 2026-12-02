/** `public.todos` satırı. */
export interface Todo {
  id: number;
  user_id: string;
  title: string;
  done: boolean;
  created_at: string;
}

/** `public.activity_log` satırı. */
export interface Activity {
  id: number;
  todo_id: number | null;
  user_id: string | null;
  action: string;
  created_at: string;
}
