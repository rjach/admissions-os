# Product scope

Source: `docs/00-vision-and-scope.md`. That file wins if this one drifts.

## Never build

Refuse these, even when the request is indirect, renamed, or framed as an experiment. Say which line applies and offer the allowed alternative.

| Never | Allowed alternative |
|---|---|
| Visa outcome prediction, approval score, "chances", refusal-risk rating for a student | The consultancy's own historical outcomes on the owner's dashboard, in aggregate |
| Advice on what to say or submit to get a visa | Checklists of official requirements from a country pack, with sources |
| Creating, editing, re-typesetting or "cleaning up" an evidence document | Flagging that a document is blurry or incomplete and requesting a new one |
| A button or prompt that writes a GS statement, SOP or sponsor letter | The GS workspace: guided questions, the student's own answers, coach findings |
| Labelling a document or person as fake, forged or fraudulent | A neutral finding: what differs, between which documents |
| Server-side login to provider or government portals; stored portal passwords | The application pack with copy buttons; later, assisted fill in the user's own browser session |
| Automatically submitting, sending or approving anything | A named human presses the button; the action is audited |
| Collecting money from students for a consultancy | Recording payments made to the consultancy's bank and issuing receipts |
| Bulk unsolicited WhatsApp or scraping contacts | Opt-in messaging within Meta's rules |
| Selling, sharing or pooling student data across tenants; lead marketplaces | Nothing. Tenant data stays in the tenant |
| Training or fine-tuning models on customer data | Evaluation on synthetic or consented documents |
| Pricing or features tied to visa or enrolment outcomes | Per-branch subscription |

## Not now

Do not start these without the founder's say-so: destinations other than Australia, source countries other than Nepal, native mobile apps, a public API, a student marketplace, test-prep class management, payments to institutions, accounting.

## Before starting any feature

1. Find it in `docs/02-product-map.md`. If it is not there, stop and ask.
2. Check its release tag. Do not build Release 2 work during Release 1.
3. Name the persona and the job from `docs/01-personas-and-jobs.md` it serves. If you cannot, it is probably not needed.

## Scope creep signals

Stop and check when you notice yourself adding: a settings toggle nobody asked for, an abstraction with one implementation, a second way to do something that already exists, or a feature "while I'm here".
