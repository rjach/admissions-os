---
name: ui-craft
description: Design and review any screen, component, dialog or copy in apps/web, apps/admin or packages/ui to the founder's bar (Linear, Notion). Lists what to do and what never to do, and how to record UI feedback. Use for every UI change, every UI review, and the moment the founder comments on the interface.
---

# UI craft

The bar is Linear and Notion: calm, dense where it helps, nothing decorative, every pixel on purpose. A consultancy owner should trust it on sight; a counsellor should never wait or guess. Read `.claude/rules/frontend.md` first. Components live in `@aos/ui` (`packages/ui`).

## When the founder gives UI feedback

Do this before changing any code, in the same session:

1. Add an entry to `docs/learning-log.md` with the `log-learning` skill, under "Founder corrections" as well. Quote what was wrong, in their words.
2. Turn it into a rule: add a line to **Do** or **Never** below. If it can be checked, also make it a lint rule, a hook or a test.
3. Then fix every place it applies, in both apps, not only the screen that was named.

The same comment twice means step 2 was skipped.

## Do

**Structure**
- One frame: the sidebar (`Sidebar`, `AppFrame`). No top navigation bar. Each page has a 48px header with the sidebar toggle and breadcrumbs, then `PageHeader`.
- The sidebar holds the workspace switcher at the top, search (⌘K), sections of places, and the person's menu at the bottom. It collapses to icons with tooltips and becomes a sheet on phones.
- `Page` widths: `narrow` for forms, `default` for lists, `wide` for tables.
- Lists are one raised card with dividers, not a stack of bordered boxes.

**Controls**
- Every text field has a placeholder: an example in the expected form (`FIELD_EXAMPLES` in `@aos/ui` for email, phone, codes, amounts and names) or a short prompt of what to write. It never repeats the label or the hint, and it never stands in for the label. ESLint fails an `Input` or `Textarea` without one.
- Pick, do not type: a person, tenant, plan, role, action or date is chosen from a `Select`, `Combobox` or `DatePicker`, with names and descriptions. A raw ID is never asked for and never shown as the main label.
- Two to four choices: `SegmentedControl`. On or off: `Switch`. Several of a set: `CheckboxGroup` with a description per option.
- Dates have presets ("In 30 days") and a minimum when the past makes no sense.
- Filters apply as you choose them. A text search is debounced. "Clear filters" appears only when a filter is set.
- Buttons show `pending`, which draws `Loader`, with a present-tense label ("Saving role"). A dialog cannot be closed while its action is pending.
- Anything a person must carry to their phone (a two-factor setup link) is a `QrCode` with the same thing as text beside it (founder, 31 December 2026). It is drawn on the device, never by an image service.
- Row actions sit behind a `⋯` menu named "Manage <name>". Your own row has none.

**Feedback**
- Every change ends in a toast that says what happened, in the past tense ("Plan changed").
- Destructive or session-ending actions use `ConfirmDialog`, name the consequence, focus Cancel first, and say "Deactivate", not "OK". Signing out is confirmed.
- Field errors appear under the field, tied by `aria-describedby`, after the first submit. From then on they follow the values: a message goes the moment its field is fixed, not on the next submit. Keep them with `useLiveErrors` (ESLint refuses `useState` for errors). Form errors use `FormMessage`.
- Every empty, loading, error, no-access and not-found state is designed: an illustration and one next step.
- Loading is our own mark, everywhere (founder, 13 December 2026). A button or field that waits shows `Loader`. An area that waits shows `LoadingState` with a caption ("Loading remittances"), at the size of what it stands for, so nothing jumps when the data arrives. A list uses `ListLoading` with its number of rows.

**Visual**
- Tokens only (`bg-card`, `text-muted-foreground`, `bg-primary-soft`). Check light and dark, and at least two accents.
- Text, placeholders included, reaches 4.5:1 contrast (3:1 for large text) on what is behind it, in light and dark and every accent. Text in the accent colour uses `text-primary-ink`, never `text-primary`.
- Type: 13px body in dense UI, 22px page titles with tight tracking, `tabular` for numbers and dates.
- Spacing on a 4px grid. Group with space first, then a divider, then a card. Never all three.
- Motion: short (150 to 250 ms), opacity and transform only, through `transitions` in `@aos/ui`. It must respect the motion preference.
- Responsive from 360px: dialogs become bottom sheets, row details wrap below the name, touch targets reach 44px.
- Every scroll container is `relative`, so `sr-only` text and other absolute children are clipped by it instead of widening the page or leaving blank space to scroll into. A scroll area inside a dialog is `DialogBody`. ESLint fails a scrolling `className` without `relative`. Check 360px with records on screen, not only the empty state.
- An email, URL or message in a narrow column has a width it cannot pass and breaks anywhere (`[overflow-wrap:anywhere]`). Check with the longest real value, not the sample one.
- A grid track that holds text is `minmax(0,1fr)`, never a bare `1fr`, and a list of truncated names sits in `grid-cols-1` grids: otherwise a long name widens its column and prints over the next one (founder, 14 December 2026). ESLint fails a bare `1fr` track. Check with the longest name the list can hold.

**Preferences**
- Mode (system, light, dark), accent, font, text size, density, corners, sidebar and motion live in the appearance dialog and the command menu. A new visual option goes there, not in a page.

## Never

- A native `<select>`, date input, checkbox or radio.
- A text field with no placeholder, or a placeholder that is the only label.
- A raw `<input>` or `<textarea>` in an app. Use `Input` or `Textarea` from `@aos/ui` (ESLint enforces; file pickers excepted).
- A field that asks for an ID, a code the system already knows, or anything a list could offer.
- A top navigation bar, or a second way to reach a place that adds nothing.
- Sign-out, deactivation, deletion or anything irreversible on one click.
- Raw colours, inline styles, emoji as icons, gradients or glows on content (the logo and the sign-in backdrop are the only ones).
- Generic AI look: centred hero cards everywhere, oversized rounded boxes, purple-to-pink gradients, "Welcome back!" headings, exclamation marks, filler copy.
- A generic spinner, a grey skeleton block, or layout that jumps when data arrives. Loading is `Loader` or `LoadingState`.
- A message, error or badge beside a title that can squeeze the title. Give it a fixed width, or put it under the title.
- Text that claims what the product cannot do (see `claims-and-wording.md`).
- A component copied into one app that the other could use. It goes in `@aos/ui`.

## Before calling UI work done

1. Run it in the browser: light and dark, 360px and desktop, keyboard only through the main action.
2. Tests drive the custom controls through `@aos/ui/test` (`chooseOption`, `pickFromCombobox`, `openMenu`, `chooseDatePreset`, `chooseSegment`).
3. `pnpm check`, then `pnpm build && pnpm size`.
4. Say in the report what you checked in the browser and what you did not.
