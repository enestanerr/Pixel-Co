import { useEffect, useState } from 'react';
import { supabase } from '../lib/supabase';
import type { Activity } from '../lib/types';

export function ActivityFeed() {
  const [items, setItems] = useState<Activity[]>([]);

  useEffect(() => {
    supabase
      .from('activity_log')
      .select('*')
      .order('created_at', { ascending: false })
      .limit(10)
      .then(({ data }) => setItems((data ?? []) as Activity[]));
  }, []);

  if (items.length === 0) return null;

  return (
    <aside className="activity">
      <h2>Son etkinlik</h2>
      <ul>
        {items.map((item) => (
          <li key={item.id}>
            {item.action} · {new Date(item.created_at).toLocaleString('tr-TR')}
          </li>
        ))}
      </ul>
    </aside>
  );
}
