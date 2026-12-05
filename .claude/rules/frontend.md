---
paths:
  - "apps/web/**"
---

# Frontend rules

Stack: Vite, React 19, TanStack Router and Query, Tailwind CSS 4, shadcn/ui, lucide-react, TypeScript. The goal is an app that feels instant on a mid-range phone on a slow connection in Kathmandu.

## Libraries

- Routing: TanStack Router. Server state: TanStack Query. Tables, forms and long lists: TanStack Table, Form and Virtual, installed when first needed.
- Components: shadcn/ui, copied into `src/components/ui` with `pnpm exec shadcn add <name>`. They are our code once copied; edit them to fit.
- Icons: `lucide-react`, imported one by one.
- **Nothing else.** No other UI kit, animation library, date library, state manager, HTTP client, utility belt or chart library. If the platform or an installed package can do it, use that. See `dependencies.md`.

## Structure

```
src/routes/         one file per screen (file-based routing)
src/components/ui/  shadcn components
src/components/     shared components of our own
src/lib/            api client, query client, helpers
src/icons/          custom icon SVG files
src/illustrations/  SVG pictures for empty and error states
```

- A route file wires the screen: its data, its states, its layout. Reusable pieces move to `components/`.
- Import with `@/`. No `../../`.

## Data

- Every API call goes through `apiRequest` in `lib/api-client.ts` with a response schema. Never call `fetch` directly (ESLint blocks it).
- Every read is a TanStack Query with a key from a small key factory per area. Never fetch in an effect. Never copy server data into component state.
- Pass the query's `signal` to `apiRequest` so leaving a screen cancels its requests.
- A route that needs data loads it in the route `loader` with `queryClient.ensureQueryData`, so it starts on hover, before the click.
- After a change, invalidate the smallest set of keys that changed. Never invalidate everything.
- Lists use the cursor from `pageOf`. Never load "all" of anything.
- Schemas come from `zod/mini`, never full `zod` (ESLint blocks it).

## States

Every screen and every data region handles all of these. A screen without them is not finished.

| State | What the person sees |
|---|---|
| Loading | A skeleton in the shape of the content. No spinner for a whole page, no layout jump when data arrives |
| Empty | `NoRecordsState` or `EmptyState` with an illustration, what would appear here, and the way to add one |
| Error | `ErrorState` with a retry. Never the raw error message |
| No access | `NoAccessState` |
| Not found | `NotFoundState` |

**Every empty, missing or failed state shows an illustration from `src/illustrations`.** A blank area or a bare line of text is a defect. If no existing illustration fits, add one with the `add-illustration` skill.

## Icons and illustrations

- Use a lucide icon when one exists. A custom icon is only for a shape lucide does not have.
- Custom icons are SVG files in `src/icons`, exported from `src/icons/index.ts`. Illustrations are SVG files in `src/illustrations`, exported from its `index.ts`. Use the `add-icon` and `add-illustration` skills.
- Never paste SVG markup into a component, and never draw with an emoji.
- Decorative icons get `aria-hidden="true"`. An icon that is the only content of a button needs an `aria-label` on the button.

## Styling

- Tailwind classes with the design tokens in `src/styles/app.css`: `bg-primary`, `text-muted-foreground`. Never a raw colour, never a style object, never a new CSS file per component.
- Join classes with `cn()`.
- System fonts only. No web fonts.
- Works at 360px wide. Touch targets at least 44px.
- Animate only `opacity` and `transform`. Respect reduced motion (already global).

## Performance budget

Checked by `pnpm size` and in the Docker build. Raising a budget needs the founder's approval.

| What | Budget (gzip) |
|---|---|
| Initial script | 120 kB |
| Initial style | 12 kB |
| Any lazy chunk | 60 kB |

- Every route is its own chunk (automatic). Anything heavy that is not needed at first paint is loaded with `React.lazy` or a dynamic import: editors, PDF viewers, charts, large dialogs.
- Lists that can pass 100 rows are virtualised.
- No work at module top level. No large constant tables in the initial chunk.
- Images have `width` and `height`, `loading="lazy"` below the fold, and are never larger than they are shown.
- Do not memoise by default. Measure first; then fix the cause (state too high in the tree, unstable keys, a missing `select` on a query).
- Keep state as low in the tree as it can live. A keystroke must not re-render a table.
- Timers, listeners and subscriptions are cleaned up. A tab left open all day must not grow.

## Accessibility

- Everything reachable and usable with a keyboard, with a visible focus ring.
- Form fields have labels. Errors are tied to their field and announced.
- Colour is never the only signal.
- Destructive or outbound actions ask for confirmation and name what will happen.

## Security

- The web app holds no secrets. Anything in `apps/web` is public.
- No tokens or personal data in `localStorage`, `sessionStorage`, URLs or the page title (ESLint blocks storage).
- Never render user or model text as HTML.
- What a person may do is decided by the API. `can()` in the web app only hides what would be refused anyway.

## Text

Plain words, no hype, no exclamation marks. Follow `claims-and-wording.md`. Text will be translated into Nepali: no sentences assembled from fragments, no text inside images or illustrations.
