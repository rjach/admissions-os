# Templates and forms

Researched 5 December 2026. The founder decided not to wait for real documents from consultancies: use published examples where they exist, design a sensible default where they do not, and replace it when a real one is seen.

Each template below is a **default the customer can edit**, not a statement of what the law or a university requires.

## 1. Commission terms (agent agreement)

Published agreements were found and read. Confidence in the structure: `[M]` (several independent examples agree). None is from a university a Nepali consultancy named to us.

| Source | What it shows |
|---|---|
| University of Wollongong template, version 7, 2013 (T1) `[P]`, old | Commission is "a percentage of gross Relevant Tuition Fee payable, or a set amount", set in an attachment. Based on the fee actually paid, so discounts reduce it. Paid only after the university has received the fee. Nothing if the student withdraws before census date. One invoice number per student. Paid only to the agent's own named bank account. No commission sharing with the student. Different timing by course type (English courses within 4 weeks of enrolment) |
| The Hutchins School agreement, January 2024 (T2) `[P]` | Rates by year: 25% first year, 15% second, 10% third and later. Claimed per semester. Conditions: fees paid, student commenced, one term of satisfactory progress. Invoice must carry student ID, name, start date, rate, period and AUD amount. Paid within 30 days. Sub-contractors need consent |
| University of East Anglia, clauses released under FOI, October 2025 (T3) `[P]` | Agent sends a list of students within 8 weeks of course start; university checks registration; agent then invoices. No commission after the second academic year. Commission repaid if the student withdraws in the first semester. Disputes between two agents split at the university's discretion |
| NACAC guidance on agent contracts (T4) | Agreements should say what happens if the student does not complete the year |
| Australian National Code, Standard 4.7 (A25, existing) | No commission for onshore transfers accepted after 31 March 2026 |

### Fields the product needs (default design)

**Per provider agreement:** provider, start and end date, renewal reminder, territory, courses covered, sub-agents allowed (yes, no, with consent), the document itself.

**Per rate rule** (an agreement can have several): applies to (course level or named courses), basis (percentage or fixed amount), percentage of what (tuition actually paid; first study period, first year, or each year), year number it applies to, bonus tiers by student count (optional), tax treatment (GST or VAT inclusive, exclusive, not applicable), currency.

**Per payability rule:** what must be true before a claim (fee received by provider; student enrolled at census date; one term completed), claim period (per term, semester, year), claim window in weeks after the trigger, what happens to late claims (forfeit, discretion), payment days after invoice.

**Exclusions** (checkboxes with a note): onshore transfer, withdrawn before census, scholarship or sponsored student, deferred, student applied directly, another agent on record.

**Clawback:** whether commission is repaid on withdrawal or refund, and within what period.

**Claim invoice contents:** agent invoice number, date, student ID, student name, course, start date, period claimed, rate, amount, bank details. One invoice per student or one per intake, set per provider.

A free-text "other terms" field covers what the structure misses. The interviews will show which fields real agreements use.

## 2. Quarterly report to the ministry (Nepal)

**No official form was found** `[L]`. A second search on 5 December 2026 returned only law-firm summaries of the duty. The duty itself is still reported by a single type of source (N-series in `nepal-regulation.md`): each quarter, students sent abroad, fees paid to foreign institutions, and income received or not received from them.

### Default design, until the ministry's form is seen

One report per office per fiscal quarter (Nepali fiscal year, BS dates shown with AD).

1. **Office details:** name, licence number, licence expiry, address, quarter.
2. **Students sent abroad this quarter**, one row each: student name, citizenship or passport number, destination country, institution, course and level, intake, NOC number and date, visa outcome date.
3. **Payments to foreign institutions:** date, institution, purpose, amount and currency, bank and reference, NOC number it relates to.
4. **Income from foreign institutions:** institution, period, amount invoiced, amount received, currency, bank reference, amount outstanding.
5. **Service fees received from students:** total, VAT, number of receipts. (Not confirmed as required; included because the regulations also require receipts and published fees.)
6. **Totals and declaration:** signed by the licence holder.

Exports: PDF for signing, and a spreadsheet, so the figures can be retyped into whatever system the ministry uses.

**Wording rule:** call it "quarterly report worksheet" in the product and in marketing. Do not say "ministry format" or "ministry-ready" until the real form has been read.

## 3. Student service agreement (Nepal)

**No Nepal-specific template was found** `[L]`. Secondary sources say the 2083 regulations require a written agreement, formal receipts and publicly disclosed fees (edusanjal, T5), and a consumer guide lists what a proper agreement contains: services, fees, timelines and cancellation terms (T6). One Nepali consultancy publishes a refund schedule by timing (T7); it is one firm's policy, not a standard.

### Default design

Bilingual, Nepali first, each consultancy edits it and their lawyer approves it.

1. Parties: consultancy name, licence number, office; student; parent or sponsor where the student is under the age the consultancy's lawyer advises.
2. Services included, as a checklist: counselling, application to named providers, document guidance, visa file preparation, NOC help, pre-departure briefing.
3. Services not included, and a plain statement: no visa or admission outcome is promised.
4. Fees: each item and amount from the published fee schedule, VAT, when each is due. Third-party costs listed separately as paid by the student directly.
5. Payment: by bank or digital channel only, receipt for every payment.
6. Refunds: a table by stage, filled in by the consultancy. No default percentages are supplied by us.
7. The student's duties: true documents and information; the consultancy may stop work if not.
8. Documents and data: what is collected, why, who it is sent to abroad, how long it is kept, how to ask for a copy or deletion.
9. Complaints: the consultancy's grievance contact and steps.
10. Signatures and date (BS and AD).

Open with counsel: whether an electronic signature satisfies the written-agreement duty (L2).

## What would change these

A real ministry form, a real agreement from a provider Nepali consultancies use, or the gazette text. When one arrives, run `research-update`.
