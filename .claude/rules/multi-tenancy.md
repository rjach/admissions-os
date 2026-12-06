# Multi-tenancy

One consultancy must never see another's data. A single cross-tenant leak of a passport ends the business.

**MongoDB has no row-level security.** The database will happily return any tenant's rows to any query. Isolation is enforced in exactly one place in our code, `apps/api/src/platform/db/`, and proved by tests. Treat that folder as the most sensitive code in the repository.

## How it works

1. A route is declared with `tenantRoute`. The pipeline resolves the session and puts the actor (with `orgId`) into the request context.
2. The handler receives `db`, the tenant client. It has no other way to reach data.
3. Every call on that client passes through `scopeToTenant`, which adds `orgId` to the filter or the new row, and refuses raw commands, global models and unknown operations.
4. Every result passes through `assertResultInTenant`, which fails the request if any row, including one pulled in by `include`, belongs to another organisation.

## Rules

1. **Every model has `orgId` or is listed in `GLOBAL_MODELS`.** `schema-rules.test.ts` fails otherwise. Adding a model to `GLOBAL_MODELS` needs the founder's approval: it means "holds no tenant data".
2. **`orgId` comes from the session, never from the request.** Never read an organisation from a body, query string, path or header. Do not add `orgId` to any input schema.
3. **Never import `PrismaClient`.** Only `platform/db/database.ts` creates clients. ESLint blocks the import everywhere else. Use the `db` your handler was given; pass it to services as an argument.
4. **No raw database commands** (`$runCommandRaw`, `findRaw`, `aggregateRaw`) on tenant data. The tenant client refuses them. If an aggregation truly cannot be expressed in Prisma, stop and ask: it needs a reviewed helper inside `platform/db` that takes `orgId` as a required argument.
5. **Every index and unique constraint on a tenant model starts with `orgId`.** A phone number is unique within a consultancy, not globally. The schema test enforces this.
6. **On create, pass `orgId: actor.orgId` explicitly.** The client checks it and refuses any other value.
7. **Never `connect` a relation by an ID taken from input** without first loading that record through the tenant client. A lookup that returns nothing is "not found". `connect` is the one write the guard cannot see inside.
8. **A record in another organisation is "not found", not "forbidden".** Use `notFound()` from `platform/errors`. A caller must not be able to learn which IDs exist.
9. **Storage keys start with `org/{orgId}/`.** A download link is created only after the tenant client has returned the document record. `assertKeyBelongsToOrg` checks again.
10. **Work outside a request sets the tenant explicitly.** Jobs and scripts call `runWithContext` with an actor. Work with no tenant fails with `TenantContextMissingError`. Never catch that error.
11. **Caches and rate-limit keys include the organisation.** Never cache a tenant response under a key another tenant could hit. On the web, the query cache is cleared on sign-out and on organisation switch.
12. **Never put two tenants' data in one model call, export, search index or notification.**
13. **Branch and role scoping sits on top**, in the service layer: a counsellor sees their own students where the role says so.
14. **Sub-agents are separate organisations** linked by an explicit sharing record for specific students.
15. **The platform admin path is separate.** It may read account, billing and usage data across tenants and no student data. See `docs/12-platform-admin.md`.

## Never do this

- Edit `tenant-scope.ts` or `database.ts` as part of a feature. A change there is its own reviewed change, with new test cases written first.
- Add an operation to the allowed sets in `tenant-scope.ts` without a test for it.
- Weaken or skip a test in `tenant-scope.test.ts` or `schema-rules.test.ts`.
- Build a query filter by spreading request input into `where`.

## Tests required with every new model or route

- A route test with two organisations: A cannot read, list, update or delete B's record through this route, and gets `not_found`.
- A permission test: a role the matrix does not list gets `forbidden`.
- For a new model: `schema-rules.test.ts` passes without changes to the test.

## Review

Name in the report any change that adds a model, a route, a job, an export or anything a sub-agent can see, or that touches `platform/`. The founder asks for a `security-reviewer` pass when they want one (see `CLAUDE.md`).
