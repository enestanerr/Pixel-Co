import type { User } from '@demo/shared';
import { useEffect, useState } from 'react';
import { api } from '../api/client';

export function UserBadge({ userId }: { userId: number }) {
  const [user, setUser] = useState<User | null>(null);

  useEffect(() => {
    api
      .getUser(userId)
      .then(setUser)
      .catch(() => setUser(null));
  }, [userId]);

  return <span className="user-badge">{user ? user.displayName : 'Guest'}</span>;
}
