'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { FormEvent, useEffect, useState } from 'react';
import { authClient } from '@/lib/auth-client';

type SetupState = { configured: boolean; missing: string[]; issues: string[] };

export default function SignUpPage() {
  const router = useRouter();
  const [setup, setSetup] = useState<SetupState | null>(null);
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [inviteCode, setInviteCode] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    fetch('/api/auth/status', { cache: 'no-store' })
      .then((response) => response.json())
      .then((data: SetupState) => setSetup(data))
      .catch(() => setSetup({ configured: false, missing: [], issues: ['Could not read the authentication setup status.'] }));
  }, []);

  async function signUp(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setBusy(true);
    setError('');
    try {
      const result = await authClient.signUp.email(
        { name, email, password },
        { headers: { 'x-reelstudio-invite-code': inviteCode } },
      );
      if (result.error) {
        setError(result.error.message || 'Account creation failed. Check your team email and invite code.');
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
      <p className="eyebrow">INVITE ONLY</p>
      <h1>Join your workspace.</h1>
      <p className="auth-description">Your email must be on the team allowlist and you need the workspace invite code.</p>

      {setup && !setup.configured && (
        <div className="auth-setup" role="status">
          <strong>Authentication setup needed</strong>
          <p>Fill in the listed values in <code>.env.local</code>, then restart the app.</p>
          {[...setup.missing, ...setup.issues].length > 0 && (
            <ul>{setup.missing.map((item) => <li key={item}><code>{item}</code></li>)}{setup.issues.map((item) => <li key={item}>{item}</li>)}</ul>
          )}
        </div>
      )}

      <form className="auth-form" onSubmit={signUp}>
        <label htmlFor="name">Your name</label>
        <input id="name" autoComplete="name" value={name} onChange={(event) => setName(event.target.value)} required maxLength={80} />
        <label htmlFor="email">Team email</label>
        <input id="email" type="email" autoComplete="email" value={email} onChange={(event) => setEmail(event.target.value)} required />
        <label htmlFor="password">Password</label>
        <input id="password" type="password" autoComplete="new-password" minLength={12} value={password} onChange={(event) => setPassword(event.target.value)} required />
        <label htmlFor="invite-code">Workspace invite code</label>
        <input id="invite-code" type="password" autoComplete="off" value={inviteCode} onChange={(event) => setInviteCode(event.target.value)} required />
        {error && <p className="auth-error" role="alert">{error}</p>}
        <button className="generate-button" type="submit" disabled={busy || setup?.configured !== true}>
          {busy ? 'Creating account…' : 'Create account'} <span aria-hidden="true">→</span>
        </button>
      </form>
      <p className="auth-switch">Already part of ReelStudio? <Link href="/sign-in">Sign in</Link></p>
      <p className="auth-switch"><Link href="/privacy">Privacy policy</Link> · <Link href="/data-deletion">Data deletion</Link></p>
    </section>
  );
}
