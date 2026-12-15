# ReelStudio Database Design

**Status:** Draft v0.1  
**Date:** 2026-12-05  
**Database:** MongoDB Atlas  
**Media store:** Private Cloudflare R2 in hosted deployments; local `.data` for development

## 1. Design goals

- Support one internal team workspace now, with workspace scoping so the data model can grow without mixing users’ content.
- Keep authentication records, product records, and media bytes in the systems best suited to them.
- Preserve every generated script/storyboard revision so a failed render or later correction does not overwrite prior work.
- Make generation jobs observable and retryable.
- Avoid storing provider secrets in MongoDB.

MongoDB stores structured metadata and workflow state. R2 stores MP3/MP4 bytes. Every media record stores an object key, not a public URL or file contents.

## 2. Identity and workspace model

Better Auth owns its authentication collections: user, session, account, and verification. Use the Better Auth MongoDB adapter and do not create a second copy of its user or session records.

Product data uses Mongo ObjectIds. Better Auth user IDs remain strings, referenced by userId and createdBy.

### workspaces

One workspace is enough for the initial team, but each product record should still carry workspaceId.

~~~json
{
  "_id": "ObjectId",
  "name": "ReelStudio Team",
  "createdBy": "better-auth-user-id",
  "createdAt": "Date",
  "updatedAt": "Date"
}
~~~

### workspace_members

A membership record authorizes an account to access one workspace.

~~~json
{
  "_id": "ObjectId",
  "workspaceId": "ObjectId",
  "userId": "better-auth-user-id",
  "role": "owner | editor | reviewer",
  "status": "active | invited | disabled",
  "addedBy": "better-auth-user-id",
  "createdAt": "Date",
  "updatedAt": "Date"
}
~~~

Keep sign-in eligibility and workspace access separate: an authenticated user must still have an active membership.

## 3. Product collections

### voice_profiles

Workspace-level catalog of selectable providers’ voices. The MVP synchronizes the Indian female and male profiles from environment configuration when the catalog is first read. This synchronization performs no provider request. `approvalStatus=approved` means the team has configured the profile; it does not claim that the provider voice ID was checked against ElevenLabs. Provider IDs stay server-side and are never returned by the voice-list API.

~~~json
{
  "_id": "ObjectId",
  "workspaceId": "ObjectId",
  "profileKey": "indian-female",
  "displayName": "Indian female narrator",
  "provider": "elevenlabs",
  "providerVoiceId": "provider voice ID",
  "sourceType": "environment | designed | default | library | other",
  "language": "en-IN",
  "accent": "Indian English",
  "gender": "female",
  "supportedModels": ["eleven_multilingual_v2"],
  "estimatedWordsPerMinute": 141,
  "speechRateCalibratedAt": "Date | null",
  "approvalStatus": "pending | approved | blocked",
  "approvalSource": "team_configuration | owner",
  "enabled": true,
  "createdBy": "better-auth-user-id",
  "createdAt": "Date",
  "updatedAt": "Date"
}
~~~

Allow two labels to point to the same provider ID if needed; do not make providerVoiceId unique. Only approved, enabled profiles with a configured providerVoiceId appear in the catalog. The v1 route synchronizes environment-configured IDs and never calls ElevenLabs. API keys stay in server environment configuration.

### reels

The stable, user-facing record for one requested explainer.

~~~json
{
  "_id": "ObjectId",
  "workspaceId": "ObjectId",
  "createdBy": "better-auth-user-id",
  "title": "How Solar Panels Make Electricity",
  "topic": "User prompt",
  "audience": "Indian school and early college students",
  "tone": "clear, friendly, and engaging",
  "language": "en-IN",
  "targetDurationSeconds": { "min": 60, "max": 90 },
  "aspectRatio": "9:16",
  "status": "draft | generating | needs_review | ready | failed | needs_media | archived | deleting",
  "currentRevisionId": "ObjectId | null",
  "currentJobId": "ObjectId | null",
  "createdAt": "Date",
  "updatedAt": "Date",
  "archivedAt": "Date | null"
}
~~~

Store the original topic separately from generated narration so a user can see what they asked for and what the system produced.

### reel_revisions

A revision is an immutable snapshot of the prompt and generated plan. Corrections create a new revision rather than modifying approved history.

