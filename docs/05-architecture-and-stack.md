# Architecture and stack

Two applications and one shared package in one repository. A web app in the browser, an API on Node.js, MongoDB behind it. No microservices.

The stack below was chosen by the founder on 6 December 2026 (ADR-0013) and replaces the first proposal (Next.js on Vercel with Postgres). The foundation is built and running; no screens or business features exist yet.

## Stack

| Layer | Choice | Reason |
|---|---|---|
| Web app | Vite, React 19, TypeScript | A static app that loads fast and can be served from anywhere |
| Routing and server state | TanStack Router, TanStack Query | Typed routes, a chunk per screen, one cache for server data |
| Tables, forms, long lists | TanStack Table, Form, Virtual | Installed when first needed |
| Components and styling | shadcn/ui on Tailwind CSS 4 | Component source lives in our repository; no runtime UI kit |
| Icons | lucide-react, plus SVG files in `src/icons` | Only the icons used are shipped |
| API | Node.js 24, Fastify 5 | Small and fast; one request pipeline |
| Logging | Pino | Structured, with redaction of personal data |
| Database | MongoDB, replica set | Founder's choice. No row-level security: see "Tenant isolation" |
| Data access | Prisma 6 | Prisma 7 has no MongoDB support, so the version is pinned |
| Validation | Zod (`zod/mini` in the browser) | One schema for input, output and types |
| Student documents | Cloudinary, `authenticated` delivery, behind an interface | Founder's choice, against the earlier recommendation. See "Files" |
| Containers | Docker: MongoDB, API, web behind nginx | One command runs the whole stack |
| Tests | Vitest unit tests | No end-to-end tests yet |
| Billing | By hand: NPR invoices paid by bank transfer, recorded in the admin portal | Built in `modules/billing` (area 11, 10 December 2026): NPR invoices, payments, credit notes and plan changes from the admin portal. No payment provider: card payment through Dodo was dropped by the founder on 10 December 2026 (ADR-0005, superseded) |
| Messaging | WhatsApp Cloud API as a Tech Provider | ADR-0008. Not built |
| AI | Anthropic API through one gateway module | Built in area 3; model calls run in background jobs |
| Background jobs | A job runner on MongoDB in `platform/jobs`, no queue package or broker | See "Background jobs" below |

Exact versions are in each `package.json`. Every package must be on the allowlist in `.claude/allowed-deps.json`.

### Not decided yet

| Topic | Note |
|---|---|
| Sign-in | Needs staff two-factor and one-time codes for students. Until it exists, every tenant route answers "unauthenticated" |
| Hosting | The API, clamd and the staff, admin and portal apps run on Render in Singapore (`config/render.production.yaml`); the website stays on Vercel; the database is MongoDB Atlas in the same region. The API is a long-running container with in-process job workers, so it cannot run as Vercel functions. Each app's nginx forwards its own `/api` paths over Render's private network, so the API has no public address. Steps: `deployment.md`. The founder handles accounts, secrets and the production deploy |
| Interface language | English and Nepali. No library chosen |
| Portal and admin apps | The student portal and the admin portal will be separate web apps in `apps/`, sharing `packages/` |

## Layout

```
apps/
  api/
    prisma/schema.prisma   models, with tenancy rules checked by a test
    src/config/            configuration, validated once at start-up
    src/platform/
      http/                the request pipeline: tenantRoute, publicRoute, error handling
      db/                  the guarded database clients and the tenant scoping
      auth/                session resolution
      audit/               audit events, written in the transaction of the change
      storage/             document storage interface and the Cloudinary adapter
      jobs/                the job runner: queue in a transaction, lease, retry, run as the system
      flags/               feature flags, read for one organisation
      logger.ts            the one logger, with redaction
      errors.ts            typed errors
      context.ts           who is acting, carried through async work
    src/modules/           one folder per business area (none yet)
    src/routes.ts          the list of every route served
  web/
    src/routes/            one file per screen
    src/components/        components only this app needs
    src/lib/               api client, query client
    src/icons/             custom icon SVG files
    src/illustrations/     SVG pictures for empty and error states
packages/
  shared/                  schemas, permission matrix, error codes used by both sides
  ui/                      design system for apps/web and apps/admin: tokens, shadcn-style
                           components on Radix, the sidebar shell, appearance preferences, logo
```

