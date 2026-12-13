# Area 12 implementation status

**Application work is implemented in this checkout; Area 12 is not yet production-complete.** This branch was updated from `origin/main` on 13 December 2026. The remaining release gates need vendor/account access and production verification.

## Implemented in the application

- Server-side PostHog product events use an allowlist, a hashed organisation identifier, and event UUIDs. No browser analytics or session recording is installed. Route events follow committed audited changes; document events follow successful document jobs.
- Tenant and platform notifications are written to encrypted outbox rows in the same transaction as the business change. The dispatcher claims rows with leases, uses a stable Resend idempotency key, retries uncertain outcomes, and records the provider message ID. It prunes outbox payloads and webhook receipts after 30 days.
- `POST /api/webhooks/resend` verifies the Svix signature over the raw body, enforces a five-minute timestamp window, deduplicates provider event IDs, and advances delivery status without storing raw payloads or recipient addresses. The webhook signing secret is required in production whenever API email delivery is configured.
- Staff, platform-staff, tenant-owner, student-portal, compliance-reminder, admin sign-in alert, and portal-code emails use the outbox. A definite portal-code rejection clears only that matching code and restores its send slot; an uncertain result retains it because the email may have arrived.
- Admin sign-in alerts are queued with the successful two-factor sign-in transaction and include the bounded client address and user-agent context. Only active platform owners receive them.
- Invitation routes have reissue paths for pending staff, student portal, and tenant-owner invitations. Production routes return an email status and do not expose invite URLs. The invite link sent to the invited address is the email-possession check.
- The email worker uses a separate allowlisted database client for sealed platform payloads. Admin route handlers cannot read those payloads.

## Production and vendor gates still open

- Set and verify the production Resend API key and `RESEND_FROM` against a verified sending domain; set `PORTAL_CODE_DELIVERY=resend` where portal sign-in codes are enabled.
- Create the Resend webhook pointing to `/api/webhooks/resend` and set its `RESEND_WEBHOOK_SECRET`. Verify that live delivery events update outbox status.
- Complete and record the Resend and PostHog vendor privacy agreements and confirm the selected data regions and retention terms.
- Run live production-like checks for every email flow, including rejected and delayed delivery recovery. The prior 38-of-38 API run on 12 December 2026 predates this outbox implementation and is historical evidence only.
- Verify PostHog events in the project dashboard. Upload and document-processing events were not exercised in the prior live run because Cloudinary and ClamAV were placeholders.
- Verify staff invitation address handling in the deployed environment. Development's manual-link flow can expose an invite URL to its operator; production email delivery hides it from the API response.

## Historical live evidence

On 12 December 2026, a synthetic API run against live Resend and PostHog passed 38 of 38 checks. It covered admin sign-in alert, tenant owner, staff and student invitations, two portal sign-in codes, licence renewal reminder, refused send reporting, sign-in response parity, and the absence of personal data in analytics payloads and server logs. Resend acceptance did not prove inbox arrival. PostHog returned HTTP 200, but dashboard ingestion was not checked. Cloudinary and ClamAV were placeholders, so uploads and document events were not exercised. This run did not cover the durable outbox or webhook added in this branch.

Earlier checks recorded in the same run: the API unit suite passed 3,760 tests, MongoDB integration passed 536 tests in 31 files, `pnpm build` and `pnpm size` passed. These results predate the current changes and must not be presented as current validation.

## Operating the email worker

The API starts its outbox dispatcher automatically when the production Resend sender is configured. A separate worker command is not required for these emails. `JOB_WORKERS=on` is still required in a process for scheduled compliance tasks and document jobs; a compliance email is queued only when that job runs. Multiple API replicas use conditional claims and leases.

Configure the Resend webhook for `email.sent`, `email.delivered`, `email.delivery_delayed`, `email.bounced`, `email.failed`, `email.suppressed`, and `email.complained`. An event that arrives before its provider message ID has been saved returns a retryable error, so Resend can deliver it again. Later adverse events take precedence over delivered status.

For a rejected invitation, use the existing invitation action again: tenant staff through the team invitation form, platform staff through the admin invitation form, students through the portal invite action, and tenant owners through Reissue owner invitation. Each reissue rotates the token. Unknown provider outcomes retry with the original opaque delivery key. Superseded or expired portal codes are discarded before sending.

## Current local validation, 13 December 2026

- Workspace typechecks passed for all applications and packages.
- API unit suite: 3,772 tests passed in 127 files.
- Production builds passed for API, staff, admin, student portal and website. Vite reported chunk-size warnings.
- Local schema/index sync and Prisma client generation passed against localhost:27018.
- Local API health and readiness returned `ok`; the development stack is running on ports 4000, 5173, 5174 and 5175.
- MongoDB integration suite: 537 tests passed in 32 files.
- Dependency and formatting checks passed. The repository-wide check was interrupted during slow lint; changed-file lint passed separately. After lint fixes, API typecheck and 177 focused tests passed again.
