# Reel Studio

Internal tool for turning an educational topic into a reviewed, narrated 9:16 Reel. The current pipeline uses Gemini for the script and scene plan, ElevenLabs for narration and timing, and Remotion for the 1080 × 1920 MP4.

## Requirements

- Node.js 20.19+ (the current Vercel Sandbox and AWS SDK dependencies require a recent Node 20 release)
- MongoDB configured for the app’s Better Auth setup
- Gemini API key
- ElevenLabs API key and configured Indian English voice IDs
- For local rendering, enough memory and disk space for Remotion and its browser renderer

## Run locally

1. Copy `.env.example` to `.env.local` and configure the required values.
2. Install dependencies with `npm install`.
3. Start Next.js with `npm run dev`.
4. In a second terminal, start the Inngest Dev Server with `npm run dev:inngest`.
5. Open `http://localhost:3000`, create a Reel, and follow its queued job from the generation page.

Local development explicitly uses Inngest Dev Server mode. The app returns `202 Accepted` after saving the job and dispatching its IDs to Inngest. The worker reads prompts and voice settings from MongoDB; event payloads do not contain prompts, media, or provider credentials.

## Generation pipeline

- The approved workspace voice catalog is configured from environment values; listing it does not call ElevenLabs.
- Gemini creates a structured script and storyboard, and the server checks the narration length before any ElevenLabs call. It allows one Gemini-only rewrite if the word count is outside the target range.
- ElevenLabs is called once per generation job. Automatic Inngest retries are disabled to avoid repeating a provider call when its outcome is uncertain. A failed job can be inspected and a fresh generation explicitly requested.
- Narration timing drives captions and scene animation. Remotion renders a portrait MP4; audio and video metadata are saved to MongoDB.
- Local development stores media under `.data/`. Vercel/production requires a private Cloudflare R2 bucket and all four `R2_*` values in `.env.local` or the deployment environment. Generation endpoints verify R2 write access before queueing work, and the pipeline repeats that check as a durable step before any provider call. Vercel uses `/tmp/reelstudio` only for per-instance staging. Speech metadata/audio and rendered video needed between Inngest steps are kept as private R2 artifacts so a resumed run can continue on another instance; cleanup of these artifacts is attempted after completion or failure, while published media remains in R2. Vercel functions have a 500 MB writable `/tmp` budget, so large persistent files must stay in R2. The authenticated `/api/media/:id` route checks workspace membership, then redirects to a five-minute R2 signed URL. `GET /api/v1/reels/:reelId/assets/:assetId/url` returns a short-lived URL for R2 assets; local assets remain behind the authenticated app route.
- In `auto` mode local development renders on the app host, while Vercel/production uses an ephemeral Vercel Sandbox with Node 22. The Inngest route has a 300-second Vercel function limit, Inngest checkpointing returns after 240 seconds, and Sandbox sessions are capped at 180 seconds to leave time for bundling, transferring the render, and persisting media. The sandbox installs the pinned Remotion renderer before private render inputs are copied, then disables network access for the render. For repeat renders, link the project and authenticate with Vercel Sandbox, run `npm run remotion:sandbox:snapshot`, and set the printed `REMOTION_SANDBOX_SNAPSHOT_ID` in deployment/local environment; this skips package and browser setup per render. Snapshots expire after 30 days and should be rebuilt when the Remotion version changes. Without a snapshot ID the renderer provisions the sandbox on demand. To exercise it from a local app, set `REMOTION_RENDERER=sandbox`; `auto` keeps local development on the local renderer.
- Reviewer-approved scripts and storyboards are saved as immutable revisions. Editors can change a scene's heading, caption, layout, and visual labels; scene-only jobs reuse the saved script, narration audio, and timings, and render a new video revision without calling Gemini or ElevenLabs.

## Workspace data and safeguards

- Reels and preferences load from authenticated workspace APIs. Preferences are stored per member in MongoDB; older browser preferences and Reels are migrated once and cleared only after the server save succeeds. Session storage holds the active script preview and resumes an uncertain in-progress request; saved preview plans expire after seven days.
- Full and scene generation routes share a MongoDB-backed limit of five requests per member per ten minutes; script previews have their own five-per-ten-minute limit. The usage panel reports Gemini tokens across generation jobs, prompt refinements, and script previews, ElevenLabs characters, and configured cost estimates for the last 30 days.
- Before voiceover or video rendering, the create flow saves a Gemini narration and storyboard preview; the approved preview plan is used unchanged for generation and expires after seven days.
- To show estimated USD costs, configure `GEMINI_INPUT_USD_PER_MILLION_TOKENS`, `GEMINI_OUTPUT_USD_PER_MILLION_TOKENS`, and `ELEVENLABS_USD_PER_1000_CHARACTERS` using the rates for your provider accounts. Estimates include prompt refinement and script preview calls and remain hidden if any generation or Gemini request in the period lacks complete usage data.
- Owner and editor members can delete completed Reels from the review page. Deletion removes scripts, revisions, jobs, and private media; active generation must be cancelled first. A usage-only record remains for workspace accounting. Automatic Reel and media expiry is not configured until the team chooses a retention period.

## Instagram publishing

The workspace owner can connect one Instagram Business or Creator account from Settings. Configure `INSTAGRAM_APP_ID` and `INSTAGRAM_APP_SECRET` from Meta Business Login, then register `https://<your-app-host>/api/instagram/callback` as an exact OAuth redirect URI in the Meta app. `INSTAGRAM_REDIRECT_URI` can override the default `${BETTER_AUTH_URL}/api/instagram/callback`. Request `instagram_business_basic` and `instagram_business_content_publish`; use Standard Access for accounts managed by your team, and complete Meta App Review/Advanced Access before serving other accounts.

Set `INSTAGRAM_GRAPH_API_VERSION` to the currently supported Meta version. Instagram access tokens are encrypted in MongoDB with `INSTAGRAM_TOKEN_ENCRYPTION_KEY`, or with `BETTER_AUTH_SECRET` when the dedicated key is blank. Keep the chosen secret stable; changing it requires reconnecting Instagram. The OAuth callback is state- and owner-bound. Tokens are refreshed server-side before they approach expiry.

When a reviewer or owner approves a Reel, ReelStudio queues the current revision for publishing. The caption defaults to the Reel title, and the container includes Meta's AI-generated disclosure. Meta fetches the MP4 from a 24-hour R2 signed URL; keep the R2 bucket private and ensure the signed URL is reachable from the public internet. Local `.data` media cannot be published by Meta. Publication state is saved per revision, and an ambiguous publish response is marked uncertain so retry does not create a duplicate post. Video processing is polled at one-minute intervals for up to five minutes.

## Useful commands

- `npm run dev` — run the Next.js app.
- `npm run dev:inngest` — run the local Inngest Dev Server.
- `npm run typecheck` — run TypeScript checks.
- `npm run remotion:studio` — inspect Remotion compositions.

No automated test suite is currently configured. Keep the R2 bucket private and do not place API credentials in the render sandbox. Validate provider terms, data handling, quotas, and the Remotion license before broader use.
