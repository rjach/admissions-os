# Country packs

Rules differ by country and change often. In 2026 alone Australia changed Nepal's evidence level, the visa fee and the family rules, and Nepal rewrote its consultancy regulations. So rules are data, kept in versioned packs with sources, and never written into module code.

## Two kinds of pack

| Kind | Describes | First packs |
|---|---|---|
| **Source pack** | The country where the consultancy and student are: regulator duties, local documents, calendars, languages, currency, tax on fees | `np` Nepal |
| **Destination pack** | The country the student is going to: visa stages, evidence rules, funds, agent rules, commission rules | `au` Australia |

A student's checklist comes from a **corridor**: source pack plus destination pack, plus a small corridor overlay (for example "Nepal to Australia: Evidence Level 3 means full financial and English evidence up front").

## What a pack contains

```
packs/au/
  pack.yaml            code, version, effective_from, reviewed_by, reviewed_on, next_review
  sources.yaml         every source with URL, type (primary/secondary), retrieved date
  stages.yaml          visa and application stage definitions
  document-types.yaml  types, fields to extract, validity rules, names in each language
  checklist-rules.yaml conditions → required documents
  figures.yaml         amounts and thresholds, each with source ID and confidence
  consistency.yaml     parameters for checks (for example test validity period)
  agent-rules.yaml     rules that affect behaviour (for example onshore transfer ban date)
  templates/           letters, notices, report layouts
  i18n/                en.json, ne.json
```

## Rules for packs

1. **Every figure has a source ID, a retrieved date and a confidence.** A figure with secondary-only sourcing is shown in the product with "check the official site" and a link.
2. **Packs are versioned.** A visa case or worksheet stores the pack version it used. Changing a pack never rewrites history.
3. **Packs have a review date.** A pack past its `next_review` shows a banner to staff and raises an internal alert. Default review cycle: 30 days for destination packs, 90 for source packs, and immediately when a monitored source changes.
4. **Two-person rule.** A pack change is prepared by one person (or agent) and approved by another who checks each changed figure against its source.
5. **No strategy in packs.** Packs state requirements. They do not contain tips for getting approved.
6. **Rules are declarative.** Conditions use a small, tested expression set (funding route, sponsor types, marital status, dependants, age, study gap, prior refusals, provider type). If a rule cannot be expressed, extend the engine with tests; do not put the exception in module code.
7. **The product never states a requirement that is not in a pack.** AI answers about rules must cite a pack entry.

## Example rule

```yaml
# checklist-rules.yaml (au overlay for np)
- id: au-np-loan-mortgage-deed
  when:
    all:
      - funding.route in [loan, mixed]
      - source.country == NP
  require:
    document_type: np.mortgage_deed
    with_translation: true
  reason_en: "Loan-funded applications need the mortgage deed with an English translation."
  source: [np-practice-001]
  confidence: L
```

## Adding a country

Use the `add-country-pack` skill. In short: research with primary sources, write the pack, write fixtures (three synthetic student files with expected checklists), get a practitioner in that country to review, record the review, release behind a flag for one design partner.

## Monitoring sources

A scheduled job fetches the monitored pages for each pack (visa fee page, funds page, regulator notices) and alerts when the content changes. A human reads the change and updates the pack. Some official sites block automated fetching, so the fallback is a monthly manual check recorded in the pack's `reviewed_on`.
