# Personal data

We hold identity documents, bank records and family details of students and their parents. Source: `docs/04-data-model.md`, `docs/08-security-soc2.md`, `docs/09-compliance-and-legal.md`.

## Classification

Every column is classified in the schema: `public`, `internal`, `personal`, `sensitive`, `secret`. A column without a class fails review. When unsure, choose the stricter class.

`sensitive` includes: passport and citizenship numbers, date of birth, bank account details and balances, income, property details, health examination data, visa refusals, document images and extracted document text.

## Where personal data must never appear

- Logs, traces, metrics, error reports, analytics events.
- URLs, query strings, page titles, file names, storage keys.
- Browser storage.
- Commit messages, pull requests, issues, code comments.
- Test fixtures, seed data, screenshots, documentation examples.
- Prompts to a model beyond what the registered feature needs.
- Messages to another tenant or to our own staff channels.

Use the redacting logger. Log IDs, never values. If you need to debug a value, reproduce with synthetic data.

## Test data

- Synthetic only. Invented names, numbers and documents, kept under a path containing `synthetic`.
- Never copy production data anywhere. Never paste a real document into a prompt, a test or a chat.
- Synthetic identity numbers must be obviously invalid formats where possible.

## Collection and use

- Collect only fields a workflow in `docs/03-workflows.md` uses. Adding a field means naming its purpose and its retention.
- No processing before consent is recorded for that student. Cross-border transfer has its own consent.
- Use data only for the purpose it was collected for. No secondary analytics on student data without a documented basis.

## Access

- Reads of `sensitive` data are audited.
- Staff views show the minimum: finance sees money, not passports. Mask by default, reveal on action, audit the reveal.
- Bulk export is a permission and an audited, alerting action.
- Our own support access is time-boxed, approved by the customer and visible in their audit log.

## Retention and deletion

- Follow the retention schedule. New record types get a retention rule in the same change.
- Regulated records are soft-deleted and removed by the retention service only.
- Deleting a student removes or restricts their documents, messages and AI run references, and writes the decision to `data_request`.

## Dates and names

- Store dates from documents as written, with the calendar (BS or AD), plus the normalised AD date.
- Store each name as it appears on each document. Never "correct" a name to match another document.

## Third parties

Sending personal data to a new vendor requires: a row in the subprocessor list, a data processing agreement, the country of processing, and the founder's approval. Do not add an SDK that phones home from the staff app or portal.
