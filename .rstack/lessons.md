# Lessons

The mode reads this file at the start of every task and cites a lesson by id when it changes a decision. Append-only. Retire by status, never by deletion.

| id | date | scope | trigger | rule | enforced by | status |
|---|---|---|---|---|---|---|
| L-001 | 2026-12-06 | eng | "Root cause: the query ran with no organisation because Prisma queries are lazy and the helper returned the query unawaited from runWithContext" | Tenant work awaits inside the context; `runWithContext` takes async work and awaits it itself | `apps/api/src/platform/context.ts` (signature), `platform/db/tenant-isolation.int.test.ts` | active |
| L-002 | 2026-12-06 | eng | "Root cause: a passport number reached the log because the request serializer logged the raw path the client sent" | Log the matched route pattern, never the raw path or query | `apps/api/src/platform/logger.ts`, `platform/http/personal-data-leak.int.test.ts` | active |
| L-003 | 2026-12-06 | eng | "Root cause: deactivation and role change revoked no sessions because Prisma on MongoDB matches { revokedAt: null } only against a stored null, and new sessions never write the field" | Match an unset optional field with `isSet: false` or null, and prove the filter against the real database | `apps/api/src/modules/auth/auth-flow.int.test.ts` (deactivation), `.claude/rules/backend.md` | active |

Columns:

- **scope** is `eng`, `product`, or `both`. The mode reads only the rows whose scope matches the track in `.rstack/profile.md`, plus `both`.
- **trigger** is a quote: the human's words, the root cause line, or the verdict. Never a paraphrase.
- **enforced by** is a path to the type, check, hook, script, or test. The word `rule` means nothing enforces it except the mode reading this file. Three `rule` rows on one theme are a class for `/correct`.
- **status** is `active`, `retired`, or `promoted` (moved into a skill edit by `/reflect`).