Rules:

1. The web app and the API never import from each other. What both need is in `packages/shared`. What the two front ends share is in `packages/ui`, which the API never imports.
2. A module is imported only through its `index.ts`.
3. Each vendor SDK is used in one folder only: Prisma in `platform/db`, Cloudinary in `platform/storage`, Pino in `platform/logger`. Lint enforces this.
4. Country rules never appear in module code. Modules ask the pack engine.

## Request path

Every route is declared with `tenantRoute` or `publicRoute`. There is no other way to add one.

```
request
 → resolve the session (who, which organisation, which role)
 → authorise: can(role, action), from the shared permission matrix
 → validate body, query and params (Zod)
 → run the handler inside the tenant context
     for a change: inside a database transaction, with the audit event written in it
 → parse the result through the output schema (no accidental fields)
```

A route that changes data without declaring its audit event fails at start-up.

## Tenant isolation

MongoDB cannot enforce isolation itself, so there is one database-level layer fewer than the first proposal had. What holds it:

1. **One guarded client.** Only `platform/db/database.ts` creates database clients. Handlers receive a client that rewrites every call to include the organisation from the session, refuses raw commands and unknown operations, and refuses any input naming another organisation.
2. **A check on the way out.** Every result, including rows pulled in through `include`, is checked to belong to the current organisation. A scoping mistake fails the request instead of leaking a row.
3. **The schema is tested.** A test fails if a model lacks `orgId` without being declared global, or if an index or unique constraint does not start with `orgId`.
4. **No tenant, no data.** Work with no organisation set throws. Nothing defaults to "all".
5. **Storage.** Keys start with `org/{orgId}/`. A download link is created only after the database returned the document record, and the key is checked again.
6. **Lint and hooks** block importing the Prisma client, raw commands, and taking `orgId` from request input.

What this does not give, and how the gap is narrowed:

| Gap | Mitigation |
|---|---|
| A bug in the scoping code affects every query | It is one small pure module with exhaustive unit tests; changing it is a reviewed change of its own |
| `connect` by an ID from input is not seen by the guard | Rule and review: load the record through the tenant client first |
| Unit tests do not run against a real database | Integration tests against MongoDB are the first tests to add when testing goes beyond unit level |
| A person with database credentials sees everything | Production access is the founder's to restrict; MongoDB roles can limit the admin path to account collections |

## Files

Student documents are stored on Cloudinary, through the `DocumentStorage` interface.

- The browser uploads directly with a ticket signed by the API. Files never pass through the API.
- Every document is delivery type `authenticated`: neither the file nor anything derived from it can be fetched without a signature.
- Downloads use Cloudinary's private download URL, which expires. The API caps the lifetime at 300 seconds. Cloudinary's ordinary signed delivery URLs do not expire and are never used for documents.
- Keys contain only IDs.

Open points for the founder, as infrastructure: Cloudinary's region and data processing agreement, access logging for document views, turning on strict transformations, and the fact that Cloudinary staff and anyone with the account's API secret can read every document. The earlier recommendation (a private S3 bucket with our own keys) is recorded in ADR-0002; the interface keeps a move to it down to one new file.

### The upload check

Every upload lands in `org/{orgId}/quarantine/`. `checkUpload` in `platform/storage/check-upload.ts` decides whether it may leave. It accepts only a key of exactly `org/{orgId}/quarantine/{id}` for the caller's organisation; any other key is `unreadable` and nothing in the store is touched.

1. Read the store's record of the file: size, format, page count. Nothing is downloaded yet. A wrong format, more than 20 MB or more than 50 pages rejects it. A PDF with no page count cannot be judged.
2. Stream the file once from the store through a short-lived link made on the server. The stream goes to clamd, the ClamAV daemon, over its INSTREAM command. The first 16 bytes are kept and every byte is counted on the way through.
3. The bytes streamed must equal the size in the store's record. If they differ, the verdict does not cover the whole file and the result is `unreadable`.
4. Read the type from the first bytes, never from the file name or the browser's content type. Allowed: PDF, JPEG, PNG, HEIC and HEIF. The bytes must agree with the store's format.
5. Clean: move the file to `org/{orgId}/documents/`, still delivery type `authenticated`, and return the new key. Rejected for type, size, pages or malware: delete it.

