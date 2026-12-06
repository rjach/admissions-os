# Country packs

Rules differ by country and change often. In 2026 alone Australia changed Nepal's evidence level, the visa fee and the family rules, and Nepal rewrote its consultancy regulations. So rules are data, kept in versioned packs with sources, and never written into module code.

## Two kinds of pack

| Kind | Describes | First packs |
|---|---|---|
| **Source pack** | The country where the consultancy and student are: regulator duties, local documents, calendars, languages, currency, tax on fees | `np` Nepal |
| **Destination pack** | The country the student is going to: visa stages, evidence rules, funds, agent rules, commission rules | `au` Australia |

A student's checklist comes from a **corridor**: source pack plus destination pack, plus a small corridor overlay (for example "Nepal to Australia: Evidence Level 3 means full financial and English evidence up front").

## What a pack contains

Pack files are JSON. No YAML parser is on the dependency allowlist (`.rstack/plans/foundation.md`). Every claim carries `source_ids`, `retrieved_on` and `confidence`.

```
packs/au/
  pack.json               code, kind, version, status, effective_from, reviewed_by, reviewed_on, next_review
  sources.json            every source with URLs, type (primary, secondary, practice), retrieved date
  stages.json             visa and application stage definitions
  document-types.json     types, issuer, languages, whether a translation is required
  checklist-rules.json    conditions → required documents
  figures.json            amounts, counts and dates, each with source IDs and confidence
  agent-rules.json        rules that affect behaviour (regulator duties, agent rules)
  application-rules.json  optional; destination rules on how and where to apply
packs/corridors/np-au/
  pack.json               kind corridor, source and destination codes
  checklist-rules.json    corridor rules; may cite either pack's sources and document types
  figures.json, sources.json   optional
```

Planned, not built yet: `consistency.json` (parameters for checks), `templates/`, `i18n/` (Nepali names need a native speaker).

A `practice` source is unconfirmed industry practice recorded in our research (for example `np-practice-001`). It has no URL and its claims are `[L]`.

When sources disagree on a figure, `value` is `null` and `candidates` lists each value, with confidence `L` and a note. Code cannot use such a figure by accident.

## Where the code lives

| Part | Path | Does |
|---|---|---|
| Schemas, fact registry, rule engine, corridor resolver | `packages/shared/src/packs/`, imported as `@aos/shared/packs` | Pure. No I/O. Not re-exported from `@aos/shared`, so the web bundle does not carry it |
| Loader | `apps/api/src/platform/packs/load-packs.ts` | Reads `packs/` from disk and throws `PackLoadError` listing every problem as `file path: message` |
| Synthetic fixtures | `apps/api/src/test/synthetic/np-au-students.ts` | Three students per corridor with their expected checklists |

`parsePackLibrary` checks, and reports every problem in one run: JSON syntax; each file's schema; required and unknown files; pack codes match directories; every cited source exists; `[H]` cites a primary source; every required document type exists; every condition uses a known fact and operator with a value of the right type; conflicting figures list their candidates; a released pack names its reviewer.

`buildChecklist(corridor, facts)` returns the required documents (each with every rule, reason, source IDs, retrieved date and confidence that asks for it), the rules it could not decide because a fact is missing, and the version and status (draft or released) of each pack used. `packReviewStatus(manifests, today)` says which packs are past `next_review`.

## Rules for packs

1. **Every figure has a source ID, a retrieved date and a confidence.** A figure with secondary-only sourcing is shown in the product with "check the official site" and a link.
2. **Packs are versioned.** A visa case or worksheet stores the pack version it used. Changing a pack never rewrites history.
3. **Packs have a review date.** A pack past its `next_review` shows a banner to staff and raises an internal alert. Default review cycle: 30 days for destination packs, 90 for source packs, and immediately when a monitored source changes.
4. **Two-person rule.** A pack change is prepared by one person (or agent) and approved by another who checks each changed figure against its source.
5. **No strategy in packs.** Packs state requirements. They do not contain tips for getting approved.
6. **Rules are declarative.** Conditions use a small, tested expression set: `all`, `any`, `not`, and comparisons `==`, `!=`, `in`, `not in`, `<`, `<=`, `>`, `>=`, `contains` (for list facts) and `exists`. Facts are listed in `packages/shared/src/packs/facts.ts` (funding route, sponsor count and income sources, marital status, dependants, age, study gap, employment history, prior refusal, provider type, education, offer). A comparison on a missing fact is unknown, and the rule is listed as undetermined with the facts to collect, never silently dropped. An unknown fact or operator fails at load. If a rule cannot be expressed, extend the engine with tests; do not put the exception in module code.
7. **The product never states a requirement that is not in a pack.** AI answers about rules must cite a pack entry.

## Example rule

```json
{
  "id": "np-au-loan-mortgage-deed",
  "when": { "fact": "funding.route", "op": "in", "value": ["loan", "mixed"] },
  "require": { "document_type": "np.mortgage_deed" },
  "reason_en": "A loan-funded file includes the mortgage deed with an English translation.",
  "source_ids": ["np-practice-001"],
  "retrieved_on": "2026-12-05",
  "confidence": "L"
}
```

This rule sits in `packs/corridors/np-au/checklist-rules.json`. The translation comes from the document type (`translation_required: true`); a rule can also ask for one with `"with_translation": true`.

## Adding a country

Use the `add-country-pack` skill. In short: research with primary sources, write the pack, write fixtures (three synthetic student files with expected checklists), get a practitioner in that country to review, record the review, release behind a flag for one design partner.

## Monitoring sources

A scheduled job fetches the monitored pages for each pack (visa fee page, funds page, regulator notices) and alerts when the content changes. A human reads the change and updates the pack. Some official sites block automated fetching, so the fallback is a monthly manual check recorded in the pack's `reviewed_on`.
