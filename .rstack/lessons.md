# Lessons

The mode reads this file at the start of every task and cites a lesson by id when it changes a decision. Append-only. Retire by status, never by deletion.

| id | date | scope | trigger | rule | enforced by | status |
|---|---|---|---|---|---|---|
| L-001 | 2026-12-06 | eng | "Root cause: the query ran with no organisation because Prisma queries are lazy and the helper returned the query unawaited from runWithContext" | Tenant work awaits inside the context; `runWithContext` takes async work and awaits it itself | `apps/api/src/platform/context.ts` (signature), `platform/db/tenant-isolation.int.test.ts` | active |
| L-002 | 2026-12-06 | eng | "Root cause: a passport number reached the log because the request serializer logged the raw path the client sent" | Log the matched route pattern, never the raw path or query | `apps/api/src/platform/logger.ts`, `platform/http/personal-data-leak.int.test.ts` | active |
| L-004 | 2026-12-06 | eng | "Root cause: pack code reached the web bundle because the shared index re-exported modules whose top-level schema construction is a side effect the bundler keeps" | Code only the API needs is a subpath export of `@aos/shared`, never re-exported from its index; run `pnpm build && pnpm size` after any shared change | `packages/shared/package.json` (exports), `pnpm size` budget (backstop only: 119.1 kB passed the 120 kB budget) | active |

Columns:

- **scope** is `eng`, `product`, or `both`. The mode reads only the rows whose scope matches the track in `.rstack/profile.md`, plus `both`.
- **trigger** is a quote: the human's words, the root cause line, or the verdict. Never a paraphrase.
- **enforced by** is a path to the type, check, hook, script, or test. The word `rule` means nothing enforces it except the mode reading this file. Three `rule` rows on one theme are a class for `/correct`.
- **status** is `active`, `retired`, or `promoted` (moved into a skill edit by `/reflect`).
