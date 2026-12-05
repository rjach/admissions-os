---
name: api-endpoint
description: Add or change an API route in apps/api - the permission, schemas, service, audit event and unit tests, in the order that keeps tenant isolation intact. Use for any new endpoint or change to an existing one.
---

# Add an API endpoint

Read `.claude/rules/multi-tenancy.md`, `security.md` and `backend.md` first. Work in this order.

## 1. Pin it down

Write in the reply: the method and path, who calls it and with which role, which records it reads or changes, what it returns. Confirm the feature is in `docs/02-product-map.md` at the current release. If not, run `scope-check`.

## 2. Permission

Find the action in `packages/shared/src/permissions.ts`. If it is new, add the row and a case in `permissions.test.ts` for a role that may and a role that may not.

## 3. Schemas

In `modules/<name>/<name>.schema.ts` (or `packages/shared` if the web app needs them, written with `zod/mini`):

- Input: `z.strictObject`. Never an `orgId` field. Lists use `PageQuerySchema`.
- Output: exactly the fields the client may see. Lists use `pageOf(item)`.

## 4. Tests first

In `<name>.routes.test.ts`, following `platform/http/route.test.ts`:

1. No session gives `unauthenticated`.
2. A role outside the matrix gives `forbidden`, and the handler did not run.
3. Bad input gives `invalid_input`; the rejected value is not in the response.
4. A record of another organisation gives `not_found`.
5. A change writes the audit event with the right action and resource.
6. The response contains only the output schema's fields.

Run them. They must fail.

## 5. Service

In `<name>.service.ts`: functions that take `db` (the tenant client) and `actor`. All business rules live here.

- `select` only what the output needs.
- Filter on indexed fields; cursor pagination with `take: limit + 1`.
- Load by ID through `db`; nothing found means `throw notFound('<Thing>')`.
- Record-level scope (a counsellor's own students) is checked here.
- On create, pass `orgId: actor.orgId`.

## 6. Route

In `<name>.routes.ts`, with `tenantRoute`: `method`, `url`, `action`, `input`, `output`, `audit` (required for anything but GET), and a handler that calls the service. Export the routes from the module's `index.ts` and list them in `src/routes.ts`.

## 7. Schema change?

If a model or index is needed, stop and use `db-schema-change`.

## 8. Verify

`pnpm check` must pass. Then start it (`pnpm db:up`, `pnpm dev`) and call the route once by hand if sign-in exists; say so if it could not be exercised.

## 9. Review

Ask `security-reviewer` to review. Fix every critical and high finding.

## Report

The route, its permission, its audit event, the data classes it touches, what was run, what was not verified.
