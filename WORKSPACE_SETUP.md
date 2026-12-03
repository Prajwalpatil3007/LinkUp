# LinkUp Project Workspace

This upgrade extends the existing LinkUp application. React, Vite, Express, Firebase Authentication, the existing User and Project models, branding, homepage and navigation remain in use. Workspace data lives in project-scoped MongoDB collections; users and projects are not duplicated.

## Development plan and implementation

1. Inspect the existing project, authentication, model adapter and design tokens.
2. Extend Project with dates, visibility, cover image, technologies and a reviewed showcase. Normalize the model adapter to return the plain records expected by existing controllers.
3. Add project-scoped models, membership middleware, role checks, input validation, activity logs, notifications and private file endpoints.
4. Integrate a lazy-loaded workspace at `/projects/:id/workspace/:module?` with the existing Projects section. New projects open their workspace; accepted members enter through the project detail page.
5. Implement tasks, subtasks, checklists, dependencies, discussions, live group/direct chat, document versions, milestones/calendar, meetings and task-based analytics.
6. Add encrypted GitHub OAuth, backend AI drafts, team invitations, settings and reviewed public publishing.
7. Test both adapters, multiple user roles, project isolation, real-time transport, file access, publishing and lifecycle actions. Check the UI in the browser at desktop and mobile sizes.

## Run locally

Use Node.js 22 or 24 LTS. From the repository root:

```sh
npm run install:all
```

Copy `server/.env.example` to `server/.env` and configure Firebase Admin with a service account JSON or Google Application Default Credentials. Copy Firebase web app settings into `client/.env.local`. Enable Firebase Email/Password sign-in, authorize the app domain, and set the custom verification/password-reset email action handler to `https://<your-app-domain>/verify-email`. MongoDB is recommended. The JSON datastore and private local upload directory are available only for development. Then:

```sh
npm run build
npm start --prefix server
```

Open `http://localhost:5000`. Alternatively run `npm run server` and `npm run client` in separate terminals. The Vite proxy forwards `/api` to port 5000. For Socket.IO during separate Vite development, set `VITE_REALTIME_URL=http://localhost:5000` in `client/.env.local` before starting Vite. The standalone built server needs no realtime override.

Local demo accounts use the pre-existing seed workflow. They are development-only and must not be seeded into a public production database.

## Production deployment

The supplied GitHub connection has read-only repository access. This delivery does not push to the friend's repository or change its live Render/Vercel deployments. The owner must review and apply the source, then redeploy both services.

1. Back up the production database. Use a staging MongoDB database to verify the upgrade first.
2. In Render, use `server/` as Root Directory, `npm ci` as Build Command and `npm start` as Start Command. Use a current Node LTS runtime. Set `NODE_ENV=production`, `MONGODB_URI`, `FIREBASE_PROJECT_ID`, `FIREBASE_SERVICE_ACCOUNT_JSON` (or Google Application Default Credentials), `JWT_SECRET` for GitHub OAuth state, and `FRONTEND_URL=https://link-up-ochre.vercel.app`. Keep `SEED_DEMO_DATA=false`.
3. Configure the optional integrations below. In production, missing cloud storage credentials disable uploads; missing AI/GitHub credentials show clear setup messages. No simulated provider output is displayed.
4. In Vercel, either leave Root Directory at the repository root and use the root `vercel.json`, or set it to `client/` and use the Vite defaults plus `client/vercel.json`. The root config explicitly builds `client/dist`. Both proxy `/api` to the existing Render service. Update both proxy destinations if the service URL changes.
5. Set the four Firebase web app settings (`VITE_FIREBASE_API_KEY`, `VITE_FIREBASE_AUTH_DOMAIN`, `VITE_FIREBASE_PROJECT_ID`, `VITE_FIREBASE_APP_ID`) in Vercel and add the Vercel domain to Firebase Authentication's authorized domains. In Firebase Console, enable Email/Password and set the verification/password-reset template action URL to `https://link-up-ochre.vercel.app/verify-email`. Leave `VITE_API_URL` unset to use the same-origin proxy, or configure it with the backend origin or its `/api` URL. Trailing slashes and an existing `/api` suffix are normalized. Set `VITE_REALTIME_URL` to the public Render origin for direct realtime transport, and include the exact Vercel origin in Render's `FRONTEND_URL`. Browser public variables must never contain service-account secrets. Rebuild after changing Vite variables.
6. Redeploy Render first, then Vercel. Test registration/login, project creation, an invitation using a second account, task changes across two browsers, file upload/download, and a private project from an unrelated account. Public showcase publication requires the owner's explicit in-app review and confirmation.

