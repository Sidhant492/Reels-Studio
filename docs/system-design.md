# ReelStudio System Design

**Status:** Draft v0.1  
**Date:** 2026-12-05  
**Audience:** Engineering and product

## 1. Purpose and scope

ReelStudio turns a topic or teaching note into a short, narrated educational Reel that a small team reviews before Instagram publication.

### Working assumptions

- Initial users are the owner and 2–3 approved teammates. This is an internal tool, not a public SaaS launch.
- The target audience is Indian school and early-college students.
- A finished Reel is 60–90 seconds, portrait 9:16, 1080 × 1920, MP4/H.264 with AAC audio. A separate MP3 is retained for review.
- Voice selection uses synthetic, API-eligible voices. Instagram API with Unified Login connects a team-owned professional account; publishing begins only after a teammate approves the revision.
- Every generated Reel is reviewed by a teammate before it is published.

## 2. Current prototype

The current project is a Next.js App Router application with an authenticated workspace, MongoDB persistence, and an Inngest-backed generation workflow:

1. The browser creates or selects a Reel draft, then submits a generation request with an approved workspace voice profile and an idempotency key.
2. The route saves the job and revision metadata in MongoDB, sends an event containing only workspace/Reel/job IDs, and returns 202.
3. The Inngest function claims the queued job, loads its prompt and voice snapshot, and runs named durable steps.
4. Gemini returns a structured script and scene plan; preflight checks the narration length before ElevenLabs is called.
5. ElevenLabs generates narration and character timing; the pipeline maps scenes to the timing and renders the portrait composition with Remotion.
6. Job status and media metadata are saved in MongoDB; media and intermediate speech artifacts are currently written to private local `.data` storage.

The local workflow is durable at the Inngest stage level and has persistent job status, authentication, and workspace-scoped MongoDB records. Automatic whole-workflow retries are disabled to avoid spending provider credits again after an uncertain provider response. The approved voice endpoint uses environment-configured aliases and does not query ElevenLabs. Media remains local and the renderer uses local Remotion; the app is not ready for stateless multi-instance deployment until artifacts move to durable object storage and rendering runs in suitable remote compute.

## 3. Proposed target architecture

Keep Next.js as the product UI and API boundary. Move generation into a durable background workflow. Store records in MongoDB Atlas and media bytes in a private Cloudflare R2 bucket.

~~~mermaid
flowchart LR
  U[Approved teammate] --> UI[Next.js UI]
  UI --> API[Next.js Route Handlers]
  API --> AUTH[Better Auth session and workspace check]
  API --> DB[(MongoDB Atlas)]
  API -->|generation requested: IDs only| Q[Inngest]
  Q --> G[Gemini: plan and script]
  Q --> E[ElevenLabs: narration and timing]
  Q --> R[Remotion render in Vercel Sandbox]
  R --> Q
  Q -->|MP3 and MP4| R2[(Private Cloudflare R2)]
  Q -->|status, revisions, asset metadata| DB
  UI -->|poll job and reel status| API
  API -->|short-lived authorized URL| R2
~~~

### Component responsibilities

- **Next.js UI and Route Handlers:** authenticate the request, check workspace membership, validate inputs, create records, return job status, and issue authorized media URLs.
- **Better Auth:** manage sign-in and sessions. Restrict access to invited or allow-listed teammates.
- **MongoDB Atlas:** store users’ workspace membership, Reels, immutable revisions, job progress, voice profiles, and media metadata. It does not store video or audio bytes.
- **Inngest:** run the generation workflow outside the web request. Keep each stage durable so a retry can resume from the failed stage rather than repeating completed work.
- **Gemini:** return schema-validated script and scene-plan JSON. Treat model output as data; never execute model-produced code.
- **ElevenLabs:** synthesize narration and return timing data. Use only voice IDs verified for the configured account and API plan; a voice visible in the web library is not automatically API-eligible.
- **Vercel Sandbox and Remotion:** render the versioned, application-owned composition in an isolated, temporary environment. Transfer inputs and outputs explicitly; the sandbox is compute, not durable storage.
- **Cloudflare R2:** hold generated MP3/MP4 files in a private bucket. The server returns short-lived signed URLs after checking access.

## 4. Generation workflow

1. **Create request:** validate topic, audience, tone, target duration, and enabled voice profile. Create a Reel, a revision, and a queued job. Use an idempotency key so a double-click does not start duplicate work.
2. **Plan and preflight:** ask Gemini for the preferred 170–190 spoken words (target 180), based on the current voice sample of 185 words in 78.8 seconds, or about 141 words per minute. Validate the schema and count only joined scene narration. Accept a shorter draft immediately when its estimated duration remains 60–90 seconds; allow one Gemini-only rewrite for drafts outside that safe window or above the preferred maximum. Do not call ElevenLabs until preflight passes.
3. **Synthesize:** call ElevenLabs with the selected provider voice ID. Save the returned audio and timing as a job artifact. Record the provider request ID and usage metadata when available.
4. **Align:** map scene boundaries to character timestamps. Use normalized text offsets rather than raw substring matching so punctuation and whitespace do not break alignment.
5. **Check duration:** use actual audio timing as the final source of truth. If it is outside 60–90 seconds, preserve the audio and report its measured duration; do not automatically call ElevenLabs again. Do not start Remotion with an out-of-range file.
6. **Render:** create an ephemeral sandbox, render the approved composition with the saved inputs, and verify the MP4 exists and has the expected aspect ratio, dimensions, codec, and duration.
7. **Store and complete:** upload artifacts to R2, insert media metadata in MongoDB, then mark the job and Reel revision complete.
8. **Review:** the UI shows the MP4, audio, script, scene list, duration, and generation status. An owner or reviewer can approve or request a new revision. Approval queues the current Reel revision to the connected Instagram professional account through a separate durable Inngest workflow.

