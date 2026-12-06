# Data model

Conceptual model. Table and column names are proposals to be settled in the first migration. Rules in this file are binding.

## Binding rules

1. **Every tenant-owned model has `orgId`**, required, and every index on it starts with `orgId`. The database is MongoDB, which has no row-level security, so isolation is enforced by the guarded client in `apps/api/src/platform/db` and proved by tests (see `05-architecture-and-stack.md`). Names in this document are written in snake case; in the Prisma schema they are camel case (`org_id` is `orgId`). No exceptions.
2. **Branch scoping** uses `branch_id` where a record belongs to an office.
3. **No hard deletes of regulated records.** Use `deleted_at` plus the retention job. Hard deletion happens only through the retention service, which writes an audit event.
4. **Money is stored as integer minor units with a currency code.** Never floats. Exchange rates are stored with the date and source used.
5. **Dates:** timestamps in UTC. Date-only fields that come from documents store the original string, the calendar (`BS` or `AD`) and the normalised AD date.
6. **Names:** store each name exactly as it appears on each document. The student has one canonical name (as in the passport). Variants are linked, not overwritten.
7. **Sensitive fields** (identity numbers, bank account numbers, health information) are encrypted at field level in addition to disk encryption, and are classified in the schema (see below).
8. **Every change to a regulated record writes an audit event** in the same transaction.
9. **Files are never stored in the database.** The database holds the storage key, hash, size, type and classification.
10. **IDs** are UUIDv7 or equivalent: unguessable and sortable. Never expose sequential integers.

## Data classification

Each column carries a class in the schema definition. Tooling reads it for logging, export and masking.

| Class | Examples | Handling |
|---|---|---|
| `public` | Provider names, course titles | No restriction |
| `internal` | Stage names, task titles | Tenant only |
| `personal` | Name, phone, email, address, education history | Tenant only; never in logs; masked in support views |
| `sensitive` | Passport and citizenship numbers, date of birth, bank details, income, health, visa refusals, document images | Field encryption; access logged per read; never sent to analytics or error tracking |
| `secret` | Tokens, keys, webhook secrets | Secret store only; never in the database unencrypted |

## Entities

### Tenancy and access
- **organisation**: legal name, country, licence number, plan, data region, settings.
- **branch**: office, address, licence and deposit references.
- **user**: staff identity; two-factor state.
- **membership**: user in organisation with role, branch scope and the display name that organisation uses (a name is per organisation, so one tenant cannot change what another sees).
- **role**, **permission**: fixed roles first.
- **session**, **api_key**: hashed tokens only.
- **audit_event**: append-only. Actor, action, target type and ID, before and after hashes (not values for sensitive fields), IP, user agent, request ID, time.

### People
- **lead**: source, campaign, phone, stage, owner, first response time.
- **student**: canonical identity, contact, language, stage, owner, branch, consent state.
- **student_name_variant**: name as written, script, source document.
- **related_person**: sponsor, parent, spouse, dependant, guardian, referrer; relationship; contact.
- **education_record**, **employment_record**, **test_score**, **travel_history**, **visa_history** (including refusals).
- **portal_account**: student or sponsor login; verified contact; last login.
- **consent_record**: notice version, purposes, recipients, cross-border acceptance, time, channel, withdrawal time.

### Communication
- **channel_account**: a connected WhatsApp number (IDs and encrypted token).
- **conversation**, **message**: direction, type, template used, delivery state, linked lead or student.
- **message_template**: category, language, approval state.
- **note**: internal note or advice record on a student, with author and time. Immutable once saved; corrections are new notes.

### Documents
- **document_type**: per country pack. Code, name in English and Nepali, who issues it, validity rules.
- **checklist**, **checklist_item**: generated per student from pack rules; required or conditional; status.
- **document**: belongs to a student or related person; type; status (uploaded, processing, needs review, approved, returned, expired); expiry date.
- **document_file**: storage key, SHA-256, size, MIME type, page count, malware scan result, uploader.
- **document_link**: translation of, notarised copy of, supersedes.
- **extraction**: model, prompt version, structured fields with per-field confidence and page location.
- **finding**: rule or check that raised it, severity, plain-language observation, documents and fields involved, status (open, resolved, accepted with reason, document requested), resolver.
- **file_approval**: who approved the student's file, at which stage, when.

