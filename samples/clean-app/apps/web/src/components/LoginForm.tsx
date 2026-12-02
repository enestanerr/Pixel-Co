import type { FormEvent } from 'react';
import { signIn } from '../lib/api';

export default function LoginForm({ onSignedIn }: { onSignedIn: () => void }) {
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    await signIn(new FormData(event.currentTarget));
    onSignedIn();
  }

  return (
    <form onSubmit={submit}>
      <input name="username" type="email" placeholder="Email" required />
      <input name="password" type="password" placeholder="Password" minLength={12} required />
      <button type="submit">Sign in</button>
    </form>
  );
}