~~~json
{
  "_id": "ObjectId",
  "workspaceId": "ObjectId",
  "reelId": "ObjectId",
  "version": 1,
  "generationJobId": "ObjectId | null",
  "promptSnapshot": {
    "topic": "Original or revised topic",
    "audience": "Indian school and early college students",
    "tone": "clear, friendly, and engaging",
    "revisionInstructions": "Reviewer feedback addressed by this version, when applicable"
  },
  "promptVersion": "reel-plan-v1",
  "voiceProfileSnapshot": {
    "profileId": "ObjectId",
    "provider": "elevenlabs",
    "providerVoiceId": "provider voice ID",
    "modelId": "eleven_multilingual_v2"
  },
  "title": "Generated title",
  "script": "Complete spoken narration",
  "scenes": [
    {
      "sceneId": "stable scene identifier",
      "heading": "The sunlight reaches the cell",
      "narration": "Scene narration",
      "onScreenText": "Short phone-readable text",
      "visualType": "process | cycle | compare | concept",
      "visualLabels": ["Sunlight", "Silicon cell"],
      "startSeconds": 0,
      "endSeconds": 12.7
    }
  ],
  "sourceReferences": [],
  "preflight": {
    "status": "passed",
    "scriptWordCount": 185,
    "targetWordRange": { "min": 170, "max": 190 },
    "estimatedWordsPerMinute": 141,
    "estimatedDurationSeconds": 78.8,
    "attempts": 1,
    "checkedAt": "Date"
  },
  "actualDurationSeconds": 78.8,
  "review": {
    "status": "pending | approved | changes_requested",
    "reviewedBy": null,
    "reviewedAt": null,
    "comment": null
  },
  "createdBy": "better-auth-user-id",
  "createdAt": "Date"
}
~~~

sourceReferences is reserved for citations if source retrieval is added. The current prototype does not retrieve or verify sources.

### generation_jobs

One job represents one requested generation attempt and is the source of truth for progress and errors.

~~~json
{
  "_id": "ObjectId",
  "workspaceId": "ObjectId",
  "reelId": "ObjectId",
  "revisionId": "ObjectId | null",
  "requestedBy": "better-auth-user-id",
  "idempotencyKey": "client-generated stable key",
  "status": "queued | running | succeeded | failed | cancelled",
  "currentStep": "planning | preflight | synthesizing | aligning | rendering | recording_media | null",
  "steps": [
    {
      "name": "synthesizing",
      "status": "pending | running | succeeded | failed | skipped",
      "attempts": 0,
      "startedAt": null,
      "completedAt": null,
      "artifactIds": []
    }
  ],
  "providerRequestIds": {
    "gemini": null,
    "elevenlabs": null
  },
  "usage": {
    "geminiTokens": null,
    "elevenlabsCharacters": null,
    "estimatedCost": null,
    "currency": null
  },
  "error": {
    "code": null,
    "message": null,
    "retryable": null
  },
  "createdAt": "Date",
  "startedAt": null,
  "completedAt": null,
  "updatedAt": "Date"
}
~~~

The preflight word count and estimate are stored before TTS. The preferred target is 170–190 words; shorter narration passes when its estimated duration is 60–90 seconds at the selected voice rate. A bounded Gemini rewrite may correct drafts outside the safe duration window or above the preferred maximum. No ElevenLabs request is made until preflight passes. Store sanitized provider errors and request IDs for support. Never store API keys or raw authorization headers. Keep event payloads small: send record IDs to Inngest, not the whole prompt or media.

### media_assets

One document describes one file in R2. It may represent narration, a rendered Reel, a thumbnail, or captions.

~~~json
{
  "_id": "ObjectId",
  "workspaceId": "ObjectId",
  "reelId": "ObjectId",
  "revisionId": "ObjectId | null",
  "generationJobId": "ObjectId | null",
  "kind": "audio | video | thumbnail | captions",
  "storage": {
    "provider": "local | r2",
    "bucket": "private media bucket",
    "objectKey": "workspaces/.../reel.mp4"
  },
  "contentType": "video/mp4",
  "byteSize": 10454664,
  "sha256": "hex digest",
  "durationSeconds": 78.8,
  "width": 1080,
  "height": 1920,
  "codec": "h264",
  "createdAt": "Date",
  "deletedAt": null
}
~~~

Use deterministic object-key components such as:

workspaces/{workspaceId}/reels/{reelId}/revisions/{revisionId}/{generationJobId}/video.mp4

Do not put user email addresses or prompts in object keys. Issue short-lived signed URLs only after an authorization check.

### instagram_connections

One workspace connection for its Instagram professional account. Store the Instagram user ID, client business ID, Unified Login configuration ID, login-flow marker, and non-secret profile details, plus the Business Integration System User access token encrypted with AES-256-GCM. Keep the app secret in environment configuration. The OAuth state is signed, time-limited, cookie-bound, and scoped to the workspace owner. Legacy Instagram Login connections are retained but require reconnection before workers use them.