### Private cloud storage

The server stores project documents and community resources in a private Supabase Storage bucket through Supabase's Storage HTTP API. Create a bucket named `linkup-project-files` (or choose another name and set it below) and keep it **private**. MongoDB stores each file's metadata and community/project association; community workspace content, events, memberships, discussions, and chat messages are also stored in MongoDB.

Configure these values on the backend service only (Render → LinkUp API → Environment):

```env
SUPABASE_URL=https://YOUR_PROJECT_REF.supabase.co
SUPABASE_SERVICE_ROLE_KEY=YOUR_SERVER_SIDE_SECRET_KEY
SUPABASE_STORAGE_BUCKET=linkup-project-files
```

Use the project URL from the Supabase dashboard and a server-side service role/secret key. The service key bypasses Supabase Storage's Row Level Security, so keep it in Render only and never put it in frontend variables, source code, Git, or chat. The bucket should remain private. LinkUp checks authentication and project membership in the backend before issuing temporary (five-minute) signed preview/download URLs or mutating documents. Files are saved under generated project-scoped paths; storage paths and Supabase credentials are excluded from browser responses. Only report/presentation files explicitly selected for a published public showcase are available through the existing public showcase route; unpublishing or changing visibility revokes that route.

In Render, open the API service's **Environment**, add the three variables, then choose **Save, rebuild, and deploy**. Until the URL and server key are present, production reports storage as unconfigured and rejects uploads. Local development can continue using its local file adapter.

Supported uploads include PDF, Office documents, images, ZIP, and text/code files. The server checks extension, size (20 MB maximum), common signatures and community membership before access. HTML and code are served as text/plain attachments. Community browser previews support images and PDF; Office and ZIP files require download. MIME/signature validation is not an antivirus scanner. No malware-scanning service is configured.

### Community management workspace

Open a community at `/communities/:id`. Members get the Overview, Announcements, Discussions, Community Chat, Events, Community Projects, Ideas & Polls, Learning Hub, Resources, Members, Mentorship, Leaderboard, Analytics, Moderation and Settings areas. Private communities require approval; admins/moderators control notices, learning content, join requests, reports and event attendance. Events notify confirmed attendees within 24 hours of their start. Group chat uses the existing authenticated Socket.IO endpoint.

The community assistant reuses the existing AI Gateway configuration (`AI_GATEWAY_API_KEY` and `AI_MODEL`). It can answer from saved discussions, community item metadata, and the contents of up to eight plain-text resources (5,000 characters each) in the private bucket. PDF and Office file text extraction is not configured. Direct member-to-member messages open LinkUp's existing Messages feature. The community workspace needs MongoDB plus the private Supabase Storage bucket above; no new database or frontend secret is required.

### GitHub OAuth

Create a GitHub OAuth App with a callback such as `https://<render-service>/api/workspace/github/callback`. Set:

```env
GITHUB_CLIENT_ID=
GITHUB_CLIENT_SECRET=
GITHUB_CALLBACK_URL=
# Exactly 64 hexadecimal characters representing a random 32-byte key:
INTEGRATION_ENCRYPTION_KEY=
```

