# Area 10 compliance review evidence

Reviewed 11 December 2026 against CLAUDE.md, the never-build list, claims and wording rules, country research rules and docs/09-compliance-and-legal.md. This is a source-code review, not legal advice or an independent specialist sign-off.

- Student visa reference: student-visa.tsx explicitly requires a person to confirm current visa, date and exemptions, says it does not determine eligibility, and renders rule source sections and effective dates.
- Family charges: visa-charge.tsx uses pack-backed reference data. The learning log records the narrower family-rule wording correction. No outcome guarantee was identified in the inspected tool copy.
- English: english.tsx renders source sections and provider checked dates; provider service validates checked dates and persists source metadata. Provider schema and service changes touch stored data and should receive any founder-requested security review.
- Quotes: quote.tsx labels a draft, uses browser print/save PDF, displays rate provenance and renders included visa/NOC sources. It is not an invoice or payment workflow.
- Checklist and funds links keep student-specific work in existing student and visa records.

## Remaining release requirements

- Must fix before release: country-rules-and-research.md requires a second reviewer to check changed pack figures against original sources. This publishing session did not perform that independent review. Existing source IDs and confidence tags are evidence of provenance, not independent confirmation of legal correctness.
- Needs counsel: the obligations marked Counsel in docs/09-compliance-and-legal.md remain open.
- Browser verification of the complete Docker stack is tracked separately. Earlier test totals were supplied by the prior run and are not evidence of playback or this review.

BLOCK for release pending independent pack review. PR publication is for review only; no merge or legal approval is claimed.
