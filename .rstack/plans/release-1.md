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
| 2b | Background jobs (MongoDB-backed queue with leases, retries and per-tenant context) and the upload check moved onto it | job tests, integration |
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
| 2 | The upload check runs inside the route's database transaction (Prisma default 5 seconds). A slow scan of a large file could time out after the file was released, leaving the record pending with the file already in `documents` | Founder chose a background job, 6 December 2026. The completion route only queues the check; a job worker runs `checkUpload` outside any request transaction and releases or rejects the file. Built as area 2b, 6 December 2026: the completion route queues `document.check`; the screen polls `GET …/documents/:documentId/check` for `pending`, `clean`, `rejected` or `failed` | |
| 2 | Source pack: the directory client cannot read the organisation's `countryCode` | `np` for every organisation in Release 1 | Make `countryCode` readable in `platform/db/directory-scope.ts` (reviewed change) |
| 2 | Gate placement: onboarding to documents needs a signed agreement; documents to applications needs it and file approval. Uploads are not blocked by stage | As stated | Gate uploads on the signed agreement too |
| 2 | `template.manage` is owner only | As stated | Add branch managers |
| 2 | A clean upload of the signed copy marks the agreement signed at once | As stated, for staff uploads. A student upload (area 8) may need a staff confirmation | Always require a staff confirmation |
| 2 | Default templates are English only, in code (`modules/templates/default-templates.ts`), with bracketed lines for refunds and grievances and a blank BS date line | No BS converter yet; Nepali text needs a native speaker | Ship Nepali defaults after review; move defaults into `packs/` |
| 2 | Generated agreements are plain text; no PDF | As stated | A printable view on the web side |
| 2 | Nothing writes `DocumentFinding` until area 3, and nothing limits how many unfinished upload tickets a file can have | As stated | A cap on open tickets |
| 3 | "Read this document" cannot be served: every changing route runs in a Prisma transaction (5 seconds) and a model call takes longer. Same blocker as the area 2 upload check | Resolved by area 2b, 6 December 2026: `POST …/documents/:documentId/read` queues a `document.extract` job; a clean release queues one automatically when AI is available; the file view reports the true state | |
| 3 | No consent record exists (area 8), and `docs/07` requires the consent check before the first purpose that sends student data | The gateway asks `hasAiConsent` for every student purpose and refuses with `consent_missing`. Nothing supplies `true` in production | Record consent on paper and in the staff app before the portal exists |
| 3 | No sourced BS calendar table, so BS dates cannot be normalised to AD | BS dates keep calendar and parts; a BS and an AD date of birth raise `date_calendars_differ` for a person | Commission a sourced BS table through `research-update`, with conversion vectors |
| 3 | `docs/07` says fields by type live in the country pack; the pack schema has none | `EXTRACTION_FIELDS_BY_TYPE` in `packages/shared`, identity, birth, relationship and education types only | Move the field lists into `packs/` (a pack schema change and version bump); add financial types |
| 3 | A PDF cannot be cut to the pages needed without a PDF library | The whole file is sent, capped at 10 pages and 20 MB | Approve a PDF library, or a lower page cap |
| 3 | Finding decisions follow `docs/03-workflows.md` (resolved, accepted as a genuine variation, corrected document requested), not "acknowledge or dismiss" | As stated. `document_requested` records the request; returning the document is the existing return route | Link the two in one action |
| 3 | Every open finding blocks file approval, including `info` ones (calendar and script comparisons a person makes) | As stated | Let `info` findings not block |
| 2b | Jobs of a suspended organisation are not run until it is active again; every worker polls every active organisation every 2 seconds | As stated. Fine for tens of organisations | A separate worker process, or a cross-tenant due-job query (a reviewed helper in `platform/db`) |
| 2b | `JOB_WORKERS` runs workers inside the API process | On by default outside production; production must set it | A separate worker process from the same image |
| 2b | Retention of `Job` rows | 30 days after the job finished, recorded in `04-data-model.md`; not enforced until the retention service exists | Another period |
| 3 | All AI features off by default (founder decision, 6 December 2026) | Flag `ai.document_reading`. AI runs only when the global flag and the organisation's flag are both on; a missing flag is off. Set from the admin portal with the existing `POST /admin/flags`. `aiReading` reports `turned_off` first. Recorded in `docs/07-ai-system.md` | |
| 3 | Consent stays required (founder decision, 6 December 2026) | AI stays refused for every student until consent is recorded (area 8), even with both flags on | |
| 3 | BS dates (founder decision, 6 December 2026) | Conversion skipped for now; behaviour unchanged | |
| 4 | The packs hold no provider register and no sourced `au.provider.registered` rule (it is in `docs/country-packs/au-australia.md` but not in `packs/au/agent-rules.json`, and `research/` has no CRICOS source) | Registration is entered by staff only: status, code as written, the register page (https) and the day read. Nothing is read from a pack | Research the rule with a primary source (`research-update`) and add it to the pack; import the register (R2, `13-tools-hub.md`) |
| 4 | How old a registration check may be before the gate closes | 30 days (`REGISTRATION_CHECK_MAX_AGE_DAYS`), following the destination pack review cycle | Another period, or a per-organisation setting |
| 4 | `docs/03-workflows.md` step 5 also asks for an agreement in force | Gate includes it: agreement start and optional end dates on the provider, entered by a manager. For an aggregator channel these are the aggregator agreement's dates. No agreement document upload yet | Registration only; or attach the agreement document |
| 4 | Who manages providers and records checks | Owner and branch manager (`provider.manage`) | Add the documentation officer |
| 4 | Board scope needs the student's branch, counsellor and documentation officer on each application | Copied onto the application and kept in step by the students and members modules in the same transaction; detail reads check the student itself | |
| 4 | Which student stages may take a new application | `applications` and `enrolment`, plus the signed agreement and an active file approval checked again at creation | Any open stage |
| 4 | CoE gate placement | `enrolment` to `visa`. NOC tracking (area 5) must fit before CoE: if NOC lives on the visa board, this gate will need moving | Gate a different move |
| 4 | `accepted_deposit_paid` is not gated on the NOC (`np.noc-before-payment`) | Not gated: NOC records arrive in area 5 | Block the move until area 5 |
| 4 | Manager approval before submission ("if the consultancy requires it", `03-workflows.md` step 5) | Not built: no setting exists | Add the setting and the gate |
| 4 | Application pack: provider form field order, provider file naming conventions, the zip | Fixed field order in `APPLICATION_PACK_FIELDS`; file names are position and document type only (names in file names are personal data); no zip: it needs a zip writer (a dependency or about 150 lines) and the files would pass through the API | Collect provider forms (open question P8); approve a zip approach |
| 4 | CoE number, course dates, offers, provider requests and deadlines | Not built in this area | Build with area 5 or as an area 4 follow-up |
| 4 | Gates compare UTC days; Nepal is UTC+5:45, so between 00:00 and 05:45 Nepal time "today" is the previous day | As stated | Use the organisation's time zone |
| 5 | Where the NOC lives. The product map puts a NOC column on the visa board, but the workflow orders NOC, then the tuition deposit, then the CoE, and the CoE gate opens the visa stage | NOC is recorded on the application (applied, issued, number, dates) and its document list is the `np` pack's NOC checklist rules. The visa board follows the `au` pack's visa stages, which have no NOC stage | A NOC lane on the visa board |
| 5 | `np.noc-before-payment` | An application moves to `accepted_deposit_paid` only with an issued NOC on it. Closes the area 4 row | |
| 5 | Remittance record (bank, date, amount, reference), workflow step 7 | Built with fees (area 6) | |
| 5 | When a visa case opens | One per application, opened by staff from an application at `coe_issued`; at most one open case per student. Pack code and version stored on the case | |
| 5 | Visa stage order | Preparation stages (evidence, OSHC, health examination, biometrics) move freely between each other; `ready_to_lodge` is a gate; lodged, further information, granted, refused, withdrawn follow the pack's track | A strict order |
| 5 | Ready-to-lodge gate (documentation officer sign-off) | Active file approval, OSHC, health examination and biometrics recorded, and a saved funds worksheet with no shortfall. Owner, branch manager or documentation officer signs off | Drop the funds condition |
| 5 | Funds worksheet figures | Living costs from the `au` pack with source and review date; tuition for the first 12 months and travel entered by staff (the pack has no sourced travel figure); partner and child lines show `au.family.include`. Evidence lines are entered by staff against approved documents, with an NPR to AUD rate the person enters with its date. Amounts are sensitive: sealed, and reading them is audited | A sourced travel figure through `research-update` |
| 5 | Refusal reason categories | A fixed internal list in `packages/shared` (genuine student, financial capacity, English, documents, health, character, other), used only for the owner's aggregate view | Categories from the pack |
| 5 | Refund entitlement after a refusal, shown to finance | Built with fees (area 6) | |
| 5 | Responsible registered migration agent on the visa case | Not required: every organisation is read as `np` in Release 1 | Required when Australian tenants arrive |
| 5 | Request for information | Moving to it needs a deadline; a task is created for the case's documentation officer, or the counsellor when there is none | |
| 5 | How the NOC rules are told apart in the `np` pack | Rule ID prefix `np-noc-` (`NOC_CHECKLIST_RULE_PREFIX`); the pack loader already requires every rule ID to start with its pack code. No pack field added, no pack version bump | A `group` field on checklist rules (pack schema change and version bump) |
| 5 | Taking an issued NOC back to applied | Refused once the application is at `accepted_deposit_paid` or `coe_issued`; corrections of an issued NOC are allowed | Allow with a manager's reason |
| 5 | Health examination date | Sealed with the reference (health data is `sensitive`); the date is read through the audited reveal | Keep the date in clear |
| 5 | Family members on the worksheet | Partner (0 or 1) and child counts with `au.family.include` shown; no exception is chosen or recorded | Require choosing an exception before counts above zero |
| 5 | NPR to AUD rate | An integer, paisa per AUD (8853 is 88.53), entered with its date; NPR lines summed then converted once, rounded down | A decimal entry converted on the web |
| 5 | When the worksheet can change | Preparation stages and `further_information_requested`; a signed-off or lodged file keeps its worksheet. Gate records (OSHC, health, biometrics) can be corrected after sign-off, not cleared | Freeze everything after sign-off |
| 5 | Request-for-information task | Due at 00:00 UTC on the deadline day; title fixed English text; assignee the documentation officer, else the counsellor, else the person recording it, whichever is active | The organisation's time zone |
| 5 | Final visa stages | Granted, refused and withdrawn are final; a new case needs another application at `coe_issued` (one case per application) | Reopen a withdrawn case |
| 5 | Sensitive reveals on a visa case | Their own action `visa.reveal_sensitive` (same roles as `visa.read`), like `student.reveal_sensitive` | Use `visa.read` |
| 6 | What finance sees | `/fees` and the student Fees tab for students of their branches (owner: all). The student's name and fee records only; no student record, documents or visa data. Closes the area 1 row for finance | A read-only student list |
| 6 | Fee schedule | Items with name, NPR amount, whether VAT applies, and the refund share on a visa refusal (the consultancy's own term, entered by it). Archived, never deleted; an invoice copies the name and amount it used. Owner and finance manage it | Branch managers too |
| 6 | Same fee for the same service | Invoice lines come from the schedule. A different amount needs a reason and the `fee.override` action (owner, branch manager); the reason is stored on the line and audited | Overrides refused |
| 6 | Fee publication | A plain-text copy of the active schedule to paste on the consultancy's website; no public page from us | A hosted public fee page |
| 6 | VAT | Applied only when the organisation has a VAT number in its profile. Rate from the `np` pack (new `rate` figure kind in basis points; pack version bump). Rounded half up per line, in paisa | VAT entered per organisation |
| 6 | Number series | One continuous series per organisation for invoices (`INV-000001`) and receipts (`RCT-000001`), never reused; a void keeps its number | A series per fiscal year or per branch |
| 6 | Receipts | Every receipt is against an issued invoice, for at most what is outstanding. Channel is bank transfer, bank deposit, cheque, ConnectIPS, Fonepay, eSewa or Khalti; no cash value. A bank or transaction reference is required. Printable invoice and receipt views in the staff app | Receipts without an invoice |
| 6 | Voiding | Owner or finance, with a reason; an invoice with live receipts cannot be voided | |
| 6 | Refunds | Requested by finance or a manager with a reason category and amount (at most received less refunded); approved or declined by the owner, who may approve their own request; then paid, with the channel, date and reference | A second approver |
| 6 | Refund owed after a visa refusal | For each live invoice of a student with a refused visa case: the share received times each line's refusal refund share, rounded down, less refunds paid. Shown to finance on `/fees` and the Fees tab. Closes the area 5 row | |
| 6 | Remittance to the institution (workflow step 7) | On the application: bank, date, amount and currency, reference. Refused without an issued NOC (`np.noc-before-payment`). Closes the area 5 row | |
| 6 | Counsellors | Read the Fees tab of the students they counsel; they issue nothing | No access |
| 7 | Who uses the compliance hub | No compliance officer or auditor role yet. Owner: everything. Branch manager: board, licences and staff of their branches (read), grievances, staff register. Audit viewer, reports and exports: owner only | Add the compliance officer and a time-limited auditor role (team and invite change) |
| 7 | Licences and deposits | One licence record per branch (number as written, issuing body as written, issued and expiry dates) with renewal history; one deposit record per branch (form: cash deposit or bank guarantee, bank, reference, amount in NPR, dates). Owner manages them. No fee or deposit amount is taken from the pack as a requirement; the pack's `np.deposit.amount` is shown beside it with its source and confidence | |
| 7 | Compliance documents | Licence, deposit, premises and staff qualification files go through the same upload pipeline as student documents (quarantine, upload check, authenticated storage, 300-second links). `Document.studentId` becomes optional with new purposes; every student document query keeps its student filter and the review queue excludes them | A separate store |
| 7 | Renewal reminders | A daily job per organisation that reschedules itself creates one task per licence at 90, 60 and 30 days before expiry, and one when expired, for the owner. Idempotent per licence, threshold and expiry date | Email (area 12) |
| 7 | Daily flags | Computed when the board loads, not stored: active students without a signed agreement, invoices with an amount outstanding for more than 30 days, counsellors with students but no degree or training record, open grievances, licences and deposits missing, expiring or expired | A stored daily snapshot |
| 7 | Staff register | Per member: degree (name, institution, year), counselling training (name, provider, completed on), each with an optional certificate file. A counsellor with assigned students and no record shows on the board and beside their name in the counsellor picker; nothing is blocked | Block assigning students |
| 7 | Grievances | Recorded by anyone on staff (front desk takes complaints); received on, channel, complainant (a student picked by name, or a name and contact), summary, assigned owner. Steps are append-only. Status: open, in progress, resolved, closed. Read and managed by managers and the assigned person. Retention: kept until the retention period is set with counsel | |
| 7 | Quarterly report | The owner picks the period's AD start and end dates (no BS quarter boundaries: BS conversion is skipped). Students sent abroad = visas granted in the period (institution, course, level from the application); fees paid to foreign institutions = remittances in the period; income from foreign institutions is typed by the owner (commissions are Release 2). Saved as a frozen snapshot with the date submitted and a reference. CSV export, audited | Departure date instead of the grant date |
| 7 | Annual report | Not a separate form (the ministry form is not known). The same builder over a year, plus a fee ledger CSV (invoices, receipts, refunds, remittances for a period) for the auditor | Build the form once obtained |
| 7 | Audit viewer | Owner only. Filters: date range, person, action, record type. Shows names for people, IDs for records, no personal values (audit rows hold none). CSV export of the filtered set, capped at 10,000 rows, itself audited | Branch managers too |
| 7 | Inspector view | Not built: it needs the auditor role | Build with the role |

Area 1 backend: built 6 December 2026 (API contract in the area 1 report). Screens next.

Area 2 backend: built 6 December 2026 (checklist, uploads, review queue, file approval, templates, agreements, gates). Screens next.

Area 3 backend: built 6 December 2026 (purposes `document.extract` and `document.consistency` with evaluation sets on fakes, consent check and file input in the gateway, code consistency checks, readings and findings views, reveals, decisions, consistency run). The model run route is served since area 2b. Screens next.

Area 4 backend: built 6 December 2026 (providers with registration checks and the provider gate; applications with the stage machine, board, history and audited moves; the CoE gate on the student; the application pack). Screens built 6 December 2026: `/providers`, `/providers/[id]`, `/applications` (board), `/applications/[id]`, `/applications/[id]/pack` and the student's Applications tab. Browser walk next.

Area 5 backend: built 7 December 2026 (NOC on applications with the `np.noc-before-payment` gate and the NOC document list; visa cases with the stage machine, board, history, ready-to-lodge gates, request-for-information task and sealed health examination and refusal; funds worksheet with sealed amounts and audited reads). Routes and models in `docs/04-data-model.md`. Screens next. Screens built 7 December 2026: the NOC section on `/applications/[id]`, `/visa` (board), `/visa/[id]` (key dates, checklist, funds worksheet, history, stage moves) and the student's Visa tab. Walked on the Docker stack the same day with a synthetic student: NOC gate refused then passed, OSHC dialog, worksheet read and save, ready-to-lodge sign-off, lodgement dialog, further-information task, refusal with masked reveal, audit events, 360px.

Area 6 backend: built 7 December 2026 (fee schedule with archive and a plain-text publication copy; invoices from the schedule with audited overrides, VAT from the `np` pack's new `rate` figure kind `np.vat.standard_rate` 13% `[L]` added with np 0.2.0, and `vat_rate_unavailable` when the figure is missing or disputed; receipts capped at the outstanding amount; voids; refunds through `REFUND_STATUS_MACHINE`; refund owed after a refusal; one invoice and one receipt number series per organisation under a per-student fee account, with lost write conflicts answered as a retryable `conflict`; remittance on an application behind `np.noc-before-payment`; VAT number on the organisation profile). Routes and models in `docs/04-data-model.md`. Screens built 7 December 2026: `/fees` (invoices, receipts, refunds, owed after refusal, schedule with the website copy; Issue invoice), `/fees/students/[id]`, printable `/fees/invoices/[id]` and `/fees/receipts/[id]`, the student's Money tab (read-only), Remittances on `/applications/[id]` and the VAT number on `/settings/organisation`. The issue dialog shows each line's VAT and the total before issuing, from `GET /fees/vat-terms`. Walked on the Docker stack 7 December 2026 with a synthetic student: VAT number set, schedule created and edited, publication text, invoice with an override refused without a reason then issued (VAT 13% half up per line, total checked by hand), payment above outstanding refused, two receipts, refund owed after refusal checked by hand against the formula, refund requested, approved and paid, printable invoice and receipt, remittance on an application with an issued NOC, audit events for every action, 360px on every fees view. Finance and counsellor scope proved in route and integration tests only, not in the browser.

Area 7 backend: built 7 December 2026 (compliance board computed on load with flags for students without a signed agreement, invoices outstanding over 30 days, counsellors without a qualification record, open grievances and each office's licence and deposit status; licences and security deposits per office with renewal history, one current record per office by a unique slot, and the `np.deposit.amount` pack figure shown beside them; staff register with degrees and trainings, soft removal and the directory flag `hasQualificationRecord`; grievance register with `GRIEVANCE_STATUS_MACHINE`, assignment, append-only steps and resolution; compliance files through the upload pipeline as student-free `Document` rows with the job `compliance.document_check`; quarterly and annual report preview, frozen snapshot, submission record and CSV; fee ledger CSV; audit viewer filters, names and CSV export capped at 10,000 rows; daily `compliance.daily` job per organisation with owner renewal tasks at 90, 60 and 30 days and on expiry, kept scheduled by the job runner through `ensureJobQueued`). Routes and models in `docs/04-data-model.md`; recurring jobs and compliance files in `docs/08-security-soc2.md`. Screens not built.

Area 2b backend: built 6 December 2026 (job runner in `platform/jobs` with a `Job` model, atomic lease claim, lease renewal and expiry, retry with backoff, system actor and audit, graceful shutdown; jobs `document.check`, `document.extract`, `document.compare`; check status and read routes; AI behind the `ai.document_reading` flag). Threat model in `docs/08-security-soc2.md`. Screens: the upload flow polls the check status; the file view shows reading jobs.

Area 10, first part: built 7 December 2026 (`/tools`, quick links, NOC checklist, visa charge for the main applicant, `GET /tools/reference`). English requirement shows as coming soon: no sourced scores, and the pack has no figure kind for a test score. The other first-set tools are not built. Browser walk and compliance review not done.

Area 10, quote builder: built 8 December 2026 (`/tools/quote`, for roles with `fee.read`; `GET /fees/vat-terms` moved from `invoice.issue` to `fee.read`). Nothing is saved. Printed through the browser, so the PDF is the browser's "save as PDF". NOC fee and visa charge come from the packs and are left out when past their review date; health cover and health examination amounts are typed by staff, since no pack holds them. Tuition and living costs are not in a quote. Browser walk not done.
