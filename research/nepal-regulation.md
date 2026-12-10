# Nepal: regulation and practice

As of 5 December 2026. Confidence tags are explained in `README.md`. Source numbers refer to `sources.md`.

## 1. The 2083 consultancy regulations (the biggest finding)

On 8 July 2026 the Cabinet approved new regulations for educational consultancies, published in the Nepal Gazette on 2083/03/25 (9 July 2026) `[M]` (N1–N4). The name varies by source; the most common English rendering is *Educational Consultancy, Language Teaching and Preparation Classes (Operation and Management) Regulations, 2083*.

This changes the product. Before July 2026 a consultancy needed a CRM. Now it needs a system that proves compliance, because the licence and a Rs 2.5 million deposit depend on it.

### What the rules require

| Area | Requirement | Confidence | Product consequence |
|---|---|---|---|
| Licence | Federal Ministry of Education licence only; provinces cannot license consultancies. Valid one year, renewed annually | `[M]` | Licence register with expiry and renewal reminders per office |
| Security deposit | Rs 2,500,000 per main office and per branch. Existing firms pay at renewal. Cash or bank guarantee (sources differ) | `[M]` | Per-branch pricing matches how owners now think about cost |
| Licence fee | Rs 50,000 main office. Branch fee Rs 50,000 or Rs 20,000 (sources disagree). Renewal Rs 25,000 or Rs 50,000 (sources disagree) | `[L]` | Do not print these numbers in the product until the gazette text is read |
| Renewal window | Apply 1 or 2 months before expiry (sources disagree). Late renewal within 3 months with Rs 10,000 fine, then automatic cancellation | `[L]` | Reminder schedule starts 90 days out to be safe |
| Counsellor | At least a bachelor's degree and recognised counselling training. One source says "or" | `[M]` | Counsellor register storing degree and training certificates |
| Written agreement | Signed before any service. Must state fee, registration details, admission conditions, institution details, scholarships, all costs, refund policy | `[M]` | Agreement template, e-signature, and a hard gate: no service steps until signed |
| Fees | Bank or digital channel only. Cash prohibited. Receipt for every payment. VAT invoice. Fees published on the website. Same fee for the same service | `[M]` | Fee schedule, receipt and VAT invoice generation, payment channel recorded, no cash option |
| Reporting | Quarterly report on students sent, fees paid to foreign institutions, income received. Annual work report within 6 months of fiscal year end. Annual audited accounts. Electronic entries into a ministry system | `[L]` one law firm | One-click quarterly report. This is the feature owners will pay for |
| Records | Fee receipts kept at least 5 years. Student records kept for the period abroad | `[L]` one law firm | Retention policy per record type |
| Foreign institutions | Must be accredited and authorised to enrol international students. Agreements shown to the ministry on request. Payments to institutions only by bank, and only after the NOC | `[M]` | Partner register with accreditation evidence (CRICOS code for Australia) |
| Grievances | Must maintain a grievance mechanism for students abroad | `[L]` | Grievance register with status and resolution |
| Grading | Consultancies graded A, B or C on outcomes, service quality and complaints | `[M]` | Dashboard showing the inputs to the grade |
| Liability | Consultancy pays compensation if a student is stranded through negligent or misleading advice. Deposit can be forfeited for fraud, misleading information, tax failures | `[M]` | Audit trail of what advice was given and when. This protects the owner |
| Ownership | No foreign investment. Existing foreign-owned firms have one year to become fully domestic | `[M]` | Affects us: sell to Nepali consultancies as a vendor, never take equity |
| Premises | Own building or 3-year lease; accessibility, fire safety, other standards | `[M]` | Document store for premises evidence at renewal |

### Unresolved

- Exact fee schedule, renewal lead time, deposit form. Sources disagree.
- Whether the "ministry system" for electronic entries has an API or file format. If it does, exporting to it is a strong feature. If it is a web form, we generate a report that mirrors the form.
- The ministry itself. Wikipedia reports MoEST was split on 13 May 2026 into a Ministry of Education and Sports and a Ministry of Science, Technology and Innovation `[L]`. Refer to "the Ministry of Education" in the product until confirmed.
- The reporting duties come from a single law-firm guide. Confirm before promising a "ministry-ready report".

## 2. Enforcement climate

- About 1,500 consultancies operate; 924 had renewed with the ministry as of July 2026 `[M]` (N1).
- January 2026: six operators arrested over a UAE study scam involving unaccredited institutions `[M]` (N7).
- May 2026: cases opened against 68–69 Kathmandu consultancy operators for financial fraud; fake government seals seized `[M]` (N8).
- June 2026: 18 operators of 15 unregistered consultancies arrested `[M]` (N9).
- The ministry publishes a list of renewed consultancies and tells students to use only those `[M]`.

Reading: the honest consultancies are scared of being lumped in with the fraudulent ones, and they have a new compliance bill. A product that makes a consultancy provably clean has a buyer.

## 3. NOC (No Objection Certificate)

A student needs an NOC from the ministry to remit tuition abroad through a bank `[M]` (N5, N6).

