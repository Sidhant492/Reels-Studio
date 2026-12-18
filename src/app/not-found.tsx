import Link from 'next/link';
import { ThemeToggle } from './components/theme-provider';

export default function NotFound() {
  return (
    <main className="public-policy-shell">
      <header className="public-policy-header">
        <Link href="/" className="public-policy-brand">ReelStudio</Link>
        <div className="public-policy-tools"><span>Page not found</span><ThemeToggle /></div>
      </header>
      <article className="public-policy-content not-found-content">
        <p className="public-policy-eyebrow">404 · PAGE NOT FOUND</p>
        <h1>This page isn’t here.</h1>
        <p>That link may be out of date. Return to ReelStudio and continue where you left off.</p>
        <Link href="/" className="primary-link">Go to ReelStudio</Link>
      </article>
    </main>
  );
}
