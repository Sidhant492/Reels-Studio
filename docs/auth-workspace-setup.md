# ReelStudio authentication and workspace setup

This milestone adds invite-only accounts, one MongoDB-backed team workspace, workspace membership checks, and private local media delivery.

## 1. Prepare MongoDB

Use MongoDB Atlas or a local replica set. The MongoDB URI and database name belong in `.env.local`, never in source control. The default database name is `reelstudio`.

If you use a standalone local MongoDB instance that does not support transactions, set:

```dotenv
BETTER_AUTH_MONGO_TRANSACTIONS=false
```

Atlas deployments normally support transactions; leave the setting at `true`.

## 2. Set up authentication

If `.env.local` does not exist, copy `.env.example` to create it. If it already exists, keep its Gemini and ElevenLabs credentials and add only the missing auth variables below:

- `BETTER_AUTH_SECRET`: a private random secret of at least 32 characters.
- `BETTER_AUTH_URL`: the exact app origin used in the browser, such as `http://localhost:3000` (no path).
- `REELSTUDIO_OWNER_EMAIL`: the first account and workspace owner.
- `REELSTUDIO_ALLOWED_EMAILS`: comma-separated team email allowlist that includes the owner.
- `REELSTUDIO_SIGNUP_INVITE_CODE`: a private random invite code of at least 16 characters.
- `REELSTUDIO_WORKSPACE_NAME`: the label shown in the app.
- `REELSTUDIO_WORKSPACE_SLUG`: stable workspace key using letters, numbers, and hyphens.

On Windows, generate a random value without installing a separate tool:

```powershell
node -e "console.log(require('node:crypto').randomBytes(32).toString('base64url'))"
```

Use a different generated value for the auth secret and invite code. Share the invite code only with approved team members. Restart `npm run dev` after changing environment values.

## 3. Create the owner account

Open `/sign-up` and create an account using the configured owner email and invite code. The first successful signup creates the workspace and an active owner membership. Later allowlisted signups join that workspace as editors.

A user must pass both checks to enter: their email must be on the allowlist, and they must know the invite code. The signup endpoint and database hook both enforce access. Sign-in is available at `/sign-in`.

## 4. What is protected

- App pages require a valid Better Auth session and active workspace membership.
- Reel generation, voice listing, and media delivery require the same active membership.
- Reel generation also checks the request origin and blocks reviewer-role accounts.
- Final MP3 and MP4 files are stored under the ignored `.data/generated` directory. The app streams them through an authenticated endpoint with byte-range support for video playback.
- Remotion temporarily reads narration from a random UUID-named file under `public/generated` while rendering; the pipeline removes it afterward. Startup media migration moves any leftover UUID-named file into private storage if a render was interrupted.
- Existing local generated files have been moved out of `public/generated`.

Better Auth stores users, sessions, accounts, and verification data in MongoDB. ReelStudio stores the `workspaces` and `workspace_members` collections in the same database.

## 5. Current persistence boundary

Workspace identity and membership are shared through MongoDB. Reel details and preferences are still stored in browser local storage, scoped to the signed-in account. They do not yet sync between browsers or appear automatically for other team members. Private generated media is accessible to active members of the single workspace.

Cloudflare R2, cross-device Reel records, password-reset email, account recovery, and admin-managed invitations remain future work.
