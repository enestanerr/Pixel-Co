import 'jsr:@supabase/functions-js/edge-runtime.d.ts';
import { z } from 'npm:zod@3.24.1';
import { corsHeaders } from '../_shared/cors.ts';

const Body = z.object({ todoId: z.number().int().positive() });

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...corsHeaders, 'Content-Type': 'application/json' } });

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders });

  const parsed = Body.safeParse(await req.json());
  if (!parsed.success) return json({ error: 'todoId gerekli' }, 400);

  // Servis anahtarı satır güvenliğini aşar; yalnızca sunucu tarafında kullanılır.
  const url = Deno.env.get('SUPABASE_URL') ?? '';
  const serviceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '';
  const headers = { apikey: serviceKey, Authorization: `Bearer ${serviceKey}`, 'Content-Type': 'application/json' };

  const res = await fetch(`${url}/rest/v1/todos?id=eq.${parsed.data.todoId}&select=id,title,user_id`, { headers });
  const [todo] = (await res.json()) as Array<{ id: number; title: string; user_id: string }>;
  if (!todo) return json({ error: 'iş bulunamadı' }, 404);

  await fetch(`${url}/rest/v1/activity_log`, {
    method: 'POST',
    headers,
    body: JSON.stringify({ todo_id: todo.id, user_id: todo.user_id, action: 'notified' }),
  });

  const webhook = Deno.env.get('NOTIFY_WEBHOOK_URL');
  if (webhook) {
    await fetch(webhook, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ text: `Yeni iş: ${todo.title}` }),
    });
  }

  return json({ ok: true });
});
