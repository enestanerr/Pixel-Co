'use client';

import { useState } from 'react';
import { Button } from './ui/button';

export function ShareButton({ noteId }: { noteId: string }) {
  const [copied, setCopied] = useState(false);
  const link = `${process.env.NEXT_PUBLIC_APP_URL}/notes/${noteId}`;

  async function copy() {
    await navigator.clipboard.writeText(link);
    setCopied(true);
  }

  return <Button onClick={copy}>{copied ? 'Kopyalandı' : 'Bağlantıyı kopyala'}</Button>;
}
