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
| Billing | Dodo Payments outside Nepal; NPR invoices by bank transfer in Nepal | ADR-0005. Not built |
| Messaging | WhatsApp Cloud API as a Tech Provider | ADR-0008. Not built |
| AI | Anthropic API through one gateway module | Not built |

Exact versions are in each `package.json`. Every package must be on the allowlist in `.claude/allowed-deps.json`.

### Not decided yet

| Topic | Note |
|---|---|
| Sign-in | Needs staff two-factor and one-time codes for students. Until it exists, every tenant route answers "unauthenticated" |
| Background jobs | Needed for document processing, reminders and webhooks |
| Hosting | The web app is static files and can go on Vercel or any CDN. The API is a long-running container and cannot run as Vercel functions without changes. The founder handles infrastructure |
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
      logger.ts            the one logger, with redaction
      errors.ts            typed errors
      context.ts           who is acting, carried through async work
    src/modules/           one folder per business area (none yet)
    src/routes.ts          the list of every route served
  web/
    src/routes/            one file per screen
    src/components/        shared components; ui/ holds shadcn components
    src/lib/               api client, query client
    src/icons/             custom icon SVG files
    src/illustrations/     SVG pictures for empty and error states
packages/
  shared/                  schemas, permission matrix, error codes used by both sides
```

Rules:

1. The web app and the API never import from each other. What both need is in `packages/shared`.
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

Not built yet: the check of each upload (real type, size, page count, malware) before it leaves quarantine.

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
