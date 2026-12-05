# Reel Studio

Local proof of concept for the first generation pipeline: topic prompt → Gemini script and storyboard → ElevenLabs narration with character timing → Remotion portrait MP4.

## Requirements

- Node.js 20+
- A Gemini API key
- An ElevenLabs API key and a voice ID that sounds right for Indian English
- A machine with enough memory and disk space for a local Remotion render

## Run locally

1. Copy `.env.example` to `.env.local` and add the two API keys.
2. Install dependencies with `npm install`.
3. Start the app with `npm run dev` and open `http://localhost:3000`.
4. Choose a voice, enter a topic, and select **Generate video + audio**.
5. Generated MP3 and MP4 files are written to `public/generated/`.

The first render can take a while because Remotion bundles the composition and renders a full 1080 × 1920 video locally. The API route is deliberately local-first and runs generation synchronously. Move long-running work to Inngest and media to R2 before deploying it.

## Voice selection

The app reads voices available to the configured ElevenLabs account and uses voice labels as hints. Choose an Indian English voice from the account’s available voices; voice availability and voice-library access depend on the account plan. The app does not clone voices.

## First-pipeline boundaries

- No authentication, MongoDB persistence, R2 uploads, Inngest jobs, or public deployment yet.
- Projects are not retained in a database; generated artifacts stay under the local `public/generated/` folder until manually deleted.
- The generated visual scenes use simple shapes, labels, and text rather than generated footage or external image assets.
- Validate current provider terms, data handling, quotas, and the Remotion license before broader use.
