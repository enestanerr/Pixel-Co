import { supabase } from './supabase';

/** Yeni iş için `notify` kenar işlevini çağırır; hata işi geri almaz, yalnızca uyarır. */
export async function notifyTodo(todoId: number): Promise<void> {
  const { error } = await supabase.functions.invoke('notify', { body: { todoId } });
  if (error) console.warn('Bildirim gönderilemedi:', error.message);
}
