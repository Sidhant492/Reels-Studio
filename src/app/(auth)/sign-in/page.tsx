'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { FormEvent, useEffect, useState } from 'react';
import { authClient } from '@/lib/auth-client';

type SetupState = { configured: boolean; missing: string[]; issues: string[] };

export default function SignInPage() {
  const router = useRouter();
  const [reason, setReason] = useState('');
  const [setup, setSetup] = useState<SetupState | null>(null);
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    setReason(new URLSearchParams(window.location.search).get('reason') || '');
    fetch('/api/auth/status', { cache: 'no-store' })
      .then((response) => response.json())
      .then((data: SetupState) => setSetup(data))
      .catch(() => setSetup({ configured: false, missing: [], issues: ['Could not read the authentication setup status.'] }));
  }, []);

  async function signIn(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setBusy(true);
    setError('');
    try {
      const result = await authClient.signIn.email({ email, password });
      if (result.error) {
        setError(result.error.message || 'Sign in failed. Check your email and password.');
        return;
      }
      router.replace('/');
      router.refresh();
    } catch {
      setError('Could not reach the authentication service. Check MongoDB and try again.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="auth-card">
      <Link className="brand auth-brand" href="/">ReelStudio</Link>
      <p className="eyebrow">YOUR TEAM WORKSPACE</p>
      <h1>Welcome back.</h1>
      <p className="auth-description">Sign in to create and review educational Reels with your team.</p>

      {reason === 'workspace' && <div className="auth-notice">Your account does not currently have active access to this workspace. Ask the workspace owner to check your membership.</div>}
      {reason === 'setup' && <div className="auth-notice">Finish the authentication setup in <code>.env.local</code> to use ReelStudio.</div>}

      {setup && !setup.configured && (
        <div className="auth-setup" role="status">
          <strong>Authentication setup needed</strong>
          <p>Fill in the listed values in <code>.env.local</code>, then restart the app.</p>
          {[...setup.missing, ...setup.issues].length > 0 && (
            <ul>{setup.missing.map((name) => <li key={name}><code>{name}</code></li>)}{setup.issues.map((issue) => <li key={issue}>{issue}</li>)}</ul>
          )}
          <p className="auth-doc-note">Setup instructions: <code>docs/auth-workspace-setup.md</code></p>
        </div>
      )}

      <form className="auth-form" onSubmit={signIn}>
        <label htmlFor="email">Team email</label>
        <input id="email" type="email" autoComplete="email" value={email} onChange={(event) => setEmail(event.target.value)} required />
        <label htmlFor="password">Password</label>
        <input id="password" type="password" autoComplete="current-password" value={password} onChange={(event) => setPassword(event.target.value)} required />
        {error && <p className="auth-error" role="alert">{error}</p>}
        <button className="generate-button" type="submit" disabled={busy || setup?.configured !== true}>
          {busy ? 'Signing in…' : 'Sign in'} <span aria-hidden="true">→</span>
        </button>
      </form>
      <p className="auth-switch">Joining the team? <Link href="/sign-up">Create an account with an invite</Link></p>
      <p className="auth-switch"><Link href="/privacy">Privacy policy</Link> · <Link href="/data-deletion">Data deletion</Link></p>
    </section>
  );
}