Generate the encryption key with `node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"` in a secure environment and store it as a backend secret. Keep it stable; rotating it requires reconnecting integrations. Project owners authorize a repository in the GitHub module. The callback validates a signed, expiring, single-use state and current ownership. Access tokens are encrypted with AES-256-GCM. Repository details, up to 20 recent branches/commits/contributors/issues/pull requests, and links are returned to members; tokens never reach the client. Disconnect removes the stored token. Users may additionally revoke the OAuth app in GitHub account settings.

GitHub OAuth currently requests the `repo` scope to support private repositories. A GitHub App with repository-scoped installation permissions would provide narrower access for a future deployment.

### AI project assistant

The backend uses the installed AI SDK through Vercel AI Gateway. Set:

```env
AI_GATEWAY_API_KEY=
AI_MODEL=
```

Choose a currently available `provider/model` ID from the Gateway's model list; no possibly retired model ID is hardcoded. Modes include planning, task generation, documentation, research organization, code explanation, progress summaries and presentation outlines. This assistant does not claim to run code or browse research sources. Only the submitted prompt and selected project/task/milestone context are sent. Task suggestions are schema-validated drafts; a leader must select and approve them before the existing task API saves them. Generation has a timeout and a per-user/IP rate limit. Configure provider budgets before enabling broad usage.

### Roles and visibility

| Role | Permissions |
| --- | --- |
| Project Owner | Full workspace control, membership, ownership transfer, visibility, archive/delete and publication |
| Team Leader | Manage tasks, milestones, documents, discussions and meetings |
| Team Member | Update status/checklists/attachments on assigned tasks; upload documents; chat and discuss |
| Viewer | Read workspace content and download project files; no mutations |

Legacy Project Lead/Collaborator roles are normalized by the access layer. Private and Invite Only projects are omitted from public/unrelated-user project listings and details. Public project details remain discoverable, but workspace content always requires membership. Direct messages are returned only to their participants. Public account/profile updates cannot grant Administrator privileges.

Notifications reuse LinkUp's existing in-app system, including read/unread and mark-all-read. Project members can mute project notifications. Email delivery is not included. Existing password recovery is explicitly disabled in production until private email delivery is configured; insecure publicly returned reset tokens are limited to development.

## Tests and verification limits

```sh
npm test
npm run build
```

Integration tests start an isolated temporary MongoDB process and also run against the local adapter. They do not contact the production database. The first MongoDB test downloads a platform-specific binary. Tests cover existing authentication/public sections, four workspace roles, cross-project IDs, invitations/revocation/replay, tasks/checklists/comments/dependencies, concurrent edits, milestones, meetings, reminder deduplication, notifications, discussion replies/votes/accepted solutions, group/direct-message visibility, file signatures/versions/download permissions, realtime membership, publication confirmation, public report access/revocation, archiving, member removal, ownership transfer and deletion.

GitHub OAuth success/replay and credential encryption are exercised with mocked provider HTTP responses. AI output generation and Supabase Storage requests are tested with mocked HTTP responses. These checks do not verify live provider accounts, OAuth app settings, Supabase project/bucket configuration, or AI billing/model availability. Those require deployment credentials and staging smoke tests. Browser QA verifies real local UI persistence and responsive layouts; it does not constitute a live production deployment test.

This implementation targets a single API instance. The live presence registry, team-change serialization and reminder scheduler are process-local. Before running multiple API replicas, add a shared Socket.IO adapter/presence store and a distributed, idempotent reminder job; use database transactions/atomic membership claims for multi-record team changes. Ordinary workspace record edits use revision checks to reject concurrent overwrites. Read/modify/write operations on collections of nested replies and reactions still need load testing at the intended scale. Chat returns the latest 300 records per snapshot; activity history is limited to the latest 200 entries. Add cursor pagination and retention policies for larger deployments.

Existing frontend dependencies include advisories that require major Vite/React Router upgrades. Compatible patches were applied without forcing a framework migration. Review `npm audit --prefix client` before a public rollout, and test the required major upgrades separately. Backend dependency audit was clean at verification time.

No live GitHub, AI, storage or production deployment success is claimed without those external checks.
