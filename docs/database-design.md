# ReelStudio Database Design

**Status:** Draft v0.1  
**Date:** 2026-12-05  
**Database:** MongoDB Atlas  
**Media store:** Private Cloudflare R2 bucket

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

Workspace-level catalog of selectable providers’ voices. This replaces hard-coded female/male environment aliases. A voice ID is an identifier, not a credential.

~~~json
{
  "_id": "ObjectId",
  "workspaceId": "ObjectId",
  "profileKey": "indian-female-narrator",
  "displayName": "Indian female narrator",
  "provider": "elevenlabs",
  "providerVoiceId": "provider voice ID",
  "sourceType": "designed | default | library | other",
  "language": "en-IN",
  "accent": "Indian English",
  "gender": "female",
  "supportedModels": ["eleven_multilingual_v2"],
  "estimatedWordsPerMinute": 141,
  "speechRateCalibratedAt": "Date | null",
  "apiEligibility": "pending | verified | blocked",
  "verifiedAt": "Date | null",
  "enabled": true,
  "createdBy": "better-auth-user-id",
  "createdAt": "Date",
  "updatedAt": "Date"
}
~~~

Allow two labels to point to the same provider ID if needed; do not make providerVoiceId unique. Only apiEligibility verified profiles should appear in the generation selector. Eligibility is account- and plan-specific, so recheck it when the provider account or plan changes. API keys stay in server environment configuration.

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
  "status": "draft | generating | needs_review | ready | archived",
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
  "generationJobId": "ObjectId",
  "promptSnapshot": {
    "topic": "Original or revised topic",
    "audience": "Indian school and early college students",
    "tone": "clear, friendly, and engaging"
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
  "revisionId": "ObjectId",
  "requestedBy": "better-auth-user-id",
  "idempotencyKey": "client-generated stable key",
  "status": "queued | running | succeeded | failed | cancelled",
  "currentStep": "planning | preflight | synthesizing | aligning | rendering | uploading | null",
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

The preflight word count and estimate are stored before TTS. A bounded Gemini rewrite may correct an out-of-range draft; no ElevenLabs request is made until a draft passes. Store sanitized provider errors and request IDs for support. Never store API keys or raw authorization headers. Keep event payloads small: send record IDs to Inngest, not the whole prompt or media.

### media_assets

One document describes one file in R2. It may represent narration, a rendered Reel, a thumbnail, or captions.

~~~json
{
  "_id": "ObjectId",
  "workspaceId": "ObjectId",
  "reelId": "ObjectId",
  "revisionId": "ObjectId",
  "generationJobId": "ObjectId",
  "kind": "audio | video | thumbnail | captions",
  "storage": {
    "provider": "r2",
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
| voice_profiles | Unique (workspaceId, profileKey); lookup (workspaceId, enabled) |
| reels | (workspaceId, updatedAt descending); (workspaceId, status, updatedAt descending) |
| reel_revisions | Unique (reelId, version); (workspaceId, reelId, createdAt descending) |
| generation_jobs | Unique (workspaceId, idempotencyKey); (workspaceId, status, createdAt); (reelId, createdAt descending) |
| media_assets | (workspaceId, reelId, revisionId); unique (generationJobId, kind) where only one asset of that kind is expected |
| outbox_events | Unique eventKey; (status, nextAttemptAt) |

MongoDB Atlas is a replica set, which allows transactions for atomic creation of the Reel, revision, job, and outbox event. Keep transactions short and do not call Gemini, ElevenLabs, Inngest, R2, or Remotion inside a database transaction.

## 6. API persistence and access patterns

The API uses the collections above as follows:

| API operation | Collections and behavior |
|---|---|
| Create a Reel draft | Insert a reels document with the authenticated user as createdBy |
| Start generation | In one short transaction, create a reel_revisions snapshot, generation_jobs record, and outbox_events record |
| Poll a job | Read generation_jobs by workspaceId and jobId; include preflight metrics after planning completes |
| Read a Reel | Read reels and its revisions within the caller’s workspace |
| Review a revision | Update review metadata on the revision and the Reel status |
| List voices | Read enabled voice_profiles with apiEligibility=verified; do not query ElevenLabs on each request |
| Get a media link | Read media_assets, check workspace access, and return a short-lived R2 signed URL |

A generation request uses a workspace-scoped idempotency key. A repeated request returns the original job and must not start a second ElevenLabs call. The outbox dispatcher sends the Inngest event after the database transaction commits.

The current prototype uses synchronous /api/generate and /api/voices routes. These are not the target contracts; the versioned API is the implementation target for the authenticated internal workflow.
## 7. Lifecycle, deletion, and retention

- A new generation creates a new reel_revisions document and generation_jobs document. It does not overwrite a previous revision.
- Archiving a Reel hides it from the default list; it does not immediately delete its files.
- Deletion should be a background operation: authorize the request, mark the Reel as deleting, delete its R2 objects, then remove or anonymize metadata according to the agreed retention policy.
- Do not add a TTL index for Reels, revisions, jobs, or assets until the team decides how long generated content must remain available.
- R2 object deletion and MongoDB metadata deletion are separate operations, so deletion must be idempotent and retryable.

## 8. Decisions to confirm before implementation

1. Retention period for prompts, scripts, MP3s, and MP4s.
2. Whether reviewers can approve a Reel or only request changes.
3. Whether voice profiles are workspace-wide or per user/provider connection.
4. Whether job and generation-cost history must be retained permanently.
5. Citation fields and source validation requirements for educational content.




