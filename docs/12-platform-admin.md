# Platform admin portal

Our own back office, at `admin.` subdomain. Used by us, never by customers. Decided by the founder on 5 December 2026 (ADR-0011).

**Job:** run every tenant from one place: create and suspend consultancies, set and change plans by hand, record rupee payments, and help customers without reading their students' files.

## The line that does not move

The portal controls **accounts**. It does not open **student data**.

| We can see and change without asking | We cannot see without the customer's approval |
|---|---|
| Organisation name, branches, licence numbers the customer entered, owner contact | Students, leads, documents, messages, agreements, receipts, commission lines |
| Plan, price, billing state, invoices we issued to them | Anything inside a student's file |
| Usage counts: seats, files this month, AI cost, WhatsApp numbers | AI findings and extracted text |
| Feature flags and kill switches | Their audit log entries about student records |
| Health: failed jobs, webhook errors, by ID only | |

Reading student data needs a support session: requested by us with a reason, approved by the customer's owner, limited in time, and written to the customer's own audit log. This is what we promise on the security page and it is what a SOC 2 auditor will test.

## Pages

| Page | What it does | Release |
|---|---|---|
| Tenants | List with plan, branches, billing state, usage against plan, last activity. Search by name | R0 |
| Tenant detail | Profile, branches, plan history, invoices, usage, flags, admin action history | R0 |
| Create tenant | Organisation, first branch, owner invite, country, billing rail (NPR or Dodo), plan, trial or pilot dates | R0 |
| Plan and price | Change plan per branch, set a custom price or discount with an end date, apply the founding-partner terms, extend a pilot | R0 |
| Payments (NPR) | Issue a VAT invoice, record a bank transfer against it with the bank reference, mark paid, issue a credit note | R1 |
| Suspend and restore | Suspend for non-payment or a terms breach; restore | R1 |
| Feature flags | Turn a feature on or off per tenant; AI kill switch per feature and tenant. Each feature in `KNOWN_FEATURE_FLAGS` (`packages/shared/src/feature-flags.ts`) has its own switch, for everyone on the flags page and for one tenant on that tenant's flags page. AI features run only when both are on (founder, 6 December 2026). Every change needs a reason and is audited as `flag.set` | R0 |
| Support sessions | Request access, see approval state, open the session, end it early | R1 |
| Country packs | Edit a draft, second-person review, publish a version | R0 |
| AI evaluations | Results per feature, model and prompt version; cost per tenant | R0 |
| Data requests | Export and deletion requests, status, due dates | R1 |
| Admin users | Our staff, their roles, two-factor state, sessions | R0 |
| Admin audit | Every action taken in this portal; cannot be edited | R0 |

## Manual plan changes

- A plan change takes effect now or from the next billing date; the admin chooses.
- Upgrades mid-month are charged pro rata on the next invoice. Downgrades take effect at the next billing date.
- A custom price needs a reason and an end date. Without an end date it is reviewed every 12 months.
- Entitlements always come from our own `subscription` table, whichever rail the customer pays through. For Dodo customers, a manual change here must match what Dodo bills; the page shows a warning when they differ.
- The tenant's owner sees every plan change in their billing page and audit log, with the date and "changed by Admissions OS support".

## Suspension

Suspending never deletes. A suspended tenant can sign in, read, export everything and pay; they cannot add students, upload or send. Students keep access to their own portal for downloads. Deletion happens only through the retention schedule or a data request.

As built (Release 1, area 11, 9 December 2026):

- **Who.** `POST /admin/tenants/:organisationId/suspend` and `/restore`, permission `tenant.suspend`: platform owner and finance. Support and pack editors cannot. Each needs a reason (5 to 500 characters), writes an admin audit event (`tenant.suspend` or `tenant.restore`) and a copy in the tenant's audit log as "Admissions OS support". Suspending a suspended organisation, or restoring an active one, answers `conflict`.
- **When it takes effect.** On the tenant's next request. The staff session reads the organisation's status on every request; sessions are not ended, so staff stay signed in.
- **Staff app.** Every read (`GET`) works. Every other request answers `organisation_suspended` (HTTP 403) with "Your organisation's account is suspended. You can read and export your records. Contact Admissions OS to restore it.", except routes marked as allowed while suspended:
  - reads sent as `POST`: student, lead, fee and inbox searches; reveals of sealed or sensitive fields; document and compliance file download links; the audit log, compliance report and fee ledger exports; marking a conversation read;
  - switching to another organisation (`POST /auth/switch-organisation`);
  - deciding a student's data request (`POST /data-requests/:dataRequestId/decide`);
  - removing access: deactivating a member, disabling a student's portal account, recording a contact's opt-out, disconnecting WhatsApp.
  Sign-in, two-factor and sign-out are public routes and are not affected. Billing and the full export are not built yet; they will be marked when they are.
