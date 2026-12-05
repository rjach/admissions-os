# Workflows

The life of one student, Nepal to Australia, and what the system does at each step. Items marked **Gate** block the next stage until a named person completes them.

## The whole journey

```
Enquiry → Counselling → Onboarding → Documents → Shortlist → Application
   → Provider GS check → Offer → NOC → Fee payment → CoE → OSHC, medical, biometrics
   → Visa lodged → Decision → Pre-departure → Arrival → Continuing support → Commission
```

## 1. Enquiry

**Trigger:** WhatsApp message, Facebook lead form, website form, walk-in, phone, referral.

**System**
- Creates or matches a lead by phone number. Duplicate phone numbers merge, never fork.
- Records the source and the campaign.
- Assigns by routing rule and starts a response timer.
- For WhatsApp: opens the 24-hour service window; suggests a first reply in the lead's language.

**Counsellor:** qualifies the lead: level sought, last qualification and grade, English test status, budget, preferred intake, sponsor.

**Edge cases:** the same student enquires at two branches; a parent enquires for a child; the enquiry arrives at 1am; the number belongs to a referrer, not the student.

## 2. Counselling

**System:** shows courses the student appears to qualify for from the course records (entry grades, English score, budget). Shows total first-year cost in NPR using the funds worksheet from the Australia pack.

**Counsellor:** discusses options. Notes what was advised.

**Recorded:** every piece of advice given, with time and author. This is the owner's defence if a student later claims they were misled.

**Forbidden in the product:** any statement about visa likelihood.

## 3. Onboarding

**Trigger:** the student decides to proceed.

**System**
- Counsellor enters the student's email or phone and sends a portal invite.
- Student verifies with a one-time code and chooses a language.
- **Gate: consent.** The student reads and accepts the consent notice, with a separate acceptance for sending data abroad.
- **Gate: service agreement.** Generated from the consultancy's template with the fee, services, institution details and refund terms the 2083 rules require. Student signs in the portal or on paper (scan uploaded). No application step unlocks before this.
- Fee invoice issued if the consultancy charges one. Payment is by bank or digital channel into the consultancy's account; finance records the reference and issues the receipt. No cash option exists in the product.

**Edge cases:** student under 18 (guardian consent and signature); student without email (phone-only login); student withdraws consent later (processing stops, retention rules apply).

## 4. Documents

**System**
- Builds the checklist from the country packs and the student's situation: funding route (loan, savings, mixed), each sponsor and their income types, marital status, dependants, study gaps, previous visas or refusals.
- Student uploads from the phone camera or files. The portal checks blur, cropped edges and page count before accepting.
- Each document goes through the processing pipeline (`07-ai-system.md`): classify, extract fields, compare across documents.
- Findings appear in the review queue, written as observations: "Date of birth on citizenship (2059-04-12 BS = 2002-07-28 AD) differs from passport (1 August 2002)."

**Documentation officer**
- Opens each finding beside the document image.
- Marks it resolved (with a note), requests a corrected document, or accepts it as a genuine variation with supporting proof.
- **Gate: file approval.** A named person approves the file as complete and consistent.

**Edge cases:** Nepali-language originals with notarised translations; one PDF containing several documents; documents that expire (passport, English test, medical); a sponsor uploading directly; a document received on WhatsApp.

**Never:** the system does not alter a document, and does not label a document as fake.

## 5. Shortlist and application

**System**
- Checks the provider record before anything is sent: agreement in force, CRICOS code present, accreditation evidence on file. **Gate:** applications cannot be created for a provider without these.
- Builds the application pack: every field the provider's form asks for, in order, with copy buttons, and the documents renamed to the provider's convention in one zip.

**Counsellor:** submits on the provider's portal in their own session. Records the application ID.

**Branch manager: Gate.** Approves before submission if the consultancy requires it.

## 6. Provider GS check and offer

**System**
- Tracks provider requests (extra documents, GS form, interview) with due dates.
- GS workspace (`07-ai-system.md`): the student answers guided questions in their own words; the coach lists unsupported claims and gaps; nothing is written for the student.
- Records the offer: conditional or unconditional, conditions, fee, deposit, acceptance deadline, scholarship.

**Edge cases:** offer lapses; course is full and the provider proposes another; provider has passed 80% of its allocation, so visa processing will be slower.

## 7. NOC and fee payment

**System**
- Assembles the NOC pack from documents already in the vault.
- Tracks status: applied, issued, with the NOC number and date.
- **Gate:** the tuition payment task stays locked until the NOC is recorded, because the bank will not remit without it.
- Records the remittance (bank, date, amount, reference).

## 8. CoE and visa preparation

**System**
- Records the CoE number and course dates.
- Tracks OSHC (provider, policy period), medical (date, reference), biometrics (date).
- Funds worksheet: tuition for 12 months, living costs, travel, dependants, compared with the evidence on file. Figures come from the Australia pack with their source and review date shown.
- Final consistency run across the whole file.

**Documentation officer: Gate.** Signs off the file as ready to lodge.

**Lodgement:** done by the student or the consultancy in ImmiAccount. The system stores the lodgement date and reference. For Australian tenants the visa stage requires a responsible registered migration agent on the record.

## 9. Decision

- **Granted:** grant date, visa expiry, conditions. Pre-departure checklist starts.
- **Request for information:** deadline task created.
- **Refused:** refusal reasons captured in categories. These feed the owner's quality dashboard. The student's refund entitlement under the agreement is calculated and shown to finance.

## 10. Arrival and continuing support

- Check-in tasks at arrival, census date, end of first term.
- Reminders before visa expiry and course end.
- Course change or provider transfer: recorded. **Rule:** if the student is onshore and transfers to another provider after 31 March 2026, the system marks commission on the new enrolment as likely not payable and shows the rule.
- Grievances from students abroad go to the grievance register.

## 11. Commission

```
Offer accepted → Expected → (census date passes, student enrolled, fees paid) → Claimable
   → Claimed (invoice sent) → Received (bank credit matched) → Closed
                                   ↘ Short-paid / Disputed / Overdue
Deferred, withdrawn or transferred → Adjusted or cancelled
```

**System**
- Creates an expected commission line when an offer is accepted, from the provider's terms: rate, tuition base (after scholarship), instalments per study period, GST treatment.
- Moves lines to claimable when the provider's conditions are met; finance confirms enrolment.
- Builds the claim in the provider's format, per intake.
- Finance enters or imports bank credits; the system proposes matches and shows the difference.
- Calculates sub-agent and referrer shares from received amounts and produces statements.
- Lists every student with a CoE and no claim line. That list is the leak.

## 12. Compliance cycle (the consultancy itself)

| When | What the system does |
|---|---|
| Daily | Flags active students without a signed agreement, fees without a receipt, staff without qualification records |
| 90, 60, 30 days before licence expiry | Renewal reminders with the document pack |
| Each quarter | Drafts the report: students sent, fees paid to foreign institutions, income received and outstanding |
| Fiscal year end | Drafts the annual work report; exports fee and commission ledgers for the auditor |
| Any time | Inspector view: read-only access to licence, agreements, receipts, student register, grievances |

## 13. Staff changes

When a counsellor leaves: the owner deactivates the account, sessions end immediately, students are reassigned in bulk, and the WhatsApp history stays with the consultancy because it is on the office number.

## 14. Data requests

- Student asks for their data: export generated from the portal.
- Student asks for deletion: the system checks legal retention (fee receipts for five years, records for the period abroad), deletes what it can, restricts the rest, and records the decision.
- Consultancy leaves: full export, then deletion on a stated schedule.
