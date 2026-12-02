'use client';

import Link from 'next/link';
import { signOut, useSession } from 'next-auth/react';
import { Button } from './ui';
import { UpgradeBanner } from './upgrade-banner';

export function Header() {
  const { data: session } = useSession();

  return (
    <header className="header">
      <Link href="/">Notlar</Link>
      {session?.user ? (
        <>
          <UpgradeBanner />
          <span>{session.user.email}</span>
          <Button onClick={() => signOut({ callbackUrl: '/login' })}>Çıkış</Button>
        </>
      ) : (
        <Link href="/login">Giriş</Link>
      )}
    </header>
  );
}
