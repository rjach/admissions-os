---
name: threat-model
description: Work through what can go wrong before building anything that touches personal data, authentication, authorisation, file uploads, webhooks, exports, background jobs, AI calls or a new third-party service. Produces a short list of threats and the controls that must be in the change.
---

# Threat model

Ten minutes of thinking before code. Write the result in the reply and carry the controls into the implementation and the pull request description.

## 1. Draw the path in words

Who starts it (role, authenticated how), what crosses which boundary (browser, our server, database, storage, vendor), what data moves, where it rests.

## 2. Name the data

List each field or file with its classification from `docs/04-data-model.md`. Anything `sensitive` raises the bar on every step below.

## 3. Ask the questions

| Question | Look for |
|---|---|
| Can someone from another consultancy reach this? | `orgId` from client input, a query that does not go through the tenant client, `connect` by an unchecked ID, shared cache keys, guessable IDs |
| Can someone in the same consultancy reach more than their role allows? | Missing record-level check, branch scope, finance seeing identity |
| Can someone without an account reach it? | Public routes, invite links, document download links, webhooks |
| Can the input hurt us? | Injection, oversized files, wrong types, malicious documents, instructions aimed at a model |
| Can it be repeated or replayed? | Missing idempotency, missing rate limit, reusable tokens |
| Where does the data leak sideways? | Logs, error reports, analytics, URLs, prompts, emails, notifications |
| What if a vendor fails or lies? | Timeouts, forged webhooks, partial writes |
| What if our own staff or a departing counsellor misuses it? | Bulk export, missing audit, standing access |
| Can it be undone? | Deletes, sends, submissions, state changes without history |
| Can we prove afterwards what happened? | Audit event with actor, target, time |

## 4. Decide the controls

For each real threat, name the control from `docs/08-security-soc2.md` and where it goes in the code. If a threat has no control, either add one or state plainly that the risk is accepted and by whom. Agents do not accept risks; the founder does.

## 5. Decide the tests

Name the isolation, permission and abuse tests that will prove the controls work.

## Output

```
Feature:
Data: field or file → classification
Threats and controls:
  1. <threat> → <control> → <where> → <test>
Open risks for the founder:
```

Then ask the `security-reviewer` agent to challenge it if the feature handles `sensitive` data or changes authentication, authorisation or tenancy.
