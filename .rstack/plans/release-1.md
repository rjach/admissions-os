# Plan: Release 1, "Clean files, compliant office" (the founder's "Phase 2")

Started 6 December 2026. One branch, `phase-2/release-1`. A pull request to `main` is opened early so CI runs on every push, and merged after each area passes; work continues on the same branch. No other worktrees.

Scope: every R1 item in `docs/10-roadmap.md` and every R1 page in `docs/02-product-map.md`, plus the public website. Vendors (model, Meta WhatsApp, Dodo, Cloudinary, Resend, PostHog) are built against names in `.env.example` and tested with fakes; the founder sets the values later.

## Predicate

1. Every R1 page in `docs/02-product-map.md` sections A and B exists and works, or is listed below as blocked by a named decision.
2. `apps/website` is a Next.js marketing site, independent of the other apps, with every page in section D that has content in `marketing/`.
3. Every new tenant route has the two-organisation test and the permission test (`.claude/rules/multi-tenancy.md`, `testing.md`).
4. Every AI purpose has an evaluation set with refusal and injection cases (`ai-guardrails.md`). Baseline against the real model waits for the key.
5. `pnpm check`, `pnpm build`, `pnpm size`, `pnpm test:integration` pass; CI green on `main`.
6. A browser walk on the Docker stack for each area: staff app, student portal, website.
7. Docs, roadmap and learning log updated in the same change as the code.

## Decisions

| Decision | Why | Founder can say instead |
|---|---|---|
| "Phase 2" means all of Release 1 | Founder, 6 December 2026 | |
| Website on Next.js, own app, no shared packages | Founder, 6 December 2026 | |
| Student portal as its own app, `apps/portal` | Separate `my.` origin and cookie, 150 KB budget, mobile first (`02-product-map.md` B) | A route group inside `apps/web` |
| One branch, one PR per area merged in turn | Founder, 6 December 2026 | |
| Vendors behind interfaces with fakes | No keys yet; founder fills `.env` | |

## Areas, in build order (riskiest first, `10-roadmap.md`)

| # | Area | Verify |
|---|---|---|
| W | Website: `apps/website` (Next.js), pages from `marketing/`, legal, security, pricing, demo request, free tools | build, Lighthouse-style checks, browser walk |
| 1 | Students core: leads, students list and record, tasks, timeline, `/today`, basic `/dashboard`, settings (organisation, branches, team) | unit, integration two-org, browser |
| 2 | Documents: checklist from packs, upload to quarantine and release, review queue, file approval, templates, service agreement | same |
| 3 | AI: document extraction and consistency findings through the gateway, eval sets, findings in review | eval runner on the fake, unit |
| 4 | Providers with the registration gate, applications board, application pack | same as 1 |
| 5 | Visa board, checklist, funds worksheet, NOC | same |
| 6 | Fees: schedule, invoices, receipts, refunds | money tables |
| 7 | Compliance hub: licences, staff register, grievances, quarterly report, audit viewer | same |
| 8 | Student portal `apps/portal`: invite, consent, profile, documents, sponsor list, agreement, payments, applications, help, privacy | same, 360px walk |
| 9 | WhatsApp inbox: webhook, templates, assignment, notes, suggested replies, upload-link button, settings | webhook signature tests |
| 10 | Tools hub in the staff app, first set | unit |
| 11 | Billing (NPR invoices, Dodo), settings billing, security, data; admin: payments, plan changes, suspension, support sessions | same |
| 12 | Email through Resend for invites and alerts; PostHog wiring | fakes |
| 13 | Close: docs, roadmap, CI additions, full walk | the predicate |

## Blocked or waiting on the founder

Filled in as found.

| Area | Item | Default taken | Founder can say instead |
|---|---|---|---|
| 1 | Sensitive student fields (date of birth, passport number) need a field key; no key management service exists | Key derived from `AUTH_ENCRYPTION_KEY` with HKDF under its own label. Rotating that key needs a re-seal script first | A separate `FIELD_ENCRYPTION_KEY`, or a KMS |
| 1 | Student stage gates (consent, signed agreement, file approval, CoE) read records that do not exist yet | Signed agreement and file approval enforced since area 2; consent and CoE come with areas 8 and 4 | Block those transitions until the gates exist |
| 1 | Finance and front desk have no student access | Deny until fees (area 6) defines what finance needs | Read-only student list for either role |
| 1 | `tenantRoute` cannot set a per-route rate limit, so student search has only the server-wide limit (`08-security-soc2.md` asks for one on search) | Not changed: `route.ts` is a reviewed platform change of its own | Approve that change |
| 1 | Team: members invited before branches had a picker have no branches, so as non-owners they cannot create leads or students | `POST /members/:memberId/branches` added; the owner sets branches | |
| 2 | The upload check runs inside the route's database transaction (Prisma default 5 seconds). A slow scan of a large file could time out after the file was released, leaving the record pending with the file already in `documents` | Not changed: needs a per-route transaction timeout in `route.ts` (a reviewed platform change) or a background job | Approve either |
| 2 | Source pack: the directory client cannot read the organisation's `countryCode` | `np` for every organisation in Release 1 | Make `countryCode` readable in `platform/db/directory-scope.ts` (reviewed change) |
| 2 | Gate placement: onboarding to documents needs a signed agreement; documents to applications needs it and file approval. Uploads are not blocked by stage | As stated | Gate uploads on the signed agreement too |
| 2 | `template.manage` is owner only | As stated | Add branch managers |
| 2 | A clean upload of the signed copy marks the agreement signed at once | As stated, for staff uploads. A student upload (area 8) may need a staff confirmation | Always require a staff confirmation |
| 2 | Default templates are English only, in code (`modules/templates/default-templates.ts`), with bracketed lines for refunds and grievances and a blank BS date line | No BS converter yet; Nepali text needs a native speaker | Ship Nepali defaults after review; move defaults into `packs/` |
| 2 | Generated agreements are plain text; no PDF | As stated | A printable view on the web side |
| 2 | Nothing writes `DocumentFinding` until area 3, and nothing limits how many unfinished upload tickets a file can have | As stated | A cap on open tickets |

Area 1 backend: built 6 December 2026 (API contract in the area 1 report). Screens next.

Area 2 backend: built 6 December 2026 (checklist, uploads, review queue, file approval, templates, agreements, gates). Screens next.
