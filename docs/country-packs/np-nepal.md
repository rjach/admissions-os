# Source pack: Nepal (`np`)

Draft content for the pack files. Status: **unreviewed**. Confidence follows `research/nepal-regulation.md`. Nothing here ships until a Nepali lawyer has checked the regulatory items and two consultancies have checked the document list.

## Basics

| Item | Value |
|---|---|
| Currency | NPR |
| Languages | Nepali (Devanagari), English |
| Calendar | Bikram Sambat alongside Gregorian. Fiscal year runs mid-July to mid-July (Shrawan to Ashadh) |
| Regulator | Ministry of Education (name and structure changed in 2026; confirm) |
| Tax on service fees | VAT 13% `[L]` (`np.vat.standard_rate`; research section on payments, 7 December 2026) |

## Regulator duties (drives the compliance hub)

| Code | Duty | Cycle | Confidence |
|---|---|---|---|
| `np.licence` | Federal licence per office | Annual | `[M]` |
| `np.deposit` | Rs 2,500,000 per office | At licence and renewal | `[M]` |
| `np.counsellor` | Counsellor with bachelor's degree and recognised training | Ongoing | `[M]` |
| `np.agreement` | Written agreement before service, with required contents | Per student | `[M]` |
| `np.fee-channel` | Bank or digital only; receipt; VAT invoice | Per payment | `[M]` |
| `np.fee-publication` | Fee schedule on the website | Ongoing | `[M]` |
| `np.provider-check` | Institution accredited and authorised | Per provider | `[M]` |
| `np.noc-before-payment` | No tuition remittance before NOC | Per student | `[M]` |
| `np.quarterly-report` | Students sent, fees paid abroad, income received or outstanding | Quarterly | `[L]` |
| `np.annual-report` | Work report within 6 months of fiscal year end; audited accounts | Annual | `[L]` |
| `np.grievance` | Grievance mechanism | Ongoing | `[L]` |
| `np.retention` | Fee receipts 5 years; student records for the period abroad | Ongoing | `[L]` |

### Agreement contents

The template must state: fee; consultancy registration details; admission conditions; institution details; scholarships; all costs; refund policy `[M]` (`research/nepal-regulation.md` section 1). Any further contents need the gazette text first.

## Document types

| Code | Document | Issued by | Language | Notes |
|---|---|---|---|---|
| `np.citizenship` | Citizenship certificate | District Administration Office | Nepali | BS dates; front and back |
| `np.passport` | Passport | Department of Passports | English | Name and AD date of birth as printed on the passport |
| `np.birth_certificate` | Birth registration | Ward office | Nepali or English | |
| `np.see` | SEE or SLC marksheet and certificate | National Examinations Board | English | |
| `np.plus2` | +2 transcript, certificate, character certificate | NEB or board | English | |
| `np.bachelor` | Transcript, provisional or degree certificate | University | English | |
| `np.equivalence` | Equivalence certificate | Relevant authority | | For foreign qualifications |
| `np.english_test` | IELTS, PTE or other accepted test report | Test provider | English | Validity period from the destination pack |
| `np.relationship_cert` | Relationship verification | Ward office | Nepali, English | One per sponsor |
| `np.income_verification` | Annual income verification | Ward office | Nepali, English | |
| `np.tax_clearance` | Tax clearance | Tax office or ward | | |
| `np.name_verification` | Same-person or name variation verification | Ward office | | Resolves name findings |
| `np.dob_verification` | Date of birth verification | Ward office | | Resolves BS and AD findings |
| `np.bank_balance_cert` | Balance certificate | Bank | English | |
| `np.bank_statement` | Statement | Bank | English | Period set by destination pack |
| `np.loan_sanction` | Education loan sanction letter | Bank | English | |
| `np.loan_deed`, `np.mortgage_deed` | Loan and mortgage deeds | Bank, Land Revenue Office | Nepali | Mortgage deed needs an English translation (research section 4). Loan deed translation not stated |
| `np.property_valuation` | Valuation report | An engineer | English | |
| `np.land_ownership` | Land ownership certificate (Lalpurja) | Land Revenue Office | Nepali | Translation required |
| `np.salary_cert`, `np.business_reg`, `np.rental_agreement`, `np.pension`, `np.agri_income` | Income source evidence | Employer, registrar, ward | | |
| `np.ca_report` | Chartered accountant's income and net worth summary | CA | English | |
| `np.sponsor_letter` | Sponsorship or affidavit of support | Sponsor | English | Not in the pack: no source yet |
| `np.work_experience` | Experience letters | Employer | English | Not in the pack: no source yet |
| `np.marriage_cert` | Marriage certificate | Ward office | | Not in the pack: no source yet |
| `np.police_report` | Police clearance | Nepal Police | English | When the destination asks |
| `np.translation` | Notarised translation | Notary | English | Linked to its original |
| `np.noc` | No Objection Certificate | Ministry | | After offer |

## NOC stage

Inputs: citizenship, academic documents, offer letter (subject, level, duration), fee structure, photo. Fee NPR 2,000 `[M]`. Output: NOC number and date, stored on `noc_record`.

## Consistency parameters

- Name matching: compare romanised names with tolerance for common variants; any difference is a finding to resolve, with `np.name_verification` as the usual resolution.
- BS to AD conversion: convert and compare; a difference of any size is a finding.
- Relationship chain: sponsor names in relationship certificates must match the names on the student's and sponsor's citizenship certificates.
- Translation linkage: every Nepali-language document used as evidence needs a linked translation.

## Report templates

`np-quarterly`: students sent abroad in the period (name, destination, institution, level, course, date); fees paid to foreign institutions (amount, date, bank); income from foreign institutions (received, outstanding). Layout to be matched to the ministry's actual form when obtained.

## Not in the pack: no source yet

Removed from the draft pack on 6 December 2026 because no research file supports them. Each needs a source before it returns.

| Rule | Would require | Condition it had |
|---|---|---|
| `np-au-sponsor-letter` | `np.sponsor_letter` | Student has sponsors |
| `np-au-marriage` | `np.marriage_cert` | Student is married |
| `np-au-study-gap-work` | `np.work_experience` | Study gap with work history |

Also not in the pack: a translation of the citizenship certificate for the visa file, and of the loan deed. Section 4 of `research/nepal-regulation.md` states a translation only for the mortgage deed.

## To confirm before release

1. Gazette text of the 2083 regulations.
2. Ministry report form and submission method.
3. Document list with two consultancies and one bank loan officer.
4. Whether e-signature satisfies the agreement duty.
