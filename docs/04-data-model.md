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
- **email_outbox** (tenant, `orgId`): encrypted recipient and message body, opaque delivery key, provider message ID, delivery state, lease, attempt count and stable failure code. A notification is inserted with its business change. The worker deletes rows 30 days after creation.

### Platform
- **country_pack_version**: pack code, version, effective dates, reviewed by, source list. Records that used a pack store its version.
- **ai_run**: feature, model, prompt version, token counts, cost, latency, tenant, outcome. No raw document content.
- **subscription**: the plan each branch is on and the source of entitlements. Billed by hand, by NPR invoice (founder, 10 December 2026).
- **plan_change**: from, to, effective date, custom price and its end date, reason, changed by. Readable by the tenant.
- **platform_invoice**, **platform_payment**, **platform_credit_note**, **platform_invoice_series**: our invoices to consultancies, the bank transfers recorded against them, credit notes, and their number series, in NPR. Built in area 11 (below).
- **platform_staff**, **platform_audit_event**: our own admin users and every action they take in the admin portal.
- **platform_email_outbox**: the platform-only notification queue. Message content is field-encrypted, and the admin route client cannot read it. The worker deletes rows 30 days after creation.
- **resend_webhook_receipt**: Resend event ID, email ID and allowlisted event type for deduplication; no raw event body or recipient address. Receipts are deleted after 30 days.
- **support_access_request**: reason, requested by, approved by (tenant owner), start, end. No student data is readable by our staff without an open one. Built in area 11 as the tenant model `SupportAccessRequest` (below).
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
- **Gates:** signed agreement and file approval are enforced since area 2 (below); CoE since area 4; current consent since area 8.
- **Timeline** is read from three append-only sources: audit events whose resource is the student, stage changes, and notes on the student or its lead. Nothing is copied.
- **Search** text is sent in a POST body, never a URL, escaped before it reaches MongoDB, and each search writes `student.search` (no text stored).

## Built: documents, agreements and templates (Release 1, area 2, 6 December 2026)

The `document_file` and `document` entities above are one model here, `Document`: one row per uploaded file, each a version of a checklist item or the signed copy of an agreement. `extraction` is built in area 3 (below).

| Model | Holds | Personal or sensitive fields | Indexes (each serves a query) |
|---|---|---|---|
| `DocumentChecklist` | One per student: corridor, generation number, pack versions used, required and undetermined rules, who generated it | sensitive, sealed: `factsSealed` (funding route, refusal history and other facts). Names of the facts are kept in clear | unique `orgId, studentId` |
| `ChecklistItem` | One per document type per student: status, reason, reviewer, current document, version count, whether the current generation still asks for it | personal: `statusReason` (the return reason the student sees) | unique `orgId, studentId, documentType`; `orgId, studentId, status` |
| `Document` | One uploaded file: purpose, status (pending_check, rejected, current, superseded), storage key, kind, size, format, pages, SHA-256, uploader (member or student), decision and its reason | sensitive: the file itself (in storage). personal: `decisionReason` | `orgId, checklistItemId, id`; `orgId, studentId, id`; `orgId, serviceAgreementId, id` |
| `DocumentFinding` | Room for neutral findings from document checks (area 3): check code, severity, fields, status. No writer yet | sensitive, sealed: `valuesSealed`. personal: `resolutionNote` | `orgId, studentId, status` |
| `FileApproval` | Who approved the whole file, against which checklist generation; revocation with cause, person and reason | personal: `revokeReason` | `orgId, studentId, id` |
| `Template` | Agreement, receipt, letter or message template: kind, name, language, current version, default key, archived | none | `orgId, id`; `orgId, kind, id` |
| `TemplateVersion` | The text of one version and the placeholders it uses. Never changed | none (placeholders, not values) | unique `orgId, templateId, version` |
| `ServiceAgreement` | Generated from one template version: rendered text and its SHA-256, status (draft, sent, signed, void), handover channel, signed copy | personal: `renderedText` | `orgId, studentId, id`; `orgId, studentId, status` |
| `Student` (changed) | Adds `fileReviewState` and `fileReviewStateAt`, so the review queue is an indexed list | none | `orgId, fileReviewState, fileReviewStateAt, id`; the same after `branchId` and after `documentationOfficerMemberId` |

Rules as built:

- **Uploads** go straight from the browser to storage with a ticket for `org/{orgId}/quarantine/{documentId}`. Completing queues a `document.check` job, which runs `checkUpload` (area 2b, below); only a clean file is released to `documents` and becomes the item's current version. A rejected or unreadable file stays out. A new upload supersedes the current version; nothing is overwritten.
- **Downloads** are a POST that writes `document.download` and returns a link that lives 120 seconds, only for a current or superseded document the tenant client returned.
- **Item statuses** move only through `CHECKLIST_ITEM_TRANSITIONS`; agreements through `AGREEMENT_TRANSITIONS` (`packages/shared`). Writes are conditional, so two people cannot both change one record.
- **File approval** needs every current item approved or not applicable, no undetermined rule and no open finding. A new upload, a returned document or a checklist whose requirements changed revokes it, with an audit event.
- **Gates:** onboarding to documents needs a signed agreement; documents to applications needs the signed agreement and an active file approval (`gatesForMove`).
- **Source pack:** Release 1 uses `np` as the source pack for every organisation. Reading the organisation's country needs `countryCode` made readable through the directory client, a reviewed change in `platform/db`.
- **Wording:** template text, generated agreements and return reasons pass the wording filter; promised outcomes, predictions and verdicts are refused without echoing the text.

## Built: AI readings and findings (Release 1, area 3, 6 December 2026)

| Model | Holds | Personal or sensitive fields | Indexes (each serves a query) |
|---|---|---|---|
| `DocumentExtraction` | One reading of one released file by a model: document type, `aiRunId`, model, prompt version, whether the file was the expected type, quality notes, whether it holds text addressed to software, and per field its status, confidence, calendar, page, region and whether a person must check it. `current` marks the latest reading of its file | sensitive, sealed: `valuesSealed` (each value exactly as written, its script and date parts) | `orgId, documentId, id` (latest reading of a file); `orgId, studentId, current` (the file view and the consistency run) |
| `DocumentFinding` (changed) | Adds `extractionIds`, `source` (`rule` or `model`: who compared the values) and `dedupeKey` (check, fields and document IDs, never values); `status` gains `outdated` | unchanged: `valuesSealed` sensitive, `resolutionNote` personal | adds `orgId, studentId, id` (the findings list) |
| `AiRun` (changed) | `outcome` gains `consent_missing` | none | unchanged |

Rules as built:

- **Readings never change.** A new reading of the same file is a new row; the earlier one stops being `current`. A reading names the `AiRun` that made it; the run holds no content.
- **Values as written.** Names are stored as each document writes them. A date keeps its calendar and parts; an AD date is normalised to `YYYY-MM-DD` only when the day exists; a BS date has no AD date until a sourced BS calendar table exists.
- **Masked by default.** Views show which fields were read, how surely and where. Values are read with a POST that writes `extraction.reveal` or `finding.reveal` in the same transaction.
- **Findings** move from `open` to `resolved`, `accepted` or `document_requested` by a named person with a reason (`finding.decide`), with a conditional write; a decision is final. The consistency run marks an open finding `outdated` when a document it names was replaced, or when code no longer raises it. It never raises a finding again that is open or decided.
- **Retention:** readings and findings go with the student's documents (row below).

## Built: background jobs (Release 1, area 2b, 6 December 2026)

