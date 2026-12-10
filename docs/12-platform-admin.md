# Platform admin portal

Our own back office, at `admin.` subdomain. Used by us, never by customers. Decided by the founder on 5 December 2026 (ADR-0011).

**Job:** run every tenant from one place: create and suspend consultancies, set and change plans by hand, record rupee payments, and help customers without reading their students' files.

## The line that does not move

The portal controls **accounts**. It does not open **student data**.

| We can see and change without asking                                             | We cannot see without the customer's approval                                |
| -------------------------------------------------------------------------------- | ---------------------------------------------------------------------------- |
| Organisation name, branches, licence numbers the customer entered, owner contact | Students, leads, documents, messages, agreements, receipts, commission lines |
| Plan, price, billing state, invoices we issued to them                           | Anything inside a student's file                                             |
| Usage counts: seats, files this month, AI cost, WhatsApp numbers                 | AI findings and extracted text                                               |
| Feature flags and kill switches                                                  | Their audit log entries about student records                                |
| Health: failed jobs, webhook errors, by ID only                                  |                                                                              |

Reading student data needs a support session: requested by us with a reason, approved by the customer's owner, limited in time, and written to the customer's own audit log. This is what we promise on the security page and it is what a SOC 2 auditor will test.

## Pages

| Page                | What it does                                                                                                                                                                                                                                                                                                                                                                             | Release |
| ------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------- |
| Tenants             | List with plan, branches, billing state, usage against plan, last activity. Search by name                                                                                                                                                                                                                                                                                               | R0      |
| Tenant detail       | Profile, branches, plan history, invoices, usage, flags, admin action history                                                                                                                                                                                                                                                                                                            | R0      |
| Create tenant       | Organisation, first branch, owner invite, country, billing rail (NPR or Dodo), plan, trial or pilot dates                                                                                                                                                                                                                                                                                | R0      |
| Plan and price      | Change plan per branch, set a custom price or discount with an end date, apply the founding-partner terms, extend a pilot                                                                                                                                                                                                                                                                | R0      |
| Payments (NPR)      | Issue a VAT invoice, record a bank transfer against it with the bank reference, mark paid, issue a credit note                                                                                                                                                                                                                                                                           | R1      |
| Suspend and restore | Suspend for non-payment or a terms breach; restore                                                                                                                                                                                                                                                                                                                                       | R1      |
| Feature flags       | Turn a feature on or off per tenant; AI kill switch per feature and tenant. Each feature in `KNOWN_FEATURE_FLAGS` (`packages/shared/src/feature-flags.ts`) has its own switch, for everyone on the flags page and for one tenant on that tenant's flags page. AI features run only when both are on (founder, 6 December 2026). Every change needs a reason and is audited as `flag.set` | R0      |
| Support sessions    | Request access, see approval state, open the session, end it early                                                                                                                                                                                                                                                                                                                       | R1      |
| Country packs       | Edit a draft, second-person review, publish a version                                                                                                                                                                                                                                                                                                                                    | R0      |
| AI evaluations      | Results per feature, model and prompt version; cost per tenant                                                                                                                                                                                                                                                                                                                           | R0      |
| Data requests       | Export and deletion requests, status, due dates                                                                                                                                                                                                                                                                                                                                          | R1      |
| Admin users         | Our staff, their roles, two-factor state, sessions                                                                                                                                                                                                                                                                                                                                       | R0      |
| Admin audit         | Every action taken in this portal; cannot be edited                                                                                                                                                                                                                                                                                                                                      | R0      |

## Manual plan changes

- A plan change takes effect now or from the next billing date; the admin chooses.
- Upgrades mid-month are charged pro rata on the next invoice. Downgrades take effect at the next billing date.
- A custom price needs a reason and an end date. Without an end date it is reviewed every 12 months.
- Entitlements always come from our own `subscription` table, whichever rail the customer pays through. For Dodo customers, a manual change here must match what Dodo bills; the page shows a warning when they differ.
- The tenant's owner sees every plan change in their billing page and audit log, with the date and "changed by Admissions OS support".

## Suspension

Suspending never deletes. A suspended tenant can sign in, read, export everything and pay; they cannot add students, upload or send. Students keep their portal for reading and for a copy of their own data; the portal has no document file downloads (see "Student portal" below). Deletion happens only through the retention schedule or a data request.

