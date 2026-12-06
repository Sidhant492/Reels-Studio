# ReelStudio API Design

**Status:** Draft v0.1  
**Date:** 2026-12-06
**Base path:** /api/v1  
**Audience:** Frontend and backend engineering

## 1. Purpose and scope

This document defines the target versioned JSON API for the internal ReelStudio MVP. The current prototype also implements synchronous /api/generate, workspace-scoped Reel/job reads with media metadata reports, and authenticated local media delivery; see section 11.

The API is designed for the later UI work. Google Stitch can be used to explore the screens after the contracts and data model are reviewed; this document does not prescribe the visual design.

### Product constraints

- Invite-only team of the owner and a few approved members.
- Educational portrait Reels for Indian school and early-college students.
- Default target is 60–90 seconds, 9:16, 1080 × 1920 MP4.
- The API accepts a workspace voice profile, not an arbitrary provider voice ID.
- Gemini validates the script length before any ElevenLabs request. It allows one Gemini-only rewrite; ElevenLabs is called only after the word-count preflight passes.
- A post-TTS duration check remains. If the actual duration misses the range, do not automatically spend credits on another ElevenLabs call.

## 2. API conventions

- JSON request and response bodies use UTF-8 and application/json.
- All routes except health checks require a Better Auth session and active workspace membership.
- The server derives the workspace from the session. Clients do not choose a workspace ID for authorization.
- Use MongoDB ObjectIds serialized as strings in responses.
- Return a requestId on responses and errors so a failure can be traced through Next.js, Inngest, and provider logs.
- List endpoints use cursor pagination. Default page size is 20; maximum is 50.
- Dates use ISO 8601 UTC strings.
- No provider API key, raw provider response, or R2 object key is returned to the browser.

## 3. Authentication and authorization

Better Auth session cookies authenticate requests. Every record lookup includes the caller’s workspaceId. If a Reel, job, revision, asset, or voice profile is outside that workspace, return 404 to avoid exposing its existence.

Proposed roles:

| Role | Capabilities |
|---|---|
| owner | Manage members and voice profiles; create, generate, review, archive, and delete Reels |
| editor | Create and generate Reels; view workspace content |
| reviewer | View and approve or request changes on generated revisions |

State-changing requests must use the configured CSRF protection for cookie-authenticated routes. Public sign-up is disabled for the internal MVP.

## 4. Endpoints

| Method and path | Purpose | Success |
|---|---|---|
| GET /api/v1/voices | List enabled, team-approved workspace voice profiles | 200 |
| POST /api/v1/reels | Create a Reel draft from its topic and audience settings | 201 |
| GET /api/v1/reels | List Reels with cursor pagination and optional status filter | 200 |
| GET /api/v1/reels/:reelId | Read a Reel and its revision summaries | 200 |
| PATCH /api/v1/reels/:reelId | Edit a draft’s topic, audience, tone, or title | 200 |
| POST /api/v1/reels/:reelId/generations | Create a revision and start background generation | 202 |
| GET /api/v1/jobs/:jobId | Read job state and current stage | 200 |
| POST /api/v1/jobs/:jobId/cancel | Request cancellation at the next safe stage boundary | 202 |
| POST /api/v1/reels/:reelId/revisions/:revisionId/review | Approve or request changes | 200 |
| GET /api/v1/reels/:reelId/assets/:assetId/url | Get an authorized, short-lived media URL | 200 |

That is the target architecture. In the current prototype, POST /api/generate persists job state but runs the pipeline synchronously; Inngest dispatch is future work.

## 5. Request and response contracts

### List voice profiles

GET /api/v1/voices?language=en-IN&gender=female

Response:

~~~json
{
  "voices": [
    {
      "id": "voice-profile-id",
      "displayName": "Indian female narrator",
      "provider": "elevenlabs",
      "language": "en-IN",
      "accent": "Indian English",
      "gender": "female",
      "supportedModels": ["eleven_multilingual_v2"],
      "approvalStatus": "approved"
    }
  ],
  "requestId": "request-id"
}
~~~

