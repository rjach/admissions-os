# Plan: one design system for the staff app and the admin portal

Serves `.rstack/bets/ui-craft.md`. Started 6 December 2026. Branch `feat/ui-design-system`.

## Predicate

1. `packages/ui` (`@aos/ui`) holds the tokens, fonts, preferences, logo, primitives and the sidebar shell. Both apps import it; neither keeps its own copy of a primitive.
2. No native `<select>`, `type="date"` or bare checkbox remains in `apps/web/src` or `apps/admin/src` (grep).
3. The audit filter picks a staff member and an action from lists; the flag form picks a tenant by name; IDs in lists show names where the viewer may read them.
4. Sign-out in both apps opens a confirmation.
5. Preferences (mode, accent, font, density, radius, sidebar, motion) apply before first paint and persist per device.
6. `pnpm check` passes. `pnpm build` passes. `pnpm size` passes against the raised budget.
7. Walked in the browser on the running dev servers (web :5173, admin :5174), light and dark, at 360px and desktop.

## Decisions

| Decision | Why | Founder can say instead |
|---|---|---|
| Shared `packages/ui` rather than two copies | Two apps, one look; a fix lands once | Keep per-app copies |
| `motion` 14.14.0, not 15.0.x | 15.0.0 shipped two days ago; 14.14.0 is three weeks old | Take 15 |
| `cmdk` for combobox and command palette, `sonner` for toasts | The shadcn Command and Sonner components are built on them | Hand-rolled listbox |
| Self-hosted fonts from Fontsource (Inter, Geist, IBM Plex Sans, Manrope, Geist Mono) | Founder asked for font choice; self-hosting keeps the no-third-party rule | System fonts only |
| Date picker written here, on the shadcn Popover | `react-day-picker` and `date-fns` would be two more packages for one control | Approve react-day-picker |
| Preferences in `localStorage`, one module, one key | Not personal data; per device, like Linear | Store per user on the server |
| Controls 36px on mouse, 44px on touch | Desktop density without breaking the touch-target rule | 44px everywhere |

## Units

| # | Unit | Verify |
|---|---|---|
| 1 | Allowlist, install, `packages/ui` skeleton, tokens, fonts, preferences store and boot script | `pnpm --filter @aos/ui test`, typecheck |
| 2 | Primitives: button, input, textarea, select, combobox, checkbox, switch, segmented, date picker, dialog, alert dialog, dropdown, popover, tooltip, sheet, badge, kbd, skeleton, toaster | typecheck, tests for date picker and preferences |
| 3 | Shell: sidebar (expanded, collapsed, mobile sheet), user menu, sign-out confirmation, command palette, appearance dialog, logo | browser walk |
| 4 | Admin screens moved onto it; staff, action, tenant pickers; names for IDs | admin tests updated and green |
| 5 | Web screens moved onto it; role select with descriptions; workspace switcher | web tests updated and green |
| 6 | Rules, skill, learning log, docs | read-through |
| 7 | Full check, build, size, browser walk, PR | the predicate |
