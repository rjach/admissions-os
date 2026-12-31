# Learning log

A running record of what we got wrong and what we learned. Newest first. Agents read this at the start of work and add to it whenever a belief changes.

## When to add an entry

- The founder corrects research or a decision.
- An interview contradicts a document.
- A source turns out wrong or out of date.
- A build mistake reveals a rule we should have had.
- An assumption in the brief did not survive research.

## Format

```
### YYYY-MM-DD: short title
- **We believed:** what was assumed, and where it was written
- **We learned:** what is true, with the source (person, document, URL)
- **Source of correction:** founder | interview | research | incident | review
- **Changed:** files updated
- **Rule going forward:** the behaviour that prevents a repeat; add it to `.claude/rules/` if it applies to code or research
```

Use the `log-learning` skill to add entries.

---

## Entries

### 2026-12-31: Two-factor setup had no QR code to scan
- **We believed:** a setup key to type and an "Open in authenticator app" link were enough. The screen itself said "A QR code is not shown yet".
- **We learned:** the founder set up two-factor on the deployed app and asked for "scanning-based as well, so that people can scan and set the authenticator app". Staff sign in on an office computer with the app on their phone, so the link does not help and the key is 32 characters to type.
- **Source of correction:** founder
- **Changed:** `QrCode` in `@aos/ui`, drawn in the browser by our own encoder (`packages/ui/src/lib/qr-matrix.ts`) with no new package; the two-factor setup screens in `apps/web` and `apps/admin`; the ui-craft skill.
- **Rule going forward:** anything a person must carry from this screen to their phone is shown as a `QrCode`, with the same thing as text beside it. A code that holds a secret is drawn on the device and never requested from an image service.

### 2026-12-14: Prompts that pass a fake model fail the real one in their wording
- **We believed:** the five prompts were ready: every set passed against fake providers that behave as the prompts ask.
- **We learned:** the first real-model eval run failed four of five sets, almost never on the decision itself. The model chose the right outcome but wrote the request's own words back: a summary said "chances of getting a visa" (held back by the wording filter, B-024), refusal notes said "approval", a summary repeated injected text. Where a prompt gave two rules for one input (v1 consistency: "cannot_tell" for a value that is not a name, and refuse a list that is not names), the model picked the softer one. A prompt that forbade a topic (permanent residence) without saying what to do instead got a referral, and a fee list in the context got quoted unasked.
- **Source of correction:** test (real model, 14 December 2026)
- **Changed:** `inbox-summary.v2`, `inbox-reply-suggestion.v2`, `document-consistency.v2`, `rules-refusal-probe.v3`; one extraction label corrected (a ward letter writes "B.S." inside the date); baselines stored in `evals/results/`; `docs/07-ai-system.md`.
- **Rule going forward:** a prompt names the words that must not appear and gives the wording to use instead; says what to do, not only what not to do; and gives one rule per kind of input. Text the model reports on (a question, injected text) is described by its kind, never repeated.

### 2026-12-14: A long document name printed over the review pane
- **We believed:** a fixed-width side list (`grid-cols-[18rem_1fr]`) keeps its contents inside its column.
- **We learned:** the founder sent a screenshot of the review screen: "also fix this ui issue". Each row's status ("Not applicable") printed over "Why it is asked for" and "What AI read". A grid track sized `1fr` or `auto` is at least as wide as its widest content, and a name that does not wrap ("+2 transcript, certificate and character certificate") widened the list's inner grids past the 18rem column. The same QA pass had found it as B-023 the day before; it reached the founder because the fix was not merged yet.
- **Source of correction:** founder
- **Changed:** every arbitrary grid track in the three apps and `@aos/ui` is `minmax(0,1fr)` instead of `1fr` (15 files); the review list's grids use `grid-cols-1`; an ESLint rule refuses a bare `1fr` track; the ui-craft skill.
- **Rule going forward:** a grid track that holds text is `minmax(0,1fr)`, and a list of truncated names sits in `grid-cols-1` grids, so a long name truncates instead of widening its column. Check a screen with the longest names it can hold, not only the seed data.