Enabled profiles with approvalStatus=approved and a configured provider voice ID are returned. The initial Indian female and male profiles are synchronized from the team’s environment configuration and treated as team-approved. The API returns app profile IDs and metadata, never the provider voice IDs. It does not make an ElevenLabs request or independently verify provider availability; that check is deliberately outside this catalog endpoint.

### Create a Reel draft

POST /api/v1/reels

~~~json
{
  "topic": "How does a solar panel turn sunlight into electricity?",
  "audience": "Indian school and early-college students",
  "tone": "clear, friendly, and engaging",
  "language": "en-IN",
  "targetDurationSeconds": { "min": 60, "max": 90 }
}
~~~

Response: 201 Created

~~~json
{
  "reel": {
    "id": "reel-id",
    "status": "draft",
    "topic": "How does a solar panel turn sunlight into electricity?",
    "audience": "Indian school and early-college students",
    "tone": "clear, friendly, and engaging",
    "language": "en-IN",
    "targetDurationSeconds": { "min": 60, "max": 90 },
    "aspectRatio": "9:16",
    "createdAt": "2026-12-06T12:00:00Z",
    "updatedAt": "2026-12-06T12:00:00Z"
  },
  "requestId": "request-id"
}
~~~

Audience and tone may use server defaults. Language defaults to en-IN. The Reel is always a 9:16 portrait video with a fixed 60–90 second target; clients cannot widen the range. Creating a draft writes only a Reel record: it does not create a generation job or invoke Gemini or ElevenLabs.

### List Reels

GET /api/v1/reels?limit=20&status=draft&cursor=opaque-cursor

limit defaults to 20 and is capped at 50. status is optional. Archived Reels are omitted unless status=archived is requested. The response contains workspace-scoped summaries and a `nextCursor` for the next page.

### Read and edit a Reel

GET /api/v1/reels/:reelId returns the workspace Reel, current media/review metadata, and up to 50 revision summaries. PATCH accepts one or more of `title`, `topic`, `audience`, and `tone`. It only edits an unrevised draft. A generated or reviewed Reel returns 409; revision content is not overwritten by a draft edit.

### Start a generation

POST /api/v1/reels/:reelId/generations

Headers:

~~~text
Idempotency-Key: stable-client-generated-key
~~~

Body:

~~~json
{
  "voiceProfileId": "workspace-voice-profile-id"
}
~~~

Response: 202 Accepted

~~~json
{
  "reelId": "reel-id",
  "revisionId": "revision-id",
  "jobId": "job-id",
  "status": "queued",
  "statusUrl": "/api/v1/jobs/job-id",
  "requestId": "request-id"
}
~~~

The server checks workspace access and that the voice profile is approved and configured. Provider availability is not checked by the catalog or draft APIs. Generation remains a separate route and is not part of this implementation slice. The eventual worker should create the revision, job, and outbox event transactionally, and avoid duplicate charges for repeated idempotency keys.

### Read job status

GET /api/v1/jobs/:jobId

Response:

~~~json
{
  "id": "job-id",
  "reelId": "reel-id",
  "revisionId": "revision-id",
  "status": "running",
  "currentStep": "preflight",
  "progress": {
    "completedSteps": 1,
    "totalSteps": 6
  },
  "preflight": {
    "scriptWordCount": 181,
    "targetWordRange": { "min": 170, "max": 190 },
    "estimatedDurationSeconds": 77,
    "attempts": 1
  },
  "error": null,
  "updatedAt": "2026-12-05T12:00:15Z",
  "requestId": "request-id"
}
~~~

The preflight object is omitted until Gemini has produced a draft. Do not expose generated text in frequent polling responses; fetch the Reel revision when needed.

### Review a revision

POST /api/v1/reels/:reelId/revisions/:revisionId/review

