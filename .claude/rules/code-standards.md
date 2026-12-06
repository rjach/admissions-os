---
paths:
  - "apps/**"
  - "packages/**"
  - "scripts/**"
---

# Code standards

Source: `docs/05-architecture-and-stack.md`. The founder's global maintainable-code rules also apply. `backend.md` and `frontend.md` add the rules for each side.

## Layout

```
apps/api         Node.js API: Fastify, Prisma, MongoDB
apps/web         Web app: Vite, React, TanStack, Tailwind, @aos/ui
apps/admin       Platform admin portal: the same stack
packages/shared  What both sides must agree on: schemas, permission matrix, error codes
packages/ui      Design system for both front ends: tokens, components, shell, preferences
```

- The web app never imports from `apps/api`, and the API never imports from `apps/web`. What both need lives in `packages/shared`.
- `packages/shared` contains no I/O, no framework and nothing secret. It is shipped to the browser.

## TypeScript

- Strict mode with `noUncheckedIndexedAccess`. No `any`, no `@ts-ignore`, no `@ts-expect-error` without a reason on the same line, no non-null assertions.
- Parse, do not cast. External data becomes a typed value by going through a Zod schema. `as` is for tests and for narrowing after a check, never for input.
- Types are inferred from schemas (`z.infer`), not written twice.
- Branded types for IDs (`OrgId`, `UserId`) so they cannot be swapped.
- Expected failures are typed: throw `AppError` with a code in the API; return a result type from pure functions.
- Type imports use `import { type X }`.

## Domain rules

- **Money:** integer minor units plus a currency code. Never floats. Never add amounts in different currencies.
- **Dates:** UTC timestamps. Dates read from documents keep the original string and calendar (BS or AD). Use the tested converter; never hand-roll date maths.
- **State changes:** through the state machine for that entity. No direct status updates.
- **IDs:** generated on the server. Never from the client.
- **Pagination:** every list is paginated with `PageQuerySchema` and `pageOf`. No unbounded queries.
- **Country figures:** read from a country pack. Never a fee, threshold or requirement in code or copy.

## Functions and names

- Small functions, early returns, one job each.
- Names say what the thing is in domain terms from `docs/glossary.md`: `commissionLine`, not `item`.
- No magic numbers or strings. Named constants.
- Comments explain why, not what. Exported functions have a JSDoc comment with `@param`, `@returns` and `@throws` where they apply.
- Error messages say what failed and include IDs, never personal data.
- Dependencies are passed in as arguments. No module-level clients or singletons outside `server.ts` and `main.tsx`.

## Simplicity

Build the simplest thing that satisfies the docs. No feature flags for things that will not vary, no generic framework for one use, no interface with one implementation (the storage interface is the recorded exception). Reuse what exists before adding.

## Before saying a change is done

Run `pnpm check`. It runs the dependency check, formatting, lint, type check and unit tests. For a web change also run `pnpm build && pnpm size`. Report exactly what was run and the result.