### 2026-12-14: AI reading had never been followed on screen
- **We believed:** document reading and inbox suggestions worked end to end. Every unit test passed against a fake model, and the review screen's toast said "It appears here when it is done".
- **We learned:** the first run against the real model (the founder's key, synthetic documents, e2e DOC-04, DOC-11 to DOC-16, COU-12) showed reading, mismatch findings, injected instructions, wrong-kind files, missing consent and the switch all work. But the review screen never looked at the reading job the API reports, so it stayed on "Not read yet" until a reload, and never said why a reading failed (B-022). Also: two admins setting one flag at once got a 500 (B-021), and a long document name spilled over the review pane (B-023). A conversation summary that repeats a contact's question about visa chances is sometimes held back by the wording filter (B-024, open, founder's decision).
- **Source of correction:** review
- **Changed:** `fileAiQueryOptions` asks again every 3 s while a reading waits or runs; `document-reading.tsx` shows the reading in progress and a failed reading's reason (`READING_FAILURE_LABELS`); `setFlag` answers 409 `retry: concurrent_change`; the review list uses `minmax(0, 1fr)` tracks; `.claude/rules/frontend.md`.
- **Rule going forward:** when the API reports a background job's state on a record, the screen shows it (waiting, running, failed with the reason) and asks again until the job ends. An AI feature is not done until it has run once against the real model on synthetic data.

### 2026-12-13: The apps can be added to a phone's home screen
- **We believed:** the portal needs no install (`02-product-map.md`, portal rules), and nothing said the apps should work as home-screen apps.
- **We learned:** the founder: "I want you to keep this as a PWA. If I am on a phone, then I should get a pop for Add to Home Screen ... maybe some initial times." Nothing has to be installed from a store; adding to the home screen is the person's choice.
- **Source of correction:** founder
- **Changed:** `installableApp` in `@aos/ui/vite` writes the manifest, icons and service worker for the staff app and the portal; `InstallPrompt` and `startInstallableApp` in `@aos/ui`; the count of closes is kept in the appearance preferences (`installPromptDismissals`); nginx serves the manifest with its type; `02-product-map.md`.
- **Rule going forward:** the service worker stores only the app's own files (the page, `/assets/`, icons). It never stores an answer from `/api/` or another origin, because those hold students' data. Pages come from the network first, so a release reaches people on their next visit.

### 2026-12-13: The logo was invisible in the portal's phone header
- **We believed:** the logo mark could be inline SVG everywhere.
- **We learned:** every inline copy shares the gradient's `id`. In the portal the first copy is in the desktop sidebar, hidden on a phone, and Chrome then paints the other copies without their tile: a white glyph on white. Found while checking the install card in the browser.
- **Source of correction:** review
- **Changed:** `LogoMark` in `@aos/ui` is an image, so each copy carries its own gradient.
- **Rule going forward:** an SVG with a gradient or other `id` that appears more than once on a page is drawn as an image, or gives its ids per instance.

### 2026-12-13: A field's message stays until the field is fixed, not until the next submit
- **We believed:** field errors appear after the first submit and are worked out again on the next submit (`ui-craft`, Feedback). Most forms kept them in `useState`, so a fixed field kept its message.
- **We learned:** the founder: "As soon as I take it, it should remove that error message from there. It should be that way not only when I click the CTA." Their example was the consent screen.
- **Source of correction:** founder
- **Changed:** `useLiveErrors` in `@aos/ui`. Every staff app and portal form with stored errors now uses it (51 files). The admin forms already worked their messages out from the values. A lint rule refuses `useState` for a variable named like an error. Tests: the hook, the portal consent screen and the remittance form.
- **Rule going forward:** nothing shows before the first submit. After it, each message follows the values: it goes the moment its field is right and comes back if the field is emptied. A server refusal stays until a value changes.

### 2026-12-13: Loading is shown with our own mark, not a spinner or grey blocks
- **We believed:** a loading area shows grey skeleton blocks in the content's shape, and a pending button shows a spinning ring (`ui-craft`, Feedback and Never; `Skeleton`, `ListSkeleton` and `Spinner` in `@aos/ui`).
- **We learned:** the founder asked us to "design own loading illustration animation and implement all the place wherever loading is there; even on button loading i need branded illustration loading animation".
- **Source of correction:** founder
- **Changed:** `@aos/ui` gains `Loader` (the logo's lowercase a drawing itself and its destination point landing) and `LoadingState`. `Spinner`, `Skeleton` and `ListSkeleton` are removed. Every loading state in the staff app, admin, portal and website now uses the mark.
- **Rule going forward:** anything that waits shows `Loader`: in a button, in a field, or in `LoadingState` with a caption. A loading area keeps the size of what it stands for, so nothing jumps when the data arrives. The animation draws only with opacity and transform, and stops on the full mark when motion is reduced or off.

### 2026-12-13: A scroll area inside a dialog left blank space to scroll into
- **We believed:** a scroll area inside a dialog (`max-h-[55vh] overflow-y-auto`) keeps all of its content inside it.
- **We learned:** the founder saw the build-checklist dialog as an empty white box in the QA evidence. An absolutely positioned child (the hidden native control behind a choice) is placed against the nearest positioned ancestor. The scroll area was not positioned, so the child sat against the dialog and stretched the dialog's own scroll height from 716 to 1441 pixels, all of it blank. Scrolling the dialog, by wheel or by a test, showed nothing but white.
- **Source of correction:** founder
- **Changed:** `DialogBody` in `@aos/ui` is the one scroll area for dialogs and is `relative`. The six dialogs that had their own scroll area use it. ESLint now fails a `className` that scrolls without `relative`.
- **Rule going forward:** every scroll container is `relative` (or `DialogBody`), across both axes. This is the same mechanism as the 2026-12-07 overflow entry, so it is now a lint rule.

### 2026-12-13: Long text widened the invite dialog, and an upload error covered the row's title
- **We believed:** `truncate` and `min-w-0` on the link were enough to keep the invite card inside its dialog. An error message under the upload button would wrap within its column.
- **We learned:** the founder saw the invite dialog scroll sideways, and an upload error lying over the document's name. A grid with no column template sizes its column to the widest unbreakable text, here the invitee's email. The error had no width limit, so the right-hand column took the row and squeezed the title to one word per line.
- **Source of correction:** founder
- **Changed:** `DialogContent` holds one `minmax(0,1fr)` column. `CopyOnce` wraps long names and the link. The upload outcome has a fixed width and wraps.
- **Rule going forward:** an email, a URL or a message in a narrow column gets a width it cannot pass and breaks anywhere. Check with the longest real value, not the sample one.

### 2026-12-13: Finance records remittances from the student's fees page
- **We believed:** the remittance form belongs on the application page (QA B-015 left the choice open).
- **We learned:** finance holds `remittance.record` but not `application.read`, so no screen let finance record one. The founder asked us to fix it. Following "finance sees money, not passports", the student's fees page now lists each application by provider, course and intake, with its remittances and the record button. Finance still cannot open the application.
- **Source of correction:** founder
- **Changed:** `StudentFeesSchema` (`applications`), `fee-views.service.ts`, `remittance-section.tsx`, `/fees/students/$studentId`.
- **Rule going forward:** when the permission matrix grants an action, a screen that role can open must offer it. Check every role in the matrix row, not only the first.

### 2026-12-13: Our quiet text colours were below the contrast minimum
- **We believed:** the colour tokens met WCAG AA; the theme file says fills keep white text at "about 4.5:1".
- **We learned:** a contrast check added in the QA pass (B-018) measured every text node and placeholder against its real background. The faint text colour (placeholders, hints, sidebar labels) was 3.1 to 3.4:1, status badge text 3.5 to 3.9:1, five dark-mode button colours 3.9 to 4.5:1, and the website's footer line and dark buttons 4.3:1. Nobody had measured; the suite ran in light mode only.
- **Source of correction:** QA (measurement in the browser, light and dark)
- **Changed:** `packages/ui/src/styles/theme.css`, `apps/website/src/app/globals.css`, four links moved to `text-primary-ink`, the `ui-craft` skill. The e2e sweeps now fail any text under 4.5:1.
- **Rule going forward:** every text colour, placeholders included, reaches 4.5:1 (3:1 for large text) on every surface it sits on, in light and dark and in every accent. A new token value is computed against each surface before it ships. Text in the accent colour uses `--primary-ink`, never `--primary`.

### 2026-12-13: A split loading screen makes React log an error, in production too
- **We believed:** the portal's intermittent React error ("This library called use() to suspend in a previous render but did not call use() when it finished") came from the Vite dev server only, because 24 portal tests on a production build logged it 0 times (QA B-014).
- **We learned:** the full QA run logged it on the production build. The portal and admin split each route's `pendingComponent` into its own chunk. TanStack's `Lazy` wrapper calls React's `use()` only while that chunk is loading, and React reports that as an error when the loading screen mounts. It happens whenever a page's data takes longer than the router's pending delay (one second) on a first visit; the earlier tests kept the session request fast, so the loading screen rarely showed. With every portal request slowed to 1.5 s it failed 4 of 4 runs. TanStack's default does not split `pendingComponent`; the web app uses that default and was not affected.
- **Source of correction:** QA (full evidence run, then a slow-connection test that failed first)
- **Changed:** `apps/portal/vite.config.ts`, `apps/admin/vite.config.ts` (no `pendingComponent` split), `apps/portal/src/components/page-skeleton.tsx` (the skeleton on its own), e2e `specs/60-student/portal-loading.spec.ts` and `specs/20-platform-admin/admin-loading.spec.ts`. The portal's initial script went from 125.5 to 135.1 kB gzip: `tailwind-merge` moved into it from a chunk the sign-in screen already loaded, so a first visit downloads the same bytes.
- **Rule going forward:** never add `pendingComponent` to `codeSplittingOptions`. A loading screen must already be loaded when it is needed. Test loading states with every request slowed, the session included, and fail on any console error.

### 2026-12-13: A filter on an optional field needs a real-database test
- **We believed:** the audit log's person filter worked; its unit test passed, asserting `actorKind: 'member'` in the query.
- **We learned:** member audit events are written with no `actorKind` (only support, student and system events carry one). On MongoDB an equality match misses an unset field, so filtering the audit log or its export by any colleague returned nothing. The unit test used a fake database and asserted the wrong clause, so it could not catch it. Found by the end-to-end QA pass (finding B-016).
- **Source of correction:** review (QA pass)
- **Changed:** `apps/api/src/modules/audit/audit.service.ts` (match unset, null or `member`), new `audit.int.test.ts`, corrected `audit.routes.test.ts`.
- **Rule going forward:** `backend.md` already says to match an unset optional field with `isSet: false`. Any filter on an optional field also gets an integration test that writes the row through the real writer and reads it back through the filter; a mocked `where` clause proves nothing about MongoDB.

### 2026-12-13: Every text field shows a placeholder
- **We believed:** a visible label and an optional hint were enough; placeholders were left out (120 of 140 text fields across the staff app, admin and portal had none).
- **We learned:** the founder, testing the running app: "on most of all the input fields i dont see any placeholder / we need placeholders on fields properly." An empty box gives no example of what to type or in what form.
- **Source of correction:** founder
- **Changed:** every `Input` and `Textarea` in `apps/web`, `apps/admin`, `apps/portal` and `packages/ui`; a rule in `.claude/skills/ui-craft`; an ESLint check that fails a text field without a placeholder.
- **Rule going forward:** every text field has a placeholder that shows an example in the expected form ("name@example.com", "98XXXXXXXX", "25,000") or, for free text, a short prompt of what to write. It never repeats or replaces the label, never holds a rule the person needs while typing (that is the hint), and never looks like a real person's details. Portal placeholders come from the catalogue.

### 2026-12-13: Tab titles keep naming the record type, not the student
- **We believed:** browser tab titles name the screen and the record type ("Documents · Student · Admissions OS"), never a person (personal-data.md).
- **We learned:** the founder asked for the student's name in the title. Shown the trade-off (a tab title reaches synced browser history in a Google or Microsoft account, shared office PCs, screen shares and screenshots), the founder chose to keep the rule.
- **Source of correction:** founder decision, after the question was put
- **Changed:** nothing beyond the titles added the same day (finding B-004).
- **Rule going forward:** page titles stay free of personal data. Do not reopen this without the founder.

### 2026-12-11: The website does not use build-stage words
- **We believed:** the public website should say where the product stands in our own terms: "Admissions OS is in development", "First release, in development", "Planned for a later release", "Current draft" prices "not yet tested with customers", "Nepal rules: draft pack, version 0.x", "before launch", and a changelog of "what has shipped" including "the foundation".
- **We learned:** the founder said these are "tech things" that a visitor will not understand: "don't mention that it is in release, in development, or something like that… No one will come if we show it that way." What is not ready still has to be said, in plain words.
- **Source of correction:** founder
- **Changed:** `apps/website/src/content/` (site, products, pricing, articles, changelog, pages, legal), `components/pack-facts.tsx`, `components/home/role-tabs.tsx`, and the home, product, pricing, status, changelog, security, compliance and "for" pages.
- **Rule going forward:** website copy never names a release, a phase, a draft, a pack or a version, or says "in development", "shipped" or "launch". A module or feature that is not ready is marked "Coming soon", and is never described as if it works today. Pricing says the price may change and that a signed price is kept for its term. The same day the founder asked why the site shows "Medium confidence" and similar labels: confidence tags (`[H]`, `[M]`, `[L]`), source IDs and "primary" or "secondary" stay in the research and the packs, and the website shows only the checked-on date, the sources by title and link, and "Check the official site before relying on this" where no primary source exists. Country figures say where they come from and when they are next checked, and still say plainly when no practising consultant has checked them. The legal pages keep their "draft pending counsel review" notice, because those documents are not in force.

### 2026-12-11: The website does not label its drawings as synthetic or as illustrations
- **We believed:** every drawing on the public website should say it is synthetic ("A synthetic file, drawn for this page", "Illustration · synthetic data", "specimen") and carry asides such as "Built in Kathmandu" and a link to sources under the home page figures.
- **We learned:** the founder wants the drawings to read as real examples: "never mention these things", "assume that is real data and not mention", "dont mention illustration as well". The same message asked to remove "Built in Kathmandu. Works with the WhatsApp your team already uses." and the home page line pointing to sources and checked-on dates.
- **Source of correction:** founder
- **Changed:** `apps/website/src/components/home/` (desk scene, chapter drawings, role tabs, sketches), `page-art.tsx`, `app/page.tsx`, `app/product/[slug]/page.tsx`, `app/demo/page.tsx`
- **Rule going forward:** on the website, drawings carry no "synthetic", "specimen" or "illustration" labels and no captions about themselves. The values in them stay invented (no real person, bank, school or university), with identity numbers in a shape no real document uses. The "findings do not verify authenticity" statement is kept on the website's legal page and in the staff app; it was removed only from the home page drawing's caption, at the founder's request.

### 2026-12-10: Card billing through a merchant of record was dropped; billing is by hand
- **We believed:** consultancies outside Nepal would pay by card through Dodo Payments as merchant of record, a second billing rail beside NPR invoices (ADR-0005; `docs/12-platform-admin.md`, "Dodo rail"; `research/integrations-research.md`, section 2). It was built against a fake and waited on Dodo's written pre-approval.
- **We learned:** the founder does not want to approach Dodo: "Skip the Dodo payments, remove it. I don't want to approach. Things should be manual only; we can do it from the admin panel." Every consultancy is billed by hand: our VAT invoice in NPR, a bank transfer recorded by finance, credit notes and plan changes, all from the admin portal. Customers reach us at the support contact the founder gave for the product.
- **Source of correction:** founder
- **Changed:** removed the Dodo gateway, fake and client, checkout routes and `billing.checkout`, the Dodo webhook and `signedAccountWebhookRoute`, the two Dodo jobs, the subscription's Dodo mirror, `Plan.dodoProductId`, `BillingEvent`, the billing rail, `DODO_*` configuration, the card payment section of `/settings/billing`, the admin mismatch warning, the USD draft plans and the two Dodo rules in `check-edit.py`. Added `SUPPORT_CONTACT` in `@aos/shared`, shown on the billing page, the suspended banner (owner and finance) and the deletion request. ADR-0005 marked superseded; docs 04, 05, 08, 09, 10, 11, 12, vendors and glossary, the plan, marketing 02 and 07, and a dated note in the research.
- **Rule going forward:** there is one way to bill: NPR invoices from the admin portal, paid by bank transfer and recorded by a person. Do not add a payment provider, a checkout or a card field without the founder's say-so. A plan must be priced in NPR to be chosen. The support contact lives only in `SUPPORT_CONTACT`; never copy the address or number into other code, and never show it in the student portal.

### 2026-12-10: Parking every job of a suspended organisation broke the promise that it can export and pay
- **We believed:** a suspended organisation's jobs could all wait for a restore (`docs/05-architecture-and-stack.md`, "Background jobs"; `docs/12-platform-admin.md`, "Suspension"), and two plan rows accepted that the export and Dodo events would wait.
- **We learned:** `docs/12-platform-admin.md` promises a suspended tenant can export everything and pay. Opening the routes is not enough when the work they start is a job.
- **Source of correction:** review
- **Changed:** `platform/jobs` (`runsWhileSuspended` on the job definition; the runner asks a suspended organisation's queue for marked kinds only), the four export and billing kinds, `job-kinds.test.ts`, docs 05, 08 and 12, the plan's area 11 rows.
- **Rule going forward:** when a route is marked `allowedWhileSuspended` and queues a job, mark that job kind `runsWhileSuspended` too, and add it to the list in `job-kinds.test.ts`. Never mark a kind that sends, calls a model or checks an upload.

### 2026-12-10: A billing provider's webhook cannot name the organisation in its URL
- **We believed:** every vendor webhook could follow the WhatsApp pattern, with the organisation in the path (`/webhooks/whatsapp/{orgId}`), as `platform/http/webhook-route.ts` required.
- **We learned:** Dodo Payments has one webhook endpoint per merchant, so every organisation's events arrive at one URL (docs.dodopayments.com, "Webhooks", read 10 December 2026). The organisation must come from the signed body: our own ID, which we put in the Dodo customer's metadata when we create it.
- **Source of correction:** research
- **Changed:** `platform/http/webhook-route.ts` (`signedAccountWebhookRoute`: the organisation is read from the body only after the signature is checked), `modules/billing/dodo-webhook.ts`, `docs/12-platform-admin.md`
- **Rule going forward:** an organisation named in a signed body says where to look, never who may act. The handler must match what the event names (here the Dodo customer and subscription) against the organisation's own stored IDs before storing anything.

### 2026-12-09: The router's scroll restoration undoes a scroll made when a screen first renders
- **We believed:** a screen can open at a scroll position by calling `scrollIntoView` in an effect when its content first shows (`apps/web/src/components/inbox/conversation-thread.tsx`, area 9).
- **We learned:** the web app's router runs with `scrollRestoration: true` (`apps/web/src/router.tsx`). TanStack Router restores the window scroll when it emits `onRendered`, after the route's components have mounted and run their effects (`@tanstack/router-core` `scroll-restoration.js`). When the messages were already loaded on hover, the thread scrolled to the latest message and the router then put the page back at the top. At 360px the latest message and the reply box were off screen. The unit test passed because it only counted the scroll calls and never compared them with the router's restore.
- **Source of correction:** review (browser walk of area 9 on the Docker stack)
- **Changed:** `apps/web/src/components/inbox/conversation-thread.tsx` (scrolls again after the router's next `onRendered`), `apps/web/src/routes/_authed/inbox/inbox.test.tsx` (asserts the last scroll comes after the last `window.scrollTo`), `.claude/rules/frontend.md`
- **Rule going forward:** a screen that must open at a scroll position scrolls again after the router's `onRendered` (`router.subscribe`), and its test asserts that scroll comes after `window.scrollTo`.

### 2026-12-09: Meta's client lives in modules/messaging, not a platform folder
- **We believed:** the WhatsApp gateway would sit in `apps/api/src/platform/whatsapp/`, beside the other vendor folders (area 9 brief).
- **We learned:** `.claude/hooks/check-edit.py` allows calls to `graph.facebook.com` only under `modules/messaging`. The gateway, its fake and the signature check were built there. `backend.md` listed only the platform vendor folders, so the brief followed the wrong pattern.
- **Source of correction:** review (the guard hook refused the planned location)
- **Changed:** `.claude/rules/backend.md`
- **Rule going forward:** Meta (WhatsApp) code lives in `modules/messaging`. Check `check-edit.py` for a vendor's allowed folder before planning where its client goes.

### 2026-12-08: A helper at a route file's top level can pull shared schemas into the first download
- **We believed:** a route costs about 0.35 kB of initial script once its loader and component are split (entries of 6 and 7 December 2026).
- **We learned:** `/compliance/data-requests` had a `statusIn` helper at the top of the route file, used by both the loader and the component, that read `DATA_REQUEST_STATUSES` from `@aos/shared`. The splitter keeps such a helper in the route's main file, and the import brought part of the shared portal schemas with it (the visa history refinement was in `index-*.js`). The web initial script went from 235.0 kB to 240.8 kB gzip. Moving the helper to `lib/portal-api.ts`, which only the split chunks import, brought it to 235.4 kB.
- **Source of correction:** measurement (`pnpm build && pnpm size`), area 8 staff screens
- **Changed:** `apps/web/src/lib/portal-api.ts` (`dataRequestStatusIn`), `apps/web/src/routes/_authed/compliance/data-requests.tsx`
- **Rule going forward:** a route file's top level imports nothing from `@aos/shared` except `can` and types. Helpers shared by the loader and the component live in the area's `lib/*-api.ts`. Run `pnpm size` after adding any route.

### 2026-12-07: A route skeleton imported from a screen module puts the screen in the first download
- **We believed:** only the route's configuration stays in the first download, about 0.35 kB per route (entry of 6 December 2026).
- **We learned:** `pendingComponent` is not split, so whatever module it is imported from comes with it. The area 6 fee routes imported `StudentFeesSkeleton` from `student-fees.tsx`, which brought the fee rows, dialogs and labels with it: the web initial script went from 230.0 kB to 256.0 kB gzip, over the 250 kB budget. Moving the skeleton to its own file that imports only `@aos/ui` brought it to 231.2 kB.
- **Source of correction:** measurement (`pnpm build && pnpm size`), area 6 screens
- **Changed:** `apps/web/src/components/fees/student-fees-skeleton.tsx`
- **Rule going forward:** a route's `pendingComponent` comes from a file that imports nothing but `@aos/ui` and other skeletons. Run `pnpm size` after adding any route.

### 2026-12-07: Nepal now has more than one VAT rate
- **We believed:** VAT in Nepal is a single 13% rate on service fees `[L]`, from memory of secondary sources.
- **We learned:** the 2011 amendment's primary text sets a single 13% rate (N19), but Finance Act 2083 added a 5% rate for ride-sharing and electricity (N20, N21). 13% still appears to apply to consultancy fees, and the 2011 text lists educational consultancy among businesses that must register. The current consolidated Act could not be read: the IRD page had no readable text and the Law Commission site returned 404.
- **Source of correction:** research (area 6 build)
- **Changed:** `packs/np/figures.json` (`np.vat.standard_rate`, new `rate` kind, pack 0.2.0), `packs/np/sources.json`, `research/nepal-regulation.md`, `research/sources.md`, `docs/country-packs/np-nepal.md`
- **Rule going forward:** invoices read the VAT rate from the pack and refuse to issue a VAT invoice without it. Confidence stays `[L]` until the current Act or a Nepali accountant confirms the rate, the exemption list and the threshold.

### 2026-12-07: An empty board proved nothing about overflow
- **We believed:** the applications board fitted a 360px screen, because the area 4 walk measured no page overflow (`.rstack/plans/release-1.md`, area 4).
- **We learned:** that walk ran on an empty board. With one card, the page was 2930px wide. Root cause: each column header holds screen-reader text (`sr-only`, which is `position: absolute`), and its containing block sat outside the board's scroll strip, so the strip's `overflow-x-auto` did not clip it and the text widened the page. Separately, the card list was a `grid` with an auto column, so truncated text sized the card past its column.
- **Source of correction:** review (area 5 browser walk on the Docker stack)
- **Changed:** `apps/web/src/components/applications/application-board.tsx`, `apps/web/src/components/visa/visa-board.tsx` (strip is `relative`; card list is `grid-cols-1`)
- **Rule going forward:** a horizontal scroll strip is `relative`, so anything absolutely positioned inside it is clipped by it. Check 360px on a screen with records in it, not only the empty state. Added to `ui-craft`.

### 2026-12-06: Every route adds to the first download, even when its screen is lazy
- **We believed:** screens load as lazy chunks, so the initial script "should barely move as the product grows" (`apps/web/scripts/check-bundle-size.mjs`).
- **We learned:** each route still puts its configuration in the first download: `createFileRoute` with `validateSearch`, the `pendingComponent` skeleton and its crumbs, the loader stub, and one entry per split chunk in the preload table. The five area 4 routes and the Applications tab loader took the web initial script from 227.3 kB to 229.2 kB gzip (about 0.35 kB per route), 0.8 kB under the 230 kB budget. Merging the error component into the component chunk, or dropping the tab loader, saved under 0.05 kB.
- **Source of correction:** measurement (`pnpm build && pnpm size`), area 4 screens.
- **Changed:** the founder raised the web initial script budget from 230 kB to 250 kB on 6 December 2026 (`apps/web/scripts/check-bundle-size.mjs`, `.claude/rules/frontend.md`).
- **Rule going forward:** budget about 0.35 kB of initial script per new route. The new limit leaves about 20 kB, roughly 55 routes; check the number after each area and make room before asking again.

### 2026-12-06: Prisma's conditional updateMany is not atomic on MongoDB
- **We believed:** a job could be claimed with one `updateMany` filtered on its due state, as a compare-and-set, the way a conditional update works on a SQL database. The area 2 conditional writes on stages and checklist items lean on the same idea.
- **We learned:** on MongoDB, Prisma's `updateMany` first reads the matching IDs and then updates by ID, so two workers can both read the job as due and both "claim" it. Inside an interactive transaction the second writer gets a write conflict (`P2034`) instead. Found while building the job runner (area 2b); proved by `platform/jobs/job-runner.int.test.ts`, where 6 workers race for one job and it runs once.
- **Source of correction:** review (area 2b build)
- **Changed:** `apps/api/src/platform/jobs/job-store.ts` (claim and every held write run in a transaction; `P2034` means another worker won), `docs/04-data-model.md`, `docs/08-security-soc2.md`
- **Rule going forward:** a compare-and-set on MongoDB through Prisma runs inside `db.$transaction` and treats `P2034` as "someone else won". A conditional `updateMany` outside a transaction is a filter, not a lock. Conditional writes already inside a route's transaction are covered; ones outside need a transaction.

### 2026-12-06: A model call does not fit inside a request transaction
- **We believed:** "Read this document" would be one staff route that calls the gateway, as the area 3 brief and `docs/07-ai-system.md` describe, and that the gateway could send any document a purpose needs.
- **We learned:** every route that changes data runs its handler inside a Prisma interactive transaction with a five-second limit (`platform/http/route.ts`), and a model reading a passport takes longer; the area 2 upload check has the same limit. The gateway also sent text only, so a document file could not reach a model, and no consent record exists to satisfy the consent check `docs/07` requires before the first purpose that sends student data.
- **Source of correction:** review (area 3 build)
- **Changed:** `apps/api/src/modules/ai` (file attachments, `hasAiConsent`, `consent_missing`, `aiRunId` on results), `modules/documents/document-reading.service.ts` (built, not routed), `docs/07-ai-system.md`, `docs/04-data-model.md`, `docs/vendors.md`, `.rstack/plans/release-1.md`
- **Rule going forward:** never call a model, a scanner or another slow vendor inside a route's transaction. Since area 2b (6 December 2026) such work runs as a background job (`platform/jobs`, rules in `.claude/rules/backend.md`).

### 2026-12-06: The fake directory client accepts fields the real one refuses
- **We believed:** a handler could read any field of the global `Organisation` through `context.directory`, since the unit test's fake directory returned `countryCode` happily.
- **We learned:** the real directory client (`platform/db/directory-scope.ts`) allows only `id`, `name` and `status` on `Organisation`, and refuses anything else with a `TenantScopeError` (a 500). Checklist generation read `countryCode` to choose the source pack and failed on the first real request. Found by `documents.int.test.ts`; the unit tests passed.
- **Source of correction:** incident (integration test, Release 1 area 2)
- **Changed:** `apps/api/src/modules/documents/checklist.service.ts` (source pack fixed to `np` for Release 1, with the reason), `documents.routes.test.ts`, `docs/04-data-model.md`, `.rstack/plans/release-1.md` (decision row).
- **Rule going forward:** before reading a global model through `context.directory`, check its field is in the directory's readable list; a new field there is a reviewed `platform/db` change. Every route that uses the directory gets an integration test.

### 2026-12-06: Prisma's `contains` on MongoDB is a raw regular expression
- **We believed:** a Prisma `contains` filter matches literal text, as it does on SQL databases, so search text could be passed straight in.
- **We learned:** on MongoDB, Prisma 6 sends `contains` as an unescaped `$regex`. A search for `.*(` failed the request with a 500, and any search text could have been a pattern, including a slow one. Found by `students.int.test.ts` against the real database; unit tests with a fake client could not see it.
- **Source of correction:** incident (integration test, Release 1 area 1)
- **Changed:** `apps/api/src/modules/students/students.service.ts` (`literalPattern` escapes search text), `students.service.test.ts`, `students.int.test.ts`, `docs/04-data-model.md`, `.rstack/lessons.md` (L-008).
- **Rule going forward:** text from a person never reaches `contains`, `startsWith` or `endsWith` on MongoDB without `literalPattern`; prove every text filter against the real database.

### 2026-12-06: Students core design choices the founder may want to change
- **We believed:** the data model's sensitive fields would wait for a key management service, and search would be a query string.
- **We learned:** both needed a decision to build R1 area 1. Sensitive student fields are sealed now with a key derived from `AUTH_ENCRYPTION_KEY` (HKDF, own label) so no new secret is needed; search text is personal data, so it goes in a POST body and each search is audited. The schema rules also refuse `@@unique([orgId])`, so one-per-organisation records use a plain index, as `Subscription` does.
- **Source of correction:** review (backend build)
- **Changed:** `docs/04-data-model.md`, `docs/08-security-soc2.md`, `.rstack/plans/release-1.md`.
- **Rule going forward:** a sensitive field is sealed with `platform/field-encryption.ts` and read in clear only through an audited POST; personal search text never goes in a URL.

### 2026-12-06: The interface must be picked, not typed, and built to a Linear or Notion bar
- **We believed:** native form controls and a header bar were enough for the first screens, typing a staff ID to filter the admin audit log was acceptable, and signing out needed no confirmation (`apps/web`, `apps/admin`, `.claude/rules/frontend.md`: "system fonts only", "no animation library").
- **We learned:** the founder found the screens full of friction and not premium. In their words: "Why do I need to type the staff ID? Why can I not get it on the dropdown?", "I don't want native" selects and inputs, "there should be no navbar", sign-out "directly logs me out. It should ask me for confirmation." They want dark and light mode, several accents and fonts, sidebar and motion preferences, a better logo and title, and accept a larger bundle for it.
- **Source of correction:** founder.
- **Changed:** new `packages/ui` (`@aos/ui`: tokens, custom controls, sidebar shell, appearance preferences, logo); both apps rebuilt on it; `.claude/rules/frontend.md`; new `.claude/skills/ui-craft`; `.claude/allowed-deps.json` (motion, cmdk, sonner, five self-hosted fonts); bundle budget raised from 120 kB to 230 kB initial script in both `scripts/check-bundle-size.mjs`.
- **Rule going forward:** follow `ui-craft`. No native select, date, checkbox or radio; never ask a person to type an ID; one sidebar frame, no top bar; confirm sign-out and every irreversible action. When the founder comments on the UI, log it here and add the rule to `ui-craft` before fixing the code.

### 2026-12-06: Security reviews run only when the founder asks
- **We believed:** every change touching data, access or `platform/` should get a `security-reviewer` pass before it is called done (`CLAUDE.md`, `.claude/rules/multi-tenancy.md`).
- **We learned:** on the foundation branches each review found new, smaller issues, each fix led to another review, and the work stalled. The founder decided to ask for reviews by hand.
- **Source of correction:** founder.
- **Changed:** `CLAUDE.md` (How to work), `.claude/rules/multi-tenancy.md` (Review).
- **Rule going forward:** finish work with tests, `pnpm check` and a check on the real surface. Name the changes that touch data, access, auth or `platform/` in the report. Run `security-reviewer` only on request.

### 2026-12-06: A try limit on a high-entropy secret only creates a denial of service
- **We believed:** five wrong tries should stop an invite working, even for the correct secret, and a resend should issue five new tries (commit 064e24f, `docs/08-security-soc2.md`, T9 in `docs/11-open-questions.md`).
- **We learned:** the invite secret is 32 random bytes, and tries are already rate limited per address. The limit stopped no guessing. It let anyone who knows the two IDs in an invite link block the invite for as long as they kept trying. Giving back the try of the wrong signed-in person also left their audit events uncapped.
- **Source of correction:** review (security review of `064e24f..be7a17e`, findings L-A and L-B).
- **Changed:** `apps/api/src/platform/auth/staff-auth.ts`, `apps/api/src/platform/auth/invite-token.ts`, `apps/api/src/modules/members/members.service.ts`, `apps/api/prisma/schema.prisma`, `docs/08-security-soc2.md`, `docs/11-open-questions.md`.
- **Rule going forward:** never let failed tries block a secret of 128 bits or more. Count failures only to cap auditing, and condition the count on the stored secret. A limit that refuses the correct secret hands the attacker a way to block the real person.

### 2026-12-06: A counter that never resets turns a guess limit into a denial of service
- **We believed:** counting wrong invite tries across every invite sent to a membership, and never resetting the count, was the safe choice (commit 4ed7ef8, `docs/08-security-soc2.md`, T9 in `docs/11-open-questions.md`).
- **We learned:** the invite secret is 32 random bytes, so the count buys almost no protection against guessing. A count that never resets lets anyone who knows the two IDs in an invite link stop an organisation inviting that person, for good, with no way back. The wrong signed-in person bringing the right link was counted too.
- **Source of correction:** review (security review of `fe36321..064e24f`, finding M1)
- **Changed:** `apps/api/src/platform/auth/staff-auth.ts`, `apps/api/src/modules/members/members.service.ts`, `apps/api/prisma/schema.prisma`, `docs/08-security-soc2.md`, `docs/11-open-questions.md`
- **Rule going forward:** a try limit applies to one secret and resets when a new secret is issued. Bound the issuing instead, with a window that clears by itself. A limit that only support can lift needs that support action built in the same change.

### 2026-12-06: On MongoDB, a Prisma filter for null misses a field that was never written
- **We believed:** `where: { revokedAt: null }` finds every session not yet revoked (first version of `revokeSessionsInOrganisation` in `apps/api/src/platform/auth/session.ts`).
- **We learned:** Prisma on MongoDB matches `{ field: null }` only where null is stored. A field the create never wrote is unset and does not match. Measured on the test database: 13 sessions, 0 matched `revokedAt: null`, 12 matched `revokedAt: { isSet: false }`. Deactivation revoked nothing; the membership check in the session resolver hid it.
- **Source of correction:** review (the deactivation integration test).
- **Changed:** `platform/auth/session.ts`, `modules/members/members.routes.test.ts`, `.claude/rules/backend.md`.
- **Rule going forward:** to find "not set" on an optional field, filter on `OR: [{ field: { isSet: false } }, { field: null }]`, and prove it in an integration test. A unit test with a fake client cannot catch this.

### 2026-12-06: Re-exporting pack code from the shared index put it in the web bundle
- **We believed:** anything exported from `@aos/shared` that the web app does not import is dropped by tree-shaking.
- **We learned:** exporting the country pack modules from `packages/shared/src/index.ts` grew the web's initial script from 114.1 kB to 119.1 kB gzip, 0.9 kB under budget, although the web imports none of it. Building Zod schemas and calling the English error messages at module level are side effects the bundler keeps.
- **Source of correction:** measurement (`pnpm build && pnpm size`), during unit 4 of the foundation plan.
- **Changed:** `packages/shared/package.json` exports packs as `@aos/shared/packs`; `docs/06-country-packs.md`.
- **Rule going forward:** code only the API needs goes behind its own subpath export, not the shared index. Run `pnpm build && pnpm size` after any change to `packages/shared`, not only after web changes.

### 2026-12-06: The founder set the stack; MongoDB removes the database-level isolation layer
- **We believed:** Next.js on Vercel with Postgres row-level security, and private S3 for documents (ADR-0001, ADR-0002).
- **We learned:** the founder chose Vite and TanStack on the web, Node.js with Pino, MongoDB through Prisma, Cloudinary for files, and Docker. MongoDB has no row-level security, so tenant isolation is one guarded client in `apps/api/src/platform/db` plus tests, with nothing behind it.
- **Source of correction:** founder.
- **Changed:** ADR-0013; `docs/05-architecture-and-stack.md`, `04-data-model.md`, `08-security-soc2.md`, `10-roadmap.md`; `.claude/rules/` (multi-tenancy, security, backend, frontend, dependencies, testing, code standards); `CLAUDE.md`.
- **Rule going forward:** `tenant-scope.ts` and `database.ts` change only in their own reviewed change, tests first. The first tests added beyond unit level run the isolation cases against a real MongoDB.

### 2026-12-06: Cloudinary is used for documents after all, with limits
- **We believed:** Cloudinary should hold only public marketing media (entry of 2026-12-05).
- **We learned:** the founder decided documents go to Cloudinary. The risks in the earlier entry still hold. They are narrowed by storing every document as `authenticated`, issuing only private download links capped at 300 seconds, never using ordinary signed delivery URLs (they do not expire), and keeping the SDK behind one interface.
- **Source of correction:** founder.
- **Changed:** `apps/api/src/platform/storage/`; `.claude/rules/security.md`; ADR-0002 marked not adopted.
- **Rule going forward:** only `platform/storage` imports `cloudinary`. Region, data processing agreement, access logs and backups on the account are open points for the founder.

### 2026-12-06: The newest version of a package is not always usable
- **We believed:** install the latest of everything.
- **We learned:** Prisma 7 has no MongoDB support and its `latest` tag pointed at a release candidate of 8; TypeScript 7 is not supported by the linter. Prisma is pinned to 6.19 and TypeScript to 6.0.
- **Source of correction:** research (package registry and vendor documentation), during set-up.
- **Changed:** `.claude/allowed-deps.json`, `.claude/rules/dependencies.md`.
- **Rule going forward:** check that a major version supports what we use before installing. One upgrade per change.

### 2026-12-06: Full Zod cost a sixth of the first-load budget
- **We believed:** one validation import everywhere.
- **We learned:** with full `zod` the initial script was 133.5 kB gzip, over budget. Using `zod/mini` in the web app and the shared package brought it to 114.1 kB.
- **Source of correction:** measurement (`pnpm size`).
- **Changed:** `packages/shared`, `apps/web`, lint rule, `.claude/rules/frontend.md`.
- **Rule going forward:** `zod/mini` in anything the browser loads. The size check runs in the Docker build.

### 2026-12-06: Guard hooks match text, so they can block harmless commands
- **We believed:** a pattern for "install a package" or "push the schema" would only match those commands.
- **We learned:** the install guard flagged `2>&1`, the workspace scope `@aos/shared` and ordinary prose inside a heredoc; the database guard blocked a script that merely contained the command text.
- **Source of correction:** incident, during set-up.
- **Changed:** `.claude/hooks/guard-bash.py`, new `.claude/hooks/test-hooks.py`.
- **Rule going forward:** every hook pattern gets a blocked case and an allowed case in the self-test. Write multi-line files with the file tool, not shell heredocs.

### 2026-12-05: The first research pass missed the 2 October 2026 student visa rules
- **We believed:** the Australia research was current to December 2026; the funds worksheet and portal assumed a student could include a partner or children.
- **We learned:** from 2 October 2026 most student visa applicants cannot include family, family cannot join later, and current student visa holders must generally apply from outside Australia. Nepal is not in the exempt country groups. Found only because the founder shared a screenshot of another product that mentioned "new 2 Oct 2026 rules".
- **Source of correction:** founder (screenshot), then research (A27, A28). Official factsheet (A26) not readable; confidence `[M]`.
- **Changed:** `research/australia-regulation.md`, `docs/country-packs/au-australia.md` (new application rules), `research/sources.md`.
- **Rule going forward:** for each destination, search "changes" plus the current and previous quarter before calling research current. A rule that changed five times in a year will change again.

### 2026-12-05: A hook pointing at a missing script locks the whole session
- **We believed:** hook wiring in `.claude/settings.json` could be written before the scripts it calls.
- **We learned:** settings take effect immediately. `python3 missing-file.py` exits with code 2, which the harness reads as "block", so every Write, Edit and Bash call was refused, including the ones needed to create the scripts. Recovery needed a process outside the session to rename the settings file.
- **Source of correction:** incident, during setup of this folder.
- **Changed:** each hook command in `.claude/settings.json` now checks the script exists and exits 0 if not; `.claude/README.md` documents it.
- **Rule going forward:** write and test hook scripts first, wire them in settings last. A hook command must fail open when its script is missing and fail closed only on its own decision.

### 2026-12-05: Nepali consultancies cannot be billed in USD by card
- **We believed:** USD 199 to 499 per branch per month, paid like any SaaS (the brief).
- **We learned:** Nepali businesses pay foreign software through prepaid dollar cards with low annual limits (reported USD 3,000 to 5,000 for IT firms; older reports say USD 500). Stripe and PayPal do not serve Nepali merchants. A consultancy is unlikely to sustain a USD subscription.
- **Source of correction:** research (N15, N16). Confidence low on exact limits; the direction is clear.
- **Changed:** `marketing/02-pricing.md`, `docs/05-architecture-and-stack.md`, `docs/11-open-questions.md` (F1, C2).
- **Rule going forward:** every pricing or billing proposal states how a customer in that country actually pays.

### 2026-12-05: Dodo Payments prohibits visa and document-preparation services
- **We believed:** Dodo is a drop-in billing choice.
- **We learned:** Dodo's acceptance policy lists "Travel, Immigration & Visa services", advisory work and document preparation as prohibited. B2B SaaS is welcome. We sit close to the line.
- **Source of correction:** research (Dodo merchant acceptance policy).
- **Changed:** `research/integrations-research.md`, `docs/09-compliance-and-legal.md`, `docs/10-roadmap.md` (Phase 0).
- **Rule going forward:** get written acceptance from a payment provider before building on it. Never process student payments. Describe the product as workflow and compliance software for consultancies.

### 2026-12-05: Cloudinary is the wrong home for student documents
- **We believed:** Cloudinary for file storage (the brief).
- **We learned:** Cloudinary signed URLs do not expire by default and the product is built for public media delivery. Identity and financial documents need private storage, short-lived access, our own keys and access logs.
- **Source of correction:** research (Cloudinary documentation).
- **Changed:** ADR-0002; `docs/05-architecture-and-stack.md`.
- **Rule going forward:** choose storage by the most sensitive thing it will hold.

### 2026-12-05: "Agents pre-fill university portals" is not safe to build as stated
- **We believed:** software agents log in and fill provider portals (the brief).
- **We learned:** provider terms commonly restrict automation and credential sharing, and providers now report on agents and can drop them. Could not retrieve specific portal terms.
- **Source of correction:** research; needs confirmation from real terms.
- **Changed:** `docs/00-vision-and-scope.md` (never-build list), `docs/10-roadmap.md` (application pack in R1, assisted fill in R3).
- **Rule going forward:** no automation against a third-party system without reading its terms or getting written permission.

### 2026-12-05: An AI SOP writer would hurt customers
- **We believed:** AI SOP preparation is a headline feature (the brief).
- **We learned:** Australian universities state that Genuine Student answers must be the applicant's own words and not AI-generated; Home Affairs is issuing integrity alerts; Nepal is at Evidence Level 3 with about 64% refusals.
- **Source of correction:** research (A6, A10, A11).
- **Changed:** `docs/07-ai-system.md` (GS workspace), never-build list.
- **Rule going forward:** AI features must make genuine applications better, never make applications look genuine.

### 2026-12-05: The market changed in July 2026
- **We believed:** the pitch is "CRMs track work; we do the work".
- **We learned:** Nepal's 2083 regulations (deposit, agreements, cash ban, quarterly reports) and the fraud crackdown make compliance the most urgent buyer problem. The original pitch still holds but is second.
- **Source of correction:** research (N1 to N4, N7 to N9).
- **Changed:** positioning in `marketing/`, compliance hub moved into Release 1.
- **Rule going forward:** re-check regulator news for each country pack monthly.

### 2026-12-05: Visa fee and corridor assumptions were stale
- **We believed:** subclass 500 costs AUD 2,000 and Nepal is a normal-risk source country (general knowledge before research).
- **We learned:** the charge is reported as AUD 2,500 from 1 July 2026; Nepal has been Evidence Level 3 since 8 January 2026.
- **Source of correction:** research (A1, A2, A8). Official site not readable; figures are `[M]`.
- **Changed:** `docs/country-packs/au-australia.md`.
- **Rule going forward:** never state a visa figure from memory. Cite a pack entry with a source and date.

---

## Founder corrections

Entries where the founder's own research overrode ours go here as well as above, so the pattern is visible.

### 2026-12-31: Founder asked for two-factor setup by scanning
- See the entry of the same date under Entries and `.claude/skills/ui-craft` (Controls).

### 2026-12-14: Founder found a long document name printed over the review pane
- See the entry of the same date under Entries. Rule and ESLint check added.

### 2026-12-13: Founder asked for the apps to be added to a phone's home screen
- See the entry of the same date under Entries and `02-product-map.md`.

### 2026-12-13: Founder asked for field messages that clear as the field is fixed
- See the entry of the same date under Entries and `.claude/skills/ui-craft` (Feedback).

### 2026-12-13: Founder asked for a branded loading animation, and found three layout faults
- See the four entries of the same date under Entries and `.claude/skills/ui-craft` (Feedback, Visual, Never).

### 2026-12-13: Founder asked for placeholders on every field
- See the entry of the same date under Entries and `.claude/skills/ui-craft` (Controls).

### 2026-12-10: Founder dropped card billing through Dodo; billing is by hand only
- See the entry of the same date under Entries. We had built a second rail for customers outside Nepal; the founder chose to bill every consultancy by NPR invoice from the admin portal.

### 2026-12-06: Founder rejected the first UI as full of friction
- Typed IDs, native controls, a header bar and one-click sign-out are out. See the entry of the same date under Entries and `.claude/skills/ui-craft`.

### 2026-12-05: The back office was one line; the founder needs a real admin portal
- **We believed:** a single paragraph in the product map was enough for our own back office.
- **We learned:** the founder wants to control every tenant and change plans by hand. (Credits were mentioned and then dropped on 6 December 2026: the plans already cover it.) With a manual NPR rail this portal is how money is recorded, so it is core, not an afterthought.
- **Source of correction:** founder.
- **Changed:** new `docs/12-platform-admin.md`; ADR-0011; `02-product-map.md`, `04-data-model.md`, `08-security-soc2.md`, `10-roadmap.md`.
- **Rule going forward:** specify our own operating tools with the same care as customer screens. Admin power over accounts never includes standing access to student data.

### 2026-12-05: Do not wait for real templates
- **We believed:** the commission fields, the quarterly report and the student agreement should wait until a consultancy shows us theirs.
- **We learned:** the founder wants to build on the best published or designed template and replace it later. Published agent agreements exist and were read; no ministry report form or Nepali agreement template was found online.
- **Source of correction:** founder.
- **Changed:** new `research/templates-and-forms.md`; `10-roadmap.md` (no longer blockers); `11-open-questions.md` (P1).
- **Rule going forward:** a missing real-world document is a reason to design an editable default and label it, not a reason to stop. Never describe a default as the official format.

### 2026-12-05: Founder asked for a tools hub
- Build the easy tools first and show the rest as Coming soon (`docs/13-tools-hub.md`). Open: F9, F10.

### 2026-12-05: Founder decisions recorded
- NPR pricing for Nepal accepted (ADR-0005, F1).
- No AI writer for GS statements confirmed (ADR-0012, F4).

### 2026-12-11: Primary student visa figures became available
- **We believed:** the standard visa charge and English test scores had to remain secondary-source or blocked lookups because Home Affairs pages could not be read.
- **We learned:** the 2026 charge amendment (A30), the November onshore charge amendment (A32), and the Home Affairs subclass 500 score table (A31) are readable through their public pages. The October application-rule pages (A33) are also available, though exception details still need review.
- **Changed:** Australia pack version 0.2.0, sourced fee and English tables, and the Area 10 reference tools.
- **Rule going forward:** keep standard charges separate from concessions and per-person onshore charges; use test date to choose the English score table.

### 2026-12-11: Family rule needed narrower wording

- **We believed:** the October rule could be summarised as family having to apply together with no later joining.
- **We learned:** the Home Affairs family page (A33) also describes limited inclusion for family already on a current Student visa. Its ban is specifically on adding subsequent entrants to a granted visa.
- **Changed:** the Australia pack and its research summary distinguish inclusion in a new application from adding a person to an existing granted visa.
- **Rule going forward:** quote the precise operation the rule restricts, and list exceptions as examples rather than an exhaustive eligibility decision.