~~~json
{
  "decision": "approve",
  "comment": "Clear explanation; ready for publishing."
}
~~~

decision is approve or request_changes. The caller must be an owner or reviewer. The response includes the updated review status, reviewer ID, timestamp, and comment. Editing or changing a script creates a new revision; approved history is preserved.

### Get a media URL

GET /api/v1/reels/:reelId/assets/:assetId/url

Response:

~~~json
{
  "url": "short-lived-signed-url",
  "expiresAt": "2026-12-05T12:10:00Z",
  "requestId": "request-id"
}
~~~

Before signing, verify the asset belongs to the requested Reel and workspace. The object key and R2 credentials stay server-side.

## 6. Error format

All errors use one stable shape:

~~~json
{
  "error": {
    "code": "SCRIPT_PREFLIGHT_FAILED",
    "message": "Gemini could not produce narration within the target word range. ElevenLabs was not called.",
    "retryable": true
  },
  "requestId": "request-id"
}
~~~

For asynchronous generation, GET /api/v1/jobs/:jobId returns HTTP 200 with status=failed and a stable error code. Never return raw provider bodies, stack traces, environment values, or authorization headers. Keep provider-specific details in sanitized server logs.

| HTTP status | Use |
|---|---|
| 400 | Malformed JSON or invalid request shape |
| 401 | Missing or expired session |
| 403 | Authenticated user lacks the required role |
| 404 | Resource is missing or belongs to another workspace |
| 409 | Idempotency conflict, invalid state transition, or generation already active |
| 422 | Invalid fields or a voice profile that is disabled or ineligible before generation |
| 429 | Per-user/workspace rate limit |
| 500 | Unexpected internal error |
| 502 | Upstream failure on a synchronous request; background job failures appear on the job resource |
| 503 | Required provider or workflow service unavailable |

Stable application error codes include VALIDATION_ERROR, VOICE_NOT_API_ELIGIBLE, SCRIPT_PREFLIGHT_FAILED, TTS_DURATION_OUT_OF_RANGE, PROVIDER_RATE_LIMITED, RENDER_FAILED, JOB_CANCELLED, and INTERNAL_ERROR.

## 7. Generation behavior and idempotency

A generation job moves through queued, planning, preflight, synthesizing, aligning, rendering, uploading, then succeeded. It can end in failed or cancelled.

1. Gemini returns a schema-valid plan.
2. The server counts only the narration obtained by joining scene narration in order.
3. The target word range is calculated from the selected voice profile’s estimatedWordsPerMinute. The current prototype uses 141 words per minute and targets 170–190 words, based on a measured sample.
4. If the count is outside the range, make at most one Gemini rewrite. If the second draft still fails, mark the job failed with SCRIPT_PREFLIGHT_FAILED and do not call ElevenLabs; the client reads this result from the job resource.
5. After preflight passes, call ElevenLabs once for that job. If actual voice duration is outside 60–90 seconds, store the returned audio when available, fail with TTS_DURATION_OUT_OF_RANGE, and do not automatically call ElevenLabs again.
6. Inngest retries transient failures at a completed-stage boundary. A client must create a new job explicitly to request another TTS generation.

The Idempotency-Key is scoped to the workspace and stored with the job. It prevents double-clicks and network retries from creating duplicate jobs. The generation page temporarily stores the key and its request payload in the current browser tab’s session storage. If the network fails or the response cannot be read, retry sends that same key and payload. A confirmed result or failure clears it; a new generation gets a fresh key.

## 8. Validation and limits

- topic: 4–800 trimmed characters.
- audience: up to 200 characters.
- tone: up to 200 characters.
- language: supported application locale, default en-IN.
- voiceProfileId: required for generation; must belong to the workspace and be enabled, approved, and configured. Provider availability is not independently verified by the catalog API.
- target duration: fixed at 60–90 seconds for v1.
- Maximum concurrent jobs per workspace: start with 2; tune after observing provider limits and rendering capacity.
- Maximum create/generate rate: set server-side per member and workspace; exact quotas are a deployment decision.

