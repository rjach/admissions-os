---
name: write-unit-tests
description: Write or extend Vitest unit tests for API routes, services, shared schemas, React components or helpers in Admissions OS. Use when adding tests to existing code, writing tests before a feature, or reproducing a bug.
---

# Write unit tests

Read `.claude/rules/testing.md`. Unit tests only: no network, no database, no browser.

## 1. What does the code promise?

List the behaviours a caller or a person can observe. Test those. Ignore how it is built.

## 2. Pick the pattern

| Code | Pattern | Example to copy |
|---|---|---|
| API route | Build the app with a fake session and fake tenant client; call it with `app.inject` | `apps/api/src/platform/http/route.test.ts` |
| Service function | Call it with a fake `db` object (`vi.fn()` per method) and an actor | same file, `fakeDatabase()` |
| Pure function | Table of inputs and outputs with `it.each` | `apps/api/src/platform/db/tenant-scope.test.ts` |
| Zod schema | Accepts the valid, rejects each invalid case | `packages/shared/src/schemas.test.ts` |
| Component | Render, find by role and text, act, assert what is shown | `apps/web/src/components/states/states.test.tsx` |
| API client helper | Stub `fetch`, assert request and result | `apps/web/src/lib/api-client.test.ts` |

## 3. Cases every route needs

No session; wrong role; bad input (value not echoed); another organisation's record is `not_found`; the audit event for a change; only output-schema fields in the response.

## 4. Cases every component needs

Loading, empty (illustration, title, action), error (no raw message, retry works), success, and the main action.

## 5. Write them

- One reason to fail per test. Name it as a sentence.
- Synthetic data in obviously invalid formats.
- Mock only at the boundary: `fetch`, the tenant client, the session, the clock (`vi.useFakeTimers`).
- No snapshots.

## 6. Prove each test can fail

Written before the code: run it and watch it fail. Written after: break the code for a moment and confirm the test notices, then restore it.

## 7. Run

`pnpm check`. For one package while working: `pnpm --filter @aos/api test`, `pnpm --filter @aos/web test`, `pnpm --filter @aos/shared test`.

## Report

Behaviours covered, what is not covered and why, what was run and the result.
