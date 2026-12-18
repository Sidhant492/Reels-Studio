'use client';

import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { useState, type ReactNode } from 'react';
import { authClient } from '@/lib/auth-client';
import type { WorkspaceRole } from '@/lib/workspace';
import { ThemeToggle } from './theme-provider';

type NavItem = { href: string; label: string; icon: 'create' | 'projects' | 'voice' | 'settings' };

const navigation: NavItem[] = [
  { href: '/', label: 'Create', icon: 'create' },
  { href: '/projects', label: 'Projects', icon: 'projects' },
  { href: '/voices', label: 'Voice library', icon: 'voice' },
  { href: '/settings', label: 'Settings', icon: 'settings' },
];

function NavIcon({ name }: { name: NavItem['icon'] }) {
  if (name === 'create') return <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 4.75h5.5v5.5H5zM13.5 4.75H19v5.5h-5.5zM5 13.75h5.5v5.5H5zM13.5 13.75H19v5.5h-5.5z" /></svg>;
  if (name === 'projects') return <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3.75 6.75h6l2 2h8.5v9.5h-16.5z" /><path d="M3.75 8.75v-2a1.5 1.5 0 0 1 1.5-1.5h4.75l2 2" /></svg>;
  if (name === 'voice') return <svg viewBox="0 0 24 24" aria-hidden="true"><rect x="8.25" y="3.5" width="7.5" height="12" rx="3.75" /><path d="M5.75 11.75a6.25 6.25 0 0 0 12.5 0M12 18v3M9 21h6" /></svg>;
  return <svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="3" /><path d="m19.4 15 .1.1 1.3 1-1.3 2.3-1.6-.6a7.8 7.8 0 0 1-1.5.9l-.3 1.7h-2.7l-.3-1.7a7.8 7.8 0 0 1-1.5-.9l-1.6.6-1.3-2.3 1.3-1a7.2 7.2 0 0 1 0-1.8l-1.3-1 1.3-2.3 1.6.6a7.8 7.8 0 0 1 1.5-.9l.3-1.7h2.7l.3 1.7a7.8 7.8 0 0 1 1.5.9l1.6-.6 1.3 2.3-1.3 1a7.2 7.2 0 0 1 0 1.7Z" transform="translate(-1.2 -1)" /></svg>;
}

type AppShellProps = {
  children: ReactNode;
  user: { id: string; name: string; email: string };
  workspace: { id: string; name: string; slug: string };
  role: WorkspaceRole;
};

export default function AppShell({ children, user, workspace, role }: AppShellProps) {
  const pathname = usePathname();
  const router = useRouter();
  const [signingOut, setSigningOut] = useState(false);
  const visibleNavigation = role === 'reviewer' ? navigation.filter((item) => item.href !== '/') : navigation;

  async function signOut() {
    setSigningOut(true);
    await authClient.signOut();
    router.replace('/sign-in');
    router.refresh();
  }

  return (
    <div className="app-shell" data-user-id={user.id} data-role={role}>
      <header className="topbar">
        <Link className="brand" href={role === 'reviewer' ? '/projects' : '/'} aria-label="ReelStudio home">ReelStudio</Link>
        <div className="topbar-right">
          <span className="workspace-label">{workspace.name}</span>
          <span className="account-name">{user.name}</span>
          <span className="avatar" aria-label={user.email}>{user.name.trim().charAt(0).toUpperCase()}</span>
          <button className="sign-out-button" type="button" onClick={signOut} disabled={signingOut}>
            {signingOut ? 'Signing out…' : 'Sign out'}
          </button>
          <ThemeToggle />
        </div>
      </header>
      <div className="app-layout">
        <aside className="sidebar">
          <div className="sidebar-label">WORKSPACE · {role.toUpperCase()}</div>
          <nav className="sidebar-nav" aria-label="Main navigation">
            {visibleNavigation.map((item) => {
              const active = pathname === item.href || (item.href !== '/' && pathname.startsWith(item.href + '/'));
              return (
                <Link key={item.href} className={'nav-item' + (active ? ' active' : '')} href={item.href} aria-current={active ? 'page' : undefined}>
                  <NavIcon name={item.icon} />
                  <span>{item.label}</span>
                </Link>
              );
            })}
          </nav>
          <div className="sidebar-bottom"><span className="sidebar-dot" />Made for clear explanations</div>
        </aside>
        <main className="workarea">{children}</main>
      </div>
    </div>
  );
}
