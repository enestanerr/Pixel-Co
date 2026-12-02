import { type FormEvent, useState } from 'react';
import { supabase } from '../lib/supabase';

export function AuthForm() {
  const [email, setEmail] = useState('');
  const [sent, setSent] = useState(false);

  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const { error } = await supabase.auth.signInWithOtp({
      email,
      options: { emailRedirectTo: window.location.origin },
    });
    if (!error) setSent(true);
  }

  if (sent) return <p>E-postana bir giriş bağlantısı gönderildi.</p>;

  return (
    <form className="auth" onSubmit={onSubmit}>
      <input
        type="email"
        required
        placeholder="ornek@example.com"
        value={email}
        onChange={(event) => setEmail(event.target.value)}
      />
      <button type="submit">Bağlantı gönder</button>
    </form>
  );
}
