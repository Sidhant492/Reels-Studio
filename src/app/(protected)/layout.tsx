import Link from 'next/link';
import { headers } from 'next/headers';
import { redirect } from 'next/navigation';
import AppShell from '../components/app-shell';
import { getWorkspaceAccess } from '@/lib/workspace';

export const dynamic = 'force-dynamic';

export default async function ProtectedLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  const requestHeaders = new Headers(await headers());
  const access = await getWorkspaceAccess(requestHeaders);

  if (access.status === 'unauthenticated') redirect('/sign-in');
  if (access.status === 'setup-required') redirect('/sign-in?reason=setup');
  if (access.status === 'membership-required') redirect('/sign-in?reason=workspace');

  if (access.status !== 'ok') {
    return (
      <main className="auth-page">
        <section className="auth-card auth-message-card">
          <Link className="brand auth-brand" href="/sign-in">ReelStudio</Link>
          <p className="eyebrow">WORKSPACE UNAVAILABLE</p>
          <h1>We couldn’t open your workspace.</h1>
          <p>Check the MongoDB connection and try again.</p>
          <Link className="primary-link" href="/sign-in">Return to sign in</Link>
        </section>
      </main>
    );
  }

  return (
    <AppShell
      user={access.context.user}
      workspace={access.context.workspace}
      role={access.context.role}
    >
      {children}
    </AppShell>
  );
}
