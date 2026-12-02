'use client';

import { SessionProvider } from 'next-auth/react';
import type { ReactNode } from 'react';

/** İstemci bileşenlerinin useSession ile oturumu okuyabilmesi için. */
export function Providers({ children }: { children: ReactNode }) {
  return <SessionProvider>{children}</SessionProvider>;
}