Each stage should persist its result before the next stage starts. Retrying a render must not repeat Gemini or TTS work.

## 5. Proposed API surface

These are design targets; route names can be adjusted during implementation.

| Route | Purpose |
|---|---|
| POST /api/v1/reels | Create a Reel draft; return the Reel ID |
| GET /api/v1/reels | List the caller’s workspace Reels |
| GET /api/v1/reels/:reelId | Return Reel, revisions, and authorized preview links |
| PATCH /api/v1/reels/:reelId | Edit draft topic, audience, tone, or title |
| POST /api/v1/reels/:reelId/generations | Create a revision and enqueue background generation |
| GET /api/v1/jobs/:jobId | Return stage, progress, and safe error details |
| POST /api/v1/jobs/:jobId/cancel | Mark the job cancelled and signal Inngest |
| GET /api/v1/voices | Return enabled, account-verified voice profiles |

See docs/api-design.md for request/response schemas, errors, roles, and idempotency behavior.

Generation requests return promptly with 202 Accepted and a job ID. The UI polls the job endpoint. Cancellation takes effect between durable stages; an active provider/render stage can finish first. The Inngest route is `/api/inngest` and local development uses the Inngest Dev Server.

## 6. Job state

Job states:

queued → planning → preflight → synthesizing → aligning → rendering → recording_media → succeeded

Terminal alternatives are failed and cancelled. A job also stores the current step, attempt number, step timestamps, and a sanitized error code/message. The Reel itself has a separate lifecycle: draft, generating, needs_review, ready, or archived.

## 7. Security and privacy

- Require an authenticated session and workspace membership for every read and write.
- Keep Gemini, ElevenLabs, MongoDB, R2, and Vercel credentials on the server. Never send secrets in browser responses or Inngest event payloads; events should contain record IDs only.
- Keep the R2 bucket private. Treat signed URLs as bearer credentials and give them short expirations.
- Use the Vercel Sandbox for rendering only. Do not give it production database credentials or unnecessary secrets.
- Store the minimum user information needed. Define media and prompt retention before adding automatic deletion.
- Keep API errors safe for display; do not persist raw headers, API keys, or full provider responses.

## 8. Reliability and observability

- Use a stable Inngest event ID, job-scoped idempotency, an atomic queued-job claim, and named durable steps to prevent duplicate work.
- Automatic full-workflow retries are currently disabled because a provider timeout can leave a paid TTS request's outcome uncertain. A terminal failure requires an explicit new job; a queued dispatch can be safely retried with the original key.
- Persist completed stage outputs so replays can reuse them. Provider APIs do not offer guaranteed exactly-once semantics when a worker stops after a provider accepts a request but before the result is saved.
- Record per-stage duration, provider request ID, model ID, voice profile ID, byte size, and usage/cost metadata. Redact credentials and avoid unnecessary prompt logging.
- Because MongoDB writes and Inngest event delivery are not one atomic operation, either add an outbox collection or make queued jobs discoverable by a reconciliation task.
- Alert or surface jobs stuck beyond an agreed threshold; allow an operator to retry or cancel them.

## 9. Rollout

1. **Internal MVP:** invite-only auth, one workspace, persistent jobs/revisions/assets, Inngest workflow, private R2, remote Remotion rendering, status and review UI. The first pieces are implemented locally; R2 and remote rendering are still required before production hosting.
2. **Review improvements:** edit script or one scene, regenerate only the affected stages, compare revisions, and retain an approval state.
3. **Broader product:** source citations for educational claims, multiple workspaces, account-level voice connections, retention controls, and billing only after the internal workflow is reliable. Instagram publishing is implemented for one workspace account.

## 10. Open decisions

- The initial preflight uses 170–190 words, calibrated from one 185-word narration that rendered to 78.8 seconds. How should speaking rate be recalibrated when a voice profile changes?
- Which email addresses are allowed to sign in, and who can invite teammates?
- What is the required review/approval rule before a video leaves the team?
- Should the product retrieve and display citations for all educational topics, or only selected categories?
- How long should prompts, scripts, audio, and videos be retained?
- Should voice profiles be shared across the workspace, or configured per member?
- What monthly render volume and maximum concurrent jobs should the first deployment support?
- Current ElevenLabs credentials are configured for TTS, but the voice-list request returned a missing voices_read permission. For the first version, use an admin-maintained allow-list of API-verified voice IDs or add that read permission if dynamic discovery is required.

## References

- [Next.js Route Handlers](https://nextjs.org/docs/app/getting-started/route-handlers)
- [Better Auth MongoDB adapter](https://better-auth.com/docs/adapters/mongo)
- [Inngest durable execution](https://www.inngest.com/docs/platform-overview) and [retries](https://www.inngest.com/docs/durable-execution/guides-and-advanced/error-handling/retries)
- [Vercel Sandbox](https://vercel.com/docs/sandbox)
- [Cloudflare R2 presigned URLs](https://developers.cloudflare.com/r2/api/s3/presigned-urls/)
- [Remotion server-side renderer](https://www.remotion.dev/docs/ssr)




