---
paths:
  - "apps/web/**"
  - "apps/admin/**"
  - "packages/ui/**"
---

# Frontend rules

Stack: Vite, React 19, TanStack Router and Query, Tailwind CSS 4, shadcn/ui on Radix, lucide-react, motion, TypeScript. Applies to `apps/web`, `apps/admin` and `packages/ui`. The goal is an app that feels instant on a mid-range phone on a slow connection in Kathmandu, and looks as considered as Linear or Notion. The `ui-craft` skill holds the design rules.

## Libraries

- Routing: TanStack Router. Server state: TanStack Query. Tables, forms and long lists: TanStack Table, Form and Virtual, installed when first needed.
- Components: `@aos/ui` (`packages/ui`), shared by both apps. shadcn/ui patterns on the `radix-ui` package, `cmdk` for search lists and the command menu, `sonner` for toasts. They are our code; edit them to fit. Never add a component to one app that the other could use: put it in `@aos/ui`.
- **No native form controls.** No `<select>`, `<input type="date">`, `<input type="checkbox">` or `<input type="radio">`. Use `Select`, `Combobox`, `DatePicker`, `Checkbox`, `CheckboxGroup`, `Switch` and `SegmentedControl` from `@aos/ui`.
- **Never make a person type an ID.** Pick the record by name from a `Combobox` (server search when the list is long).
- Animation: `motion` (`motion/react`), through the shared transitions in `@aos/ui`. It respects the person's motion preference and the system's reduced-motion setting.
- Icons: `lucide-react`, imported one by one.
- **Nothing else.** No other UI kit, animation library, date library, state manager, HTTP client, utility belt or chart library. If the platform or an installed package can do it, use that. See `dependencies.md`.

## Structure

```
packages/ui/        design system: tokens, components, shell, preferences, logo
src/routes/         one file per screen (file-based routing)
src/components/     components only this app needs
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
- When a record carries the state of a background job (a reading, a suggestion, an upload check), show it: waiting and running with our mark, failed with the reason in plain words. Ask again with `refetchInterval` while it waits or runs, and stop when it ends. Never leave a screen that only a reload brings up to date.

## States

Every screen and every data region handles all of these. A screen without them is not finished.

| State | What the person sees |
|---|---|
| Loading | Our own mark: `Loader` in a button or field, `LoadingState` or `ListLoading` for an area, at the size of what it stands for. No generic spinner, no grey skeleton blocks, no layout jump when data arrives |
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

- Tailwind classes with the design tokens in `packages/ui/src/styles/theme.css`: `bg-primary`, `text-muted-foreground`. Never a raw colour, never a style object, never a new CSS file per component.
- Join classes with `cn()` from `@aos/ui`.
- Fonts are self-hosted variable fonts from `@fontsource-variable`, served from our origin. Never a font CDN.
- Works at 360px wide. Controls are 36px on a mouse and 44px on touch (`--control-h`).
- Animate only `opacity` and `transform`. Respect the motion preference (already global).
- The router restores the page scroll after each navigation renders. A screen that must open at a scroll position (a chat at its latest message) scrolls again after the router's `onRendered`, and its test asserts that scroll comes after `window.scrollTo`.
- Every screen works in light and dark mode, with each accent, font, density, corner and text size. Check at least light and dark before calling a screen done.

## Performance budget

Checked by `pnpm size` and in the Docker build. Raising a budget needs the founder's approval.

| What | Budget (gzip) |
|---|---|
| Initial script | 250 kB (raised from 120 to 230 on 6 December 2026 for `@aos/ui`, then to 250 the same day for the Release 1 routes; both founder-approved) |
| Initial style | 15 kB |
| Any lazy chunk | 60 kB |

- Never list `pendingComponent` in the router plugin's `codeSplittingOptions`: a split loading screen mounts through `use()` and React logs an error (learning log, 13 December 2026).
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
- Destructive or outbound actions ask for confirmation and name what will happen. Signing out asks too.

## Security

- The web app holds no secrets. Anything in `apps/web` is public.
- No tokens or personal data in `localStorage`, `sessionStorage`, URLs or the page title (ESLint blocks storage). The one exception is the appearance preferences in `packages/ui/src/preferences/store.ts` (mode, accent, font and the like), approved by the founder on 6 December 2026, and since 13 December 2026 how many times the "add to home screen" card was closed on this device.
- Never render user or model text as HTML.
- What a person may do is decided by the API. `can()` in the web app only hides what would be refused anyway.

## Text

Plain words, no hype, no exclamation marks. Follow `claims-and-wording.md`. Text will be translated into Nepali: no sentences assembled from fragments, no text inside images or illustrations.
