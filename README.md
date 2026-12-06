# Reel Studio

Internal tool for turning an educational topic into a reviewed, narrated 9:16 Reel. The current pipeline uses Gemini for the script and scene plan, ElevenLabs for narration and timing, and Remotion for the 1080 × 1920 MP4.

## Requirements

- Node.js 20+
- MongoDB configured for the app’s Better Auth setup
- Gemini API key
- ElevenLabs API key and configured Indian English voice IDs
- Enough local memory and disk space for Remotion rendering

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
- Generated files and intermediate speech artifacts are stored on local disk under `.data/`. This supports local development, but the app is not ready for stateless or multi-instance hosting until artifacts and rendered media move to private object storage such as R2.

## Useful commands

- `npm run dev` — run the Next.js app.
- `npm run dev:inngest` — run the local Inngest Dev Server.
- `npm run typecheck` — run TypeScript checks.
- `npm run remotion:studio` — inspect Remotion compositions.

No automated test suite is currently configured. Validate provider terms, data handling, quotas, and the Remotion license before broader use.