### instagram_publications

One record per approved Reel revision, enforced by a unique `(workspaceId, revisionId)` index. Store the Instagram user ID that was connected when queued, caption, private R2 object key, Meta container ID, published media ID/permalink, status, timestamps, and sanitized error. Every worker call verifies that the workspace is still connected to the pinned Instagram user before using its token. States are `queued`, `processing`, `publishing`, `published`, `failed`, and `uncertain`. Never store plaintext access tokens or signed URLs. Mark a publish attempt uncertain if the provider may have accepted it but the response was lost; do not automatically retry an ambiguous publication.
### outbox_events

Recommended for reliable event delivery between MongoDB and Inngest. Create the job and an outbox event in the same MongoDB transaction. A dispatcher sends pending events and marks them delivered; retries use a stable event ID.

~~~json
{
  "_id": "ObjectId",
  "eventKey": "generation-requested:{jobId}",
  "eventName": "reel/generation.requested",
  "payload": {
    "workspaceId": "ObjectId",
    "jobId": "ObjectId"
  },
  "status": "pending | delivered | failed",
  "attempts": 0,
  "nextAttemptAt": "Date",
  "createdAt": "Date",
  "deliveredAt": null
}
~~~

If the initial deployment omits an outbox, keep queued jobs discoverable so a scheduled reconciliation task can re-enqueue jobs that were saved but not dispatched.

## 4. Relationships

