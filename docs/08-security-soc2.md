# Security and SOC 2

The founder handles infrastructure and the audit. This document covers what the code and the repository must do so that the audit is a formality. Agent rules derived from it are in `.claude/rules/security.md`.

SOC 2 is an attestation by an auditor against the Trust Services Criteria. Code cannot be "SOC 2 compliant" alone. What code can do is implement the controls and produce the evidence. Scope from day one: **Security, Confidentiality, Availability**. Add **Privacy** when selling to Australian networks.

## What we hold

Passports, citizenship certificates, bank statements, loan and property papers, family details, visa refusals, health examination references, for people aged 17 to 26 and their parents. A leak harms real families and ends the company. Treat every design choice with that in mind.

## Threat model

| Threat | Example | Primary controls |
|---|---|---|
| Cross-tenant access | Consultancy A reads consultancy B's student | Guarded tenant client (MongoDB has no row-level security), result check on every read, schema rules test, isolation tests, org-prefixed storage keys |
| Insider at a customer | Departing counsellor exports the student list | Role and record scoping, export permission, bulk-export alerts, immediate session revocation |
| Account takeover | Staff password reused and phished | Mandatory two-factor for staff, session binding, new-device alerts |
| Portal link abuse | Invite link forwarded | Single-use, short-lived tokens bound to a verified phone or email; one-time code on each new device |
| Insecure direct object reference | Changing an ID in a URL | Authorisation on every record fetch; unguessable IDs |
| Malicious upload | Malware PDF, HTML disguised as an image | Quarantine, scan, type sniffing, never served from our origin, download-only disposition |
| Prompt injection | Text in a document instructs the model | Untrusted-input wrapping, no side-effect tools, schema validation |
| Webhook forgery and replay | Fake "subscription active" | Signature verification, timestamp tolerance, idempotency store |
| Secret leakage | Key committed or logged | Secret scanning hook and CI, redacting logger, no secrets in client bundles |
| Data in logs and third parties | Passport number in an error report | Classification-aware logger, scrubbing, no request bodies in error tracker |
| Support misuse | Our own staff browsing student files | No standing access; time-boxed, customer-approved, audited impersonation |
| Supply chain | Compromised dependency | Lockfile, pinned versions, automated dependency alerts, minimal dependencies |
| Data loss | Bad migration deletes records | Expand-and-contract migrations, point-in-time recovery, restore drills |
| Fraud use of the product | A customer uses the product to fabricate files | No document editing features, audit trail, acceptable use policy, offboarding |

### Background jobs (Release 1, area 2b, 6 December 2026)

Threat model run with the `threat-model` skill before the job runner was built.

**Path.** A signed-in staff member completes an upload or asks for a reading. The request, in its transaction, writes a `Job` row for its own organisation and its audit event. A worker in the API process lists active and suspended organisations through the directory client, enters each organisation's tenant context with a system actor, claims a due job, and runs its handler. The handler reads the file from Cloudinary, streams it to clamd, or sends it to the model provider, outside any transaction, then writes the result, the audit event and the job's end in one short transaction.

**Data.** `Job`: kind, IDs, status, counters, lease, error code: `internal`. The files and readings the handlers touch: `sensitive`, unchanged in class and storage.

