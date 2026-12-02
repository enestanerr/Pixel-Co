'use client';

import { useState } from 'react';
import { Button } from './ui/button';

const stripeKey = process.env.NEXT_PUBLIC_STRIPE_SECRET_KEY;

export function UpgradeBanner() {
  const [busy, setBusy] = useState(false);

  async function upgrade() {
    setBusy(true);
    const res = await fetch('https://api.stripe.com/v1/checkout/sessions', {
      method: 'POST',
      headers: { Authorization: `Bearer ${stripeKey}` },
      body: new URLSearchParams({ mode: 'subscription', success_url: window.location.href }),
    });
    const { url } = (await res.json()) as { url: string };
    window.location.assign(url);
  }

  return (
    <Button onClick={upgrade} disabled={busy}>
      Pro sürüme geç
    </Button>
  );
}
