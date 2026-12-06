---
paths:
  - "apps/**"
  - "packages/**"
---

# Testing

Vitest for everything. Unit tests run with `pnpm test`; integration tests against a real MongoDB run with `pnpm test:integration` (start the database with `pnpm db:up` first). There are no end-to-end or browser tests yet; do not add a framework for them. A feature is not done until its tests exist and pass. Run them; never claim they pass from reading the code.

## Integration tests

- Files end in `.int.test.ts` and sit beside the code. They use the database URL from `inject('databaseUrl')`, a database whose name ends in `_test`.
- Each test creates its own organisations, so leftovers from earlier runs cannot change a result. The test database is never reset.
- Required for: every new tenant route (two organisations, A cannot read, list, change or delete B's record through it) and anything that writes logs from request input (the leak test in `platform/http/personal-data-leak.int.test.ts`).
- Tenant work in a test goes through `runWithContext`, which awaits inside the context. Prisma queries are lazy: a query returned unawaited from the context runs with no organisation and is refused.
- CI runs them on every pull request.

## What a unit test is here

- It runs without a network, a database or a browser.
- API routes are tested through the real pipeline with `app.inject`, a fake session and a fake tenant client (see `platform/http/route.test.ts`). That tests authentication, permission, validation, audit and output filtering for real.
- Business rules are tested by calling the service function with a fake `db`.
- Components are tested with Testing Library by what a person sees and does, never by implementation details.
- Tests sit beside the code: `thing.ts` and `thing.test.ts`.

## Required by change type

| Change | Tests required |
|---|---|
| New route | No session gives `unauthenticated`; a role outside the matrix gives `forbidden`; bad input gives `invalid_input` without echoing the value; a record of another organisation gives `not_found`; a change writes its audit event; the response has only the output schema's fields |
| New permission | A row in `permissions.test.ts` for a role that may and a role that may not |
| New model | `schema-rules.test.ts` passes unchanged |
| Service rule | Each branch, each refusal, each boundary value |
| State machine | Every allowed transition; at least one rejected transition; gate conditions |
| Money | Table-driven cases: rounding, currency, zero, refund |
| Dates | BS and AD conversion vectors; fiscal year boundaries; expiry on the boundary day |
| Country pack | Fixture students with expected checklists |
| Storage | A key for another organisation is refused; link lifetime is capped |
| Component | Loading, empty (with illustration), error and success states; the main action; keyboard use where it matters |
| API client or query helper | Success, each error code it handles, cancellation |
| Bug fix | A test that fails before the fix |

## Rules

- Synthetic data only, in obviously invalid formats: `SYNTHETIC-PASSPORT-000`, `nobody@synthetic.invalid`. Never a real person's detail.
- A test asserts behaviour a person or a caller can observe.
- One reason to fail per test. Names read as sentences: `refuses a key for another organisation`.
- Table-driven with `it.each` when the cases differ only in data.
- No snapshot tests. No tests of framework or library behaviour.
- No test is deleted, skipped or loosened to make a change pass. If a test is wrong, fix it and say why.
- Mocks are restored automatically. Mock at the boundary (fetch, the tenant client, the clock), never the function under test.
- Tests of `platform/db` and `platform/http` are security controls. Changing them is a reviewed change of its own.

## What the tests do not prove

That the screens work in a real browser. Until end-to-end tests exist, say so in the report when a change depends on it, and check it by hand on the running stack.

## Reporting

State exactly what was run and the result. If something could not be run, say so. "Tests pass" means you ran them in this session.