~~~mermaid
erDiagram
  USER ||--o{ WORKSPACE_MEMBER : joins
  WORKSPACE ||--o{ WORKSPACE_MEMBER : has
  WORKSPACE ||--o{ REEL : owns
  REEL ||--o{ REEL_REVISION : versions
  REEL ||--o{ GENERATION_JOB : generates
  REEL_REVISION ||--o{ MEDIA_ASSET : produces
  GENERATION_JOB ||--o{ MEDIA_ASSET : records
  WORKSPACE ||--o{ VOICE_PROFILE : configures
~~~

Every product query must include workspaceId in addition to the document ID. Do not rely on a random ObjectId as an access-control check.

## 5. Indexes

| Collection | Index |
|---|---|
| Better Auth collections | Let the MongoDB adapter create its declared unique and lookup indexes |
| workspace_members | Unique (workspaceId, userId); lookup (userId, status) |
| voice_profiles | Unique (workspaceId, profileKey); catalog lookup (workspaceId, enabled, approvalStatus, gender, displayName) |
| reels | (workspaceId, createdAt descending); (workspaceId, updatedAt descending, _id descending); (workspaceId, status, updatedAt descending, _id descending) |
| reel_revisions | Unique (reelId, version); (workspaceId, reelId, createdAt descending) |
| generation_jobs | Unique (workspaceId, idempotencyKey); (workspaceId, status, createdAt); (reelId, createdAt descending) |
| media_assets | (workspaceId, reelId, revisionId); unique (generationJobId, kind) where only one asset of that kind is expected |
| instagram_connections | Unique (workspaceId) |
| instagram_publications | Unique (workspaceId, revisionId); (workspaceId, reelId, createdAt descending) |
| outbox_events | Unique eventKey; (status, nextAttemptAt) |

MongoDB Atlas supports transactions for future atomic outbox/job flows. The current prototype uses compensating cleanup around related writes and does not yet create outbox events. Never call Gemini, ElevenLabs, Inngest, R2, or Remotion inside a transaction.

## 6. API persistence and access patterns

The API uses the collections above as follows:

| API operation | Collections and behavior |
|---|---|
| Create a Reel draft | Insert a workspace-scoped reels document with the authenticated user as createdBy |
| Start generation | Create a Reel and generation_jobs record before the pipeline; add the immutable prompt/script snapshot after Gemini preflight passes |
| Poll a job | Read generation_jobs by workspaceId and jobId; include persisted steps, preflight metrics, usage, and failure status |
| Read a Reel | Read reels, the current reel_revisions snapshot, and media_assets within the caller’s workspace |
| Review a revision | Update review metadata on the revision and the Reel status |
| List voices | Synchronize environment-configured profiles and read enabled, approved voice_profiles; do not query ElevenLabs |
| Get a media link | Read media_assets, check workspace access, and stream local media or sign an R2 URL |
| Connect Instagram | Store one encrypted Instagram professional-account token per workspace |
| Publish approved revision | Insert/claim instagram_publications, create and poll a Meta media container, then record the published media ID |

A generation request uses a workspace-scoped idempotency key. A repeated request returns the original job and dispatches the same stable Inngest event ID, while a database claim prevents a duplicate workflow from claiming the job twice. Whole-workflow automatic retries are disabled so an uncertain provider outcome does not automatically repeat a paid ElevenLabs request. There is no transactional outbox yet; a saved but undispatched job can be safely re-dispatched by retrying its request.

The prototype exposes `/api/generate`, `/api/voices`, MongoDB-backed `/api/reels` and `/api/jobs`, plus versioned voice catalog, Reel draft/list/detail/edit/generate, job status, and cancellation routes. The Inngest worker is registered at `/api/inngest` and updates these same workspace-scoped collections.
## 7. Lifecycle, deletion, and retention

- A new generation creates a new reel_revisions document and generation_jobs document. It does not overwrite a previous revision.
- Archiving a Reel hides it from the default list; it does not immediately delete its files.
- Deletion should be a background operation: authorize the request, mark the Reel as deleting, delete its R2 objects, then remove or anonymize metadata according to the agreed retention policy.
- Do not add a TTL index for Reels, revisions, jobs, or assets until the team decides how long generated content must remain available.
- R2 object deletion and MongoDB metadata deletion are separate operations, so deletion must be idempotent and retryable.

## 8. Decisions to confirm before implementation

1. Retention period for prompts, scripts, MP3s, and MP4s.
2. Review rule implemented: owners and reviewers may approve a Reel or request changes.
3. Whether job and generation-cost history must be retained permanently.
4. Citation fields and source validation requirements for educational content.






## 9. Implemented persistence slice

The authenticated prototype now uses MongoDB for the shared workspace, Reels, revisions, generation jobs, and media metadata. It creates workspace-scoped indexes for list/detail access, revision versioning, idempotency keys, and media lookup. Authentication data remains managed by Better Auth.

Generation routes save a queued job and return after Inngest accepts the event. The worker atomically claims queued jobs, then persists named planning, preflight, synthesizing, aligning, rendering, and media-recording stages. The job stores the preflight result, revision snapshot, provider usage/request ID, media records, and final Reel/job status. `GET /api/jobs/:jobId` and `GET /api/v1/jobs/:jobId` return step progress; only running jobs are eligible for stale-job recovery, so queue delay does not expire a saved job. Automatic whole-workflow retries are disabled to avoid duplicate paid provider calls if a provider result is uncertain. Cancellation marks the job cancelled and signals Inngest; an in-flight stage can finish before cancellation takes effect.

Each media_assets record includes the workspace, Reel, revision, job, media ID, content type, byte size, SHA-256 checksum, duration, and video dimensions/codec. Local development stores files under `.data/generated`; production stores media in private R2. Existing browser-saved Reels are imported into the workspace the first time Projects loads. Legacy imports have no synthetic generation job; their revision and available media are marked as imported history.

For Vercel, generation staging uses `/tmp`, resumable speech/audio/video artifacts use private R2, and rendering runs in Vercel Sandbox. Temporary artifacts are removed after generation; Reel media remains in R2 until the Reel is deleted.

Review workflow: a generated Reel enters needs_review; an owner or reviewer can approve it to ready or request changes, which returns the Reel to draft. An owner or editor can then submit a new prompt through `/api/reels/:reelId/regenerate`; the server adds the stored review comment to the prompt snapshot and creates a new immutable revision on the same Reel. The earlier revision and media remain intact.

## 10. UI persistence and production safeguards (2026-12-08)

- `user_preferences` stores `{ workspaceId, userId, preferences, createdAt, updatedAt }` with a unique `(workspaceId, userId)` index. Audience, tone, and approved default voice are read and written through authenticated `/api/preferences` routes. Existing browser preferences and projects are migrated only after their corresponding server write succeeds.
- `api_rate_limits` stores hashed per-member/action/window counters with an `expiresAt` TTL index. Full and scene generation entry points share a limit of five requests per member per ten minutes; if MongoDB cannot check the limit, generation fails closed with 503.
- Gemini input/output token counts and ElevenLabs characters are saved to generation jobs. Optional per-unit USD rates produce an estimate; all three provider rates are required before cost is shown.
- `usage_events` stores only workspace-scoped status, provider unit counts, and cost fields after a Reel is deleted. It contains no prompt, script, member ID, or media URL, so usage totals survive content deletion without retaining deleted content.
- Reel deletion marks the record `deleting`, removes private media and temporary generation artifacts, then removes revisions, jobs, and the Reel. A failed cleanup stays visible and can be retried. Active generation must be cancelled or finish first. Deletion is user initiated; no automatic expiry is configured until a retention period is chosen.
