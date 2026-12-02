'use client';

import { signIn } from 'next-auth/react';
import { Button } from '@/components/ui';

export default function LoginPage() {
  return (
    <section className="card">
      <h1>Giriş yap</h1>
      <p>Notlarını görmek için GitHub hesabınla giriş yap.</p>
      <Button onClick={() => signIn('github', { callbackUrl: '/' })}>GitHub ile giriş</Button>
    </section>
  );
}
