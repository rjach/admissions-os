# Destination pack: Australia (`au`)

Draft content for the pack files. Status: **unreviewed as a whole**. Standard visa charges and English scores were checked against primary sources on 11 December 2026; living costs and other rules still need review. Confidence follows `research/australia-regulation.md`.

## Basics

| Item | Value |
|---|---|
| Currency | AUD |
| Visa | Student visa, subclass 500 |
| Provider registration | CRICOS provider and course codes |
| Regulators | Department of Home Affairs (visa); Department of Education, TEQSA and ASQA (providers and agents) |

## Figures (`figures.json`)

| Code | Value | Effective | Confidence |
|---|---|---|---|
| `au.vac.primary` | AUD 2,500 | 1 July 2026 | `[H]` (A30) |
| `au.vac.additional.adult` | AUD 1,530 | 1 July 2026 | `[H]` (A30) |
| `au.vac.additional.child` | AUD 500 | 1 July 2026 | `[H]` (A30) |
| `au.vac.onshore` | AUD 1,500 per applicable applicant, with exemptions | 28 November 2026 | `[H]` (A32) |
| `au.living.student` | AUD 29,710 per year | | `[M]` |
| `au.living.partner` | AUD 10,394 per year | | `[M]` |
| `au.living.child` | AUD 4,449 per year | | `[M]` |
| `au.income.alternative` | Deferred, not in the pack: the research row has no source ID (AUD 87,856 annual income, single applicant) | | `[M]` |
| `au.schooling.child` | Deferred, not in the pack: to confirm | | none |
| `au.travel.allowance` | Deferred, not in the pack: to confirm | | none |
| `au.gs.word_limit` | 150 words per answer | 23 March 2024 | `[M]` |
| `au.npl.2027` | 295,000 new commencements | 2027 | `[H]` |
| `au.commission.onshore_transfer_ban_from` | Acceptances after 31 March 2026 | | `[M]` |

## Application rules from 2 October 2026 (`application-rules.json`)

Added 5 December 2026. The Home Affairs application and family pages were checked on 11 December (A33). The family rule summary is `[H]`; the detailed onshore exception list remains `[M]` pending a second review. Detail is in `research/australia-regulation.md`.

## English scores (`english-scores.json`)

Home Affairs' subclass 500 table (A31) supplies minimum overall scores for tests taken before and after 7 August 2025, with separate columns for eligible accompanying programs. The pack keeps these dated rows apart. A provider's own minimum is entered by staff on its provider record with a source URL and checked date.

| Key | Rule | Product behaviour |
|---|---|---|
| `au.apply.location` | Current subclass 500 holders, and holders of a listed set of other visas, must apply from outside Australia unless an exemption applies | Student visa checker states the rule and lists the exemptions; it never decides whether one applies to a student. Visa board shows "offshore only" |
| `au.apply.onshore_exemptions` | Defence or Foreign Affairs; school; doctoral; provider default; completing current course; progression to one higher-level course | Checker lists every exemption as written. It never matches an exemption to a student; a person decides (open question L12) |
| `au.family.include` | Limited exceptions include PhD, sponsorship, scholarship, eligible Pacific or ASEAN applicants, and some family already on a current Student visa; included applicants lodge from the same location | Family members are off by default; a person must check the applicable exception |
| `au.family.subsequent` | A current Student visa holder cannot add family to that granted visa as subsequent entrants | Portal and templates never say a partner "can follow later" on the granted visa |
| `au.apply.transition` | Applications made before 2 October 2026 follow the old rules | Rule set chosen by lodgement date |

Add to the wording filter: claims that a spouse or child can accompany or join a student, unless an exception is recorded on the file.

## Stages (`stages.json`)

**Application:** preparing → submitted → provider GS check → conditional offer → unconditional offer → accepted and deposit paid → CoE issued. Side states: deferred, withdrawn, rejected by provider, offer lapsed.

**Visa:** evidence gathering → OSHC arranged → health examination → biometrics → ready to lodge → lodged → further information requested → granted or refused or withdrawn.

## Funds worksheet

```
required = tuition for first 12 months (less amounts already paid, with receipts)
         + living costs (student + partner + children, as applicable)
         + school fees for school-age dependants
         + travel
evidence = accepted funds on file (loan sanctioned, deposits, other accepted forms)
shortfall = required − evidence
```

Displayed in AUD and NPR with the exchange rate, its date and its source. The worksheet shows each figure's source and review date. It is a calculation aid; the screen says so.

## Corridor overlay: Nepal to Australia

- Evidence Level 3 since 8 January 2026 `[M]`: financial capacity and English evidence are required with the application. The checklist marks English evidence as required. Financial documents are required for the student's funding route once it is recorded; until then the financial rules show as undetermined, with the funding route as the fact to collect.
- Refusal rates are high. The product does not display or estimate them for a student. The owner's dashboard shows the consultancy's own outcomes only.

## Genuine Student questions (`gs.json`, not built yet)

Topics, to be replaced with the exact text from the live form:

1. Current circumstances: ties to family, community, employment and economic situation.
2. Why this course, and why Australia with this provider.
3. How completing the course will benefit the applicant.
4. Any other relevant information.

Additional questions apply to applicants who have studied in Australia before or hold another Australian visa.

Provider GS forms differ. Store each provider's own form requirements on the provider record.

## Consistency parameters

- English test validity at lodgement: to confirm (commonly two years).
- Passport validity: flag if it expires before the course end date.
- Funds history: flag large credits within a configurable window before the certificate date. The window is a consultancy setting with a pack default; this is a review prompt, not a requirement stated by Home Affairs.
- Study gap: flag study gaps over a configurable length.
- Course progression: flag when the proposed course is at a lower level than the highest completed qualification.

## Agent rules (`agent-rules.json`)

| Code | Rule | Product behaviour |
|---|---|---|
| `au.agent.no-immigration-assistance` | Only registered migration agents and legal practitioners may give visa advice | No advice features. Australian tenants record a responsible registered agent on visa cases |
| `au.agent.no-guarantee` | No guarantees of visa or migration outcomes | Blocked wording in templates and AI output |
| `au.agent.no-inducement` | No gifts, vouchers, cash or rewards to induce enrolment or transfer | Blocked terms in templates |
| `au.agent.onshore-transfer` | No commission where the student was onshore and accepted after 31 March 2026 | Commission line flagged `likely_not_payable`, with reason and source. A named person confirms it; never set to `not_payable` automatically |
| `au.agent.conflicts` | Declare conflicts of interest | Conflict register |
| `au.provider.registered` | Provider and course must be CRICOS-registered | Provider gate |

## Commission model

Terms are per provider, never global. A `commission_term` holds: rate; base (tuition after scholarship, excluding non-tuition fees); instalments (per study period or annual); payable condition (enrolled at census date, fees paid); number of periods or years covered; GST treatment; invoice format and deadline.

## To confirm before release

1. All figures against Home Affairs.
2. GS question text from the live form.
3. Exceptions in Standard 4.8 to the onshore transfer ban.
4. The full October 2026 onshore and family exception lists against the Home Affairs pages (A33). The onshore charge amount itself is confirmed (A32), but exemptions must be checked for each applicant.
5. English exemptions and eligible pathway programs against the legislation (A31).
6. Health examination and biometrics steps for applicants in Nepal.
7. Three real agent agreements for commission term variety.
8. The deferred figures: `au.income.alternative` (needs a source ID), `au.schooling.child` and `au.travel.allowance` (need values).
