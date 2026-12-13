---
name: frontend-screen
description: Build or change a screen in apps/web - route, data loading, every state (loading, empty, error, no access, not found), tests and bundle check. Use for any new page or meaningful change to one.
---

# Build a screen

Read `.claude/rules/frontend.md` first, and follow the `ui-craft` skill for layout, controls and copy.

## 1. One job

State who uses the screen and the one job it does for them, from `docs/02-product-map.md` and `docs/01-personas-and-jobs.md`. A screen with two jobs is two screens.

## 2. States before code

Fill in this table in the reply before writing anything:

| State | Shown |
|---|---|
| Loading | `LoadingState` or `ListLoading` with a caption, at the size of: ... |
| Empty | Illustration: ... Title: ... Description: ... Action: ... |
| Error | `ErrorState` with retry |
| No access | `NoAccessState` |
| Not found | `NotFoundState` (if the screen is for one record) |
| Success | ... |

If no illustration in `src/illustrations` fits the empty state, run `add-illustration` first.

## 3. Data

- A key factory for the area: `studentKeys.list(filters)`, `studentKeys.detail(id)`.
- Query functions call `apiRequest(path, schema, { signal })` with schemas from `@aos/shared` or `zod/mini`.
- The route `loader` calls `context.queryClient.ensureQueryData(...)` so data starts loading on hover.
- Mutations invalidate only the keys that changed.

## 4. Route file

`src/routes/<path>.tsx` with `createFileRoute`. Set `pendingComponent` (a `LoadingState` at the page's size) and `errorComponent`. Keep the file to wiring; move reusable parts to `src/components`.

## 5. Components

- Check `src/components/ui` first. Missing a shadcn component: `pnpm exec shadcn add <name>`, then read what it brought in and run `pnpm deps:check`.
- Icons from `lucide-react`, one import each. A shape lucide lacks: `add-icon`.
- Tables: TanStack Table. Forms: TanStack Form with a `zod/mini` schema. More than 100 rows: TanStack Virtual. Each is pre-approved and installed only when first used.

## 6. Tests

Beside the component: each state from the table renders the right thing; the main action works; an error never shows the raw message.

## 7. Checks

1. `pnpm check`
2. `pnpm build` then `pnpm size`. Note the numbers. Over budget means split or remove, never raise.
3. `pnpm dev`: look at it at 360px wide; use it with the keyboard only; throttle the network and watch the loading state. Say plainly what you could not check.

## 8. Review

`documentation-officer` for anything a documentation officer or student uses; `consultancy-owner` for owner screens; `compliance-reviewer` if the screen shows findings, visa information or AI output.

## Report

The states handled and the illustration for each, bundle sizes before and after, what was run, what was checked by hand, what was not.