As built (Release 1, area 11, 9 December 2026):

- **Who.** `POST /admin/tenants/:organisationId/suspend` and `/restore`, permission `tenant.suspend`: platform owner and finance. Support and pack editors cannot. Each needs a reason (5 to 500 characters), writes an admin audit event (`tenant.suspend` or `tenant.restore`) and a copy in the tenant's audit log as "Admissions OS support". Suspending a suspended organisation, or restoring an active one, answers `conflict`.
- **When it takes effect.** On the tenant's next request. The staff session reads the organisation's status on every request; sessions are not ended, so staff stay signed in.
- **Staff app.** Every read (`GET`) works. Every other request answers `organisation_suspended` (HTTP 403) with "Your organisation's account is suspended. Reading, exporting, paying, receipts and refunds still work. New students, uploads and messages are paused." (the staff app's banner says the same, then what is paused for students and WhatsApp), except routes marked as allowed while suspended:
  - reads sent as `POST`: student, lead, fee and inbox searches; reveals of sealed or sensitive fields; document and compliance file download links; the audit log, compliance report and fee ledger exports; marking a conversation read;
  - switching to another organisation (`POST /auth/switch-organisation`);
  - deciding a student's data request (`POST /data-requests/:dataRequestId/decide`);
  - removing access: deactivating a member, disabling a student's portal account, recording a contact's opt-out, disconnecting WhatsApp.
  - asking for a Dodo checkout link (`POST /billing/checkout`), so a suspended organisation can pay;
  - money students have already paid or are owed: recording a receipt against an invoice (`POST /invoices/:invoiceId/receipts`), deciding a refund (`POST /refunds/:refundId/decision`) and recording a refund paid (`POST /refunds/:refundId/payment`). Issuing an invoice, voiding a receipt, asking for a refund and handling a complaint stay refused (founder's decision, 10 December 2026);
  - the organisation's own data requests: asking for the full export and its download link, asking for deletion and withdrawing it (see "Organisation data requests").
    Sign-in, two-factor and sign-out are public routes and are not affected. The billing page is reads, so it is open. The export job runs while suspended (below).
- **`GET /auth/session`** returns `organisationStatus` (`active` or `suspended`) so the staff app can say so.
- **Student portal.** Every page reads, and the student's copy of their own data (`GET /portal/privacy/export`) works. The portal has no document file download, so there is none to keep open. Profile edits, uploads, signing an agreement and messages answer `organisation_suspended`. Giving, changing and withdrawing consent, data requests, complaints and the portal language still work.
- **Jobs.** For a suspended organisation the job runner claims only kinds marked `runsWhileSuspended` where the kind is defined: the full export and its 7-day deletion (`organisation.export`, `organisation.export_expire`) and paying (`billing.dodo_event`, `billing.dodo_checkout`). Every other kind waits, queued: nothing is sent to WhatsApp, no upload is checked, no AI runs, no daily compliance run is scheduled. A kind without the mark never runs while suspended (fail closed). A job already running when the suspension lands finishes. Parked jobs run after a restore, except WhatsApp sends (below). Since 10 December 2026; tests: `job-runner.test.ts`, `job-runner.int.test.ts`, `job-kinds.test.ts`, `organisation-data.int.test.ts`, `billing.int.test.ts`.
- **WhatsApp webhook.** Events for a suspended organisation are verified, stored sealed and queued, as for an active one, so no student's message is lost. `whatsapp.inbound` is not marked `runsWhileSuspended`: the messages reach the inbox after a restore (`08-security-soc2.md`, W2). Founder's decision, 10 December 2026; tests: `webhook-route.test.ts`, `webhook.routes.test.ts`, `whatsapp.int.test.ts`.
- **WhatsApp sends queued before a suspension.** They do not go out on their own after a restore: a reply written weeks earlier may no longer be right. When a `whatsapp.send` job first runs, it looks for a `tenant.suspend` event in the organisation's audit log dated at or after the message was queued. If there is one, the message becomes `held`, audited as `whatsapp_message.held`, and nothing is sent. Staff with `inbox.reply` (the roles that can send today) see held messages in the conversations they can see and decide each one:
  - `GET /inbox/held-messages`: a page of held messages, oldest first, with their conversation and its contact as the conversation list gives it (`contactPhone`, `profileName`, `link`; the staff app shows the linked record's name, else the WhatsApp name, else the number). No other personal field. A page can hold fewer than the limit, because messages outside the person's conversations are left out after reading.
  - `POST /inbox/held-messages/:messageId/send`: queues it again through the normal send path, audited as `whatsapp_message.send_held`. The same rules as a new send apply: a connected number, the 24-hour window for text, an approved template and the contact's opt-in for a template. Otherwise the answer is the same error as for a new send and the message stays held.
  - `POST /inbox/held-messages/:messageId/cancel`: marks it `cancelled`, audited as `whatsapp_message.cancel_held`. Nothing is sent.
    None of the three is open while suspended or to a support session. A message already decided answers `conflict`; one outside the person's conversations or organisation answers `not_found`. If the audit copy of a suspension was written but the suspension itself failed, a send is held that could have gone; a person sends it. Founder's decision, 10 December 2026; tests: `send-job.test.ts`, `inbox.routes.test.ts`, `whatsapp.int.test.ts`.
- **Dodo webhook.** Events for a suspended organisation are accepted and stored, because paying is how it comes back. The `billing.dodo_event` job applies them while the organisation is suspended (see "Billing, as built").

## Billing, as built (Release 1, area 11, 10 December 2026)

### NPR rail: our VAT invoices

- **Fiscal years.** Invoice and credit note numbers run in one series per kind and Nepali fiscal year: `AOS-2083/84-000001` and `AOS-CN-2083/84-000001`. There is no sourced BS calendar in the code, so finance starts each fiscal year by hand: `POST /admin/fiscal-years` (`fiscal_year.start`, platform owner and finance), with a reason, audited as `fiscal_year.start`. Only the year after the latest one started may start: after 2083/84, only 2084/85 (`conflict` with the issue `not_next_fiscal_year`, and a message that is one plain sentence naming the year that can start, such as "Only 2084/85 can be started: it is the year after 2083/84, the latest one started."); starting the latest year again answers `already_started`. The admin portal shows the message of a `conflict` on `fiscal_year` under the field as it is; it does not match issue text. The first fiscal year ever may be any valid label. Since 10 December 2026. Issuing with no current fiscal year is refused. A number is taken inside the issuing transaction; two issues at once conflict on the series row and one is told to try again, so there are no gaps and no repeats.
- **Draft, then issue.** `POST /admin/tenants/:organisationId/platform-invoices` drafts an invoice: the plan in force at its per-branch price (or the custom price while it lasts) times the open branches, plus any lines finance enters. A pro-rata upgrade is entered as a line by hand: there is no pro-rata calculation. VAT is the `np` pack's `np.vat.standard_rate`, rounded half up per line, and the pack version is stored on the invoice. `GET /admin/platform-vat` (`billing.read`) gives the rate and pack version in use today, or a null rate when the pack has none, so the new-invoice form shows each line's VAT and the total before saving; the plan line is priced only when the draft is saved, so the form's figures cover the lines entered by hand. `POST /admin/platform-invoices/:invoiceId/issue` takes the number and stores the seller and buyer as printed. A draft can be discarded; an issued invoice is never edited.
- **Seller and buyer.** The seller is our name, PAN and address from `PLATFORM_SELLER_NAME`, `PLATFORM_SELLER_PAN` and `PLATFORM_SELLER_ADDRESS`. In production, start-up refuses synthetic values, and with any of the three unset, issuing answers `unavailable`.
- **Off in production until our accountant signs off.** In production, issuing an invoice or a credit note answers `platform_invoicing_not_approved` (HTTP 503) unless `PLATFORM_INVOICING_APPROVED=yes`. Drafts, payments and reads still work. Outside production it is on. What the accountant must confirm is listed in `research/field-validation/interview-guide.md` (Accountant, question 2). Founder's decision, 10 December 2026.
- **Bank details and due date.** The bank to pay into comes from `PLATFORM_SELLER_BANK_NAME`, `PLATFORM_SELLER_BANK_ACCOUNT_NAME`, `PLATFORM_SELLER_BANK_ACCOUNT_NUMBER` and `PLATFORM_SELLER_BANK_BRANCH`; synthetic outside production, refused if synthetic in production, and issuing answers `unavailable` (`bank_details_missing`) when any is unset. The due date is the issue day plus `PLATFORM_INVOICE_PAYMENT_DAYS` (default 15, 1 to 90), counted in UTC days. Both are stored on the invoice when it is issued (`sellerBank`, `dueOn`) and returned in the tenant's and our invoice reads; a draft has neither.
- **Missing buyer VAT number.** Our read of a draft returns `issueWarnings` with `buyer_vat_number_missing` when the organisation has no PAN or VAT number in its profile. It is a warning: issuing is not refused. Outside production synthetic values are used, marked "not a real invoice". The buyer is the organisation's legal name (or its name), its VAT number, and the address of its oldest open branch.
- **Payments.** `POST /admin/platform-invoices/:invoiceId/payments` records a bank transfer: amount, date received (not in the future), the bank reference as written, and which of our banks. Partial payments are allowed; more than is outstanding is refused. A person marks the invoice paid (`/mark-paid`) once payments cover the total less credit notes; payments never do it alone.
- **Credit notes.** `POST /admin/platform-invoices/:invoiceId/credit-notes`: a reason (printed on the note) and an amount including VAT, at most the invoice total less earlier credit notes, paid or not. The VAT is split in the invoice's own proportion. A credit on a paid invoice means money is owed back; that is settled outside the product.
- **Who.** Reads (`billing.read`) and changes (`billing.manage`) are platform owner and finance. Support and pack editors cannot see or change our invoices. Every change needs a reason and writes an admin audit event. Issuing, a payment and a credit note are also copied to the tenant's audit log as "Admissions OS support".
- **Lists.** `GET /admin/platform-invoices` lists across organisations, newest first, filtered by organisation, status, or payment state (`paymentStatus`: unpaid, part paid, paid; issued invoices only, so it cannot be combined with `status` draft or discarded). It walks the collection by ID; there is no cross-tenant index, which is fine at our volume and is to be revisited past a few thousand invoices.

### The organisation's billing page

Owner and finance (`billing.read`), through the tenant client: `GET /billing` (plan in force, subscription with each plan's display name beside its code, active members and open branches against the plan, `cardPaymentAvailable` (true only on the Dodo rail while `DODO_MODE` is not `off`), `vat` on the NPR rail (the rate in basis points and the `np` pack version, read by the same `platform-vat.ts` our invoices use; the rate is null when the pack has no settled figure; `vat` is null on the Dodo rail, where Dodo adds its own tax), and on the Dodo rail what Dodo last said), `GET /billing/plan-changes` (each plan's display name beside its code; every change shown as "changed by Admissions OS support"; our staff member and internal reason are not shown), `GET /billing/invoices` and `GET /billing/invoices/:invoiceId` (issued invoices only, with payments and credit notes, as structured data the web prints). Drafts and discarded invoices are never shown. Another organisation's invoice is `not_found`. The page shows the next bill as our invoice would price it, with the shared `platformBranchPriceMinor` (a custom price while in force, else the plan's) and `pricePlatformLines` (VAT per line, rounded half up in paisa): "price × branches + VAT = total" on the NPR rail, "price × branches = subtotal, tax added by Dodo" on the card rail. Without a settled VAT rate it shows the subtotal and says VAT is on the invoice.

### Dodo rail (built against a fake; off in production)

- **Off until approved.** `DODO_MODE` is `fake` outside production by default and off in production. `test` and `live` need `DODO_API_KEY` and `DODO_WEBHOOK_SECRET`. It stays off until Dodo's written pre-approval and the keys exist. While off, checkout answers `unavailable` and the webhook refuses every request.
- **Checkout.** The owner (`billing.checkout`) asks for a link: `POST /billing/checkout` queues `billing.dodo_checkout` and is allowed while suspended. The job creates the Dodo customer the first time (the organisation's name, the requesting owner's email, our organisation ID in its metadata), stores the customer ID at once, then creates a hosted checkout for the plan's Dodo product, one unit per open branch. `GET /billing/checkout` reports `pending`, `ready` with Dodo's URL (only an https page on Dodo's domain, offered for 23 hours), `failed` or `none`. Support cannot read the link. A plan without a `dodoProductId` is refused and reported.
- **Webhook.** `POST /api/webhooks/dodo`, one URL for every organisation. The Standard Webhooks signature is checked on the raw body first, with a five-minute tolerance. The organisation is read from our ID in the customer's metadata, and is only where to look: the event's customer must equal the organisation's stored `dodoCustomerId`, and its subscription the stored one once known. Each delivery ID is stored in `billing_event`; a repeat is ignored. The work runs in `billing.dodo_event`, which updates the subscription's Dodo mirror and ignores events older than the last one applied.
- **Entitlements.** Come from our own subscription. No Dodo event changes the plan, status or rail.
- **Mismatch.** `GET /admin/tenants/:organisationId/billing` returns the mirror and `dodoMismatch` with reasons: `plan` when Dodo bills another product than our plan in force, `price` when Dodo's amount is not our per-branch price times Dodo's quantity.
- **Suspended organisations.** Their events are stored, answered and applied: `billing.dodo_event` and `billing.dodo_checkout` run while suspended, so the mirror stays current.

## Support sessions

A support session lets one person at Admissions OS read one organisation's records in the staff app, with the owner's approval, for a limited time. It is read only. Decided by the founder on 9 December 2026.

As built (Release 1, area 11, 9 December 2026; API only, screens not built):

**1. Support asks.** `POST /admin/tenants/:organisationId/support-requests` with a reason (10 to 500 characters, shown to the owner) and a length (15 to 240 minutes). Admin permission `support_access.manage`: the platform owner and support. An organisation has at most one open request: one waiting for the owner, or approved and not yet run out. A second one answers `conflict`. `GET` on the same path lists the requests and their state: `requested`, `active`, `expired`, `denied` or `ended` (`support_access.read`).

**2. The owner decides.** In the staff app, owners only (`support_access.read`, `support_access.decide`):

- `GET /support-access-requests` lists the requests, with the reason, the length, the state and the owner who decided. It never names the person at Admissions OS who asked.
- `POST /support-access-requests/:requestId/approve` or `/deny`, only while the request is waiting. Approval starts the clock: access ends after the length asked (`accessEndsAt`). Whether access has run out is worked out from that time, never stored.
- `POST /support-access-requests/:requestId/end` ends active access at once.
- `GET /auth/session` gives the owner `waitingSupportRequests`: how many requests wait for their decision in this organisation, counted through the tenant client. Only a member whose role may decide (`support_access.decide`, the owner) gets it; other roles' session reads run no extra query, and a support session (which reads as the owner) never gets it. The staff app shows the count beside Settings, Security, read out as "Security, 1 support request waiting", and reads the session again after each decision. With the sidebar collapsed to icons the count is not shown.

These routes work while the organisation is suspended: an owner can always control who reads their records.

**3. Support opens the session.** `POST /admin/tenants/:organisationId/support-requests/:requestId/open`, with a reason. Only the person who asked, only while access is active. It returns a one-time code, shown once, such as `ABCD-EFGH-JKMN`. The code works for two minutes (`SUPPORT_HANDOFF_CODE_SECONDS` in `packages/shared`, which the API, the admin countdown and the staff app's sign-in page all read), once. Opening again replaces the code. The answer also gives `signInUrl`, the staff app's support sign-in page, built from the API's configured `WEB_ORIGIN` and `SUPPORT_SIGN_IN_PATH`, never from the request; the admin portal shows it beside the code.

**4. Support types the code into the staff app.** `POST /auth/support-session` turns the code into a staff app session for that organisation (same cookie as staff). The code never travels in a URL. Details of the code: `08-security-soc2.md`, "Support sessions".

**5. What support can do.** Support reads as the owner would, in that one organisation:

- every `GET` route, except any marked `forbiddenForSupport`;
- the student, lead, fee and inbox searches (reads sent as `POST`, marked `allowedForSupport`).

Everything else answers `support_read_only` (HTTP 403) and writes `support.refused` (below): "Support access is read only. Ask the organisation to make this change." That includes every change, every reveal of a sealed or sensitive field, document and compliance file download links, the funds worksheet, exports (audit log, compliance reports, fee ledger), marking a conversation read, deciding its own access, accepting an invite and switching organisation.

No `GET` route today returns a document link, a credential or a value revealed in clear: those are all `POST`s. One `GET` carries `forbiddenForSupport`: `GET /billing/checkout`, the owner's live Dodo payment link. The mark closes any future read of that kind to support when it is added.

**6. When it stops.** The session is checked against the request on every request. It stops at once when the owner or support ends the request, when the approved time runs out, when the person at Admissions OS is deactivated, or when they sign out. The staff idle timeout applies as for anyone. Ending a request also revokes its sessions.

**7. Audit.** In the organisation's own audit log, always as "Admissions OS support", never the person's name:

| Event                                                  | When                                                                                                                                                                                                                                                                                                                                                                                                                                                |
| ------------------------------------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `support.request`, `support.issue_code`, `support.end` | Support asks, opens, or ends access, from the admin portal (copies of the admin events)                                                                                                                                                                                                                                                                                                                                                             |
| `support.approve`, `support.deny`, `support.end`       | The owner decides or ends access (named owner)                                                                                                                                                                                                                                                                                                                                                                                                      |
| `support.session_open`, `support.session_sign_out`     | The code starts a session; support signs out                                                                                                                                                                                                                                                                                                                                                                                                        |
| `support.read`                                         | Every request the support session runs, before it runs. The resource is the route pattern followed by each record ID in the path, in the pattern's order: `GET /students/:studentId studentId=<id>`. Only values in the ID format are kept; any other path value is written as `not_an_id`, and query and body values never are. If the event cannot be written, the request does not run. IDs since 10 December 2026; before then the pattern only |
| `support.refused`                                      | Every request the support session is refused: a change (`support_read_only`) or a read forbidden to support (`forbidden`). The same resource as `support.read`. Written in its own transaction before the refusal; if it cannot be written, the request is refused all the same and the failure is logged (IDs only). Since 10 December 2026                                                                                                        |

A search also writes its own event (`student.search` and so on), as support. In the admin audit log, against the organisation: `support.request`, `support.issue_code`, `support.end` with the reason, and `support.session_open`, `support.session_sign_out`, with the person at Admissions OS. The owner's decisions are not admin events; the admin list shows them as the request's state.

**Accepted trade-offs.**

- **Two at once.** "One open request per organisation" is checked, then written. Two admins asking for the same organisation in the same instant could both succeed. The owner sees both and decides each.
- **The admin client can write `status`.** It needs to, to create and end requests. Writing `approved` there opens nothing: a session also needs `accessEndsAt`, which only the owner's approval writes, and the admin client cannot.
- **Support reads with the owner's scope.** It has no membership. Lists filtered to "mine" (today's tasks, for example) are empty for support.

## Organisation data requests (Release 1, area 11, 10 December 2026)

A consultancy's own requests about its account, kept apart from a student's data requests. Data: `04-data-model.md`. Security: `08-security-soc2.md`, "Security settings and organisation export".

- **Who asks.** The organisation's owner, in the staff app. Support sessions cannot.
- **Full export.** The owner asks; the `organisation.export` job builds one zip of the organisation's records and released document files and stores it privately. The owner downloads it with a link that lasts 300 seconds; every download is audited and raises the bulk export alert.
- **Sealed values in the export.** Off by default: sealed values (passport number, date of birth, extracted document values and findings, health examination and refusal, funds amounts, visa history, checklist facts) are left out, and the manifest says which of them are also in the document files and which are readable only in Admissions OS. The owner may ask for them (`includeSealedValues: true`) by typing the organisation's name again. The job then opens them through the field encryption, for this organisation only, into `sealed/<Model>.json` in the zip, keyed by record ID; values it cannot open are listed by record in the manifest, never guessed. The request writes `organisation.export_sealed_values` beside `organisation.export_request` in the same transaction, the request records `includesSealedValues`, and the download's bulk export alert is marked sensitive. Support sessions cannot ask. Founder's decision, 10 December 2026; tests: `export-archive.test.ts`, `organisation-data.routes.test.ts`, `organisation-data.int.test.ts`. The file is deleted 7 days after it is ready. One export at a time.
- **Deletion.** The owner types the organisation's name to confirm. Nothing is deleted: the request records a due date 30 days on and appears on this portal's data requests page. The owner can withdraw it while it is open. Carrying it out is the retention service's job, which is not built yet.
- **This portal's page.** `GET /admin/organisation-data-requests`, permission `organisation_data_request.read` (platform owner and support): across organisations or for one, filtered by kind and status, with the organisation name, kind, status, requested at, due at and overdue. It never shows a student's data request, the export file or who asked. Read only in Release 1: there is no admin action on a request.
- **Security page in the staff app.** Two-factor is shown as always on, with no setting. The owner may shorten the staff idle timeout to 1, 4 or 8 hours (12 is the default and the most) and limit new invites to up to 10 email domains. The retention schedule is shown read only.

## Admin roles

| Role           | Can                                                                        |
| -------------- | -------------------------------------------------------------------------- |
| Platform owner | Everything, including admin users and custom prices                        |
| Support        | Tenants (read), flags, support sessions, organisation data requests (read) |
| Finance        | Invoices, payments, plan changes                                           |
| Pack editor    | Country packs and evaluations only                                         |

While the team is one person, the founder holds all roles. Add a second approver for custom prices as soon as there are two staff.

## Security controls

1. Separate subdomain, separate session cookie, separate login. A customer account can never become an admin account.
2. Two-factor is mandatory with a passkey or authenticator app; short idle timeout; sign-in alerts to the platform owner. Admin sign-in carries the same hardening as staff sign-in: each password or code attempt is claimed in the database before it is checked (five, then a 15-minute lock); a used code step is refused; a setup code is confirmed only from the pending session that created the secret, and each pending session creates a secret once; the cookie is named `__Host-aos_admin_session` in production and whenever the portal is served over https; changes are refused unless they come from the admin origin (`Origin: null` included); the client address for rate limits is read `TRUST_PROXY_HOPS` hops from the right.
3. Admin queries use their own database role and an audited path (`multi-tenancy.md`, rule 4). That role can read account, billing and usage tables across tenants. It cannot read student tables at all; a support session uses the tenant-scoped client with the approved organisation set.
4. Every action needs a reason and writes an admin audit event in the same transaction. Plan, suspension, invoice issue, payment and credit note events are also copied to the tenant's audit log.
5. No bulk export of tenant data from this portal. No "log in as customer" button outside a support session.
6. Usage and health screens show IDs and counts, never names, document numbers or message text.
7. Admin access is reviewed quarterly and removed the day someone leaves.

### Accepted trade-offs (6 December 2026)

- **The tenant's copy can over-report.** An admin change and its copy in the tenant's audit log are written in two transactions. The copy is written first, inside the admin transaction. If the admin commit then fails, the tenant sees an event for a change that did not happen. It never under-reports. Both records carry the same `requestId`, so the two logs can be reconciled.
- **The admin sees the new owner's invite link.** Create tenant shows the owner's invite link once, because there is no email vendor yet to send it. The admin who creates the tenant could open it. This is the same gap as T9 in `11-open-questions.md` and closes with it.
- **No sign-in alerts yet.** Control 2 calls for an alert to the platform owner on every admin sign-in. It is not built: it needs the email vendor. Tracked as T10 in `11-open-questions.md`.
- **The admin portal's only tenant write is provisioning.** Admin modules never hold the tenant client. The first branch and the owner invite are written by `platform/provisioning`, which refuses an organisation that already has members.

## Data

New platform tables, none tenant-readable except where noted: `platform_staff`, `platform_audit_event`, `plan_change` (tenant can read its own), `platform_invoice`, `platform_payment` and `platform_credit_note` (tenant can read its own issued ones), `platform_invoice_series` (global), `billing_event` (Dodo deliveries), `support_access_request` (tenant can read and approve its own; built as the tenant model `SupportAccessRequest`, see `04-data-model.md`), `feature_flag`. See `04-data-model.md`.

## Not in this portal

- Credits (extra file allowance or money off an invoice). The founder dropped this on 6 December 2026: the plans already cover it. Add later if a real need appears.

- Editing a student's record or documents for a customer. They do it, or we guide them on a call.
- Sending messages as a consultancy.
- Any report that combines student data across tenants.
