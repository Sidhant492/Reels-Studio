import { ThemeToggle } from '../components/theme-provider';
import type { Metadata } from 'next';

export const metadata: Metadata = {
  title: 'Privacy Policy | ReelStudio',
  description: 'How ReelStudio handles account, educational content, and Instagram data.',
};

export default function PrivacyPage() {
  return (
    <main className="public-policy-shell">
      <header className="public-policy-header">
        <a href="/" className="public-policy-brand">ReelStudio</a>
        <div className="public-policy-tools"><span>Privacy policy</span><ThemeToggle /></div>
      </header>
      <article className="public-policy-content">
        <p className="public-policy-eyebrow">INTERNAL TEAM PILOT</p>
        <h1>Privacy policy</h1>
        <p className="public-policy-updated">Last updated: December 14, 2026</p>
        <p>
          ReelStudio helps an invited team turn educational ideas into narrated portrait videos, review them,
          and optionally publish approved videos to Instagram. This policy explains the information the
          application processes to provide those features.
        </p>

        <h2>Information we process</h2>
        <ul>
          <li><strong>Team account information:</strong> sign-in identifiers and workspace membership needed to authenticate team members and control access.</li>
          <li><strong>Creative content:</strong> topics, prompts, scripts, scene plans, review comments, voice selections, and the audio and video files generated from them.</li>
          <li><strong>Instagram connection information:</strong> the connected professional account’s ID and username, business ID, an encrypted access token, and publication status and media references used to carry out publishing you approve.</li>
          <li><strong>Service and usage records:</strong> request IDs, operational error details, and provider usage totals used to troubleshoot the service and report generation usage. Logs are designed to exclude prompts, scripts, access tokens, and OAuth codes.</li>
        </ul>

        <h2>How we use information</h2>
        <p>
          We use this information to authenticate invited teammates, generate and revise scripts, synthesize
          narration, render videos, show project history, measure provider usage, secure the application, and
          publish a Reel only after an authorized team member approves it.
        </p>

        <h2>Service providers and Instagram</h2>
        <p>
          To operate these features, relevant content is sent to Google Gemini for script and scene planning,
          and to ElevenLabs for synthetic narration. Application data and media are handled by the configured
          hosting, database, workflow, rendering, and private object-storage providers, which currently include
          Vercel, MongoDB Atlas, Inngest, and Cloudflare R2. These providers process information to deliver
          their services under their own terms.
        </p>
        <p>
          If you connect Instagram, Meta handles the login and receives approved video and caption data when
          the team publishes a Reel. A video already published to Instagram remains subject to Meta’s controls
          and is not removed when its ReelStudio project is deleted.
        </p>

        <h2>Storage, security, and retention</h2>
        <p>
          Access is limited to authenticated workspace members. Instagram access tokens are encrypted by the
          application, and generated media is kept in private storage with short-lived access links. We retain
          projects and generated media until a workspace member deletes the Reel or the team operating the
          application removes it. There is no automatic expiry for saved Reels at this time.
        </p>
        <p>
          Deleting a Reel removes its saved scripts, revisions, generated media, jobs, and publication records
          from ReelStudio. Generation usage and cost records may remain for provider accounting.
          Disconnecting Instagram removes the saved connection and token from ReelStudio; it does not revoke
          Meta permissions or delete content already published on Instagram. Revoke the app’s access in your
          Meta account settings as well if you no longer want ReelStudio to have access.
        </p>

        <h2>Your choices and requests</h2>
        <p>
          You can disconnect Instagram in ReelStudio Settings and delete individual projects from Projects.
          For account-level access or deletion requests, contact the workspace owner or the team member who
          invited you. This pilot does not currently provide self-service account deletion.
        </p>

        <h2>Changes and contact</h2>
        <p>
          We may update this policy as the application changes. The current version will remain available at
          this URL. For privacy questions or requests, contact the workspace owner or administrator.
        </p>
        <footer className="public-policy-footer">
          <a href="/data-deletion">Data deletion instructions</a>
          <span aria-hidden="true"> · </span>
          <a href="/">Return to ReelStudio</a>
        </footer>
      </article>
    </main>
  );
}
