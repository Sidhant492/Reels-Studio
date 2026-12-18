import { ThemeToggle } from '../components/theme-provider';
import type { Metadata } from 'next';

export const metadata: Metadata = {
  title: 'Data Deletion | ReelStudio',
  description: 'How to disconnect Instagram and request deletion of ReelStudio data.',
};

export default function DataDeletionPage() {
  return (
    <main className="public-policy-shell">
      <header className="public-policy-header">
        <a href="/" className="public-policy-brand">ReelStudio</a>
        <div className="public-policy-tools"><span>Data deletion</span><ThemeToggle /></div>
      </header>
      <article className="public-policy-content">
        <p className="public-policy-eyebrow">DATA DELETION INSTRUCTIONS</p>
        <h1>Manage or delete your data.</h1>
        <p>
          ReelStudio is an invite-only team workspace. You can remove connected Instagram access and
          individual Reel content from the application using the steps below.
        </p>

        <h2>Disconnect Instagram</h2>
        <ol>
          <li>Sign in to ReelStudio and open <strong>Settings</strong>.</li>
          <li>Choose <strong>Disconnect Instagram</strong>. ReelStudio deletes the saved connection and encrypted access token.</li>
          <li>To revoke Meta permissions as well, remove ReelStudio from the connected apps or business integrations in your Meta account settings.</li>
        </ol>

        <h2>Delete a Reel and its generated files</h2>
        <ol>
          <li>Sign in and open <strong>Projects</strong>.</li>
          <li>Open the Reel you want to remove and choose its delete action.</li>
          <li>ReelStudio removes its saved topic, scripts, revisions, generated audio and video, jobs, and publication record. Generation usage and cost records may be retained for internal provider accounting.</li>
        </ol>
        <p>Deleting a ReelStudio project does not delete a video that has already been published to Instagram. Remove that post separately in Instagram.</p>

        <h2>Request account or workspace data deletion</h2>
        <p>
          For account-level or workspace-level deletion, contact the workspace owner or the person who invited
          you and ask them to remove your account and related workspace data. This internal pilot does not
          currently provide self-service account deletion.
        </p>

        <footer className="public-policy-footer">
          <a href="/privacy">Read the Privacy Policy</a>
          <span aria-hidden="true"> · </span>
          <a href="/">Return to ReelStudio</a>
        </footer>
      </article>
    </main>
  );
}