| Model | Holds | Personal or sensitive fields | Indexes (each serves a query) |
|---|---|---|---|
| `Job` | One unit of work queued for the job runner: `kind` (`document.check`, `document.extract`, `document.compare`), `payload` (record IDs only, checked against the kind's schema on every run), `resourceType` and `resourceId` (the record it is about), `status` (`queued`, `running`, `succeeded`, `failed`), `attempts` and `maxAttempts`, `runAfter`, `leaseOwner` and `leaseExpiresAt`, `lastErrorCode` (a plain code, never a message), who queued it (`enqueuedByUserId`), the request that queued it, and when it finished | none. The payload holds IDs; error codes hold no values | `orgId, status, runAfter` (due jobs); `orgId, status, leaseExpiresAt` (abandoned leases); `orgId, resourceType, resourceId, id` (the latest job on a record, for the status the screen polls) |
| `Document` (changed) | Adds `uploadReceivedAt`: when the person said the upload finished and the check was queued | none | unchanged |
| `AuditEvent` (changed) | `actorKind` gains `system`. Adds `onBehalfOfUserId`: for a system event, the person whose action queued the work. `actorUserId` holds a fixed system ID for system events | none | unchanged |

Rules as built:

- **A job is queued in the transaction of the change that needs it**, so a rolled-back request leaves no job and a committed one always has its job.
- **Claiming is a compare-and-set in a transaction.** Prisma's conditional `updateMany` on MongoDB reads the IDs and then writes them; on its own it is not atomic. A lost write conflict means another worker took the job.
- **A job's writes and its end commit together.** Every write a handler makes under a job checks, in the same transaction, that this worker still holds the lease. A worker whose lease ran out has its writes rolled back.
- **Status changes** are queued, running, then succeeded, retried (back to queued with a later `runAfter`) or failed. There is no route that changes a job.

## Built: providers and applications (Release 1, area 4, 6 December 2026)

`partner_agreement` is two dates on `Provider` for now (no document, no status of its own). `application_event` is `ApplicationStageChange`: stage moves only; provider requests and deadlines are not built. `offer` and `enrolment_confirmation` are not built: the `coe_issued` stage is what the CoE gate reads.

| Model | Holds | Personal or sensitive fields | Indexes (each serves a query) |
|---|---|---|---|
| `Provider` | Name, destination (`AU`), channel (direct or aggregator, with the aggregator's name), portal address, allocation note, agreement dates, optional staff-entered English minimum text with its source URL and checked date, archived time, and a copy of the current registration check (`registrationCheckId`, status, code, `checkedOn`) | personal: `allocationNote` (free text; can name the provider's staff). English requirements are internal reference data | `orgId, id` (list and loads by ID) |
| `ProviderRegistrationCheck` | What a person read on the official register: status (`registered`, `not_registered`), the code as written, the page read (`sourceUrl`), the day read (`checkedOn`), a note, who recorded it. Append-only | personal: `note` | `orgId, providerId, id` (a provider's check history) |
| `Application` | Student, provider, destination, course name and code, intake, stage, when the stage changed, the provider's reference, who created it, and a copy of the student's `branchId`, `counsellorMemberId` and `documentationOfficerMemberId` | personal: `externalReference` (the provider's ID for this student's application) | `orgId, stage, id` (owner's board); `orgId, branchId, stage, id`; `orgId, counsellorMemberId, stage, id`; `orgId, documentationOfficerMemberId, stage, id` (board by role scope); `orgId, providerId, stage, id` (board by provider); `orgId, studentId, id` (a student's applications, the CoE gate, keeping the scope copy in step) |
| `ApplicationStageChange` | One move between stages, append-only; `fromStage` unset for the creation | none | `orgId, applicationId, id` |

Rules as built:

- **No provider fact in code.** Registration is what a person recorded from the register, with the page and the day. The packs hold no provider register; the R2 register import (`13-tools-hub.md`) is the way to fill it from data. The check with the latest `checkedOn` is current; an older one recorded later is kept as history only (a conditional write, so two checks at once cannot leave an older one current).
- **Provider gate** (`providerGates` in `packages/shared`): not archived; a current check that found the provider registered and is no older than `REGISTRATION_CHECK_MAX_AGE_DAYS` (30, a product default); an agreement in force today (started, not ended). Checked when an application is created and again when it is recorded as submitted. A refusal lists every closed gate under `provider_gate`.
- **Creating an application** also needs the student at the `applications` or `enrolment` stage, a signed agreement and a file approval that still counts (`assertGatesPassed`, the student gates).
- **Stages** come from the `au` pack's application track; the codes are `APPLICATION_STAGES` and moves go through `APPLICATION_STAGE_MACHINE` with a conditional write. A test fails if the pack and the code disagree. Stage names shown to people are read from the pack.
- **Board scope** reads the copy of the student's scope on each application. `students` (assign, branch move) and `members` (bulk reassign) update the copy in the same transaction. A single application is always checked against the student itself.
- **CoE gate:** a student moves from `enrolment` to `visa` only with an application at `coe_issued`.
- **Application pack:** the consultancy's own records for one application: student contact fields, course, intake, provider's registration code and reference, approved documents with file names built from position and document type (no personal data), and checklist items still outstanding. Date of birth and passport number are never in the pack: the web reads each through the audited student reveal route. No portal login, no stored portal password, no submission.
- **Retention:** below.

## Built: NOC, visa cases and funds worksheets (Release 1, area 5, 7 December 2026)

`noc_record` is six fields on `Application` (one NOC per application, replaced on each save). `visa_case` is `VisaCase` with `VisaStageChange` for its history. `health_and_biometrics` and `insurance_policy` are fields on `VisaCase`. `enrolment_confirmation` is the CoE number and course dates on `VisaCase`. `funds_worksheet` is `FundsWorksheet`. A responsible registered migration agent is not recorded: every organisation is read as `np` in Release 1.

| Model | Holds | Personal or sensitive fields | Indexes (each serves a query) |
|---|---|---|---|
| `Application` (added) | NOC status (`applied`, `issued`), applied and issued dates, number, who recorded it and when | personal: `nocAppliedOn`, `nocIssuedOn`, `nocNumber` | none added |
| `VisaCase` | Application, student, destination, pack code and version at opening, stage, scope copy (`branchId`, `counsellorMemberId`, `documentationOfficerMemberId`), CoE number and course dates, OSHC insurer and policy dates, health examination (sealed), biometrics date, lodgement date and reference, request-for-information deadline and its task, grant date, visa expiry and conditions, refusal (sealed), `studentSlot` | personal: `coeNumber`, `oshcStartsOn`, `oshcEndsOn`, `biometricsOn`, `lodgedOn`, `lodgementReference`, `grantedOn`, `visaExpiresOn`, `grantConditions`. sensitive (sealed, audited reveal): `healthExaminationSealed` (date and reference), `refusalSealed` (decision date and categories) | `orgId, applicationId` unique (one case per application); `orgId, studentSlot` unique (one open case per student); `orgId, stage, id`; `orgId, branchId, stage, id`; `orgId, counsellorMemberId, stage, id`; `orgId, documentationOfficerMemberId, stage, id` (board by role scope); `orgId, studentId, id` (keeping the scope copy in step) |
| `VisaStageChange` | One move between visa stages, append-only; `fromStage` unset for the opening | none | `orgId, visaCaseId, id` |
| `FundsWorksheet` | One per visa case, replaced on save: pack code and version, the pack figures used with sources (`FundsFigureUsed`), the evidence document IDs, the sealed amounts, `fundsStatus` (`covered`, `shortfall`, `rate_missing`), who saved it and when | sensitive (sealed, audited read): `amountsSealed` (partner and child counts, tuition, travel, evidence lines, the NPR per AUD rate and its date, the result). personal: `fundsStatus` | `orgId, visaCaseId` unique |

Rules as built:

- **NOC gate** (`np.noc-before-payment`): an application moves to `accepted_deposit_paid` only with an issued NOC; the write is conditional on `nocStatus: issued`. The refusal names `noc_gate: noc_not_issued` and `rule: np.noc-before-payment`. At `accepted_deposit_paid` or `coe_issued` the NOC cannot go back to `applied` (conditional write too); it can still be corrected. Dates cannot be in the future.
- **NOC documents** are the student's checklist requirements with a reason from a rule whose ID starts `np-noc-` (the pack loader already requires a pack's rule IDs to start with its code, so no pack field was added and no pack version changed), with each item's status, plus NOC rules still undetermined. Shown in the application detail.
- **Opening a case:** from an application at `coe_issued`, by anyone with `visa.update`. Refused while the application or the student has a case in `studentSlot`. On granted, refused or withdrawn the slot becomes the case's own ID, so a new case can open. Scope is copied from the student; `students` and `members` keep the copy in step, as for applications.
- **Stages** come from the `au` pack's visa track; the codes are `VISA_STAGES` and moves go through `VISA_STAGE_MACHINE` with a conditional write. A test fails if the pack and the code disagree. Preparation stages (`evidence_gathering`, `oshc_arranged`, `health_examination`, `biometrics`) move freely. `ready_to_lodge` is the sign-off: only owner, branch manager or documentation officer (`visa.sign_off`), and every lodge gate open: an active file approval; OSHC, health examination and biometrics recorded; a saved worksheet with a total and no shortfall, whose evidence documents are still current and approved and whose pack version is the current one. A refusal lists each closed gate under `visa_gate`. Then `lodged` (lodgement date and reference required the first time), `further_information_requested` (deadline required; creates a task for the documentation officer, else the counsellor, else the person recording it), `granted`, `refused`; `withdrawn` from any open stage. Granted, refused and withdrawn are final. The student's own stage is never changed.
- **After sign-off** the OSHC, health examination and biometrics records can be corrected but not cleared; the worksheet can change only in preparation or while further information is requested.
- **Funds worksheet:** `calculateFunds` in `packages/shared`. Required: `au.living.student`, plus `au.living.partner` and `au.living.child` times the counts (shown with `au.family.include`), plus tuition for the first 12 months and travel entered by staff, all in AUD minor units. Evidence: lines against approved documents of the student (loaded through the tenant client), in NPR or AUD. NPR lines are summed, then converted once with the person's integer rate (paisa per AUD) and rounded down, so the worksheet never shows more than the documents hold. With NPR evidence and no rate there is no total (`rate_missing`). A pack figure not in AUD is refused, never added.
- **Refusal categories:** `VISA_REFUSAL_CATEGORIES` (genuine student, financial capacity, English, documents, health, character, other), sealed with the decision date; only for the owner's aggregate view later.

Routes (each through `tenantRoute`; record scope is the student's):

| Method and path | Action | Audit event |
|---|---|---|
| `PUT /applications/:applicationId/noc` | `noc.manage` | `application.noc_record` |
| `GET /visa-cases` (board page, `stage` filter) | `visa.read` | none |
| `GET /visa-cases/stages` | `visa.read` | none |
| `GET /visa-cases/:visaCaseId` | `visa.read` | none |
| `GET /visa-cases/:visaCaseId/history` | `visa.read` | none |
| `POST /applications/:applicationId/visa-case` | `visa.update` | `visa_case.open` |
| `PATCH /visa-cases/:visaCaseId` | `visa.update` | `visa_case.update` |
| `POST /visa-cases/:visaCaseId/stage` | `visa.stage_change` (+ `visa.sign_off` for ready to lodge) | `visa_case.stage_change` |
| `POST /visa-cases/:visaCaseId/reveal/health-examination` | `visa.reveal_sensitive` | `visa_case.reveal_health_examination` |
| `POST /visa-cases/:visaCaseId/reveal/refusal` | `visa.reveal_sensitive` | `visa_case.reveal_refusal` |
| `POST /visa-cases/:visaCaseId/funds-worksheet/read` | `funds_worksheet.read` | `funds_worksheet.read` |
| `PUT /visa-cases/:visaCaseId/funds-worksheet` | `funds_worksheet.write` | `funds_worksheet.save` |

`GET /applications/:applicationId` now also returns `noc`, `nocDocuments` and `visaCaseId`.

## Built: fees (Release 1, area 6, 7 December 2026)

`fee_schedule` is `FeeScheduleItem`. `invoice` is `Invoice` with its lines embedded (`InvoiceLineRecord`); `receipt` is `Receipt`; `refund` is `Refund`. The number series is `NumberSeries`. `FeeAccount` is a per-student counter that serialises changes to one student's money. The remittance to the institution (workflow step 7) is `Remittance` on an application. Money is integer paisa in NPR (remittances: minor units of the ISO currency entered). Pure money functions are in `packages/shared/src/fees.ts`.

| Model | Holds | Personal or sensitive fields | Indexes (each serves a query) |
|---|---|---|---|
| `OrganisationProfile` (changed) | Adds `vatNumber` (PAN), set on the owner's settings route. VAT is charged only when it is set | none | unchanged |
| `FeeScheduleItem` | Name, description, amount, currency, whether VAT applies, refund share on a visa refusal (basis points, the consultancy's own term), who created it, archived time. Never deleted | none (the schedule is published) | `orgId, id` (the schedule, oldest first) |
| `Invoice` | Number, student, scope copy (`branchId`, `counsellorMemberId`), lines (schedule item, name, amount, VAT, refund share, override reason), subtotal, VAT, total, received (live receipts), payment status (`unpaid`, `part_paid`, `paid`, `void`), the VAT number, rate and pack version used, who issued it and when, void time, reason and person | personal: `lines` (amounts and override reasons), `subtotalMinor`, `vatMinor`, `totalMinor`, `receivedMinor`, `paymentStatus`, `voidReason` | unique `orgId, number`; `orgId, id`; `orgId, paymentStatus, id`; `orgId, branchId, id`; `orgId, branchId, paymentStatus, id`; `orgId, counsellorMemberId, id`; `orgId, counsellorMemberId, paymentStatus, id` (`/fees` lists by scope and status); `orgId, studentId, id` (Fees tab, refund owed, scope copy) |
| `Receipt` | Number, invoice and its number, student, scope copy, amount, channel (no cash value), paid date, bank or transaction reference, state (`live`, `void`), who recorded it, void time, reason and person | personal: `amountMinor`, `paidOn`, `bankReference`, `voidReason` | unique `orgId, number`; `orgId, id`; `orgId, state, id`; the same two after `branchId` and after `counsellorMemberId`; `orgId, invoiceId, id`; `orgId, studentId, id` |
| `Refund` | Student, scope copy, optional invoice and its number, amount, reason category, note, status (`requested`, `approved`, `declined`, `paid`), who requested and when, who decided, when and why, and the payment (date, channel, reference, who recorded it) | personal: `amountMinor`, `reasonCategory` (`visa_refused` is the fact of a refusal), `note`, `decisionNote`, `paidOn`, `reference` | `orgId, id`; `orgId, status, id`; the same two after `branchId` and after `counsellorMemberId`; `orgId, studentId, id`; `orgId, invoiceId, id` |
| `NumberSeries` | Next sequence per organisation for `invoice` and `receipt` | none | unique `orgId, kind` |
| `FeeAccount` | A counter per student with fee records; no amounts | none | unique `orgId, studentId` |
| `Remittance` | Application, student, sending bank, paid date, amount, currency, reference, who recorded it | personal: `paidOn`, `amountMinor`, `reference` | `orgId, applicationId, id` |
| `VisaCase` (changed) | Indexes only | unchanged | adds `orgId, stage, studentId`; `orgId, branchId, stage, studentId`; `orgId, counsellorMemberId, stage, studentId` (the "owed after refusal" list, by student) |

Rules as built:

- **Scope.** `fee.read`: owner all; branch manager and finance the students of their branches; counsellor the students they counsel. Lists read the scope copy on each record, which the students module (branch move, assignment) and the members module (bulk reassign) keep in step in the same transaction. A single record is checked against the student itself. Finance reads a student's ID and name only; `student.read`, documents and visa routes stay closed to finance.
- **Schedule.** Owner and finance manage it. Archived, never deleted. A change does not touch issued invoices, which hold their own copy. The publication route returns plain text of the active items with amounts in lakh grouping (`Rs 25,00,000.00`), "plus VAT" only when the organisation has a VAT number, and the refund share; nothing is published by us.
- **Invoices.** Lines come from active schedule items loaded through the tenant client. A different amount needs `fee.override` (owner, branch manager) and a reason, stored on the line; the issue writes `invoice.fee_override` besides `invoice.issue`. VAT: only with the organisation's VAT number and on lines whose item charges VAT, at the `np` pack's `np.vat.standard_rate` (a `rate` figure in basis points), rounded half up per line (`lineVatMinor`). `resolveVatTerms` is the one resolution, used by issuing and by `GET /fees/vat-terms`, so the dialog's preview and the invoice cannot differ. Missing figure, or a null value because sources disagree: refused with `conflict` and issues `vat: vat_rate_unavailable`, `pack_figure: np.vat.standard_rate`. The VAT number, rate and pack version are stored on the invoice. Void: owner or finance, with a reason, refused while `receivedMinor` is above zero (`invoice_has_receipts`).
- **Receipts.** Against a live invoice only (`invoice_void`), at most what is outstanding (`exceeds_outstanding`), dated today or earlier, with a channel and a reference. The invoice's received amount and status change in the same transaction. Void: owner or finance, with a reason; refused when refunds not declined would exceed what the student, or that invoice, then has received (`refunds_exceed_received`).
- **Refunds.** `REFUND_STATUS_MACHINE`: requested to approved or declined (owner, who may decide their own request; a decline needs a note); approved to paid (owner or finance). A request is at most live receipts less refunds requested, approved or paid, for the student and, when named, for the invoice (`exceeds_refundable`).
- **Refund owed after a refusal** (`refusalRefundOwedMinor`), for a student with a visa case at `refused`: for each live invoice, floor(received × Σ(line total including VAT × line refund share in basis points) ÷ invoice total ÷ 10,000), summed, less refunds paid for any reason, never below zero. Shown on the Fees tab and in `GET /fees/owed-after-refusal`.
- **Numbers.** `INV-000001` and `RCT-000001`, one continuous series per organisation per kind, taken by incrementing `NumberSeries` inside the route's transaction. A rolled-back issue gives its number back, so there are no gaps; a void keeps its number. The unique index on `orgId, number` is the backstop.
- **Concurrent changes.** Every change to a student's money first increments that student's `FeeAccount` in the route's transaction; on MongoDB a second transaction writing the same row gets a write conflict (`P2034`), so the cap checks always read settled records. A lost conflict, or a unique-index race on a new series or account (`P2002`), is answered as `409 conflict` with issue `retry: concurrent_change`, never a 500; nothing was written and the client may send the request again. `fees.int.test.ts` races 8 invoices and 3 receipts against the real database.
- **Remittance.** On an application, by student staff (their student scope) or finance (their branches). Refused unless the application's NOC is issued, with the NOC gate's refusal (`noc_gate: noc_not_issued`, `rule: np.noc-before-payment`).

Routes (each through `tenantRoute`):

| Method and path | Action | Audit event |
|---|---|---|
| `GET /fee-schedule` (`status` active or archived) | `fee.read` | none |
| `GET /fee-schedule/publication` | `fee.read` | none |
| `POST /fee-schedule` | `fee_schedule.manage` | `fee_schedule.create` |
| `PATCH /fee-schedule/:scheduleItemId` | `fee_schedule.manage` | `fee_schedule.update` |
| `POST /fee-schedule/:scheduleItemId/archive` | `fee_schedule.manage` | `fee_schedule.archive` |
| `POST /fees/students/search` | `fee.read` | `fee.student_search` (no text stored) |
| `GET /students/:studentId/fees` | `fee.read` | none |
| `GET /fees/owed-after-refusal` | `fee.read` | none |
| `GET /fees/vat-terms` (VAT number, pack rate, pack code and version, `unavailableReason`: `no_vat_number`, `rate_unavailable` or null; same resolution as issuing; also used by the quote builder) | `fee.read` | none |
| `GET /invoices` (`status` filter) | `fee.read` | none |
| `GET /invoices/:invoiceId` | `fee.read` | none |
| `POST /invoices` | `invoice.issue` (+ `fee.override` for a changed amount) | `invoice.issue`, `invoice.fee_override` |
| `POST /invoices/:invoiceId/void` | `invoice.void` | `invoice.void` |
| `GET /receipts` (`state` filter) | `fee.read` | none |
| `GET /receipts/:receiptId` | `fee.read` | none |
| `POST /invoices/:invoiceId/receipts` | `receipt.record` | `receipt.record` |
| `POST /receipts/:receiptId/void` | `receipt.void` | `receipt.void` |
| `GET /refunds` (`status` filter) | `fee.read` | none |
| `POST /students/:studentId/refunds` | `refund.request` | `refund.request` |
| `POST /refunds/:refundId/decision` | `refund.decide` | `refund.decide` |
| `POST /refunds/:refundId/payment` | `refund.record_payment` | `refund.record_payment` |
| `GET /applications/:applicationId/remittances` | `remittance.read` | none |
| `POST /applications/:applicationId/remittances` | `remittance.record` | `remittance.record` |

`GET /organisation` now returns `vatNumber`; `PUT /organisation` accepts it (optional: absent leaves it, `null` clears it).

## Built: compliance hub (Release 1, area 7, 7 December 2026)

`licence` is `BranchLicence` plus `BranchDeposit` (the security deposit per office). `staff_qualification` is `StaffQualification`. `grievance` is `Grievance` with append-only `GrievanceStep`. `regulatory_report` is `ComplianceReport`. `LicenceReminder` records each renewal task created, and `JobSchedule` serialises the queuing of recurring jobs (`platform/jobs`). Compliance files are `Document` rows with a compliance purpose. `conflict_declaration` is not built. Pure rules (expiry status, reminder thresholds, the grievance machine) are in `packages/shared/src/compliance.ts`.

| Model | Holds | Personal or sensitive fields | Indexes (each serves a query) |
|---|---|---|---|
| `BranchLicence` | Office, number and issuing body as written, issue and expiry dates (`YYYY-MM-DD`), `currentSlot` (the branch ID while current, its own ID once replaced), replaced time and successor, who recorded it | none | unique `orgId, currentSlot` (one current licence per office); `orgId, branchId, id` (history) |
| `BranchDeposit` | Office, form (`cash_deposit` or `bank_guarantee`), bank, reference, amount (paisa) and currency, deposit date, optional expiry, `currentSlot`, replaced time and successor, who recorded it | none (the consultancy's own money, not a student's) | unique `orgId, currentSlot`; `orgId, branchId, id` |
| `StaffQualification` | Colleague, kind (`degree` or `training`), name, institution and year or provider and completion date, who recorded and changed it, removed time and person (soft) | personal: `name`, `institution`, `provider`, `year`, `completedOn` | `orgId, memberId, id` |
| `Grievance` | Office that received it, received date, channel, the complainant (a student ID, or a name and a contact), summary, assignee, status (`open`, `in_progress`, `resolved`, `closed`), resolution, resolved date and person, who recorded it | personal: `complainantName`, `complainantContact`, `summary`, `resolution`, `studentId` | `orgId, id`; `orgId, status, id`; `orgId, branchId, id`; `orgId, branchId, status, id`; `orgId, assignedMemberId, id`; `orgId, assignedMemberId, status, id` |
| `GrievanceStep` | Grievance, kind (`note`, `status_change`, `assignment`, `resolution`), text, from and to status, assignee, who. Never changed or deleted | personal: `text` | `orgId, grievanceId, id` |
| `ComplianceReport` | Kind (`quarterly`, `annual`), period start and end (AD), frozen `snapshot` (students sent abroad with name, destination, institution, level, course and grant date; remittances; totals per currency; income typed by the owner), counts, who created it, submitted date, reference and person | personal: `snapshot` (student names), `submissionReference` | `orgId, id` |
| `LicenceReminder` | Licence, threshold (`days_90`, `days_60`, `days_30`, `on_expiry`), the expiry date it was for, the task created | none | unique `orgId, licenceId, threshold, expiresOn` (a rerun creates nothing twice) |
| `JobSchedule` | Kind of recurring job and a version counter | none | unique `orgId, kind` |
| `Document` (changed) | `studentId` is now optional; purposes `licence`, `deposit`, `premises`, `staff_qualification`; links `complianceBranchId`, `branchLicenceId`, `branchDepositId`, `staffQualificationId` | unchanged | adds `orgId, branchLicenceId, id`; `orgId, branchDepositId, id`; `orgId, staffQualificationId, id`; `orgId, complianceBranchId, purpose, id` |
| `AuditEvent` (changed) | Indexes only | unchanged | adds `orgId, actorUserId, id`; `orgId, action, id`; `orgId, resourceType, id` (audit viewer filters) |
| `VisaCase`, `Invoice`, `Receipt`, `Refund`, `Remittance` (changed) | Indexes only | unchanged | `VisaCase`: `orgId, stage, grantedOn`; `Invoice`: `orgId, issuedAt, id`, `orgId, paymentStatus, issuedAt`; `Receipt`, `Refund`, `Remittance`: `orgId, paidOn, id` (reports, ledger, board) |

Rules as built:

- **Scope.** The owner sees every office. A branch manager sees the licences, deposits, premises files and board rows of their offices, the staff register of colleagues who share an office, and the grievances of their offices. Anything outside is `not_found`.
- **Licences and deposits.** Recording one for an office that has one is a renewal: the old record is freed from the slot with a conditional write, the new one takes it, and the old one points at its successor. A replaced record is history and refuses changes (`conflict`). Issue and deposit dates may not be in the future; expiry must be after the start. Status per record from `complianceDateStatus`: `missing`, `valid`, `expiring` (0 to 90 days left), `expired`. The pack's deposit figure `np.deposit.amount` is shown beside the record with its source, confidence and the pack's review date; it is never used as a rule.
- **Compliance files.** Same pipeline as student files: a signed ticket into `org/{orgId}/quarantine/`, `checkUpload` in the background job `compliance.document_check`, release to `documents`, links of 120 seconds. The release and its record are one write. `studentId` is never set, and every student document query filters on the student and on the `checklist` or `agreement` purpose, so a compliance file is never in a checklist, the review queue, an AI reading, the application pack or a student count. Access follows the record: licence, deposit and premises files need `compliance.read` to read and `licence.manage` to upload; qualification files `staff_register.read` and `staff_register.manage`. A refused permission is `forbidden`; a record outside scope `not_found`.
- **Grievances.** `GRIEVANCE_STATUS_MACHINE`: open to in progress, resolved or closed; in progress to resolved or closed; resolved to in progress or closed; closed is final. Managers move them. `resolved` needs a resolution and a date not in the future and not before receipt. The person assigned reads the grievance and adds notes (`grievance.work_assigned`); other staff see only grievances assigned to them. A student complainant is returned by ID only.
- **Reports.** A preview and a saved snapshot read visas granted in the period (`VisaCase.grantedOn`), the application's provider and course and the student's level sought, and remittances paid in the period, with totals per currency. Income from foreign institutions is typed by the owner. A section over 5,000 rows is refused (`report_too_large`). Submission is recorded once, with a date and a reference. The layout follows the pack's draft template; the ministry's form has not been obtained.
- **CSV.** Report, fee ledger and audit log exports are returned as JSON (`fileName`, `csv`, `rowCount`, `truncated`), audited in the same transaction. A cell starting with `=`, `+`, `-`, `@`, tab or carriage return is prefixed with `'`. The ledger and the audit log stop at 10,000 rows and say so.
- **Daily run.** `compliance.daily`, one per organisation, queued by the job runner for every active organisation that has none pending (new organisations included) and by each run for the next day at 00:15 UTC. It creates an owner task for the tightest threshold a current licence has reached (90, 60, 30 days before expiry, on expiry), at most once per licence, threshold and expiry date. The task goes to the longest-standing active owner, created by the system actor, with its audit event `licence.renewal_reminder`.

Routes (each through `tenantRoute`):

| Method and path | Action | Audit event |
|---|---|---|
| `GET /compliance/board` | `compliance.read` | none |
| `GET /compliance/branches` | `compliance.read` | none |
| `GET /compliance/deposit-requirement` | `compliance.read` | none |
| `GET /compliance/branches/:branchId/licences` | `compliance.read` | none |
| `POST /compliance/branches/:branchId/licences` | `licence.manage` | `licence.record` |
| `PATCH /compliance/licences/:licenceId` | `licence.manage` | `licence.update` |
| `GET /compliance/branches/:branchId/deposits` | `compliance.read` | none |
| `POST /compliance/branches/:branchId/deposits` | `licence.manage` | `deposit.record` |
| `PATCH /compliance/deposits/:depositId` | `licence.manage` | `deposit.update` |
| `GET /compliance/staff` | `staff_register.read` | none |
| `POST /compliance/staff/:memberId/qualifications` | `staff_register.manage` | `staff_qualification.add` |
| `PUT /compliance/qualifications/:qualificationId` | `staff_register.manage` | `staff_qualification.update` |
| `DELETE /compliance/qualifications/:qualificationId` | `staff_register.manage` | `staff_qualification.remove` |
| `POST /grievances` | `grievance.create` | `grievance.create` |
| `GET /grievances` (`status` filter) | `grievance.work_assigned` (service scope) | none |
| `GET /grievances/:grievanceId` | `grievance.work_assigned` (service scope) | none |
| `GET /grievances/:grievanceId/steps` | `grievance.work_assigned` (service scope) | none |
| `POST /grievances/:grievanceId/steps` | `grievance.work_assigned` (service scope) | `grievance.add_note` |
| `POST /grievances/:grievanceId/assign` | `grievance.manage` | `grievance.assign` |
| `POST /grievances/:grievanceId/status` | `grievance.manage` | `grievance.change_status` |
| `POST /grievances/:grievanceId/resolve` | `grievance.manage` | `grievance.resolve` |
| `GET /compliance/documents` (`purpose`, `subjectId`) | `compliance.read` (+ the record's permission) | none |
| `POST /compliance/documents/upload-ticket` | `compliance.read` (+ the record's manage permission) | `compliance_document.upload_start` |
| `POST /compliance/documents/:documentId/complete` | as above | `compliance_document.upload_complete` |
| `GET /compliance/documents/:documentId/check` | `compliance.read` (+ the record's permission) | none |
| `POST /compliance/documents/:documentId/download-link` | `compliance.read` (+ the record's permission) | `compliance_document.download` |
| `GET /compliance/reports/preview` | `compliance_report.manage` | none |
| `POST /compliance/reports` | `compliance_report.manage` | `compliance_report.create` |
| `GET /compliance/reports` | `compliance_report.manage` | none |
| `GET /compliance/reports/:reportId` | `compliance_report.manage` | none |
| `POST /compliance/reports/:reportId/submitted` | `compliance_report.manage` | `compliance_report.mark_submitted` |
| `POST /compliance/reports/:reportId/export` | `compliance_report.manage` | `compliance_report.export` |
| `POST /compliance/fee-ledger/export` | `compliance_report.manage` | `fee_ledger.export` |
| `GET /audit-events` (now with `from`, `to`, `memberId`, `action`, `resourceType`, and names) | `audit.read` | none |
| `POST /audit-events/export` | `audit.export` | `audit.export` |

`GET /members/directory` now returns `hasQualificationRecord` per colleague.

## Built: student portal, part 1 (Release 1, area 8, 8 December 2026)

Sign-in, sessions and consent for the student portal. Decisions are the area 8 rows of `.rstack/plans/release-1.md`. `portal_account` above is `PortalAccount`; sponsor sign-in is not built. `consent_record` is `ConsentRecord`; recipients are listed in the notice the record names by version.

| Model | Holds | Personal or sensitive fields | Indexes (each serves a query) |
|---|---|---|---|
| `PortalAccount` | One per student: the email codes go to (copied from the student when invited, proved by the first code), status (`invited`, `active`, `disabled`), the invite secret's hash, expiry, audited failures and recent resends, the current one-time code's hash, expiry and tries, codes sent in the last hour, last sign-in, who invited, when disabled | personal: `email`. secret: `inviteTokenHash`, `codeHash` | unique `orgId, studentId`; `orgId, email, status` (sign-in by email) |
| `PortalSession` | One signed-in browser: account, student, the secret's hash, last seen, expiry, revocation | secret: `secretHash` | `orgId, portalAccountId` (revoke all of one account). Loads are by ID |
| `ConsentRecord` | One consent to one notice version: the service tick, the abroad tick, the AI reading tick, given by (`student` or `guardian`), channel (`portal` or `paper`), the account or the member who recorded it, accepted and withdrawn times | personal: `guardianName` | `orgId, studentId, id` (latest record of a student) |
| `AuditEvent` (changed) | `actorKind` gains `student`: `actorUserId` is then the portal account ID, never a member | none | unchanged |

Rules as built:

- **Tokens.** The invite link is `{PORTAL_ORIGIN}/invite#token=<orgId>.<accountId>.<secret>`, the cookie `<orgId>.<sessionId>.<secret>`. The IDs say where to look, inside that organisation's tenant scope; only the secret's SHA-256 is stored and it is compared in constant time. The invite lasts 72 hours, is single use, and can be sent again 5 times a day; each resend replaces the secret and clears any code.
- **One email, one account** among invited and active accounts of an organisation, because sign-in finds the account by email. Siblings who share a parent's email cannot both have portal access in Release 1.
- **Codes.** Six digits from `crypto.randomInt`, stored as SHA-256 of account ID and code, valid 10 minutes, 5 tries, single use. Each try claims a slot with a conditional write bound to the stored hash before it is compared; the fifth wrong try clears the code. At most 5 codes per account per hour; past that, sign-in start sends nothing and answers as usual, and invite start answers `rate_limited`.
- **Under 18.** The student cannot give consent themselves, in the portal or on a paper form recorded by staff, when their recorded date of birth shows them under 18 on the UTC day of consent: `invalid_input` on `body.givenBy`. The 18th birthday itself counts as 18; a 29 February birthday turns 18 on 1 March in a year without one. No recorded date of birth: allowed. The service opens the sealed date for the check only; it is never returned or logged, and the consent route's own audit event covers the change.
- **AI reading choice.** The student may change only the AI reading tick from `/privacy`. The API records a new consent to the current notice with the same required ticks, giver and guardian name; the old record stays as evidence. Refused (`conflict`) without a current consent, when the current consent is to an older notice (the student consents to the new notice instead), or when the choice is already the one asked for.
- **Withdrawal task.** A withdrawal in the portal gives the counsellor one open task titled "Consent withdrawn: review the file" (fixed text), created by the system actor, as for portal messages. No active counsellor: no task.
- **Current consent** is the latest record, if not withdrawn. A consent to an older notice version still counts; `GET /portal/me` shows the version difference so the portal can ask again. The portal and staff can only record a consent to the current version. Withdrawal sets `withdrawnAt` on that record.
- **Gate.** Onboarding to documents needs `current_consent` and `signed_agreement`. A student already past onboarding is not moved back by a withdrawal.
- **AI.** `hasAiConsent` is true only with a current consent that ticks AI reading (and sending data abroad, which every consent ticks). It runs in the caller's tenant context and answers false for any other organisation.

Routes. Staff routes go through `tenantRoute`; record scope is the student's (counsellor: own students; branch manager: own branches; documentation officer: assigned files for the read).

| Method and path | Action | Audit event |
|---|---|---|
| `POST /students/:studentId/portal-invite` | `portal.invite` | `portal.invite` |
| `GET /students/:studentId/portal` | `student.read` | none |
| `POST /students/:studentId/portal/disable` | `portal.invite` | `portal.disable` |
| `POST /students/:studentId/consents` | `consent.record` | `consent.record` |

Portal routes: sign-in steps and the notice through `portalPublicRoute` (no session; rate limited per address), the rest through `portalRoute` (portal session; the student from the session).

| Method and path | Session | Audit event |
|---|---|---|
| `POST /portal/auth/invite/start` | none | `portal.invite_failed` on a wrong secret (at most 5 per secret) |
| `POST /portal/auth/invite/verify` | none | `portal.invite_accept`; `portal.code_failed`, `portal.code_exhausted` |
| `POST /portal/auth/sign-in/start` | none | none |
| `POST /portal/auth/sign-in/verify` | none | `portal.sign_in`; `portal.code_failed`, `portal.code_exhausted` |
| `POST /portal/auth/sign-out` | none | `portal.sign_out` when a session ended |
| `GET /portal/consent/notice` | none | none |
| `GET /portal/me` | portal | none |
| `POST /portal/consent` | portal | `consent.give` |
| `POST /portal/consent/ai-reading` | portal | `consent.ai_change` |
| `POST /portal/consent/withdraw` | portal | `consent.withdraw` |

The consent notice (`modules/consent/consent-notice.ts`, version `2026-12-09.draft-3`) is a plain-language draft **awaiting counsel review**, English only. draft-3 (9 December 2026) added AI reading of WhatsApp messages and Meta as a recipient. The AI consent check is purpose-aware: the inbox purposes (`inbox.reply_suggestion`, `inbox.summary`) need a current consent with the AI tick given to draft-3 or later; document purposes still accept a consent to an older notice (`NOTICE_VERSIONS` in `consent-notice.ts`).

## Built: student portal, part 2 (Release 1, area 8, 8 December 2026)

What the signed-in student reads and does about their own record, and what staff see of it. Decisions are the area 8 rows of `.rstack/plans/release-1.md`. `data_request` above is `DataRequest`. Every portal route acts on the session's own student (from the portal actor, never from input); a record of another student or organisation is `not_found`.

| Model | Holds | Personal or sensitive fields | Indexes (each serves a query) |
|---|---|---|---|
| `StudentProfile` | One per student: sponsors (name, relationship, phone as written), education (level, institution, year completed, result as written), work (employer, role, from and to as `YYYY-MM`), tests (name, date, score as written), travel (country, purpose, year), the visa history sealed, its entry count, the portal account that last saved it. Lists hold at most 10, 10, 20, 10, 30 and 20 entries | personal: `sponsors`, `education`, `work`, `tests`, `travel`. sensitive: `visaHistorySealed` (country, visa type, year, outcome `granted`/`refused`/`withdrawn`, refusal note; JSON sealed with the field key, bound to organisation, `StudentProfile` and `visaHistory`) | unique `orgId, studentId` |
| `PortalMessage` | One message: student, direction (`from_student`, `from_staff`), body (at most 2000), the colleague or portal account that wrote it, when the other side first listed it | personal: `body` | `orgId, studentId, id` (a conversation, newest first); `orgId, studentId, direction, id` (unread counts and marking read) |
| `DataRequest` | A correction or deletion request from the portal: student, kind, details (at most 2000), status (`open`, `done`, `declined`), the owner's note, who decided and when, the portal account that asked | personal: `details`, `decisionNote` | `orgId, id`; `orgId, status, id` (the owner's list and filter); `orgId, studentId, id` (one student's) |
| `ServiceAgreement` (changed) | `signedByPortalAccountId`, `signedTypedName` for a portal acceptance | personal: `signedTypedName` (as typed, never corrected) | unchanged |
| `OrganisationProfile` (changed) | `paymentInstructions`: plain text the owner writes, at most 2000, shown to students; passes the wording filter | internal | unchanged |
| `Grievance` (changed) | Channel `portal`; `recordedByMemberId` is now optional, and `recordedByPortalAccountId` is set when the student raised it | none new | unchanged |

Retention: `StudentProfile` and `PortalMessage` with the student record. `DataRequest` 7 years, as evidence of how the request was handled. None is deleted by the product until the retention service exists.

Rules as built:

- **Profile.** The student replaces every list at once (`PUT`). The student reads their own visa history in clear, and that read is audited. Staff see it masked (whether recorded, how many entries) and read it through the audited reveal with `student.reveal_sensitive`. Date of birth and passport number appear in the portal only as recorded or not. Staff do not edit the profile.
- **Documents.** The student sees each item the checklist needs now, why (the pack's reasons), its status, and the return reason only while returned. The student may upload to an item that is missing, returned, or uploaded and not yet opened by a reviewer; not while in review, once approved, or when not applicable. Uploads use the same ticket, quarantine and check as staff uploads, with uploader `student`. Completing and polling accept only uploads the student made. No downloads in the portal.
- **Sponsor list.** The student's current checklist items whose pack `issued_by_en` names a bank or a ward office (matched on the words in the pack text, so "Employer, registrar or ward office" counts), grouped by issuer, with the pack's notes. English only.
- **Agreement.** The portal shows the latest sent or signed agreement. Accepting it needs the typed name and the read tick; only a `sent` agreement can be accepted, by a conditional write, as `portal_acceptance` with `signedRecordedByKind` `student`. Drafts are not found. The signed-agreement gate counts it like a signed copy.
- **Payments.** Invoices (lines, totals, received, outstanding), receipts (number, date, amount, channel, reference), the active fee schedule and the payment instructions. No override or void reasons, no colleague names. Nothing is paid through us.
- **Messages.** Listing marks the other side's messages on that page as read. A message from the student gives the counsellor one open task titled "Reply to a portal message" (no message text), created by the system actor; while one is open no second is made. A student with no active counsellor gets no task.
- **Complaints.** A grievance with channel `portal`, the student as complainant, received today (UTC), at the student's office, open and unassigned. Staff cannot pick the `portal` channel.
- **Data requests.** At most 5 open per student. The owner decides each once (`done` or `declined`) with a note the student reads; the note passes the wording filter. The student sees decided requests on `/privacy` with the decision, the date and the note. On a deletion request the staff dialog says the product cannot delete records yet and not to choose Done unless the information is gone. **Deciding deletes nothing**: a correction is made on the record by a person, and a deletion request is recorded and decided only, because the retention service that deletes regulated records does not exist yet.
- **Export.** JSON of the student's own data: contact (date of birth and passport only as recorded or not), the profile with the visa history opened for the student, every consent record, checklist names and statuses, agreements (metadata, no text), invoices and receipts, applications, messages (newest 500) and requests. Lists are capped; `truncated` says when one was cut. Audited as `privacy.export`.

Routes. Staff routes go through `tenantRoute`; record scope is the student's (counsellor: own students; branch manager: own branches; documentation officer: assigned files).

| Method and path | Action | Audit event |
|---|---|---|
| `GET /students/:studentId/profile` | `student.read` | none |
| `POST /students/:studentId/profile/reveal-visa-history` | `student.reveal_sensitive` | `student_profile.reveal_visa_history` |
| `GET /students/:studentId/messages` | `portal.message` | none |
| `POST /students/:studentId/messages` | `portal.message` | `portal_message.reply` |
| `GET /data-requests` | `data_request.manage` | none |
| `GET /students/:studentId/data-requests` | `data_request.manage` | none |
| `POST /data-requests/:dataRequestId/decide` | `data_request.manage` | `data_request.decide` |
| `PUT /organisation` (now with `paymentInstructions`) | `organisation.update` | `organisation.update` |

Portal routes, all through `portalRoute`:

| Method and path | Audit event |
|---|---|
| `GET /portal/home` | none |
| `GET /portal/profile` | `student_profile.read_own` |
| `PUT /portal/profile` | `student_profile.update` |
| `PATCH /portal/profile/language` | `student.language_change` |
| `GET /portal/documents` | none |
| `POST /portal/documents/:checklistItemId/uploads` | `document.upload_start` |
| `POST /portal/documents/uploads/:documentId/complete` | `document.upload_complete` |
| `GET /portal/documents/uploads/:documentId/check` | none |
| `GET /portal/sponsor-list` | none |
| `GET /portal/agreement` | none |
| `POST /portal/agreement/:agreementId/sign` | `agreement.sign` |
| `GET /portal/payments` | none |
| `GET /portal/applications` | none |
| `GET /portal/messages` | none |
| `POST /portal/messages` | `portal_message.send` |
| `POST /portal/complaints` | `grievance.create` |
| `GET /portal/privacy` | none |
| `GET /portal/privacy/export` | `privacy.export` |
| `POST /portal/privacy/requests` | `data_request.create` |

## Built: WhatsApp inbox, part A (Release 1, area 9, 9 December 2026)

Connecting a number, the webhook and the inbound job. Decisions are the area 9 rows of `.rstack/plans/release-1.md`; the threat model is "WhatsApp" in `08-security-soc2.md`. `channel_account` above is `ChannelAccount`; `conversation` and `message` are `Conversation` and `Message`; `message_template` is `MessageTemplate`; the internal note on a conversation is `ConversationNote` (separate from `Note`, which belongs to a student or lead).

| Model | Holds | Personal or sensitive fields | Indexes (each serves a query) |
|---|---|---|---|
| `ChannelAccount` | A connected number: WABA ID, Meta's phone number ID, display number and verified name (the consultancy's own, internal), the office new leads go to, the sealed access token, status (`connected`, `disconnected`), who connected or disconnected it and when | secret: `tokenSealed` (AES-256-GCM under a key derived from `WHATSAPP_TOKEN_KEY`, bound to organisation, `ChannelAccount` and `accessToken`; unset on disconnect) | unique `orgId, phoneNumberId` (the webhook's lookup; reconnecting updates the row) |
| `WhatsAppConnectAttempt` | One press of Connect: the state's hash, a hash bound to the session that started it, the person, the office, expiry (10 minutes), when used, the sealed code until exchanged, status (`started`, `queued`, `connected`, `failed`), a failure code, numbers connected | secret: `stateHash`, `sessionBinding`, `codeSealed` | unique `orgId, stateHash` (completing); `orgId, id` (latest attempt) |
| `WhatsAppWebhookEvent` | One accepted delivery for one connected number: the batch (Meta message IDs, sender, type, text, statuses) sealed with the field key until the job has written it, counts, received and processed times | personal: `batchSealed` (unset once processed) | `orgId, receivedAt` (retention) |
| `Conversation` | One contact on one number: WhatsApp ID, `+` number and profile name, linked lead or student, assigned colleague, last inbound time (the 24-hour window), last message time, opt-in time, source and recorder, status (`open`, `closed`), unread count, a flag that a document or image arrived in chat | personal: `contactWaId`, `contactPhone`, `profileName` | unique `orgId, channelAccountId, contactWaId` (the job's lookup) |
| `Message` | One message: direction, type (`text`, `template`, `document`, `image`, `other`), text, template name and language, Meta's message ID, sent time, delivery state (`sent`, `delivered`, `read`, `failed`) with Meta's error code, the colleague who sent it, media type and size (no file) | personal: `text` | unique `orgId, metaMessageId` (dedupe; status updates) |
| `MessageTemplate` | A template as Meta listed it at the last Sync: WABA, name, language, category, status, synced time | none | unique `orgId, wabaId, name, language` (sync) |
| `ConversationNote` | An internal note on a conversation. Immutable | personal: `text` | `orgId, conversationId, id` |
| `Student` (changed) | No new field | unchanged | adds `orgId, phoneKey` (linking a WhatsApp sender to a student) |

Rules as built:

- **Organisation from the path.** The webhook URL `/api/webhooks/whatsapp/{orgId}` says where to look, never who is allowed: the signature is checked first, then the work runs in that organisation's tenant scope, and each change's phone number ID must belong to a connected `ChannelAccount` there. No global model.
- **Matching a sender.** The sender's number (`+` and the WhatsApp ID) becomes a phone key as for leads (digits, last ten). Exactly one student with that key: the conversation is linked to the student. More than one: linked to nobody and no lead is made (staff link it). None: the lead with that key, or a new lead in the number's office with source `whatsapp`, stage `new`, no owner, the profile name (or "WhatsApp enquiry") as its name, created by the system. Duplicates merge, never fork (workflow 1).
- **Messages.** One row per Meta message ID in an organisation; a replay is skipped. Each new inbound message raises the unread count and sets the last inbound time; a document or image sets `documentReceived`. The file is not downloaded; its type and, when Meta gives it, size are kept.
- **Delivery states** move forward only: `sent` to `delivered` to `read`; `failed` from `sent` or `delivered`. A replayed or late status changes nothing.
- **Held sends** (10 December 2026). Delivery state gains `held` (a send queued before a suspension, stopped by its job after the restore until a person decides) and `cancelled` (a held send a person cancelled; final). A held message is sent again as `queued` with a new `sentAt` and the deciding colleague as sender. Adds index `orgId, deliveryState, id` (held messages, oldest first). Classification unchanged. Retention: as any message. `12-platform-admin.md`, "Suspension".
- **Audit.** The job writes `lead.whatsapp_enquiry` for a lead it creates and `whatsapp_message.receive` for each message, as the system. Delivery status updates are not audited (metadata on our own sends). Connect start, completion, the connect job's result and disconnect are audited.
- **Opt-in** for templates outside the 24-hour window is recorded by staff (part B); the fields exist.

## Built: WhatsApp inbox, part B (Release 1, area 9, 9 December 2026)

Reading, sending, templates, changes to a conversation, the upload link and AI suggestions. Code: `apps/api/src/modules/messaging` (`inbox.routes.ts`, `inbox-scope.ts`, `inbox.service.ts`, `send.service.ts`, `send-job.ts`, `templates.service.ts`, `template-sync-job.ts`, `conversation-changes.service.ts`, `suggestions.service.ts`, `assist-job.ts`); shared schemas in `packages/shared/src/inbox.ts`.

| Model | Change or new | Personal or sensitive fields | Indexes (each serves a query) |
|---|---|---|---|
| `Message` (changed) | Delivery state gains `queued` (saved by the request, before the send job has Meta's ID; the message ID holds `pending:` and a random part until then). Adds `templateParameters` (the variables of a template send, for the job) and `sendFailureCode` (why our send failed: `meta_refused`, `meta_unreachable`, `meta_invalid_response`, `number_disconnected`, `send_interrupted`) | personal: `text`, `templateParameters` | adds `orgId, conversationId, sentAt, id` (messages newest first) |
| `MessageTemplate` (changed) | Adds `bodyText` (the body with `{{1}}` placeholders) and `parameterCount` (the highest positional variable) | none | unchanged |
| `Conversation` (changed) | No new field | unchanged | adds `orgId, status, lastMessageAt, id` (the list) and `orgId, assignedMemberId, status, lastMessageAt, id` (the "mine" view) |
| `InboxSuggestion` (new) | One AI suggestion on one conversation: the student it was asked for, kind (`reply`, `summary`), status (`queued`, `ready`, `failed`), outcome (`reply`, `refer_to_documentation_officer`, `declined`, `summary`), the text, a decline reason, whether the messages held instructions to software, a failure code, the `AiRun`, who asked, how many messages were read, when asked and finished | personal: `text` | `orgId, createdAt` (retention) |

Routes (all `tenantRoute`; the organisation comes from the session):

| Route | Permission | Audit |
|---|---|---|
| `GET /inbox/conversations` | `inbox.read` | none |
| `GET /inbox/conversations/:conversationId` | `inbox.read` | none |
| `GET /inbox/conversations/:conversationId/messages` | `inbox.read` | none |
| `GET /inbox/conversations/:conversationId/notes` | `inbox.read` | none |
| `POST /inbox/conversations/:conversationId/read` | `inbox.read` | `conversation.mark_read` |
| `POST /inbox/conversations/:conversationId/messages` | `inbox.reply` | `whatsapp_message.send` |
| `POST /inbox/conversations/:conversationId/upload-link` | `inbox.reply` | `whatsapp_message.upload_link` |
| `GET /inbox/conversations/:conversationId/templates` | `inbox.reply` | none |
| `POST /inbox/conversations/:conversationId/assign` | `inbox.assign` | `conversation.assign` |
| `POST /inbox/conversations/:conversationId/notes` | `inbox.update` | `conversation_note.create` |
| `POST /inbox/conversations/:conversationId/link` | `inbox.update` | `conversation.link` |
| `POST /inbox/conversations/:conversationId/opt-in` | `inbox.update` | `conversation.opt_in` |
| `POST /inbox/conversations/:conversationId/opt-out` | `inbox.update` | `conversation.opt_out` |
| `POST /inbox/conversations/:conversationId/close` | `inbox.update` | `conversation.close` |
| `POST /inbox/conversations/:conversationId/reopen` | `inbox.update` | `conversation.reopen` |
| `POST /inbox/conversations/:conversationId/suggestions` | `inbox.suggest` | `inbox_suggestion.request` |
| `GET /inbox/conversations/:conversationId/suggestions/:suggestionId` | `inbox.suggest` | none |
| `POST /settings/whatsapp/templates/sync` | `whatsapp.manage` | `whatsapp.template_sync_request` |
| `GET /settings/whatsapp/templates/sync/:channelAccountId` | `whatsapp.read` | none |

Jobs: `whatsapp.send` (one message; audits `whatsapp_message.sent` or `whatsapp_message.send_failed`), `whatsapp.template_sync` (one number; audits `whatsapp.template_sync`) and `whatsapp.assist` (one suggestion; audits `inbox_suggestion.ready` or `inbox_suggestion.failed`), all as the system on behalf of the person who asked.

Rules as built:

- **Who sees what.** The owner sees every conversation. A branch manager and front desk see conversations on their offices' numbers and any assigned to them. A counsellor sees conversations assigned to them, unassigned ones on their offices' numbers, and ones linked to a student they counsel or a lead they own. A documentation officer sees conversations linked to a student in their offices, never leads or unlinked ones (changed in the review below). Finance has no inbox. Outside a person's scope a conversation is "not found".
- **The 24-hour window** is computed on the server from the last inbound time: open while now is earlier than that time plus 24 hours. At exactly 24 hours it is closed.
- **Text** is sent only inside the window (`whatsapp_window_closed` otherwise). **A template** must be from this number's account, approved, and given exactly its number of variables; it is sent inside the window or with an opt-in recorded (`whatsapp_opt_in_missing` otherwise). Staff text is not passed through the wording filter: it is the person's own words. Sending to a closed conversation reopens it.
- **Sends are jobs.** The request saves the message `queued` and queues `whatsapp.send` in its transaction. The job calls Meta outside any transaction and records Meta's ID as `sent`, or `failed` with a code, only while the message is still `queued`. It is not retried: Meta has no idempotency key, so a second attempt is recorded `send_interrupted` rather than risk a duplicate.
- **Templates** are fetched when the owner presses Sync, per number. The job upserts each by account, name and language, and removes the account's templates Meta no longer lists.
- **Assignment.** The owner and branch managers assign to any active colleague whose role works the inbox, or to nobody. A counsellor may only take an unassigned conversation for themselves; two at once get one winner and one `conflict`.
- **Links** load the student or lead through the tenant client and the person's own scope first (multi-tenancy rule 7). A student brings its lead along.
- **Opt-in** records the source, the time (not later than now) and who recorded it. Opt-out removes it.
- **Upload link** sends the portal sign-in link (`/sign-in/{orgId}` on the portal's origin) as text, and clears `documentReceived`. It needs a linked student with a portal account that is invited or active, a connected number and an open window.
- **AI suggestions** are only for a conversation linked to a student whose consent covers AI reading, behind `ai.inbox_assistance` (see `07-ai-system.md`). A job reads the latest 30 messages and stores the answer. A question about visa chances is answered with the fixed text "Our documentation officer will review your file.", never model text. Nothing is ever sent by itself.

## Changed after the inbox review (Release 1, area 9, 9 December 2026)

| Model | Change | Personal or sensitive fields | Indexes (each serves a query) |
|---|---|---|---|
| `Conversation` (changed) | Adds `optInHistory` (every opt-in and opt-out: kind, source, when agreed, who recorded it, when; append-only; the old fields stay as the current state), `lastInboundType` (type of the contact's newest message), `awaitingReply` (the newest message is from the contact; set by an inbound message, cleared by a staff send; false on conversations from before the change until their next message), and `documentHandledReason`, `documentHandledByMemberId`, `documentHandledAt` (the last time staff cleared the document prompt without sending the link) | unchanged | adds `orgId, studentId` (scope, privacy page, download, deletion) and `orgId, status, awaitingReply, lastInboundAt, id` (the needs-reply view) |
| `Message` (changed) | Type gains `audio`. Adds `fromSuggestionId` (the reply suggestion a sent text started from, when staff say so) | unchanged | unchanged |
| `MessageTemplate` (changed) | Adds `wordingWarning` (banned-claim categories found in the body at sync: `promised_outcome`, `outcome_prediction`, `migration_promise`, `inducement`, `accusation`, `authenticity_verdict`). A warning, not a block: the template is the customer's, approved by Meta | none | adds `orgId, wabaId, name, id` (a number's templates in settings, by name) |
| `InboxSuggestion` (changed) | Adds `packVersions` (each country pack the draft was grounded in: ID, version, review status, next review date). Decline reason gains `document_content` (a summary refused because the messages are pasted document content) | unchanged | adds `orgId, studentId` (privacy page, download, deletion) |
| `StudentProfile` (changed) | Each sponsor adds `phoneKey` (digits, last ten, as for students), written when the profile is saved. Sponsors saved before the change have none until the student saves again | personal: `sponsors` (unchanged) | adds `orgId, sponsors.phoneKey` (linking a WhatsApp sender to a sponsor's student) |

Routes added or changed:

| Route | Permission | Audit |
|---|---|---|
| `GET /inbox/conversations?view=needs_reply` | `inbox.read` | none. Open conversations with `awaitingReply`, the longest wait first; the `status` filter does not apply |
| `POST /inbox/conversations/search` | `inbox.read` | `conversation.search` (the text is never stored). Profile name as literal text, the number on 4 or more digits; the same scope; latest activity first; bounded by the page size |
| `POST /inbox/conversations/:conversationId/document-handled` | `inbox.reply` | `conversation.document_handled`. Optional `reason` (`not_evidence`, `already_uploaded`, `other`); `conflict` when no document is waiting |
| `POST /inbox/conversations/:conversationId/notes` | `inbox.note` (was `inbox.update`) | unchanged |
| `POST /inbox/conversations/:conversationId/messages` | unchanged | adds `inbox_suggestion.sent_from` when `fromSuggestionId` is given |
| `POST /leads/search` | `lead.search` | `lead.search` (the text is never stored). Name, email or phone; the lead list's filters and scope |
| `POST /members/:memberId/reassign` | unchanged | adds `conversation.assign` per conversation moved; the result adds `conversations` |
| `GET /settings/whatsapp/templates?channelAccountId=&cursor=&limit=` | `whatsapp.read` | none. One number's synced templates (name, language, category, status, body, variables, wording warning, synced time), by name then ID, a page at a time. The number is loaded through the tenant client first; another organisation's is `not_found` |

Rules as built:

- **Documentation officers** read, reply, send the upload link, mark a document handled and add notes on conversations linked to students in their offices (`inbox.read`, `inbox.reply`, `inbox.note`). They cannot link, assign, record opt-in, close, reopen or ask for AI suggestions.
- **New conversations are assigned** to the linked student's counsellor, or else the linked lead's owner, when that colleague is active and works the inbox. Otherwise unassigned.
- **A sponsor's number** links a new conversation to the student whose profile lists it, after the student's own number has been tried. More than one student: linked to nobody.
- **A leaver's conversations** move with their students, leads and tasks. The new person must work the inbox, or the move is refused with `conflict`.
- **Opt-out** unsets the current opt-in time and appends an `opt_out` event; the history keeps every event.
- **Privacy.** The privacy page counts a student's conversations and messages; the data download includes up to 1,000 of their messages (from up to 50 conversations); a deletion decision reports what WhatsApp records it covers.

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
| Document checklists (with their sealed facts) and checklist items | With the student's documents | Delete with the documents |
| Uploaded documents, rejected uploads, findings, AI readings of documents | With the student's documents | Delete with the documents |
| File approvals | With the student record | Keep with the minimal record |
| Templates and their versions | While the organisation is a customer; a version an agreement used is kept as long as the agreement | Delete with the organisation |
| Service agreements, including void ones, and the signed copy (a `Document`) | 7 years | Delete |
| Audit events | 7 years | Archive |
| WhatsApp message content (`Message.text`, `Message.templateParameters`) | 24 months | Delete, keep metadata. Not enforced until the retention service exists |
| Inbox AI suggestions (`InboxSuggestion`), with their pack versions | 30 days. A sent message's `fromSuggestionId` then points at nothing, which is expected | Delete. Not enforced until the retention service exists |
| Opt-in history on a conversation | With the conversation (it is the evidence that templates were allowed) | Delete with the conversation |
| WhatsApp message metadata (`Message` without text) | With the conversation | Delete with the conversation |
| WhatsApp conversations (`Conversation`) and their notes (`ConversationNote`) | With the lead or student they are linked to; unlinked, 24 months after the last message | Delete. Not enforced until the retention service exists |
| Connected numbers (`ChannelAccount`) | While the organisation is a customer; the sealed token is removed on disconnect | Delete with the organisation |
| WhatsApp connect attempts (`WhatsAppConnectAttempt`) | 30 days | Delete. Not enforced until the retention service exists |
| WhatsApp webhook events (`WhatsAppWebhookEvent`) | Sealed batch until processed; the row 30 days | Delete. Not enforced until the retention service exists |
| WhatsApp templates (`MessageTemplate`), with their wording warnings | While the organisation is a customer | Delete with the organisation |
| AI run metadata | 13 months | Delete |
| Email outboxes (`EmailOutbox`, `PlatformEmailOutbox`) | 30 days after creation | Worker deletes encrypted payload and metadata |
| Resend webhook receipts (`ResendWebhookReceipt`) | 30 days after receipt | Worker deletes IDs and event metadata |
| Background jobs (`Job`) | 30 days after the job finished | Delete. Not enforced until the retention service exists |
| Providers and their registration checks | While the organisation is a customer | Delete with the organisation |
| Applications and their stage changes | With the student record (commission and the quarterly report read them) | Keep with the minimal record |
| NOC record on an application | With the application | Keep with the minimal record |
| Visa cases and their stage changes, including the sealed health examination and refusal | With the student record (the owner's outcome view reads them) | Keep stage, dates and categories with the minimal record; delete the health examination |
| Funds worksheets | With the visa case | Delete with the student's documents |
| Invoices (void ones included) and receipts (void ones included) | At least 5 years after issue | Delete. Not enforced until the retention service exists |
| Refunds | At least 5 years after the decision or payment, with the receipts | Delete |
| Fee schedule items, archived ones included | While the organisation is a customer; an item an invoice used is copied onto the invoice | Delete with the organisation |
| Number series | While the organisation is a customer | Delete with the organisation |
| Fee accounts | With the student's fee records | Delete with the last of them |
| Remittances | With the application (the student record) | Keep with the minimal record |
| Branch licences and deposits, replaced ones included, and their files | While the organisation is a customer, then 7 years after the office closes or the licence is replaced (default; confirm with counsel) | Delete |
| Licence reminders | With the licence | Delete with the licence |
| Staff qualifications, removed ones included, and their files | While the person works there, then 7 years (default; confirm with counsel) | Delete |
| Grievances and their steps | 7 years after closing or resolution (default; confirm with counsel) | Delete |
| Compliance reports (snapshots) | 7 years after the period ends (default; confirm with counsel) | Delete |
| Job schedules | While the organisation is a customer | Delete with the organisation |
| Portal accounts | With the student record | Delete with the student record |
| Portal sessions | Until they expire (7 days at most) | Delete. Not enforced until the retention service exists |
| Consent records, withdrawn ones included | With the student record (the evidence of consent) | Keep with the minimal record |
| Student profiles (`StudentProfile`), with the sealed visa history | With the student record | Delete with the student record. Not enforced until the retention service exists |
| Portal messages (`PortalMessage`) | With the student record | Delete with the student record. Not enforced until the retention service exists |
| Correction and deletion requests (`DataRequest`), decided ones included | 7 years, as evidence of how the request was handled | Delete. Not enforced until the retention service exists |
| Support access requests (`SupportAccessRequest`), every state | 7 years, with the audit events they explain | Delete. Not enforced until the retention service exists |
| Support session and handoff rows (`Session` with `supportAccessRequestId`) | Until they expire (two minutes for an unused code, four hours at most for a session) | Delete. Not enforced until the retention service exists |
| Our invoices to consultancies (`PlatformInvoice`, issued and discarded), payments (`PlatformPayment`) and credit notes (`PlatformCreditNote`) | Retention to be confirmed with the accountant. No sourced Nepali figure for our own tax records yet; kept until then | Not enforced until the retention service exists |
| Invoice number series (`PlatformInvoiceSeries`) | As long as the invoices numbered in it | With the last of them |
| Organisation export and deletion requests (`OrganisationDataRequest`), every state | 7 years, as evidence of how the request was handled | Delete. Not enforced until the retention service exists |
| Organisation export files (`org/{orgId}/exports/{id}`) | 7 days after the export is ready | Delete. Enforced by the `organisation.export_expire` job |

## Built: suspension (Release 1, area 11, 9 December 2026)

No new model or field. `Organisation.status` (`active`, `suspended`) existed and is now enforced and written:

- The admin client (`platform/db/admin-client.ts`) may `update` `Organisation` and write `status`, by ID only.
- The staff session resolver reads `status` on every request; the route pipeline refuses changes by a suspended organisation (`12-platform-admin.md`, "Suspension").
- `GET /auth/session` adds `organisationStatus`.

| Route | Permission | Audit |
|---|---|---|
| `POST /admin/tenants/:organisationId/suspend` | admin `tenant.suspend` | admin `tenant.suspend` with the reason; tenant copy `tenant.suspend` as `platform_support` |
| `POST /admin/tenants/:organisationId/restore` | admin `tenant.suspend` | admin `tenant.restore` with the reason; tenant copy `tenant.restore` as `platform_support` |

## Built: support sessions (Release 1, area 11, 9 December 2026)

Product rules: `12-platform-admin.md`, "Support sessions". Security: `08-security-soc2.md`, "Support sessions".

| Model | Holds | Personal or sensitive fields | Indexes (each serves a query) |
|---|---|---|---|
| `SupportAccessRequest` (tenant, `orgId`) | Reason (10 to 500 characters, shown to the owner), length (15 to 240 minutes), the staff member who asked, `requestedAt`, `status` (`requested`, `approved`, `denied`, `ended`), the owner who decided and when, `accessEndsAt` (approval plus the length), `endedAt`, `endedBy` (`member` or `support`) | none. All fields `internal` | `orgId, id` (both lists, newest first); `orgId, status, id` (the open request) |
| `Session` (changed, global) | Adds `supportAccessRequestId` and `platformStaffId` (internal), `handoffSelector` (internal; the first four characters of the code), `handoffCodeHash` (secret), `handoffFailedCount` (internal). On a support session `userId` is the fixed Admissions OS support ID, never a person | `handoffCodeHash`: secret, on the logger's redaction list | `handoffSelector` (find a code); `supportAccessRequestId` (end a request's sessions) |

Rules as built:

- **Expiry is not stored.** `active` or `expired` is worked out from `accessEndsAt` each time (`supportAccessState` in `@aos/shared`).
- **Who writes what.** The admin client creates requests and ends them (`status`, `endedAt`, `endedBy`), and cannot write the decision, `accessEndsAt`, or read the deciding member (`platform/db/admin-client.ts`). The owner's routes write the decision through the tenant client.
- **Not a global model.** The request is tenant data; nothing was added to `GLOBAL_MODELS`. The session resolver and the code check read it through the tenant client in the session's organisation.
- **Retention.** 7 years, with the audit log (table above).

| Route | Permission | Audit |
|---|---|---|
| `GET /admin/tenants/:organisationId/support-requests` | admin `support_access.read` | none (read) |
| `POST /admin/tenants/:organisationId/support-requests` | admin `support_access.manage` | admin `support.request` with the reason; tenant copy as `platform_support` |
| `POST /admin/tenants/:organisationId/support-requests/:requestId/open` | admin `support_access.manage`, the staff member who asked | admin `support.issue_code` with the reason; tenant copy |
| `POST /admin/tenants/:organisationId/support-requests/:requestId/end` | admin `support_access.manage` | admin `support.end` with the reason; tenant copy |
| `POST /auth/support-session` | public; the code | tenant `support.session_open` as `platform_support`; admin `support.session_open` with the staff member |
| `GET /support-access-requests` | `support_access.read` (owner) | none (read) |
| `POST /support-access-requests/:requestId/approve`, `/deny`, `/end` | `support_access.decide` (owner); open while suspended | `support.approve`, `support.deny`, `support.end` |
| Any route run by a support session | as the owner, read only | `support.read` with the route pattern and the record IDs in its path, before it runs |
| Any route refused to a support session | none | `support.refused` with the route pattern and the record IDs in its path, before the refusal |

## Built: our billing of consultancies (Release 1, area 11, 10 December 2026)

Product rules: `12-platform-admin.md`, "Billing, as built". Money is integer paisa (NPR).

| Model | Holds | Personal or sensitive fields | Indexes (each serves a query) |
|---|---|---|---|
| `PlatformInvoiceSeries` (global, in `GLOBAL_MODELS`, founder's approval 10 December 2026) | `kind` (`invoice`, `credit_note`), `fiscalYearLabel` (`2083/84`), `nextNumber`, `current`. No tenant data | none | `kind, fiscalYearLabel` unique (one series per kind and year); `kind, current` (the series to number from) |
| `PlatformInvoice` (tenant, `orgId`) | `status` (`draft`, `issued`, `discarded`), `number` and `fiscalYearLabel` once issued, period, lines (description, quantity, unit amount, amount, VAT), subtotal, VAT, total, `receivedMinor`, `creditedMinor`, `paymentStatus` (`unpaid`, `part_paid`, `paid`), VAT rate in basis points with the pack code and version, `seller` and `buyer` as issued (name, PAN or VAT number, address of a business), `sellerBank` as issued (bank name, account name, account number, branch: our own account) and `dueOn` (issue day plus the payment days; 10 December 2026), the staff member and time of draft, issue, discard and paid | none. All `internal`: the parties are businesses | `orgId, id` (the organisation's invoices, newest first); `orgId, status, id` (issued ones only). No unique index on `number`: drafts have none, and the series guarantees uniqueness |
| `PlatformPayment` (tenant) | Invoice, amount, currency, date received, `bankReference` as written, `bankName` (which of our banks), the staff member and time | `bankReference`: `personal` (may name a person); on the logger's redaction list | `orgId, invoiceId, id` (an invoice's payments) |
| `PlatformCreditNote` (tenant) | Invoice and its number, `number`, `fiscalYearLabel`, `reason` (printed), subtotal, VAT, total, the invoice's VAT rate, seller and buyer as on the invoice, the staff member and time | none | `orgId, invoiceId, id` (an invoice's credit notes) |
| `Subscription` (changed 10 December 2026) | `billingRail` removed: every subscription is billed by NPR invoice, and a plan must be priced in NPR to be chosen | none | unchanged |
| `PlanChange` (changed) | Adds the index `orgId, id` for the organisation's billing page | none | `orgId, id` |

Removed 10 December 2026, when the founder dropped card payment through Dodo: the `BillingEvent` model, `Plan.dodoProductId`, the Dodo mirror on `Subscription` (`dodoCustomerId` to `dodoCheckoutCreatedAt`), the `BillingRail`, `DodoSubscriptionStatus` and `BillingEventOutcome` enums, the checkout routes, the Dodo webhook and the `billing.dodo_checkout` and `billing.dodo_event` jobs. `prisma db push` does not drop a collection on MongoDB: a database that had `billing_events` keeps it, and old subscription documents keep the removed fields, which Prisma ignores. Drop them by hand if wanted.

Rules as built:

- **Never edited after issue.** An issued invoice changes only its `receivedMinor`, `creditedMinor` and payment status. Corrections are credit notes.
- **Admin access.** The admin client (`platform/db/admin-client.ts`) lists each model's operations and fields: invoices find, create and update; payments and credit notes find and create only; series find, create and update. It reads `OrganisationProfile.legalName` and `vatNumber` and `Branch.address` for the buyer.
- **Retention.** To be confirmed with the accountant (table above, and the plan's blocked table).

| Route | Permission | Audit |
|---|---|---|
| `GET /admin/fiscal-years` | admin `billing.read` | none (read) |
| `POST /admin/fiscal-years` | admin `fiscal_year.start` | admin `fiscal_year.start` with the reason |
| `GET /admin/platform-invoices` (filters: organisation, status, `paymentStatus`), `GET /admin/platform-invoices/:invoiceId` | admin `billing.read` | none (read) |
| `GET /admin/platform-vat` | admin `billing.read` | none (read). The `np` pack's VAT rate and version our invoices use today; null rate when the pack has none |
| `GET /admin/tenants/:organisationId/billing` | admin `billing.read` | none (read) |
| `POST /admin/tenants/:organisationId/platform-invoices` | admin `billing.manage` | admin `platform_invoice.draft` |
| `POST /admin/platform-invoices/:invoiceId/issue` | admin `billing.manage` | admin `platform_invoice.issue`; tenant copy as `platform_support` |
| `POST /admin/platform-invoices/:invoiceId/discard` | admin `billing.manage` | admin `platform_invoice.discard` |
| `POST /admin/platform-invoices/:invoiceId/payments` | admin `billing.manage` | admin `platform_payment.record`; tenant copy |
| `POST /admin/platform-invoices/:invoiceId/mark-paid` | admin `billing.manage` | admin `platform_invoice.mark_paid` |
| `POST /admin/platform-invoices/:invoiceId/credit-notes` | admin `billing.manage` | admin `platform_credit_note.issue`; tenant copy |
| `GET /billing`, `/billing/plan-changes`, `/billing/invoices`, `/billing/invoices/:invoiceId` | `billing.read` (owner, finance) | none (read) |

## Built: security settings and organisation data requests (Release 1, area 11, 10 December 2026)

Product rules: `12-platform-admin.md`, "Organisation data requests". Security: `08-security-soc2.md`, "Organisation export" and "Sessions". Kept apart from the student `DataRequest`: these are the consultancy's requests about its own account.

| Model | Holds | Personal or sensitive fields | Indexes (each serves a query) |
|---|---|---|---|
| `OrganisationProfile` (changed) | Adds `staffIdleTimeoutHours` (1, 4, 8 or 12; unset means the 12-hour default) and `allowedEmailDomains` (up to 10 lowercase hostnames, no wildcards, none of the free providers in `FREE_EMAIL_DOMAINS`; empty means no restriction) | none. Both `internal` | unchanged |
| `OrganisationDataRequest` (tenant, `orgId`) | `kind` (`export`, `deletion`), `status` (`requested`, `in_progress`, `ready`, `completed`, `withdrawn`, `failed`), the member who asked, `requestedAt`, `dueAt` (30 days on), and for an export the storage key, size, `exportReadyAt`, `exportExpiresAt` (ready plus 7 days), `exportDeletedAt`, a `failureCode` and `includeSealedValues` (the owner asked for sealed values in clear, 10 December 2026; unset means no); for a deletion the member who withdrew it and when | none. All fields `internal`. The export file itself holds the organisation's personal and sensitive data and lives only in storage | `orgId, id` (the owner's list, newest first); `orgId, kind, status, id` (one open request per kind); `orgId, status, id` (open counts on the security page) |

Rules as built:

- **Status moves** through `ORGANISATION_DATA_REQUEST_TRANSITIONS` in `@aos/shared`. Export: `requested` to `in_progress` or `failed`; `in_progress` to `ready` or `failed`; `ready` to `completed` when the file is deleted. Deletion: `requested` to `withdrawn` (by the owner) or `completed` (by the retention service, not built).
- **One open request per kind.** A second export or deletion request while one is `requested` or `in_progress` is refused with `conflict`.
- **Admin access.** The admin client (`platform/db/admin-client.ts`) may `findMany` `OrganisationDataRequest` and read `id`, `orgId`, `kind`, `status`, `requestedAt` and `dueAt` only. It cannot write it, and never reads student `DataRequest` rows.
- **Retention.** Requests 7 years; export files 7 days after ready (table above).

| Route | Permission | Audit |
|---|---|---|
| `GET /settings/security` | `security_settings.read` (owner) | none (read) |
| `PUT /settings/security` | `security_settings.update` (owner) | `security_settings.update` |
| `GET /retention-schedule` | `retention.read` (owner, branch manager) | none (read). Returns the table above as shared constants, `enforced: false`, `editable: false`, and `source` in plain words for the owner ("Admissions OS retention schedule" with its date), never a path to this document or another internal reference |
| `GET /organisation-data-requests` | `organisation_data_request.read` (owner) | none (read) |
| `POST /organisation-data-requests/export` | `organisation.export` (owner); open while suspended; not for support | `organisation.export_request`; bulk export alert |
| `POST /organisation-data-requests/:requestId/download` | `organisation.export` (owner); open while suspended; not for support | `organisation.export_download` every time; bulk export alert |
| `POST /organisation-data-requests/deletion` | `organisation.deletion_request` (owner), typing the organisation name; open while suspended | `organisation.deletion_request` |
| `POST /organisation-data-requests/:requestId/withdraw` | `organisation.deletion_request` (owner); open while suspended | `organisation.deletion_withdraw` |
| `GET /admin/organisation-data-requests` | admin `organisation_data_request.read` (platform owner, support) | none (read) |
| Job `organisation.export` | queued by the owner's request | `organisation.export_ready` or `organisation.export_failed` as the system on the owner's behalf |
| Job `organisation.export_expire` | queued when the export is ready, to run 7 days later | `organisation.export_deleted` as the system |
