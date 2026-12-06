---
name: add-icon
description: Add a custom icon as an SVG file in apps/web/src/icons. Use only when lucide-react has no icon for the shape, such as a local symbol. The product logo lives in packages/ui/src/brand.
---

# Add a custom icon

## 1. Check lucide first

Search https://lucide.dev/icons for the concept and two synonyms. If one fits, import it from `lucide-react` and stop. A custom icon is for a shape lucide does not have.

## 2. Draw it to match lucide

So custom and lucide icons sit together without looking different:

- `viewBox="0 0 24 24"`, drawn inside a 20 by 20 area (2px padding).
- `fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"`.
- No `width`, `height`, `class`, `id`, `style` or fixed colours.
- No `<script>`, no external references, no embedded images, no text.
- As few paths as possible. Under 1 kB.

## 3. Create the file

- `apps/web/src/icons/<name>.svg`, lower case with hyphens, named for what it shows (`nepal-flag`), not where it is used (`header-icon`).
- Export it from `apps/web/src/icons/index.ts`, in alphabetical order:

```ts
export { default as NepalFlag } from './nepal-flag.svg?react';
```

## 4. Use it

```tsx
import { NepalFlag } from '@/icons';

<NepalFlag aria-hidden="true" className="size-4" />
```

Size with `size-*` classes; colour with `text-*` classes. Decorative icons get `aria-hidden="true"`. An icon that is the only content of a button needs `aria-label` on the button.

## 5. Check

`pnpm check`, then look at it beside a lucide icon at 16px and 24px, in light and dark mode.

## Never

- Paste SVG markup into a component.
- Use an emoji or an image file as an icon.
- Bring in an icon package.
