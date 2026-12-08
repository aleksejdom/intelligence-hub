import { useState } from 'react';
import { post } from '../lib/api.js';
import { Button, ErrorBox, Field, Input } from '../components/ui.jsx';

export default function Login({ onLogin }) {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  const submit = async e => {
    e.preventDefault();
    setBusy(true); setError(null);
    try { const r = await post('/api/auth/login', { email, password }); onLogin(r.user); } catch (err) { setError(err); } finally { setBusy(false); }
  };
  return (
    <div className="flex min-h-screen items-center justify-center p-4">
      <form onSubmit={submit} className="card w-full max-w-sm p-6">
        <div className="mb-6 flex items-center gap-2">
          <div className="flex size-7 items-center justify-center rounded-md bg-zinc-900 text-xs font-bold text-white dark:bg-zinc-100 dark:text-zinc-900">IH</div>
          <div><div className="text-sm font-semibold">Intelligence Hub</div><div className="text-xs muted">SEO & GEO · interner Arbeitsbereich</div></div>
        </div>
        <div className="space-y-3">
          <Field label="E-Mail"><Input type="email" autoComplete="username" required value={email} onChange={e => setEmail(e.target.value)} autoFocus /></Field>
          <Field label="Passwort"><Input type="password" autoComplete="current-password" required value={password} onChange={e => setPassword(e.target.value)} /></Field>
          <ErrorBox error={error} />
          <Button variant="primary" type="submit" busy={busy} className="w-full">Anmelden</Button>
        </div>
      </form>
    </div>
  );
}