It fails closed. If the store, the scanner or the network fails, or the scanner is not configured, the result is `unreadable` and the file stays in quarantine, where nothing can use it. Results and log lines hold storage keys and reasons only. Limits and allowed types are named constants in `platform/storage/upload-check.ts`.

Storage keys are checked by shape, not only by prefix. The organisation ID must be a MongoDB ObjectId. Download links are made only for `documents/` keys, so an unchecked file has no link. `remove` deletes only `quarantine/` keys: a released document is deleted only by the retention service, which is not built.

#### clamd

clamd's settings are in `config/clamav/clamd.conf`, mounted read-only over the image's own file. The image's documentation describes overriding files in `/etc/clamav` this way. The settings:

- `StreamMaxLength` and `MaxFileSize` are 20M, the policy limit. `MaxScanSize`, the total clamd may unpack from one file, is 100M: at 20M nearly every large compressed PDF would fail on its own contents.
- `MaxRecursion 10`, `MaxFiles 1000`, `MaxScanTime 50000` (under the client's 60-second timeout).
- `AlertExceedsMax`, `AlertEncrypted` and `AlertBrokenExecutables` are on. clamd's defaults answer OK for content it could not scan. With these on it answers `Heuristics.<...> FOUND`, which the check treats as malware.

What this means for users: **an encrypted or password-protected PDF is rejected**, because its contents cannot be scanned. So is a PDF with one part that unpacks to more than 20 MB. Measured on synthetic files: with the image's defaults clamd answered OK to both; with ours it flagged `Heuristics.Encrypted.PDF` and `Heuristics.Limits.Exceeded.MaxFileSize`. How often real bank statements are password-protected, or a real scan has an over-limit part, is not measured yet. Interface copy for these rejections must tell the user to upload an unprotected copy, not that the file is infected.

Two services run the same image (`clamav/clamav:1.5.5-debian13-slim`):

- `clamav`, profile `full`: no published port. It shares the internal `scanner` network with the API only. The web server is not on it, and it has a separate network for signature updates.
- `clamav-local`, profile `scan`: published on 127.0.0.1:3310 for `pnpm --filter @aos/api test:clamav`, which scans EICAR, an encrypted PDF, an over-limit PDF and a clean PDF, and fails when clamd is not reachable.

clamd needs about 1 to 2 GB of memory with signatures loaded (measured: 1,018 MiB). Each container is capped at 3 GB because a signature reload briefly holds two copies. The image ships with signatures and freshclam keeps them current.

Since area 2b (6 December 2026) the `document.check` job calls `checkUpload` (see "Background jobs" below). Still open:

- Deleting a rejected file happens in the store before the record says `rejected`. If the record update then fails, the job retries, finds the quarantine file gone, and ends `check_unfinished`. The record stays `pending_check` with nothing behind it; the person sees `failed` and uploads again.
- Files left in quarantine after a failed check are not cleaned up. That belongs to the retention service.
- `describe` finds a file by trying Cloudinary's image, raw and video kinds in turn, because uploads use resource type `auto`. Each try is one Admin API call; a check of an allowed file costs one. The account's Admin API rate limit has not been checked against expected volume.
- CI does not run the ClamAV test. It needs a 1 GB container that CI does not start.

## Background jobs

Work that is slow, talks to a vendor or must survive a restart runs as a job, not in a request. Built in Release 1, area 2b. Code: `apps/api/src/platform/jobs/`.

- **Queue.** `enqueueJob` creates a `Job` row in the caller's transaction: the organisation from the session, a registered kind, a payload of record IDs checked against the kind's schema, and `runAfter`. The request answers at once.
- **Kinds** are registered at start-up with a payload schema and a retry limit. A job of a kind the runner does not know, or with a payload that does not parse, fails at once (`unknown_kind`, `payload_invalid`). Kinds today: `document.check` (6 attempts), `document.extract` (3), `document.compare` (3).
- **Claim.** A worker lists active and suspended organisations (ID and status) through the directory client, then, in each organisation's tenant context, finds due jobs (queued and due, or running with an expired lease) and claims one with a compare-and-set in a transaction. The claim sets a lease (60 seconds, renewed every 20). Two workers never run the same job; proved on MongoDB in `job-runner.int.test.ts`.
- **Run.** Each job runs in `runWithContext` with a system actor for its organisation and receives the tenant client, so the tenant guard applies to every query exactly as in a request. Model calls and the virus scan run outside any transaction; the results are saved in short transactions that also check the lease and write the audit event.
- **Retry.** A failure a handler marks as retryable, a write conflict or an unexpected error is retried after 10 seconds, doubling to at most 15 minutes, until the kind's limit; then the job is `failed`. A tenant guard error ends the job at once and is reported. Only a plain error code is stored, never a message.
- **Audit.** Changes a job makes are audited with actor kind `system` and the person whose action queued the work (`onBehalfOfUserId`).
- **Logs** carry job ID, kind, organisation ID, attempt and error code only.
- **Shutdown.** On SIGTERM the runner stops claiming, waits up to 25 seconds for running jobs, then gives back the leases of any still running so another worker picks them up without waiting for the lease to run out.
- **Where it runs.** In the API process when `JOB_WORKERS=on` (the default outside production; production must say). `JOB_CONCURRENCY` sets jobs at a time per process (default 2). Several API processes can all run workers.

Limits as built: every worker polls every active organisation every 2 seconds, one query each, which is fine for tens of organisations and not for thousands. Retries have no jitter. A suspended organisation's queue is asked only for kinds whose definition says `runsWhileSuspended: true` (since 10 December 2026: `organisation.export` and `organisation.export_expire`); every other kind, and any kind without the mark, waits queued until a restore, and no recurring job is scheduled for it. `job-kinds.test.ts` pins the marked list. There is no separate worker process yet.

## Performance

Web, checked by `pnpm size` and in the Docker build:

| What | Budget (gzip) | Measured, no screens |
|---|---|---|
| Initial script | 120 kB | 114 kB |
| Initial style | 12 kB | 3 kB |
| Any lazy chunk | 60 kB | under 1 kB |

- Each screen is its own chunk and starts loading when the pointer reaches its link.
- The API is served from the same origin as the page, so no request needs a CORS preflight.
- Hashed asset files are cached for a year; the page itself is always revalidated.
- System fonts only. No third-party scripts.
- Server data is cached for 30 seconds and dropped after 5 minutes unused, so a tab left open does not grow.

API:

- Every list is paginated with a cursor and capped at 100 rows.
- Queries select only the fields they return and filter on indexes that start with `orgId`.
- Responses are compressed. Request bodies are capped at 1 MB.
- Measured idle memory in Docker: API about 35 MB, web server about 9 MB.

## Environments

| Environment | Data | Access |
|---|---|---|
| Local | Synthetic data only. `docker compose` for MongoDB | Developers and agents |
| Staging | Synthetic data; real integrations in sandbox mode | Team |
| Production | Real data | Least privilege; no developer has standing database access |

**Production data is never copied to another environment.**

## Testing

Unit tests only for now. See `.claude/rules/testing.md` for what each kind of change needs.

| Covered by unit tests today | Not covered yet |
|---|---|
| Tenant scoping of every database operation | The same against a real MongoDB |
| Schema tenancy rules | Screens in a real browser |
| The request pipeline: authentication, permission, validation, audit, output filtering, error handling | The full journey in `03-workflows.md` |
| Permission matrix, configuration, log redaction, storage keys and link lifetime | |
| API client, retry policy, empty and error states | |

## Commands

```
pnpm db:up        start MongoDB in Docker
pnpm dev          API on :4000 and web on :5173
pnpm check        dependency check, format, lint, type check, unit tests
pnpm build        build both apps
pnpm size         check the web bundle against the budget
pnpm db:push      sync the schema and indexes to the local database
docker compose --profile full up --build     the whole stack on :8080
```

## Things deliberately not built

Event bus, GraphQL, a public API, a plugin system, multi-region. Add when a customer needs it.