### Catalogue and partners
- **provider**: institution; country; registration code (CRICOS); accreditation evidence; channel (direct, aggregator name).
- **partner_agreement**: document, start and end, status.
- **commission_term**: rate, base, instalment schedule, conditions, GST treatment, validity dates.
- **course**, **intake**: fees, entry requirements, dates.

### Applications and visa
- **application**: student, provider, course, intake, stage, external reference, deadlines.
- **application_event**: stage changes and provider requests.
- **offer**: type, conditions, fee, deposit, scholarship, acceptance deadline.
- **enrolment_confirmation**: CoE number, course dates.
- **gs_workspace**: question, student's answer (authored by the student), coach findings, evidence links.
- **visa_case**: destination pack and version used, stage, lodgement reference and date, outcome, refusal reason categories, visa expiry, responsible registered agent where required.
- **noc_record**: applied date, issued date, number.
- **health_and_biometrics**, **insurance_policy**.
- **funds_worksheet**: required amounts by component with pack version; evidence linked; shortfall.

### Money
- **service_agreement**: template version, generated document, signature method, signer, time, IP; or scanned wet-signed copy.
- **fee_schedule**: published fees per service.
- **invoice**, **receipt**: number series per organisation, VAT, amount, payment channel, bank reference. Channel is an enum without a cash value.
- **refund**: reason, amount, approval.
- **commission_line**: application, term used, period, expected amount, state (expected, claimable, claimed, received, short_paid, disputed, cancelled, not_payable), reason code.
- **commission_claim**: provider, intake, lines, invoice document.
- **bank_credit**: date, amount, currency, reference; matched lines.
- **sub_agent**, **split_rule**, **payout_statement**.

### Compliance
- **licence**: authority, number, issue and expiry, deposit form and amount, documents.
- **staff_qualification**: degree, training certificate, documents.
- **grievance**: complainant, channel, description, owner, steps, outcome, dates.
- **regulatory_report**: period, type, generated data snapshot, exported file, who submitted and when.
- **conflict_declaration**.

### Work
- **task**: subject, owner, due date, source (manual, rule, pack), state.
- **reminder_rule**, **notification**.

### Platform
- **country_pack_version**: pack code, version, effective dates, reviewed by, source list. Records that used a pack store its version.
- **ai_run**: feature, model, prompt version, token counts, cost, latency, tenant, outcome. No raw document content.
- **subscription**, **billing_event**: the plan each branch is on and the source of entitlements, whichever rail the customer pays through. Mirrors the billing provider for Dodo customers.
- **plan_change**: from, to, effective date, custom price and its end date, reason, changed by. Readable by the tenant.
- **platform_invoice**, **platform_payment**: our invoices to consultancies and the bank transfers recorded against them (NPR rail).
- **platform_staff**, **platform_audit_event**: our own admin users and every action they take in the admin portal.
- **support_access_request**: reason, requested by, approved by (tenant owner), start, end. No student data is readable by our staff without an open one.
- **feature_flag**: feature, tenant, state, changed by.
- **data_request**: access, correction, deletion; decision and reason.
- **outbox_event**, **webhook_receipt**: idempotent processing.

## Built: students core (Release 1, area 1, 6 December 2026)

Prisma models in `apps/api/prisma/schema.prisma`. Every field carries a `/// classification:` comment there; personal field names are in the logger's redaction list. People inside an organisation are referred to by membership ID (`...MemberId`), because a person's name belongs to the membership.

