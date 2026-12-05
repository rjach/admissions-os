---
name: add-illustration
description: Add an SVG illustration for an empty, missing, no-access or error state in apps/web/src/illustrations. Use whenever a screen has a state where a person would otherwise see a blank area and no existing illustration fits.
---

# Add an illustration

Every state with nothing to show gets a picture, a title, a reason and a next step. This skill is for the picture.

## 1. Reuse first

Existing: `not-found`, `no-records`, `no-access`, `error`. A generic "nothing here yet" uses `no-records`. Draw a new one only when the state has its own meaning a person should recognise at a glance: no documents uploaded, no messages, no search results, all tasks done, offline.

## 2. Draw it in the house style

Open an existing file and match it:

- `viewBox="0 0 240 180"`, `fill="none"`, round line caps and joins.
- One object that says what is missing, a soft ground shadow, and two or three small accents. Calm, not cute. No people, no faces, no flags, no text.
- Outlines: `stroke="currentColor"` at 2.5px.
- Surfaces: `fill="var(--color-card, #fff)"`.
- The one accent: `var(--color-primary, #3b3fb6)`. For failures only: `var(--color-destructive, #c0392b)`.
- Quiet detail lines: `currentColor` with `opacity=".2"`.
- No `width`, `height`, `class`, `id`, `style`, `<script>`, external references or embedded images.
- Under 2.5 kB. Simplify paths until it is.

Colours come from the theme variables so the picture follows light and dark mode. Never a fixed colour except as the fallback inside `var()`.

## 3. Create the file

- `apps/web/src/illustrations/<state>.svg`, named for the state (`no-documents`), not the screen.
- Export it from `apps/web/src/illustrations/index.ts`, in alphabetical order:

```ts
export { default as NoDocumentsIllustration } from './no-documents.svg?react';
```

## 4. Use it

Through `EmptyState`, or as a ready-made state in `components/states/index.tsx` if more than one screen will use it:

```tsx
<EmptyState
  illustration={NoDocumentsIllustration}
  title="No documents yet"
  description="Documents the student uploads will appear here."
  action={<Button>Send upload link</Button>}
/>
```

The title says what is the case. The description says why and what happens next. The action is the one thing to do. No blame, no jokes, no exclamation marks.

## 5. Check

- `pnpm check`, `pnpm build`, `pnpm size`.
- Look at it with `pnpm dev` in light and dark mode and at 360px wide.
- The test for the screen asserts the illustration, title and action are shown in that state.