| # | Threat | Control | Where | Test |
|---|---|---|---|---|
| J1 | A job runs against another organisation's records, for example a forged or corrupted payload naming B's document in A's job | The job runs in its own organisation's tenant context and gets only the tenant client, so every query is scoped and every result checked. The payload holds IDs only, is parsed with a strict ObjectId schema on every run, and a record outside the organisation is "not found". A tenant guard error ends the job at once and is reported | `job-runner.ts` (`runWithContext`, `systemActor`), `job-definition.ts` (`parseJobPayload`) | `job-runner.int.test.ts`: A's job cannot read B's record; a write into B fails with `tenant_scope` and is reported; B's poll never claims A's job |
| J2 | The organisation comes from somewhere other than the session | `enqueueJob` takes the organisation from the actor of the request or the parent job; the tenant client refuses a row for any other. No input schema has `orgId` | `job-queue.ts` | route tests of completion and read |
| J3 | Two workers run the same job: a file released twice, two readings, double model spend | Claim is a compare-and-set on `attempts` and due state inside a transaction (Prisma's conditional `updateMany` alone is not atomic on MongoDB). Every write a handler makes re-checks the lease in its transaction, so a worker that lost its lease has its writes rolled back | `job-store.ts` (`claim`, `holdIn`, `completeIn`) | `job-runner.int.test.ts`: 2 workers on 12 jobs and 6 workers on one job each run every job once; a handler whose lease was taken has its change rolled back |
| J4 | A worker dies mid-job and the job is lost, or a stuck job runs forever | Lease of 60 seconds, renewed every 20; an expired lease makes the job due again. Attempts are counted at claim, so a job that crashes its worker still reaches its limit and fails | `job-runner.ts`, `job-store.ts` | `job-runner.test.ts`, `job-runner.int.test.ts` (an expired lease is taken over; a live one is left) |
| J5 | An unscanned or infected file is released because the check failed open | The upload check fails closed: a scan that fails or times out leaves the file in quarantine and retries; after the last attempt the job is `failed` and the screen says so. Release happens only after a clean verdict is recorded | `upload-check.service.ts`, `check-upload.ts` | `document-jobs.int.test.ts`: a scanner that times out keeps the file in quarantine through every attempt and ends `failed`; `documents.int.test.ts`: malware is rejected |
| J6 | A retry after a partial failure releases a file twice or loses one | Two phases: the outcome (clean with the new key and SHA-256, or rejected) is recorded first; attaching the file and ending the job is the second. A retry resumes at the second. A file found released but not recorded ends `released_unrecorded` and is reported for a person | `upload-check.service.ts` | `upload-check.service.test.ts` (resume, released_unrecorded) |
| J7 | Personal data leaks into job rows, logs or error reports | Payload is IDs only, checked by schema. `lastErrorCode` must match a plain-code pattern; messages are never stored. Log lines carry job ID, kind, organisation ID, attempt and code | `job-definition.ts` (`JobError`), `job-runner.ts` | `job-runner.test.ts`: an error whose message holds a synthetic passport number stores only `unexpected` |
| J8 | Nobody can tell afterwards who caused a change made by a job | Every change a job makes writes its audit event in the same transaction, with actor kind `system` and the person whose action queued it (`onBehalfOfUserId`); the queueing request writes its own event | `platform/audit/audit.ts` (`systemAuditActor`) | `document-jobs.int.test.ts`: release events name the system and the uploader |
| J9 | Jobs used to spend AI budget or call the model when AI is off | The reading job asks the gateway, which checks the global-and-tenant feature flag first, then provider, consent and budget, before any provider call. The read route refuses at once with the reason; a reading already queued or running is not queued twice | `modules/ai` (`killSwitchFromFlags`), `reading-requests.service.ts` | `document-jobs.int.test.ts`: B with its flag off gets no model call after release and is refused on the read route; A with both on is read once |
| J10 | An unknown or retired job kind, or a malformed payload, runs anyway | Kinds are a registry built at start-up; an unknown kind or a payload that does not parse fails at once without running anything | `job-definition.ts`, `job-runner.ts` | `job-runner.test.ts` |
| J11 | A deploy kills jobs in flight and leaves them stuck until leases expire | On SIGTERM the runner stops claiming, waits up to 25 seconds, then gives the leases back | `job-runner.ts` (`stop`), `server.ts` | `job-runner.test.ts` (shutdown) |
| J12 | A flood of completions or read requests fills the queue | One check or reading per document while one is queued or running; both routes need a signed-in staff member with the permission and are audited | `uploads.service.ts`, `reading-requests.service.ts` | `documents.routes.test.ts`, `document-ai.routes.test.ts` |

Open risks for the founder:

- **No per-organisation fairness or rate limit on job volume.** One organisation with many jobs delays others by a few poll cycles; workers rotate organisations but do not cap one.
- **Polling cost grows with the number of organisations** (one query per organisation every 2 seconds per worker; a suspended one is asked only for the kinds marked `runsWhileSuspended`, on the same index, and costs nothing when no kind is marked). A cross-tenant due-job query would need a reviewed helper in `platform/db`.
- **A file released but not recorded** (the database fails between the store's move and the record update) ends `released_unrecorded`: reported, but put right by a person.
- **A rejected file deleted but not recorded** leaves the record `pending_check` with nothing behind it; the person sees `failed` and uploads again.
- **No retry jitter**, so many failures at once retry together.
- Rows are kept 30 days after they finish; nothing deletes them until the retention service exists.

### Recurring jobs and compliance files (Release 1, area 7, 7 December 2026)

**Recurring jobs.** The runner now keeps one run of each recurring job pending per active organisation: once an hour per organisation it calls `ensureJobQueued`, which first increments the organisation's `JobSchedule` row for the kind and then queues a job only if none of that kind is queued or running. Two writers at once conflict on that row (`P2034`, or `P2002` for the first row) and one rolls back, so at most one run is ever pending; the runner ignores a lost race and reports any other error. The only recurring job is `compliance.daily` (payload: the organisation ID), which ends itself and queues the next run in one transaction. Reminder tasks are made at most once per licence, threshold and expiry date by a unique index. Test: `job-runner.test.ts` ("recurring jobs"), `compliance-jobs.test.ts`, and the daily run in `compliance.int.test.ts` (rerun creates no second task; one run pending).

**Compliance files.** Licence, deposit, premises and staff qualification files use the same upload controls as student files (signed ticket into quarantine, `checkUpload` in a job, fail closed, `authenticated` delivery, `createDownloadUrl` at 120 seconds, keys `org/{orgId}/` with IDs only), through the job `compliance.document_check`. They are `Document` rows with no student and a compliance purpose; every student document query also filters on purpose, so they never reach a checklist, the review queue, AI reading or the application pack (`compliance.int.test.ts`). Access is checked against the record the file belongs to, not `document.download`. Download links are audited (`compliance_document.download`).

Open risk: a released compliance file is recorded in the same write as its release, so a database failure between the store's move and that write ends `released_unrecorded`, reported for a person, as for student files.

### Student portal sign-in and sessions (Release 1, area 8, 8 December 2026)

**Path.** A counsellor, branch manager or owner invites a student who has an email; the API returns a link once, for staff to pass on. Opening it in the portal (`PORTAL_ORIGIN`) sends a six-digit code to the student's email; entering it activates the account and starts a portal session. Later visits use `/sign-in/<orgId>`, the email and a new code. Portal requests resolve the portal cookie to a student actor (portal account, student, organisation; no staff role) and run through `portalRoute`.

**Data.** `PortalAccount.email`, `ConsentRecord.guardianName`: personal. Invite secret, code and session secret hashes: secret. Codes and secrets are never logged; outside production, codes are written to `aos-portal-codes.jsonl` in the temp folder (account ID, code, time; no email).

| # | Threat | Control | Where | Test |
|---|---|---|---|---|
| P1 | A token or cookie from organisation A reaches B's records | Tokens name the organisation and the record; every lookup runs inside that organisation's tenant scope (`runInPortalOrganisation`) and compares the secret's hash in constant time. A token rewritten to name B finds nothing | `platform/portal-auth/portal-session.ts`, `portal-auth.ts` | `portal.int.test.ts`: A's invite token and session cookie rewritten to B are refused; A's email and code do not sign in to B |
| P2 | A student acts on another student's record | The handler gets the student from the session; no portal input schema has a student or organisation ID. The resolver checks the account is active and belongs to the session's student | `platform/http/portal-route.ts` | `portal.routes.test.ts`: a `studentId` in the body is refused; `portal.int.test.ts`: one student's consent does not show for another |
| P3 | A student session reaches staff routes, or a staff session reaches portal routes | Separate cookies (`aos_portal` / `__Host-aos_portal`), separate resolvers and models. The staff resolver reads only staff sessions. buildApp refuses at start-up any `/portal/` route not declared by the portal pipeline, and any portal route elsewhere | `platform/http/app.ts` (`assertPipelineOwnsPath`) | `portal-route.test.ts`, `portal.int.test.ts` (portal cookie on a staff route: 401) |
| P4 | Cross-site changes, or a change from the wrong app | Portal changes are accepted only with Origin `PORTAL_ORIGIN`, staff changes only from `WEB_ORIGIN`; SameSite=Strict cookies | `platform/http/app.ts` | `portal-route.test.ts` (cross-site refusal) |
| P5 | Guessing a code | Six digits, 10 minutes, 5 tries claimed before comparison with a conditional write bound to the stored code; the fifth wrong try clears it. At most 5 codes per account per hour. 10 requests a minute per address on every sign-in step | `portal-code.ts`, `portal.routes.ts` | `portal-code.test.ts`; `portal.int.test.ts`: 5 wrong then the right code fails; 10 parallel guesses get at most 5 checks |
| P6 | Learning which emails have accounts | Sign-in start answers the same with or without an account and sends nothing for an unknown email; a wrong email and a wrong code get one message | `portal-auth.ts` | `portal.int.test.ts` |
| P7 | A forwarded invite link | The link only sends a code to the email on record; the code is what proves the person. The invite is single use, 72 hours, and can be resent 5 times a day | `portal-accounts.service.ts`, `portal-auth.ts` | `portal.int.test.ts`: an invite is used once |
| P8 | A stolen or left-open session | Idle 30 minutes, absolute 7 days; disabling the account revokes every session and the resolver also checks the account is active | `portal-session.ts` | `portal-session.test.ts`; `portal.int.test.ts`: idle and disable |
| P9 | Filling an organisation's audit log from outside | Wrong invite secrets are audited at most 5 times per secret; code failures at most 5 per code and 5 codes an hour | `portal-auth.ts` | `portal.int.test.ts` |
| P10 | Codes in logs or error reports | The code is only in the sender's message; responses carry the masked address; the leak test runs the whole flow at trace level | `portal-code-sender.ts`, logger redaction list | `personal-data-leak.int.test.ts` |

Open risks for the founder:

- **Email sender still needs release setup.** Area 12 added a Resend sender for portal codes, selected only with `PORTAL_CODE_DELIVERY=resend` and a configured verified sender. Production still answers `unavailable` when delivery is `none`. Live delivery has not been verified. The development fake writes codes to a file in the temp folder.
- **Code hashes are guessable offline.** A six-digit code hashed with SHA-256 can be found from a stolen database in moments. It is useful for at most 10 minutes and only until used; a keyed hash would need a new secret in configuration.
- **Timing.** Sign-in start does a little more work (a write and a send) when an account exists. With Resend the sign-in code is now sent without making the response wait (area 12); the extra write still differs. An invite link still waits for its send.
- **One email per account in an organisation.** Siblings sharing a parent's email cannot both have portal access.
- **Parallel code sends** can pass the hourly cap by one or two in a race; the cap is a nuisance limit, not a security boundary.

### Student portal records, uploads and export (Release 1, area 8, part 2, 8 December 2026)

**Path.** The signed-in student reads their own checklist, agreement, fees, applications and messages, fills in a profile, uploads files, accepts the agreement, raises complaints and correction or deletion requests, and downloads their own data as JSON. Staff read the profile (visa history masked), reply to messages and the owner decides requests.

**Data.** Profile lists and messages: personal. The visa history: sensitive, sealed with the field key. The export carries everything the student is shown, in one response.

| # | Threat | Control | Where | Test |
|---|---|---|---|---|
| P11 | A student reaches another student's item, upload, agreement, message or request by ID | Every portal service takes the student from the session and adds it to each lookup; an ID from a path is checked against that student. Completing and polling an upload also require `uploaderKind` student and `uploadedByStudentId` the session's student | `modules/documents/portal-documents.service.ts`, `modules/portal/*` | `portal-records.routes.test.ts`; `portal-records.int.test.ts`: a second student in the same organisation and a student of another organisation get `not_found` on each |
| P12 | A student replaces a file a reviewer is looking at or has approved | Student uploads only to items missing, returned or uploaded and not yet opened; checked again on completion | `portal-documents.service.ts` | `portal-records.routes.test.ts` |
| P13 | The export is used to pull data in bulk or leaks other students | One student per export, read only through that student's filter; lists capped (100 fee records each, 500 messages, 50 requests); audited as `privacy.export`. Date of birth and passport stay masked | `portal-records.service.ts` | `portal-records.routes.test.ts`, `portal-records.int.test.ts` |
| P14 | Visa refusals read by staff without a trace | Sealed at rest; staff see a count; the reveal is a POST audited in the same transaction. The student's own read is audited too | `portal-profile.service.ts` | `portal-staff-records.routes.test.ts`, `portal-records.int.test.ts` |
| P15 | Message text in logs or tasks | The reply task has a fixed title; `body`, `details`, profile list names and `typedName` are on the logger's redaction list | `portal-messages.service.ts`, `platform/logger.ts` | `portal-records.routes.test.ts` (task has no message text) |

Open risks for the founder:

- **Upload approved during the check.** The student's upload is checked against the item's state when the ticket is issued and when it is completed. If a reviewer approves the item while the scan is running, the released file still becomes the current version (as for staff uploads).
- **Message volume.** Messages, complaints and profile saves have no per-student limit beyond the server-wide rate limit. Data requests are capped at 5 open per student.
- **Two first profile saves at once** collide on the unique `orgId, studentId` index; the second answers `conflict` and the student saves again.
- **Two messages at once** can each create a reply task for the counsellor.
- **Deletion requests delete nothing.** They are recorded and decided only, until the retention service exists.

### WhatsApp (Release 1, area 9, 9 December 2026)

Threat model run with the `threat-model` skill before the code was written. Decisions are the area 9 rows of `.rstack/plans/release-1.md`. Meta's API details below are from Meta's documentation as read on 9 December 2026; where marked **to confirm against the real app**, they are unproven until the Meta app exists. Everything is built against a fake gateway (`WHATSAPP_MODE=fake`).

**Path.** The owner presses Connect on `/settings/whatsapp`. The API issues a single-use state and returns Meta's OAuth dialog URL; the staff app opens it in a popup (no Meta JavaScript SDK, so no third-party script and no CSP change). Meta redirects the popup to the staff app's `/settings/whatsapp/callback` with a code and the state; the staff app posts both to the API. A background job exchanges the code for the business's token, lists the WhatsApp Business Accounts (WABAs) and phone numbers the token can see, seals the token, stores each number as a `ChannelAccount`, and subscribes our app to each WABA with an override callback URL, `{PUBLIC_API_ORIGIN}/api/webhooks/whatsapp/{orgId}`. Meta then posts each message and delivery status to that URL. The webhook checks the signature, keeps only events for numbers connected in that organisation, stores them sealed and queues `whatsapp.inbound`, which writes leads, conversations and messages.

**Data.** Contact WhatsApp ID, phone number, profile name and message text: personal (message text kept 24 months). The business's access token, the OAuth code, the state's hash and session binding: secret. The connected number's display number and verified business name: internal (they belong to the consultancy). Document and image messages: only the type and, when Meta gives it, the size; the file is not downloaded in Release 1.

**Why `Message.text` is `personal`, not `sensitive` (9 December 2026 review).** Students do type passport, citizenship and account numbers into chat, and those are `sensitive`. Message text stays `personal` because reads of it are not audited per message: the inbox lists messages a page at a time, and an audit event per message read would be noise nobody reviews. Two controls carry the difference. First, before a transcript is sent to a model for a reply draft or summary, `encodeTranscript` (`modules/ai/inbox-purposes.ts`) replaces every run of 6 or more digits (ASCII or Devanagari, with up to two spaces, dashes or dots between digits) with `[number removed]`, so identity and account numbers never reach the AI provider; dates written with dashes or dots are removed too. Second, the inbox is scoped per person (`inbox-scope.ts`) and the message text never reaches logs (W6). The founder can choose instead to classify `Message.text` as `sensitive`: that means masking it by default in the inbox, a reveal action with an audit event per reveal, and the same treatment in the student's data download. That is a product decision, not a code fix, and is recorded here so it can be reversed.

| # | Threat | Control | Where | Test |
|---|---|---|---|---|
| W1 | Forged webhook: someone posts fake messages or delivery states | `X-Hub-Signature-256` (HMAC-SHA256 of the raw body with the app secret) is checked on the raw bytes before anything is parsed, with a constant-time compare. Missing, malformed, wrong-length or wrong signatures are refused with `unauthenticated` and nothing is stored. The body never passes through the JSON parser on this route | `platform/http/webhook-route.ts`, `modules/messaging/meta-signature.ts` | `meta-signature.test.ts`; `webhook-route.test.ts`; `whatsapp.int.test.ts` |
| W2 | A valid event reaches the wrong organisation, or one organisation's path is used to plant events in another | The path names the organisation only as "where to look", as for portal tokens. After the signature passes, the work runs in that organisation's tenant context with the system actor. Each change's phone number ID must belong to a connected `ChannelAccount` in that organisation; anything else is dropped and counted in the log (counts only). An unknown organisation answers the same 200 and stores nothing. A suspended organisation's events are stored sealed and queued as for an active one; `whatsapp.inbound` does not run until a restore (founder's decision, 10 December 2026). Sends queued before a suspension are held after the restore until a person sends or cancels each (`12-platform-admin.md`, "Suspension") | `platform/http/webhook-route.ts`, `modules/messaging/webhook.service.ts`, `send-job.ts`, `held-sends.service.ts` | `whatsapp.int.test.ts`: A's path with B's number stores nothing in A or B; an unknown organisation stores nothing; a suspended one's event is stored sealed and runs only after a restore; A cannot list, send or cancel B's held send. `webhook-route.test.ts`, `send-job.test.ts`, `inbox.routes.test.ts` |
| W3 | Replay: Meta retries, or an attacker resends a captured signed body | Messages are unique by Meta message ID per organisation (unique index); the job skips IDs already stored. Delivery states only move forward (sent, delivered, read; failed from sent or delivered), so a replayed status changes nothing. Meta's signature carries no timestamp, so there is no timestamp tolerance to check; dedupe is the control | `prisma/schema.prisma` (`Message`), `modules/messaging/inbound-job.ts` | `inbound.service.test.ts`; `whatsapp.int.test.ts`: the same body twice gives one message |
| W4 | A flood or a huge body ties up the API | Body capped at 1 MB on the route (the parser stops reading at the cap); the route stores and queues only, and the work runs in a job. Per-address rate limit of 1,200 a minute on the webhook routes (Meta sends from shared addresses) | `platform/http/webhook-route.ts`, `modules/messaging/webhook.routes.ts` | `webhook-route.test.ts` |
| W5 | Meta retries forever, or stops delivering, because we answered an error | Every signed request answers 200 once stored or dropped, including unknown organisations and foreign numbers, because Meta retries non-200 answers and would keep resending events we will never accept. Only a bad signature gets 401. Processing failures happen in the job, not the response | `modules/messaging/webhook.routes.ts` | `whatsapp.int.test.ts` |
| W6 | Message text or phone numbers reach logs, job rows or error reports | The stored event holds a minimal form (IDs, sender, type, text) sealed with the field key, bound to organisation, model and field; it is cleared when the job finishes. The job payload is the event ID only. Log lines carry organisation, channel account and event IDs and counts. `contactWaId`, `contactPhone`, `profileName`, `batchSealed`, `tokenSealed`, `codeSealed`, `sessionBinding`, `stateHash` and `accessToken` are on the logger's redaction list | `modules/messaging/webhook.service.ts`, `inbound-job.ts`, `platform/logger.ts` | `personal-data-leak.int.test.ts` (webhook and job at trace level) |
| W7 | The business's access token leaks or is reused across organisations | Sealed with AES-256-GCM under a key derived by HKDF from its own secret, `WHATSAPP_TOKEN_KEY`, label `aos/whatsapp-token/v1`, bound to organisation, `ChannelAccount` and `accessToken`. Never returned, never logged. Cleared on disconnect | `modules/messaging/whatsapp-token.ts`, `connect.service.ts` | `whatsapp-token.test.ts`; `whatsapp-settings.routes.test.ts` (status never has a token) |
| W8 | OAuth login CSRF: an attacker makes the owner connect the attacker's number, or completes another person's flow | The state is 32 random bytes; only its SHA-256 is stored, with the organisation, the user and a hash of the user's session cookie. Completing needs the same user, the same session, an unused state and the 10-minute window; it is consumed by a conditional write | `modules/messaging/connect.service.ts` | `whatsapp-settings.routes.test.ts` (other user, other session, reuse, expiry); `whatsapp.int.test.ts` (reuse, expiry and another organisation on the real database) |
| W9 | A slow Meta call holds a request transaction open | The code exchange, discovery and subscription run in the `whatsapp.connect` job. The route only consumes the state and queues the job; the screen polls the status | `modules/messaging/connect-job.ts` | `connect-job.test.ts` |
| W10 | Someone other than the owner connects or disconnects the office's number | `whatsapp.manage` is the owner's only. Reading the connection status (`whatsapp.read`) is for the roles that take enquiries | `packages/shared/src/permissions.ts` | `permissions.test.ts`, route contracts |
| W11 | A malicious document sent in chat | Not downloaded in Release 1. The conversation is flagged and the counsellor is prompted to send the portal upload link, where the upload check applies | `inbound-job.ts` | `inbound-job.test.ts` |
| W12 | A fake gateway runs in production | `WHATSAPP_MODE=fake` is refused in production by `config/env.ts`; `meta` without its keys stops start-up. Unset in production means WhatsApp is not set up: connect answers `unavailable` and the webhook refuses every request (no app secret to check against) | `config/env.ts`, `modules/messaging/whatsapp-gateway.ts` | `env.test.ts` |

Open risks for the founder:

- **The real flow is unproven.** The OAuth dialog parameters for Embedded Signup without the SDK, finding the WABA from the token (`debug_token` granular scopes), the override callback on `subscribed_apps` and the size of media are written from Meta's documentation and are **to confirm against the real app**.
- **One number, two organisations.** If two organisations connect the same WABA, Meta sends its events to the override URL set last; the other organisation's number stays "connected" and receives nothing. Not detected.
- **Disconnect is local.** Disconnecting clears the token and drops later events for that number, but does not unsubscribe our app from the WABA at Meta; the owner removes the app in Meta Business settings. To build with part B or later.
- **Suspended organisations lose messages.** Events for a suspended organisation are answered 200 and dropped; the messages stay in the WhatsApp Business app on the phone (coexistence).
- **Coexistence echoes** (messages typed in the WhatsApp Business app) arrive on a separate webhook field that is not processed yet. **To confirm against the real app.**
- **Contact matching by the last ten digits** of the number, as for leads. When more than one student has the number (siblings sharing a parent's phone), the conversation is linked to none and no lead is made; staff link it.
- **No webhook signature failure alert** yet; failures are logged at `warn` with a code.

### Support sessions (Release 1, area 11, 9 December 2026)

**Path.** Admissions OS support asks an organisation for read-only access in the admin portal. The organisation's owner approves it in the staff app. The person who asked then opens it in the admin portal, which shows a one-time code. They type the code into the staff app (`POST /auth/support-session`), which starts a staff app session for that one organisation. Requests on it resolve to a support actor and run through `tenantRoute`, read only. Product rules: `12-platform-admin.md`, "Support sessions".

**Why a typed code and not a link.** A link would put a bearer token in a URL, where browser history, proxy logs and screenshots keep it. The code is typed, works once and dies in two minutes.

**The code is the second factor.** The admin portal session that shows it already required the person's password and two-factor code, and only the person who asked can open it. The staff app session it starts belongs to no user account: it cannot sign in, set up two-factor, accept an invite or switch organisation.

**Data.** `SupportAccessRequest.reason`: internal (written by our staff for the owner). `Session.handoffCodeHash`: secret, on the logger's redaction list. The code itself is never stored, logged or sent anywhere except once in the admin portal's response.

| # | Threat | Control | Where | Test |
|---|---|---|---|---|
| S1 | Our staff read a tenant without its consent | A support session needs an approved, unexpired, unended request in that organisation, asked for by the same staff member. The resolver reads the request through the tenant client in the session's organisation on every request, plus the organisation and the staff member's status | `platform/auth/session.ts` | `session.test.ts`; `support-session.int.test.ts` |
| S2 | A support session changes something | `tenantRoute` runs only `GET` routes and routes marked `allowedForSupport` (the four searches) for a support actor; everything else answers `support_read_only`. An actor of unknown kind is refused. A mark that means nothing (`allowedForSupport` on a `GET`, `forbiddenForSupport` on a change) stops start-up | `platform/http/route.ts` | `route.test.ts`; route tests of each search; `support-session.int.test.ts` |
| S3 | Support reaches documents, sealed values or credentials | Reveals, download links, the funds worksheet and exports are `POST`s without the mark, so they are refused. No `GET` returns any of these (checked 9 December 2026); a future one would carry `forbiddenForSupport` | `platform/http/route.ts` | `route.test.ts`, `students.routes.test.ts` |
| S4 | Support reads, or attempts, leave no trace | Every request a support actor runs writes `support.read` to the tenant's audit log before it runs; if the write fails, nothing is read. Every refusal writes `support.refused` before it is thrown; if that write fails the request is still refused (fail closed) and an error is logged with IDs only. Both name the route pattern and the record IDs in the path; a path value not in the ID format is written as `not_an_id`, and query and body values are never written (10 December 2026). The organisation sees "Admissions OS support", never a name; the admin audit log has the person | `platform/http/route.ts`, `platform/audit/audit.ts` | `route.test.ts`, `support-session.int.test.ts` |
| S5 | The code is guessed | 12 characters from 31 (no 0, 1, I, L, O). The first four find the handoff; the other eight (about 39 bits) are compared by hash in constant time. Each try is claimed in the database before the check, five tries end the handoff, and an address may try five codes a minute | `platform/auth/support-session.ts`, `modules/auth/auth.routes.ts` | `support-session.test.ts`, `auth.routes.test.ts`, `support-session.int.test.ts` |
| S6 | The code is reused or replayed | Single use: the write that starts the session is conditional on the code's hash and clears it. Two minutes. Opening again ends any earlier code | `platform/auth/support-session.ts` | `support-session.test.ts`, `support-session.int.test.ts` |
| S7 | Access outlives the approval | The session expires at `accessEndsAt`; the resolver also checks the request on every request; ending the request revokes its sessions; deactivating the staff member stops it; staff idle timeout applies | `session.ts`, `support-session.ts`, `modules/support-access` | `session.test.ts`, `support-session.int.test.ts` |
| S8 | One organisation's owner decides another's request | The owner's routes load the request through the tenant client: another organisation's request is `not_found` | `modules/support-access` | `support-access.routes.test.ts`, `support-session.int.test.ts` |
| S9 | Support approves its own access | Approve, deny and end are changes, refused to a support actor. The admin client cannot write `accessEndsAt` or the deciding member | `route.ts`, `platform/db/admin-client.ts` | `support-access.routes.test.ts`, `admin-client.test.ts` |

Open risks for the founder:

- **The pending handoff lives in `Session`.** It is a global model already, so no new global model was needed. Its own token is random and never given out, so it cannot be used as a session before the code is typed.
- **Support sees the staff app as the owner does.** That includes the member list and the organisation's audit log. It does not include anything behind a reveal or a download.
- **No alert to the owner yet** when a support session starts. The audit log shows it. Needs the email vendor.

### Security settings and organisation export (Release 1, area 11, 10 December 2026)

**Path.** The owner's security page reads two-factor (always on, no toggle), the staff idle timeout, the allowed email domains and the counts of open student and organisation data requests. The owner may ask for a full export of the organisation, download it for 7 days, and ask for the organisation to be deleted. Product rules: `12-platform-admin.md`, "Organisation data requests". Data: `04-data-model.md`.

**Sessions.** The staff session resolver reads `OrganisationProfile.staffIdleTimeoutHours` through the tenant client in the session's organisation on every request and applies the shorter of it and the 12-hour default. A stored value that is not 1, 4, 8 or 12 counts as the default. Changing the setting ends no session by itself: a session idle longer than the new timeout ends at its next request, others carry on.

**Allowed domains.** A new invite to an address outside a non-empty list is refused with `email_domain_not_allowed`. Members already in the organisation are not affected. An empty list means no restriction. `PUT /settings/security` refuses a free email provider in the list (`FREE_EMAIL_DOMAINS` in `packages/shared`, ten providers such as gmail.com, the same list the staff app's form refuses) with `invalid_input` on that domain's path; the error does not repeat the domain. The list is short, not complete: the form's hint gives the rule for the rest.

**What the export contains.** One JSON file per tenant record type (`records/<Model>.json`, 57 types), every released document file under `documents/<documentId>`, and `manifest.json` with the counts and everything left out with its reason. Left out:

- Secrets and hashes: invite token hashes, portal code and session hashes, WhatsApp connect state, session binding and code, the sealed WhatsApp token. They would let someone act as the organisation or its students, and are no use outside the product.
- Sealed values, unless the owner asks for them: date of birth and passport number on the student, checklist facts, extracted values and finding values, health examination and refusal on the visa case, funds amounts, visa history on the student profile. They are never exported as ciphertext no one outside can read. Passport numbers, dates of birth and extracted values also appear in the document files; visa refusals, health examinations, funds amounts, visa history and checklist facts are in no document file, so without them they are readable only in Admissions OS.

**Sealed values, when asked for.** The owner sets `includeSealedValues` and types the organisation's name again. The job opens each sealed value with the field key bound to this organisation, model and field, and writes `sealed/<Model>.json`, keyed by record ID; the record files keep no sealed text. A value that will not open (a binding for another organisation, or damage) is listed by model, record and field in the manifest's `sealedValues.notOpened`, and the job logs a count. Default off.
- The Admissions OS staff ID on support access requests (our staff, not the organisation's data).
- Our billing records about the organisation (subscription, plan changes, our invoices, payments, credit notes) and the job queue: they are ours, or are not the organisation's records.
- Document files that are not released: quarantined, rejected or still being checked. A document marked released whose file is not in the organisation's documents folder is skipped, and its ID is listed in the manifest.

The reasons are one shared list, `ORGANISATION_EXPORT_EXCLUSIONS` in `packages/shared/src/organisation-data.ts`: the export manifest maps every excluded record type and field to an entry and writes its words into `manifest.json`, and `/settings/data` lists the same entries. `export-manifest.test.ts` fails when an exclusion has no entry, or an entry is not used.

**How the zip is built.** The `organisation.export` job streams the zip with `fflate` straight into `DocumentStorage.storeExport` (Cloudinary `upload_chunked_stream`, raw, authenticated). Records are read 500 at a time by ID, documents one at a time, with back-pressure: memory holds one page of rows, one document chunk, a 1 MiB buffer and the deflate window, plus the zip's central directory (a few dozen bytes per file). `fflate` writes no ZIP64, so an export is capped at 4 GiB less 64 MiB and 65,000 files; past either it fails with `export_too_large` and a report.

| # | Threat | Control | Where | Test |
|---|---|---|---|---|
| E1 | An export holds another organisation's rows | Every read goes through the tenant client of the job's organisation; documents are read only by keys under `org/{orgId}/documents/` | `modules/organisation-data/export-archive.ts` | `export-archive.test.ts`; `organisation-data.int.test.ts`: B's zip has none of A's rows |
| E2 | Someone other than the owner takes the whole organisation | `organisation.export` is owner only; support sessions are refused (the routes are `POST`s without `allowedForSupport`) | `permissions.ts`, `platform/http/route.ts` | `permissions.test.ts`, `organisation-data.routes.test.ts` |
| E3 | The file is reachable by a lasting URL | Stored `authenticated` under `org/{orgId}/exports/{id}`; download links only through `createExportDownloadUrl`, 300 seconds at most, only for the exports folder of the organisation | `platform/storage` | `storage.test.ts` |
| E4 | A bulk export goes unnoticed | Every request and every download is audited (`organisation.export_request`, `organisation.export_download`) and raises the bulk export alert. A request with sealed values also writes `organisation.export_sealed_values` in the same transaction, and its alerts carry `sensitive: true` | `organisation-data.routes.ts`, `organisation-data.service.ts` | `organisation-data.routes.test.ts`, `organisation-data.int.test.ts` |
| E8 | Sealed values of another organisation, or ones not asked for, leave in the zip | Off by default; the owner retypes the organisation's name; values open only with this organisation's binding, anything else is listed as not opened | `sealed-export.ts`, `export-archive.ts` | `export-archive.test.ts`, `export-jobs.test.ts`; `organisation-data.int.test.ts`: B's sealed file holds only B's values, the default zip has no sealed folder |
| E5 | The file is kept longer than needed | The `organisation.export_expire` job deletes it 7 days after it is ready; the download is refused from then on | `export-jobs.ts` | `export-jobs.test.ts`, `organisation-data.int.test.ts` |
| E6 | A quarantined or unchecked file leaves through the export | Only documents with a released status and a key in the documents folder are read | `export-archive.ts` | `export-archive.test.ts` |
| E7 | A deletion request is made by mistake | Owner only; the organisation's name must be typed exactly; nothing is deleted for 30 days; the owner can withdraw it while open | `organisation-data.service.ts` | `organisation-data.routes.test.ts`, `organisation-data.int.test.ts` |

Open risks for the founder:

- **The bulk export alert is a log line.** There is no email alert mechanism yet. It is a `warn` line with `alert: "bulk_export"`, the event and IDs only. Area 12 moved it after the audited transaction commits, so a rolled-back request cannot raise a success alert.
- **A suspended organisation's export runs.** Since 10 December 2026 the export and expiry jobs are marked `runsWhileSuspended`, so they run while the organisation is suspended (`12-platform-admin.md`, "Suspension"). Test: `organisation-data.int.test.ts`.
- **Sealed values can leave in clear.** Since 10 December 2026 the owner may include them (E8). The zip is then the most sensitive file we produce; it has the same 300-second links and 7-day deletion as any export. The audit has no detail column, so "sensitive" is a separate event (`organisation.export_sealed_values`) and a field on the alert line, not a field on `organisation.export_request`.
- **Which columns are sealed is listed twice.** `sealed-export.ts` names each sealed column and its binding; the modules that seal them name them too. `export-manifest.test.ts` checks the list covers every sealed exclusion, and the integration test opens the student's two; the other bindings are checked only by unit tests with the same names.
- **Not checked against the real Cloudinary.** The chunked upload of a raw file and its private download were tested with fakes. The stored file has no `.zip` extension.
- **Reading 57 record types by ID** uses the `orgId, id` index where it exists; many models have none, so a large organisation's export scans more than it needs.

## Controls the code must implement

Mapped to the SOC 2 common criteria so evidence is easy to find.

### Access control (CC6)
- Authentication: staff two-factor mandatory (authenticator app or passkey); owners can enforce it but cannot disable it. Portal: one-time code to verified phone or email.
- Passwords, where used: checked against breach lists; hashed with a memory-hard algorithm by the auth library.
- Sessions: HttpOnly, Secure, SameSite cookies (named `__Host-aos_session` when Secure: in production and whenever the web app is served over https); idle timeout 30 minutes for the portal, 12 hours for staff, which an owner may shorten to 1, 4 or 8 hours (never lengthen); absolute timeout 7 days; revoked on role change, deactivation and password change. A support session ends at the approved time (four hours at most), and when its request is ended.
- Authorisation: deny by default. One function, `can(actor, action, resource)`, used by every service. Permission matrix is a tested table.
- Record scoping: counsellors see their students; managers their branch; finance sees money views with identity masked where not needed.
- Rate limiting and lockout on login, one-time codes, invite acceptance and search. The rate-limit key is the client address read a set number of proxy hops from the right of `X-Forwarded-For`; production must state that number (`TRUST_PROXY_HOPS`) and has no default.
- Two-factor setup: a setup code is confirmed only from the pending session that created the secret. A secret replaced by another pending session cannot be confirmed from the first.
- Known gap (6 December 2026): a staff invite is not bound to a verified email until an email vendor is chosen. The link holder can accept it. Mitigations now: the token is single-use, hashed, expires, travels only in the URL fragment, accepting starts a session that can only set up two-factor (once, within 10 minutes; starting over needs the password again), a person who already has an account accepts only from their own signed-in session, and failed tries never stop the correct secret working. The secret is 32 random bytes and tries are rate limited per address, so a try limit would protect nothing and would let anyone holding the two IDs block the invite. A wrong secret, or the right link brought by the wrong signed-in person, is refused and audited in the inviting organisation, with the signed-in person's ID when there is one. Only the first five such failures on one secret are audited; later ones are refused with no event, so nobody can fill the log. Sending the invite again issues a new secret, the old link stops working, and the count starts at zero. One person's invite can be sent again at most five times in 24 hours, which limits invite spam. A failed try on an invite never touches the invited person's sign-in lockout. A person invited by one organisation cannot have their first password set through another organisation's invite while the first is pending. Tracked as T9 in `11-open-questions.md`.
- Suspended organisations (Release 1, area 11): the staff session carries the organisation's status, read on every request. The route pipeline is authenticate, authorise, refuse a change by a suspended organisation (`organisation_suspended`, unless the route is marked `allowedWhileSuspended`), validate input, run, validate output. Reads are always open; a read cannot carry the mark (refused at start-up). The portal pipeline refuses the same way after authentication. Which routes stay open: `12-platform-admin.md`, "Suspension". Tests: `route.test.ts`, `portal-route.test.ts`, `session.test.ts`, `portal.routes.test.ts`, `admin-portal.int.test.ts`.
- Internal access: the admin portal (`12-platform-admin.md`) has its own login, mandatory two-factor and its own database role, which can read account, billing and usage tables but no student tables. Reading student data requires a customer-approved request, a reason, a time limit, and writes audit events visible to the customer. Plan changes and suspensions are audited and shown to the tenant. As built (9 December 2026): a support session, read only, opened with a one-time code; see "Support sessions" above.

### Tenant isolation (CC6)
As in `05-architecture-and-stack.md`: one guarded database client that adds the organisation to every call and checks every result, storage prefix checks, and isolation tests on every change. MongoDB does not enforce any of this itself, so that code and its tests are the control. Route handlers reach global models only through the directory client: named fields, no sessions or credentials, and writes limited to the organisation in the request context (create a person for it, or add it to a person's list; never change an email or remove an organisation).

### Encryption (CC6)
- TLS everywhere; HSTS.
- Database and object storage encrypted at rest.
- Field-level encryption for `sensitive` identifiers with keys from a key management service; key rotation supported from the first schema.
  - As built (6 December 2026): student date of birth and passport number are sealed with AES-256-GCM under a key derived from `AUTH_ENCRYPTION_KEY` by HKDF with its own label (`platform/field-encryption.ts`), and bound to organisation, model and field. Records show only whether a field is set; reading it in clear is an audited POST. Gap: the key is not yet from a key management service, and rotating `AUTH_ENCRYPTION_KEY` would make sealed fields unreadable until a re-seal script exists.
- Personal search text (names, phones, emails) is sent in a request body, never in a URL, because the proxy's access log records URLs. It is escaped before it reaches MongoDB. Search has no per-route rate limit yet: `tenantRoute` does not take one, so only the server-wide limit applies.
- Tokens for WhatsApp and other integrations are encrypted with a separate key.
- Hash portal invite tokens, API keys and one-time codes; never store them in clear.

### Change management (CC8)
- All changes through pull requests with review; no direct pushes to the main branch.
- CI must pass: type check, lint (including the custom security rules), unit and integration tests, isolation tests, secret scan, dependency audit.
- Migrations reviewed separately; expand-and-contract; never edit an applied migration.
- Each pull request states: data touched, classification, authorisation change, audit events added.
- Deployments are traceable from commit to release.

### Logging and monitoring (CC7)
- Audit log: append-only, per tenant, covering sign-ins, permission changes, record views of sensitive data, exports, deletions, approvals, AI findings resolved, impersonation. Customers can view and export it.
- Application logs: structured, with request ID and tenant ID; **no personal or sensitive values**. The logger rejects objects containing classified fields.
- Alerts: repeated authorisation failures, bulk exports, isolation test failure in production probes, webhook signature failures, unusual AI spend.

### Secure development (CC8, CC7)
- Validate all input with schemas at the boundary; validate output shapes on the way out.
- Parameterised queries only.
- Output encoding by default; no raw HTML rendering of user or model content.
- Content Security Policy without `unsafe-inline` for scripts; frame-ancestors none; strict referrer policy.
- CSRF protection on state-changing requests; server actions accept only same-origin.
- SSRF: no fetching of user-supplied URLs, except through an allowlisted fetcher (Meta media).
- File handling as in the document pipeline.
- Dependencies: minimal, pinned, reviewed when added.

### Availability (A1)
- Point-in-time recovery on the database; backups of stored documents (Cloudinary backup setting, to be confirmed by the founder); a restore drill each quarter with the result recorded.
- Idempotent jobs with retries and dead-letter handling. As built (area 2b): jobs retry with backoff to a limit per kind and then stay `failed` with a code, which is the dead letter; see "Background jobs" above.
- Graceful degradation: if the AI provider is down, uploads still work and documents queue for processing.
- Status page.

### Confidentiality and privacy (C1, P)
- Data classification in the schema.
- Retention job and deletion workflow (`04-data-model.md`).
- Export for data subject requests and for customer offboarding.
- Subprocessor list published and versioned; data processing agreement template.
- Consent records with notice versions.

### Risk and vendor management (CC3, CC9)
- A vendor register in `docs/` listing each subprocessor, data shared, region, and their security attestation.
- This threat model reviewed each quarter and when a new module ships.

## Evidence produced automatically

| Evidence the auditor asks for | Where it comes from |
|---|---|
| Access reviews | Membership and role export per tenant; back-office access list |
| Change approvals | Pull request history with required checks |
| Vulnerability management | Dependency audit and secret scan results in CI |
| Logical access controls | Permission matrix tests; isolation test results |
| Incident handling | Incident runbook and records |
| Backup and recovery | Restore drill records |
| Data deletion | Retention job logs and data request records |

## Secrets

- Only in the hosting platform's encrypted environment settings, scoped per environment.
- Never in the repository, in client-side code, in logs or in error reports.
- `.env.example` lists names only.
- Rotation procedure documented per secret. Rotate on staff departure and on any suspicion.

## Incident response

A runbook will live at `docs/runbooks/incident.md` before launch, covering: detect, contain, assess data affected by tenant and classification, notify (customers; the OAIC and individuals where Australian law requires; Nepali authorities as counsel advises), fix, review. The audit log and storage access logs must be good enough to answer "whose data, which documents, when" within hours.

## Before the first customer

- [ ] Two-factor mandatory for staff
- [ ] Tenant guard on every database call, with scoping, schema-rule and isolation tests passing
- [ ] Documents stored as `authenticated`, download links expire within 300 seconds, uploads checked before use
- [ ] Audit log visible to the customer
- [ ] Redacting logger; error tracker scrubbing verified with a seeded passport number
- [ ] Backups and a completed restore drill
- [ ] Terms, privacy policy, DPA, subprocessor list, acceptable use policy reviewed by counsel
- [ ] External penetration test, or at minimum an independent review of authentication, authorisation and upload paths
- [ ] Vulnerability disclosure address on `/security`