## 9. Persistence mapping

| API operation | MongoDB effect |
|---|---|
| Create Reel | Insert reels document |
| Start generation | Insert reel_revisions and generation_jobs documents; insert outbox_events record |
| Poll job | Read generation_jobs and latest preflight/revision summary |
| Read Reel | Read reels and authorized reel_revisions |
| Review revision | Update review metadata and Reel status |
| List voices | Synchronize the two environment-configured profiles, then read enabled, approved voice_profiles without calling the provider |
| Get asset URL | Read media_assets, check membership, sign the R2 object key |

All reads and writes include workspaceId. Inngest events carry record IDs, not API keys, media bytes, or full prompt contents.

## 10. Deferred endpoints

Scene-level edits, source-search/citation endpoints, Instagram publishing, user-facing account settings, billing, and public sign-up are deferred until the internal generation and review workflow is stable.

## References

- [Next.js Route Handlers](https://nextjs.org/docs/app/getting-started/route-handlers)
- [Better Auth MongoDB adapter](https://better-auth.com/docs/adapters/mongo)
- [Inngest durable execution](https://www.inngest.com/docs/platform-overview)
- [Cloudflare R2 presigned URLs](https://developers.cloudflare.com/r2/api/s3/presigned-urls/)





## 11. Implemented persistence endpoints

These endpoints are the current internal prototype surface. The initial `/api/v1` catalog and draft routes are implemented; generation, jobs, and asset routes in the target table above remain future work.

| Method and path | Purpose |
|---|---|
| POST `/api/generate` | Create a workspace Reel and generation job, run the pipeline, and return the saved Reel |
| GET `/api/reels?limit=50&cursor=...` | Return one workspace-scoped page of Reels, a continuation cursor, and total count; archived Reels are excluded |
| GET `/api/reels/:reelId` | Read the Reel’s current revision, media metadata reports, and available media URLs |
| POST `/api/reels/import` | Import account-scoped browser-saved Reels into MongoDB once |
| GET `/api/jobs/:jobId` | Read persisted job status, stages, preflight, usage, and sanitized error |
| GET `/api/media/:mediaId?kind=audio|video` | Stream an authorized workspace media file with byte-range support |
| POST /api/reels/:reelId/revisions/:revisionId/review | Save an owner/reviewer approval or change request and comment |
| POST `/api/reels/:reelId/regenerate` | Create a new Reel revision from an updated prompt and the saved reviewer feedback |
| GET `/api/v1/voices` | Return enabled, approved environment-configured workspace voices without provider requests |
| GET, POST `/api/v1/reels` | List paginated workspace Reels or create an ungenerated 9:16 draft |
| GET, PATCH `/api/v1/reels/:reelId` | Read a Reel with revision summaries or edit an unrevised draft |

The create page sends an `Idempotency-Key`. Repeating a successful key returns the existing Reel; repeating a key while its job is queued/running returns 409 with the job ID. A failed generation is stored with a failed job and Reel status; users need a new key to request another run.

The current pipeline is synchronous and capped by the route runtime. Job records are persistent and observable, but they are not yet dispatched to Inngest. Media metadata is in MongoDB; media bytes are local to the app host until R2 is connected.

The Projects page requests 50 Reels at a time and provides a “Load older Reels” control while more results exist. Cursor ordering uses `createdAt` plus the MongoDB `_id` tie-breaker so adjacent pages do not skip records with matching timestamps.


Generated Reels remain in needs_review until an owner or reviewer approves them. Requesting changes stores the reviewer comment and returns the Reel to draft.

When changes are requested, an owner or editor can submit an updated prompt to `/api/reels/:reelId/regenerate` with an `Idempotency-Key`. The server includes the stored reviewer comment in Gemini’s revision instructions and creates a new numbered revision on the same Reel. Previous revisions and media remain in history. Retrying an uncertain request with the same key reuses the same generation job.
