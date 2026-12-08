---
paths:
  - "apps/api/**"
---

# Backend rules

Stack: Node.js 24, Fastify 5, Prisma 6 with MongoDB, Pino, Zod. Read `multi-tenancy.md` and `security.md` first; they outrank this file.

## Structure

```
src/config/     configuration, read once
src/platform/   the foundation: http pipeline, db clients, auth, audit, storage, logger, errors
src/modules/    one folder per business area
src/routes.ts   the list of every route served
```

- `platform/` knows nothing about business areas. `modules/` build on `platform/`.
- A module is imported only through its `index.ts`. No reaching into another module's files.
- Vendor SDKs live behind one platform folder each: `@prisma/client` in `platform/db`, `cloudinary` in `platform/storage`, `pino` in `platform/logger`. ESLint enforces this. Meta's Graph API (WhatsApp) is called only from `modules/messaging`; `check-edit.py` enforces that.

## A module

- `<name>.routes.ts`: routes only. Declare, validate, call the service, return. No business rules.
- `<name>.service.ts`: the rules. Functions take the tenant `db` and the actor as arguments. No Fastify types.
- `<name>.schema.ts`: Zod schemas. Shared ones go in `packages/shared`.
- Tests sit beside the code as `*.test.ts`.

## Database

- MongoDB through Prisma. Prisma is pinned to 6.x because Prisma 7 does not support MongoDB. Do not upgrade it.
- There are no migration files. Change `prisma/schema.prisma` with the `db-schema-change` skill, then `pnpm db:push`.
- Every query selects only the fields it returns (`select`). Never return whole documents to trim them later.
- Every list query: `where` on indexed fields starting with `orgId`, a stable `orderBy`, `take: limit + 1` to detect the next page, cursor pagination. Never `skip` on a large collection.
- To match an optional field that is not set, filter on `OR: [{ field: { isSet: false } }, { field: null }]`. On MongoDB, `{ field: null }` alone misses a field that was never written.
- No query inside a loop. Load related records in one query with `in`.
- More than one write: use the transaction your handler was given. Routes that change data already run in one.
- A field holding personal data gets a `/// classification:` comment in the schema and its name added to the logger's redaction list.

## Logging

- Use `request.log` in routes, or a logger passed in. Never `console`.
- Log IDs and codes. Never names, emails, phone numbers, document numbers, document text, message text or request bodies.
- Levels: `error` for a bug or outage that needs a person; `warn` for something recovered; `info` for one line per request and per job. Nothing in a hot path at `info`.

## Errors

- Expected failures: `throw new AppError(code, safeMessage, { logContext })`.
- Not found, or found in another organisation: `throw notFound('Student')`.
- Never catch an error to return a success. Never swallow `TenantScopeError` or `TenantContextMissingError`.

## Performance

- Fastify stays lean: no plugin without a reason, no synchronous work in a handler, no large JSON built in memory.
- Response bodies are compressed and capped by pagination. Request bodies are capped at 1 MB; files never pass through the API.
- Add an index with the query that needs it, in the same change.
- Nothing blocks start-up or shutdown: connections open lazily, shutdown finishes requests in flight.

## AI

Every model call goes through `runAi` from `modules/ai` (its `index.ts` only; ESLint blocks the rest), with dependencies from `createAiGatewayDeps`, a purpose registered in `modules/ai/purposes.ts` and a prompt in `modules/ai/prompts/<id>.v<n>.ts`. A new purpose comes with an evaluation set in `modules/ai/evals/sets/` and its price checked in `modules/ai/pricing.ts`. Run it with `pnpm --filter @aos/api eval <purpose>`. Rules: `ai-guardrails.md`.

## Not here yet

WhatsApp and billing are not built. Do not stub them or install their packages early. Each arrives with its own feature and its own threat model.

## Background jobs

Slow work, vendor calls and model calls run as jobs from `platform/jobs` (`docs/05-architecture-and-stack.md`, "Background jobs"). Never call a model or the scanner inside a request transaction.

- Declare a kind with `defineJob`: a payload of record IDs only, never values. Register its handler with `handleJob` in the module's job list, which `server.ts` passes to the runner.
- Queue with `enqueueJob` inside the transaction of the change that needs it. The organisation comes from the actor.
- A handler gets the tenant client and a system actor for the job's organisation. Do slow work outside a transaction, then write in a short `db.$transaction` that calls `holdLeaseIn` (or `completeIn` for the last write) and writes the audit event with `systemAuditActor`.
- Fail with `JobError(code, retry)`: a plain code, never a message. Add `{ report: true }` when only a person can put the result right.
- Never catch `TenantScopeError` or `TenantContextMissingError` in a handler.
