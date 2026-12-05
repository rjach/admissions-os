# Vision and scope

## Goal

Build the operating system a study-abroad consultancy runs on, from first enquiry to final commission, starting with Nepali consultancies sending students to Australia.

**Business target:** USD 10,000 MRR.
**Quality bar:** a consultancy can pass a ministry inspection and a provider audit from what is in the system, and no student document leaks.

## The one-sentence product

Admissions OS takes in enquiries from WhatsApp, collects and checks student documents, tracks every application and visa step against country rules, keeps the consultancy compliant with its regulator, and reconciles the commission each institution owes.

## Why now

Three things happened in 2026 (details in `research/`):

1. Australia put Nepal at Evidence Level 3 and refused about 64% of offshore applications.
2. Nepali police opened fraud cases against dozens of consultancies.
3. Nepal's 2083 regulations require a Rs 2.5 million deposit per office, written student agreements, bank-only fees and quarterly reports.

Consultancies now compete on file quality and provable compliance. Existing CRMs record activity. They do not check a bank statement, produce a ministry report or know that an onshore transfer no longer earns commission.

## Who it is for

- **Primary:** licensed consultancies in Nepal with 3 to 50 counsellors, one to ten branches, sending students to Australia.
- **Second:** sub-agent networks and master agents in Australia who receive files from South Asian sub-agents.
- **Later:** India, Bangladesh, Nigeria, Vietnam as source markets; UK, Canada, Japan, USA as destinations.

## Product principles

1. **Do the work, not just track it.** Each module must remove a task: a document chased, a field typed, a report compiled, a claim calculated.
2. **Humans decide.** AI extracts, compares, drafts and flags. A named person approves anything that leaves the building or affects a student.
3. **Honest files only.** The product makes genuine applications better. It never helps a weak or false application look genuine.
4. **Compliance is a feature the owner can see.** Licence status, agreement coverage, receipt coverage and report readiness are on the dashboard.
5. **WhatsApp is where the work starts; the portal is where documents live.**
6. **Rules are data.** Country requirements live in versioned country packs with sources and review dates, not in code.
7. **Tenant isolation and audit from the first commit.** See `08-security-soc2.md`.

## In scope

| Area | Scope for the first corridor |
|---|---|
| Leads | WhatsApp inbox, web forms, Facebook lead ads, walk-ins, referral tracking |
| Students | Profile, family and sponsors, education, tests, timeline, tasks |
| Student portal | Invite, consent, profile, document upload, agreement signing, status, receipts |
| Documents | Vault, checklists, AI extraction, cross-document consistency flags, translations, expiry |
| Courses and partners | Provider and course records, partner agreements, commission terms |
| Applications | Stages from shortlist to CoE, provider GS screening, application pack |
| Visa | Checklist tracking per country pack, NOC, medical and biometrics, outcome |
| Money | Student fees with receipts and VAT invoices, commission claims and reconciliation, sub-agent splits |
| Compliance | Licence and deposit register, counsellor register, agreements, grievance register, ministry reports |
| After arrival | Check-ins, visa expiry, course changes, continuing commission |
| Admin | Branches, roles, audit log, billing, data export and deletion |

## Out of scope: never build

These are permanent. An agent asked to build one must stop and say so.

| Never | Why |
|---|---|
| Visa outcome prediction, approval scores, "chances" | Immigration advice and guarantee territory; destroys trust when wrong |
| Advice on what to say to get a visa | Immigration assistance under Australian law; providers ban it |
| Generating, editing or "enhancing" evidence documents (bank statements, letters, certificates) | Document fraud |
| One-click AI-written GS or SOP statements | Universities reject AI-written statements; students get refused |
| Fraud verdicts ("this document is fake") | We cannot know; a wrong accusation harms a student. We flag inconsistencies for a human |
| Bots that log in to provider or government portals with stored passwords | Breaches portal terms; credential risk |
| Auto-submitting anything to a provider or government | A human submits |
| Taking payments from students on behalf of consultancies | Makes us a payment intermediary; breaks merchant-of-record rules |
| Unsolicited bulk WhatsApp | Meta policy and account bans |
| Selling or sharing student data, lead marketplaces | Privacy law and trust |
| Training models on customer or student data | Privacy law, Meta terms, trust |
| Accounting or tax filing | Out of our competence. We export to accountants |

## Out of scope for now

Student-facing marketplace or course search; native mobile apps; test-prep class management; accommodation and flights; payments to institutions; destinations other than Australia; languages other than English and Nepali.

## Success measures

| Measure | Target for the first 10 customers |
|---|---|
| Time from enquiry to complete file | Down 40% against the customer's own baseline |
| Files returned by providers for missing or inconsistent documents | Down 50% |
| Ministry quarterly report | Produced in under 10 minutes |
| Agreement and receipt coverage | 100% of active students |
| Commission claimed versus owed | 98% or better, measured at reconciliation |
| Weekly active counsellors | 80% of seats |
| Security | Zero cross-tenant incidents; zero documents in logs |