| Item | Detail | Confidence |
|---|---|---|
| Portal | noc.moest.gov.np (may change after the ministry split) | `[M]` |
| When | After an offer letter from the foreign institution | `[M]` |
| Fee | NPR 2,000, paid online (eSewa, Khalti, ConnectIPS, bank) | `[M]` |
| Processing | 1 to 7 working days, no guarantee | `[L]` |
| Documents | Citizenship certificate, SEE and +2 transcripts (and higher as relevant), offer letter stating subject, level and duration, fee structure, photo; equivalence certificate for foreign qualifications. PDFs | `[M]` |
| Volume | 117,805 NOCs in FY 2024/25. Five-year totals: Japan 156,407, Australia 127,916 | `[M]` (N10) |

Product consequence: NOC is a checklist stage with its own document pack built from documents already in the vault. We do not submit to the NOC portal. We assemble the pack and track status.

## 4. Financial evidence in practice

What Nepali students typically assemble for an Australian application. This is industry practice `[L]`; confirm the list with two consultancies before building the checklist.

- **Education loan route:** sanction letter from an A-class bank, loan deed, mortgage deed with English translation, property valuation by an engineer, disbursement evidence.
- **Savings route:** bank balance certificate and statements showing funds held for a period (three months is commonly cited).
- **Income evidence for sponsors:** salary certificates and bank credits, business registration and tax clearance, rental agreements, agricultural or pension income letters, often summarised in a chartered accountant's report.
- **Ward office documents:** relationship verification certificates (student to each sponsor), annual income verification, tax clearance for property, birth-date and name-variation verification, usually in English.
- **Identity:** citizenship certificate, passport, birth certificate where issued.
- **Academics:** SEE, +2, bachelor's transcripts, character and provisional certificates, with equivalence where needed.

Why this matters for AI checks: most refusals and provider rejections trace to inconsistencies across these documents (name spellings, dates of birth in BS versus AD, income that does not support the loan, funds that appear overnight). Cross-document consistency is the highest-value check we can build.

Nepal specifics the system must handle:

- **Bikram Sambat dates.** Documents carry BS dates; destination forms need AD. Store both, convert with a tested library, and show both in review.
- **Name variation.** One person can appear with different romanisations across citizenship, passport and transcripts. Treat it as a flag to resolve, not an error.
- **Devanagari documents.** Citizenship certificates and ward letters are in Nepali; translations are notarised. Link every translation to its original.

## 5. Privacy and data law

- **Individual Privacy Act 2075 (2018)** and **Privacy Regulation 2077 (2020)** `[M]` (N11–N13). Consent is required before collecting or processing personal information. The regulation reportedly requires consent to state purpose, scope, recipients and retention period `[L]`.
- No dedicated data protection authority; enforcement is through courts and criminal penalties `[M]`.
- Cross-border transfer: sources conflict. Some say there is no framework, others say consent plus adequate protection is needed, one reports a 2025 change `[L]`. Safe position: explicit, separate consent for transfer abroad, named recipients, and a record of that consent.
- A comprehensive data protection bill has been discussed `[L]`. Design for GDPR-grade duties now so a new law does not force a rebuild.
- **Electronic Transactions Act 2063** recognises electronic records and digital signatures `[L]`. Confirm with a lawyer that a click-to-sign agreement satisfies the "written agreement" duty in the 2083 rules. Until confirmed, support a printed, wet-signed and scanned copy as an alternative.
- **Consumer Protection Act 2075** penalises misleading advertising and hidden fees `[L]` (N2).

## 6. Money rules that affect our own business

- Foreign earnings must arrive through the banking system and be reported to Nepal Rastra Bank `[M]` (N14).
- Nepali businesses pay foreign SaaS with prepaid dollar cards capped at about USD 3,000 a year for IT users and USD 5,000 for IT exporters; older coverage cites USD 500 `[L]` (N15). A consultancy is not an IT company, so its access is likely lower.
- Stripe and PayPal do not operate for Nepali merchants; gateway licensing rules are still at policy stage `[M]` (N16).

Consequences:

1. **Nepali customers cannot reliably pay a USD card subscription.** A $199 monthly plan would use most or all of a small firm's annual dollar allowance, if it has one. Bill Nepal in NPR, from a Nepali entity, by bank transfer, ConnectIPS or Fonepay, with a VAT invoice.
2. **Dodo Payments is for customers outside Nepal.** Nepal is on Dodo's merchant list, so a Nepali founder can receive payouts `[H]` (I3), by USD SWIFT. (Dropped by the founder on 10 December 2026: billing is by hand, by NPR invoice. Kept as research.)
3. VAT at 13% applies to service fees `[L]` (as of 7 December 2026). Section 7(1) set a single 13% rate in the 2011 amendment `[H for 2011]` (N19); the current consolidated Act and Schedule 1 could not be read (IRD page N23 had no readable text, the Law Commission site returned 404). Finance Act 2083 added a 5% rate for ride-sharing and electricity only `[M]` (N20, N21); reports disagree on its start date and section number. The 2011 text names educational consultancy among businesses that must register for VAT, which points to taxable, not exempt. The service threshold is reported as NPR 30 lakh `[L]` (N22). Confirm exemption and threshold with a Nepali accountant. Pack figure `np.vat.standard_rate`.