| Model | Holds | Personal or sensitive fields | Indexes (each serves a query) |
|---|---|---|---|
| `OrganisationProfile` | Legal name, licence number. One per organisation; the trading name stays on the global `Organisation` | none | `orgId` |
| `Branch` (changed) | Adds `address` and `closedAt`. Branches close; they are never deleted | none | unchanged |
| `Lead` | Enquiry: source, stage, owner, branch, contact times, next action, link to the student once converted | personal: `fullName`, `phone`, `phoneKey`, `email`, `nextAction` | unique `orgId, phoneKey` (one number is one lead); `orgId, id`; `orgId, branchId, stage, id`; `orgId, ownerMemberId, stage, id`; `orgId, stage, id`; `orgId, ownerMemberId, nextActionDueAt` |
| `Student` | Profile, stage, branch, counsellor, documentation officer, lead it came from | personal: `fullName`, `phone`, `phoneKey`, `email`. sensitive, sealed: `dateOfBirthSealed`, `passportNumberSealed` | `orgId, id`; `orgId, branchId, stage, id`; `orgId, counsellorMemberId, stage, id`; `orgId, documentationOfficerMemberId, stage, id`; `orgId, stage, id` |
| `StudentStageChange` | One move between stages, append-only, for the timeline | none | `orgId, studentId, id` |
| `Note` | Note, advice record or lead contact summary on a student or lead. Immutable | personal: `text` | `orgId, studentId, id`; `orgId, leadId, id` |
| `Task` | Title, due date, open or done, assignee, creator, optional student or lead | personal: `title` | `orgId, assigneeMemberId, state, dueAt, id`; `orgId, studentId, dueAt, id`; `orgId, leadId, dueAt, id` |

Rules as built:

- **Sensitive fields are sealed** with AES-256-GCM under a key derived from `AUTH_ENCRYPTION_KEY` by HKDF with its own label (`platform/field-encryption.ts`), bound to organisation, model and field. Records show only whether each is set. Reading one in clear is a POST that writes `student.reveal_<field>` to the audit log in the same transaction. A separate key from a key management service is still the target (binding rule 7).
- **Phone key:** digits only, at most the last ten, so `+977 98…` and `98…` match. Two numbers in different countries with the same last ten digits would collide inside one organisation; accepted as unlikely.
- **Stages** change only through `LEAD_STAGE_MACHINE` and `STUDENT_STAGE_MACHINE` in `packages/shared`, with a conditional write so two people cannot both move one record. `converted` is reached only by converting the lead. There is no `refused` student stage: a visa refusal is sensitive and belongs to the visa case.
- **Gates not yet enforced:** consent, signed agreement, file approval and CoE (`03-workflows.md`) are added to the student stage machine when the records they read exist (areas 2, 4 and 8).
- **Timeline** is read from three append-only sources: audit events whose resource is the student, stage changes, and notes on the student or its lead. Nothing is copied.
- **Search** text is sent in a POST body, never a URL, escaped before it reaches MongoDB, and each search writes `student.search` (no text stored).

## Key relationships

```
organisation ─┬─ branch ─┬─ membership ─ user
              │          └─ student ─┬─ related_person
              │                      ├─ document ─ document_file ─ extraction
              │                      │      └─ finding
              │                      ├─ application ─ offer ─ enrolment_confirmation
              │                      │      └─ commission_line ─ commission_claim ─ bank_credit
              │                      ├─ visa_case ─ funds_worksheet
              │                      ├─ service_agreement ─ invoice ─ receipt
              │                      └─ consent_record
              ├─ provider ─ partner_agreement ─ commission_term
              ├─ licence, staff_qualification, grievance, regulatory_report
              └─ audit_event
```

## State machines to implement as explicit code

`lead.stage`, `student.stage`, `document.status`, `finding.status`, `application.stage`, `visa_case.stage`, `commission_line.state`. Each has a table of allowed transitions, the role allowed to make each, and the gate conditions from `03-workflows.md`. Transitions outside the table are rejected at the service layer and logged.

## Retention

Default schedule, configurable per organisation within legal minimums. Confirm with counsel.

| Record | Keep | Then |
|---|---|---|
| Leads that never onboarded | 12 months after last contact | Delete |
| Notes on a lead that never onboarded | With the lead | Delete |
| Tasks | With the student or lead they are about; unlinked tasks 12 months after done | Delete |
| Student stage changes | With the student record | Keep with the minimal record |
| Organisation profile | While the organisation is a customer | Delete with the organisation |
| Student records and documents | While abroad, plus 2 years | Delete documents, keep a minimal record |
| Fee receipts and invoices | At least 5 years | Delete |
| Agreements, advice notes | 7 years | Delete |
| Audit events | 7 years | Archive |
| WhatsApp message content | 24 months | Delete, keep metadata |
| AI run metadata | 13 months | Delete |