- **`GET /auth/session`** returns `organisationStatus` (`active` or `suspended`) so the staff app can say so.
- **Student portal.** Reads and downloads work. Profile edits, uploads, signing an agreement and messages answer `organisation_suspended`. Giving, changing and withdrawing consent, data requests, complaints and the portal language still work.
- **Jobs.** The job runner polls only active organisations, so no job of a suspended organisation runs: nothing is sent to WhatsApp, no upload is checked, no daily compliance run. A job already running when the suspension lands finishes. Queued jobs, including queued WhatsApp sends, run after a restore.
- **WhatsApp webhook.** Events for a suspended organisation are answered and dropped (`08-security-soc2.md`, W2).

## Admin roles

| Role | Can |
|---|---|
| Platform owner | Everything, including admin users and custom prices |
| Support | Tenants (read), flags, support sessions |
| Finance | Invoices, payments, plan changes |
| Pack editor | Country packs and evaluations only |

While the team is one person, the founder holds all roles. Add a second approver for custom prices as soon as there are two staff.

## Security controls

1. Separate subdomain, separate session cookie, separate login. A customer account can never become an admin account.
2. Two-factor is mandatory with a passkey or authenticator app; short idle timeout; sign-in alerts to the platform owner. Admin sign-in carries the same hardening as staff sign-in: each password or code attempt is claimed in the database before it is checked (five, then a 15-minute lock); a used code step is refused; a setup code is confirmed only from the pending session that created the secret, and each pending session creates a secret once; the cookie is named `__Host-aos_admin_session` in production and whenever the portal is served over https; changes are refused unless they come from the admin origin (`Origin: null` included); the client address for rate limits is read `TRUST_PROXY_HOPS` hops from the right.
3. Admin queries use their own database role and an audited path (`multi-tenancy.md`, rule 4). That role can read account, billing and usage tables across tenants. It cannot read student tables at all; a support session uses the tenant-scoped client with the approved organisation set.
4. Every action needs a reason and writes an admin audit event in the same transaction. Plan and suspension events are also copied to the tenant's audit log.
5. No bulk export of tenant data from this portal. No "log in as customer" button outside a support session.
6. Usage and health screens show IDs and counts, never names, document numbers or message text.
7. Admin access is reviewed quarterly and removed the day someone leaves.

### Accepted trade-offs (6 December 2026)

- **The tenant's copy can over-report.** An admin change and its copy in the tenant's audit log are written in two transactions. The copy is written first, inside the admin transaction. If the admin commit then fails, the tenant sees an event for a change that did not happen. It never under-reports. Both records carry the same `requestId`, so the two logs can be reconciled.
- **The admin sees the new owner's invite link.** Create tenant shows the owner's invite link once, because there is no email vendor yet to send it. The admin who creates the tenant could open it. This is the same gap as T9 in `11-open-questions.md` and closes with it.
- **No sign-in alerts yet.** Control 2 calls for an alert to the platform owner on every admin sign-in. It is not built: it needs the email vendor. Tracked as T10 in `11-open-questions.md`.
- **The admin portal's only tenant write is provisioning.** Admin modules never hold the tenant client. The first branch and the owner invite are written by `platform/provisioning`, which refuses an organisation that already has members.

## Data

New platform tables, none tenant-readable except where noted: `platform_staff`, `platform_audit_event`, `plan_change` (tenant can read its own), `platform_invoice`, `platform_payment`, `support_access_request` (tenant can read and approve its own), `feature_flag`. See `04-data-model.md`.

## Not in this portal

- Credits (extra file allowance or money off an invoice). The founder dropped this on 6 December 2026: the plans already cover it. Add later if a real need appears.

- Editing a student's record or documents for a customer. They do it, or we guide them on a call.
- Sending messages as a consultancy.
- Any report that combines student data across tenants.
