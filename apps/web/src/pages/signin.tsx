// Sign-in (docs/18 §1): the code from `#/auth?t=…` is traded once for the token, then removed
// from the address so it is not left in the history.
import { AuthToken, brand } from '@seyir/core';
import { useEffect, useState } from 'react';
import { keepToken, request } from '../api.ts';
import { useT } from '../i18n.ts';
import { navigate } from '../router.ts';
import { firstRunDone } from '../store.ts';

/** A code is good once: the same code asked twice (React's development double run) shares one request. */
const exchanges = new Map<string, Promise<AuthToken>>();
const exchange = (code: string): Promise<AuthToken> => {
  let p = exchanges.get(code);
  if (!p) {
    p = request('/api/v1/auth/exchange', AuthToken, { method: 'POST', body: { code }, anonymous: true });
    exchanges.set(code, p);
  }
  return p;
};

export function SignIn({ code, onDone }: { code: string; onDone: () => void }) {
  const t = useT();
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    history.replaceState(null, '', '#/');
    let live = true;
    exchange(code)
      .then((r) => {
        if (!live) return;
        keepToken(r.token);
        onDone();
        navigate(firstRunDone() ? { page: 'projects' } : { page: 'first' }, true);
      })
      .catch(() => live && setFailed(true));
    return () => {
      live = false;
    };
  }, [code, onDone]);
  return (
    <main className="mx-auto max-w-lg px-6 py-24 text-center" data-testid="signin">
      <h1 className="mb-3 text-xl font-semibold">{brand.name}</h1>
      <p className={failed ? 'text-bad' : 'text-muted'} role="status">
        {failed ? t('ui.auth.failed', { cli: brand.cli }) : t('ui.auth.signingIn')}
      </p>
    </main>
  );
}

/** Opened without a token: say how to get one. */
export function NoToken() {
  const t = useT();
  return (
    <main className="mx-auto max-w-lg px-6 py-24 text-center" data-testid="no-token">
      <h1 className="mb-3 text-xl font-semibold">{brand.name}</h1>
      <p className="text-muted">{t('ui.auth.missing', { cli: brand.cli })}</p>
    </main>
  );
}
